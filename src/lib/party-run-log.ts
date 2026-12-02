export interface PartyRunVisit {
  started_at: string
  ended_at: string
}

export interface PartyRunMap {
  area: string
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

export interface PartyRunLogResult {
  review: PartyRunLogReview
  skippedVisits: number
}

const clientLine = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}) .+? \[\s*(DEBUG|INFO|WARN|ERROR) Client (\d+)\] (.*)$/
const generation = /^Generating level \d+ area "(MapWorlds[A-Za-z0-9_]{1,80})" with seed (\d{1,10})$/
const instanceId = /^Client-Safe Instance ID = (\d{1,10})$/
const areaEntry = /^: You have entered .+\.$/
const maximumTransitionDelay = 90_000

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

export async function parsePartyRunLog(
  lines: AsyncIterable<string>,
  window: { started_at: string; finished_at: string },
): Promise<PartyRunLogResult> {
  const start = Date.parse(window.started_at)
  const end = Date.parse(window.finished_at)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('The run needs a valid start and finish time.')
  }
  const maps = new Map<string, PartyRunMap>()
  let pending: { area: string; key: string; time: number } | undefined
  let instance: { id: string; time: number } | undefined
  let active: typeof pending
  let awaitingEntry = false
  let processId: string | undefined
  let lastTime = start
  let skippedVisits = 0
  let recognizedEvents = 0
  let visitCount = 0

  function discardUnfinishedVisit() {
    if (active || pending) skippedVisits++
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
      pending = generated
        ? { area: generated[1], key: `${generated[1]}:${id ?? generated[2]}`, time }
        : undefined
      instance = undefined
      awaitingEntry = true
      recognizedEvents++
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
    recognizedEvents++
    if (active) {
      if (time > active.time) {
        // Only normalized area IDs and observed intervals leave the browser.
        const map = maps.get(active.key) ?? { area: active.area, visits: [] }
        map.visits.push({
          started_at: new Date(active.time).toISOString(),
          ended_at: new Date(time).toISOString(),
        })
        maps.set(active.key, map)
        visitCount++
        if (visitCount > 1000) throw new Error('The log contains too many map visits for one run.')
      } else {
        skippedVisits++
      }
    }
    active = pending && time - pending.time <= maximumTransitionDelay
      ? { ...pending, time }
      : undefined
    if (pending && !active) skippedVisits++
    pending = undefined
    instance = undefined
    awaitingEntry = false
  }

  discardUnfinishedVisit()
  if (!recognizedEvents) throw new Error('No supported area events were found in this run’s time window.')
  return {
    review: { version: 1, source: 'client_log', maps: [...maps.values()] },
    skippedVisits,
  }
}
