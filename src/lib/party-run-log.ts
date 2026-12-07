export interface PartyRunVisit {
  started_at: string
  ended_at: string
}

export interface PartyRunMap {
  area: string
  area_level?: number
  visits: PartyRunVisit[]
}

export interface PartyRunLogReview {
  version: 1
  source: 'client_log'
  maps: PartyRunMap[]
}

export interface PartyRunManualReview {
  version: 1
  source: 'manual'
  reported_map_count: number
  reported_minutes: number
}

export interface PartyRunLogWindow {
  started_at: string
  finished_at: string
}

export interface PartyRunLogCandidate {
  review: PartyRunLogReview
  skippedVisits: number
  window: PartyRunLogWindow
}

export interface PartyRunLogResult extends Omit<PartyRunLogCandidate, 'window'> {
  window?: PartyRunLogWindow
  recentRuns?: PartyRunLogCandidate[]
  omittedNewerRuns?: number
}

interface MapEntry {
  area: string
  areaLevel?: number
  key: string
  time: number
}

const clientLine = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}) .+? \[\s*(DEBUG|INFO|WARN|ERROR) Client (\d+)\] (.*)$/
const generation = /^Generating level (\d+) area "(MapWorlds[A-Za-z0-9_]{1,80})" with seed (\d{1,10})$/
const instanceId = /^Client-Safe Instance ID = (\d{1,10})$/
const areaEntry = /^: You have entered .+\.$/
const maximumTransitionDelay = 90_000
const maximumVisitCount = 1000
const maximumRunCandidates = 8
const mappingBreak = 30 * 60_000
const maximumRunDuration = 24 * 60 * 60_000
const comparisonContext = 5 * 60_000

export async function* readLogLines(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let remainder = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (remainder + decoder.decode(value, { stream: true })).split('\n')
      remainder = lines.pop() ?? ''
      if (remainder.length > 65_536) throw new Error('Unsupported client log format.')
      for (const line of lines) yield line.replace(/\r$/, '')
    }
    remainder += decoder.decode()
    if (remainder) yield remainder.replace(/\r$/, '')
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}

// Client.txt timestamps use the game computer's local clock. Import on that computer.
function logTime(match: RegExpMatchArray) {
  const [, year, month, day, hour, minute, second] = match
  const date = new Date(+year, +month - 1, +day, +hour, +minute, +second)
  if (date.getFullYear() !== +year || date.getMonth() !== +month - 1 ||
    date.getDate() !== +day || date.getHours() !== +hour ||
    date.getMinutes() !== +minute || date.getSeconds() !== +second) return Number.NaN
  return date.getTime()
}

async function scanCompletedVisits(
  lines: AsyncIterable<string>,
  { start, end }: { start: number; end: number },
  onVisit: (entry: MapEntry, endedAt: number) => void,
  onSkip: (startedAt: number) => void,
) {
  let pending: MapEntry | undefined
  let instance: { id: string; time: number } | undefined
  let active: MapEntry | undefined
  let awaitingEntry = false
  let processId: string | undefined
  let lastTime = start
  let recognizedEvents = false
  let recognizedMapGeneration = false
  let confirmedMapEntry = false

  function discardUnfinishedVisit() {
    if (active) onSkip(active.time)
    if (pending) onSkip(pending.time)
    active = undefined
    pending = undefined
    instance = undefined
    awaitingEntry = false
  }

  for await (const line of lines) {
    const match = line.match(clientLine)
    if (!match) continue
    const time = logTime(match)
    if (!Number.isFinite(time) || time < start || time > end) continue
    const [, , , , , , , level, pid, message] = match

    if (time < lastTime || (processId && pid !== processId)) discardUnfinishedVisit()
    if (time < lastTime) continue
    lastTime = time
    processId = pid

    if (level === 'DEBUG' && message.startsWith('Generating level ')) {
      const generated = message.match(generation)
      const id = instance && time - instance.time <= maximumTransitionDelay ? instance.id : null
      if (awaitingEntry) discardUnfinishedVisit()
      if (generated) {
        recognizedMapGeneration = true
        const [, rawLevel, area, seed] = generated
        const parsedLevel = Number(rawLevel)
        const areaLevel = parsedLevel >= 1 && parsedLevel <= 100 ? parsedLevel : undefined
        const identity = id ? `instance:${id}` : `seed:${seed}`
        pending = { area, areaLevel, key: `${area}:${areaLevel ?? 'unknown'}:${identity}`, time }
      } else {
        pending = undefined
      }
      instance = undefined
      awaitingEntry = true
      recognizedEvents = true
      continue
    }

    if (level === 'DEBUG') {
      const id = message.match(instanceId)?.[1]
      if (id) instance = { id, time }
    }

    if (level === 'INFO' && message.startsWith('Connecting to instance server at ')) {
      if (awaitingEntry) discardUnfinishedVisit()
      instance = undefined
      continue
    }

    if (message.startsWith('Abnormal disconnect:') || message.startsWith('Disconnected from server')) {
      discardUnfinishedVisit()
      continue
    }

    if (level !== 'INFO' || !areaEntry.test(message)) continue
    recognizedEvents = true
    if (active) {
      if (time > active.time) onVisit(active, time)
      else onSkip(active.time)
    }
    active = pending && time - pending.time <= maximumTransitionDelay
      ? { ...pending, time }
      : undefined
    if (active) confirmedMapEntry = true
    if (pending && !active) onSkip(pending.time)
    pending = undefined
    instance = undefined
    awaitingEntry = false
  }

  discardUnfinishedVisit()
  return { recognizedEvents, recognizedMapGeneration, confirmedMapEntry }
}

function addVisit(maps: Map<string, PartyRunMap>, entry: MapEntry, startedAt: number, endedAt: number) {
  // Session summaries contain normalized areas, area levels and observed intervals only.
  const map = maps.get(entry.key) ?? {
    area: entry.area,
    ...(entry.areaLevel !== undefined ? { area_level: entry.areaLevel } : {}),
    visits: [],
  }
  map.visits.push({
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
  })
  maps.set(entry.key, map)
}

export async function parsePartyRunLog(
  lines: AsyncIterable<string>,
  window: PartyRunLogWindow,
  { clipToWindow = false }: { clipToWindow?: boolean } = {},
): Promise<PartyRunLogResult> {
  const start = Date.parse(window.started_at)
  const end = Date.parse(window.finished_at)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('The run needs a valid start and finish time.')
  }
  const context = clipToWindow ? comparisonContext : 0
  const maps = new Map<string, PartyRunMap>()
  let skippedVisits = 0
  let visitCount = 0

  const { recognizedEvents } = await scanCompletedVisits(lines, { start: start - context, end: end + context }, (entry, endedAt) => {
    const clippedStart = Math.max(start, entry.time)
    const clippedEnd = Math.min(end, endedAt)
    if (clippedStart >= clippedEnd) return
    visitCount++
    if (visitCount > maximumVisitCount) throw new Error('The log contains too many map visits for one run.')
    addVisit(maps, entry, clippedStart, clippedEnd)
  }, (startedAt) => {
    if (!clipToWindow || (startedAt >= start && startedAt <= end)) skippedVisits++
  })
  if (!recognizedEvents) throw new Error('No supported area events were found in this run’s time window.')
  return {
    review: { version: 1, source: 'client_log', maps: [...maps.values()] },
    skippedVisits,
  }
}

export async function parseLatestPartyRunLog(lines: AsyncIterable<string>): Promise<PartyRunLogResult> {
  const maps = new Map<string, PartyRunMap>()
  const candidates: PartyRunLogCandidate[] = []
  let startedAt = 0
  let finishedAt = 0
  let visitCount = 0
  let skippedVisits = 0
  let omittedNewerRuns = 0

  function collectBlock() {
    if (visitCount === 0) return
    if (visitCount > maximumVisitCount || finishedAt - startedAt > maximumRunDuration) {
      omittedNewerRuns++
      return
    }
    omittedNewerRuns = 0
    candidates.push({
      review: { version: 1, source: 'client_log', maps: [...maps.values()] },
      skippedVisits,
      window: {
        started_at: new Date(startedAt).toISOString(),
        finished_at: new Date(finishedAt).toISOString(),
      },
    })
    if (candidates.length > maximumRunCandidates) candidates.shift()
  }

  const evidence = await scanCompletedVisits(lines, { start: -Infinity, end: Infinity }, (entry, endedAt) => {
    if (visitCount === 0 || entry.time - finishedAt > mappingBreak) {
      collectBlock()
      maps.clear()
      startedAt = entry.time
      visitCount = 0
      skippedVisits = 0
    }
    visitCount++
    finishedAt = endedAt
    // Keep scanning oversized blocks so another valid block can still be imported.
    if (visitCount <= maximumVisitCount && finishedAt - startedAt <= maximumRunDuration) {
      addVisit(maps, entry, entry.time, endedAt)
    }
  }, (skippedAt) => {
    if (visitCount > 0 && skippedAt >= startedAt && skippedAt - finishedAt <= mappingBreak) skippedVisits++
  })

  if (!evidence.recognizedEvents) throw new Error('No supported area events were found. Select a Path of Exile 1 Client.txt with area messages enabled.')
  if (!evidence.recognizedMapGeneration) {
    throw new Error('No supported map-generation records were found. Select the full Client.txt from the computer that recorded the run.')
  }
  if (!evidence.confirmedMapEntry) {
    throw new Error('Map generation was found without a matching English area-entry message. Check the game language and area messages.')
  }
  if (!visitCount) throw new Error('No complete map visits were found. Leave the last map before importing your log.')
  collectBlock()
  const [latest, ...recentRuns] = candidates.reverse()
  if (!latest) throw new Error('The detected mapping blocks exceed 24 hours or 1,000 map visits. Record a shorter run.')

  return {
    ...latest,
    ...(recentRuns.length ? { recentRuns } : {}),
    ...(omittedNewerRuns ? { omittedNewerRuns } : {}),
  }
}
