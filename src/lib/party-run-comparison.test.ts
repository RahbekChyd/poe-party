import { describe, expect, it } from 'vitest'
import { comparePartyRunLogs, getPartyRunInsights } from './party-run-comparison'
import type { PartyRunLogReview, PartyRunMap } from './party-run-log'

const strand = 'MapWorldsStrand'
const dunes = 'MapWorldsDunes'

function map(area: string, ...visits: [number, number][]): PartyRunMap {
  return {
    area,
    visits: visits.map(([start, end]) => ({
      started_at: new Date(start * 1000).toISOString(),
      ended_at: new Date(end * 1000).toISOString(),
    })),
  }
}

function report(...maps: PartyRunMap[]): PartyRunLogReview {
  return { version: 1, source: 'client_log', maps }
}

describe('comparePartyRunLogs', () => {
  it('counts shared re-entries once and separates repeated layouts', () => {
    const recorder = report(map(strand, [10, 20], [30, 40]), map(strand, [100, 120]))
    const teammate = report(map(strand, [13, 20], [31, 37]), map(strand, [105, 110]))
    expect(comparePartyRunLogs(recorder, teammate)).toEqual({
      recorderMapIndices: [0, 1], overlappingMilliseconds: 18_000,
      overlapIntervals: [
        { start: 13_000, end: 20_000 },
        { start: 31_000, end: 37_000 },
        { start: 105_000, end: 110_000 },
      ],
    })
  })

  it('requires the same area and a positive overlap', () => {
    const recorder = report(map(strand, [10, 20]), map(dunes, [20, 40]))
    const teammate = report(map(dunes, [13, 17]), map(strand, [20, 25]))
    expect(comparePartyRunLogs(recorder, teammate)).toEqual({
      recorderMapIndices: [], overlappingMilliseconds: 0, overlapIntervals: [],
    })
  })

  it('skips ambiguous matches in either direction', () => {
    const single = report(map(strand, [10, 50]))
    const split = report(map(strand, [16, 23]), map(strand, [30, 48]))
    expect(comparePartyRunLogs(single, split)).toEqual({
      recorderMapIndices: [], overlappingMilliseconds: 0, overlapIntervals: [],
    })
    expect(comparePartyRunLogs(split, single)).toEqual({
      recorderMapIndices: [], overlappingMilliseconds: 0, overlapIntervals: [],
    })
  })

  it('distinguishes known area levels and can compare a legacy log without a level', () => {
    const visit = map(strand, [10, 20])
    const recorder = report({ ...visit, area_level: 83 })
    expect(comparePartyRunLogs(recorder, report({ ...visit, area_level: 80 })).recorderMapIndices).toEqual([])
    expect(comparePartyRunLogs(recorder, report(visit)).recorderMapIndices).toEqual([0])
  })
})

describe('getPartyRunInsights', () => {
  it('groups return visits and distinguishes observed map time from the enclosing window', () => {
    const summary = report(map(strand, [10, 20], [70, 80]), map(dunes, [30, 60]))
    const insights = getPartyRunInsights(summary, {
      started_at: new Date(0).toISOString(), finished_at: new Date(90_000).toISOString(),
    })

    expect(insights).toMatchObject({ elapsed: 90_000, inMaps: 50_000, betweenVisits: 40_000, median: 25_000, returns: 1 })
    expect(insights.maps.map(({ area, milliseconds }) => [area, milliseconds])).toEqual([[strand, 20_000], [dunes, 30_000]])
    expect(insights.visits.map(({ start }) => start)).toEqual([10_000, 30_000, 70_000])
  })
})
