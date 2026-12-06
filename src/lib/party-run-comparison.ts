import type { PartyRunLogReview, PartyRunLogWindow } from './party-run-log'

function timeline(review: PartyRunLogReview) {
  return review.maps.flatMap((map, mapIndex) => map.visits.map(visit => ({
    area: map.area,
    level: map.area_level,
    mapIndex,
    start: Date.parse(visit.started_at),
    end: Date.parse(visit.ended_at),
  }))).sort((a, b) => a.start - b.start)
}

export function summarizePartyRunLog(review: PartyRunLogReview) {
  const visits = timeline(review)
  return {
    maps: review.maps.length,
    milliseconds: visits.reduce((total, visit) => total + visit.end - visit.start, 0),
    firstVisit: visits[0]?.start,
    lastVisit: visits[visits.length - 1]?.end,
  }
}

export function getPartyRunInsights(review: PartyRunLogReview, window?: PartyRunLogWindow) {
  const visits = timeline(review)
  const startedAt = window ? Date.parse(window.started_at) : visits[0]?.start ?? 0
  const finishedAt = window ? Date.parse(window.finished_at) : visits[visits.length - 1]?.end ?? startedAt
  const elapsed = Math.max(0, finishedAt - startedAt)
  const ranges = review.maps.map(() => ({ start: Infinity, milliseconds: 0 }))
  let inMaps = 0
  for (const visit of visits) {
    const duration = visit.end - visit.start
    const range = ranges[visit.mapIndex]
    range.start = Math.min(range.start, visit.start)
    range.milliseconds += duration
    inMaps += duration
  }
  const maps = review.maps.map((map, index) => ({ ...map, ...ranges[index] }))
    .sort((a, b) => a.start - b.start)
  const byDuration = ranges.map(map => map.milliseconds).sort((a, b) => a - b)
  const middle = Math.floor(byDuration.length / 2)
  const median = byDuration.length % 2 ? byDuration[middle] : ((byDuration[middle - 1] ?? 0) + (byDuration[middle] ?? 0)) / 2

  return {
    startedAt, finishedAt, elapsed, inMaps, median, maps, visits,
    betweenVisits: Math.max(0, elapsed - inMaps),
    returns: Math.max(0, visits.length - maps.length),
  }
}

export function comparePartyRunLogs(recorder: PartyRunLogReview, teammate: PartyRunLogReview) {
  const recorderVisits = timeline(recorder)
  const teammateVisits = timeline(teammate)
  type ClockInterval = { start: number; end: number }
  const matches = new Map<number, Map<number, ClockInterval[]>>()
  const recorderMapsByTeammateMap = new Map<number, Set<number>>()
  let recorderIndex = 0
  let teammateIndex = 0

  // The publish RPC validates that visits within each log are disjoint.
  while (recorderIndex < recorderVisits.length && teammateIndex < teammateVisits.length) {
    const recorded = recorderVisits[recorderIndex]
    const contributed = teammateVisits[teammateIndex]
    const start = Math.max(recorded.start, contributed.start)
    const end = Math.min(recorded.end, contributed.end)
    const compatibleLevel = recorded.level === undefined || contributed.level === undefined || recorded.level === contributed.level
    if (end > start && recorded.area === contributed.area && compatibleLevel) {
      const byTeammate = matches.get(recorded.mapIndex) ?? new Map<number, ClockInterval[]>()
      const intervals = byTeammate.get(contributed.mapIndex) ?? []
      intervals.push({ start, end })
      byTeammate.set(contributed.mapIndex, intervals)
      matches.set(recorded.mapIndex, byTeammate)

      const recorderMaps = recorderMapsByTeammateMap.get(contributed.mapIndex) ?? new Set<number>()
      recorderMaps.add(recorded.mapIndex)
      recorderMapsByTeammateMap.set(contributed.mapIndex, recorderMaps)
    }
    if (recorded.end <= contributed.end) recorderIndex++
    if (contributed.end <= recorded.end) teammateIndex++
  }

  const recorderMapIndices: number[] = []
  const overlapIntervals: ClockInterval[] = []
  for (const [mapIndex, byTeammate] of matches) {
    if (byTeammate.size !== 1) continue
    const [[teammateMapIndex, intervals]] = byTeammate
    if (recorderMapsByTeammateMap.get(teammateMapIndex)?.size !== 1) continue
    recorderMapIndices.push(mapIndex)
    overlapIntervals.push(...intervals)
  }
  overlapIntervals.sort((first, second) => first.start - second.start)
  const overlappingMilliseconds = overlapIntervals.reduce((sum, { start, end }) => sum + end - start, 0)
  return { recorderMapIndices, overlappingMilliseconds, overlapIntervals }
}
