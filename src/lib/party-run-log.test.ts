import { describe, expect, it } from 'vitest'
import { parseLatestPartyRunLog, parsePartyRunLog, readLogLines } from './party-run-log'

const start = new Date(2026, 10, 28, 19, 0)
const finish = new Date(2026, 10, 28, 19, 20)
const window = { started_at: start.toISOString(), finished_at: finish.toISOString() }

function log(offset: number, message: string, level = 'INFO', pid = 72) {
  const date = new Date(start.getTime() + offset * 1000)
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('/')
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':')
  return `${day} ${time} 6050 0bd58 [${level} Client ${pid}] ${message}`
}

async function* lines(...input: string[]) {
  yield* input
}

const generate = (offset: number, seed: number, areaLevel = 83) =>
  log(offset, `Generating level ${areaLevel} area "MapWorldsStrand" with seed ${seed}`, 'DEBUG')
const enter = (offset: number, area: string) => log(offset, `: You have entered ${area}.`)
const utcAt = (offset: number) => new Date(start.getTime() + offset * 1000).toISOString()

describe('parsePartyRunLog', () => {
  it('counts re-entry once and separates a second instance with the same layout', async () => {
    const result = await parsePartyRunLog(lines(
      generate(-10, 99), enter(-9, 'Strand'),
      generate(10, 1), enter(12, 'Strand'), log(30, '@From Nick: private chat'),
      enter(72, 'Hideout'),
      generate(80, 1), enter(82, 'Strand'), enter(102, 'Side area'),
      generate(110, 2), enter(112, 'Strand'), enter(172, 'Hideout'),
      generate(1201, 3), enter(1202, 'Strand'),
    ), window)
    expect(result.skippedVisits).toBe(0)
    expect(result.review.maps.map(({ area_level }) => area_level)).toEqual([83, 83])
    expect(result.review.maps.map(({ visits }) => visits.length)).toEqual([2, 1])
    expect(result.review.maps[0].visits.map(({ started_at, ended_at }) =>
      Date.parse(ended_at) - Date.parse(started_at),
    )).toEqual([60_000, 20_000])
    expect(JSON.stringify(result)).not.toMatch(/Nick|private chat|Side area|Hideout|seed/)
  })

  it('prefers a client-safe instance ID and excludes unfinished visits', async () => {
    const result = await parsePartyRunLog(lines(
      log(9, 'Client-Safe Instance ID = 7', 'DEBUG'), generate(10, 1), enter(12, 'Strand'),
      enter(72, 'Hideout'),
      log(89, 'Client-Safe Instance ID = 8', 'DEBUG'), generate(90, 1), enter(92, 'Strand'),
      enter(102, 'Hideout'),
      generate(110, 2), enter(112, 'Strand'),
      log(150, 'Abnormal disconnect: an error occurred'),
      generate(160, 3), enter(162, 'Strand'),
      enter(1201, 'Hideout'),
    ), window)
    expect(result.review.maps).toHaveLength(2)
    expect(result.skippedVisits).toBe(2)
  })

  it('distinguishes equal instance IDs and seeds and keeps different area levels separate', async () => {
    const result = await parsePartyRunLog(lines(
      log(9, 'Client-Safe Instance ID = 7', 'DEBUG'), generate(10, 4), enter(12, 'Strand'),
      enter(20, 'Hideout'),
      generate(25, 7), enter(27, 'Strand'), enter(40, 'Hideout'),
      generate(45, 7, 80), enter(47, 'Strand'), enter(50, 'Hideout'),
      generate(55, 7, 200), enter(57, 'Strand'), enter(65, 'Hideout'),
      generate(70, 7), enter(72, 'Strand'), enter(90, 'Hideout'),
    ), window)
    expect(result.review.maps.map(({ area_level }) => area_level)).toEqual([83, 83, 80, undefined])
    expect(result.review.maps.map(({ visits }) => visits.length)).toEqual([1, 2, 1, 1])
    expect(result.review.maps[3]).not.toHaveProperty('area_level')
    expect(JSON.stringify(result)).not.toMatch(/instance|seed/i)
  })

  it('drops stale generation and rejects files with no usable events in the window', async () => {
    const result = await parsePartyRunLog(lines(generate(10, 1), enter(180, 'Strand')), window)
    expect(result.review.maps).toHaveLength(0)
    expect(result.skippedVisits).toBe(1)
    await expect(parsePartyRunLog(lines(enter(-1, 'Hideout')), window)).rejects.toThrow('time window')
  })

  it('does not count the time between transitions if an area entry is missing', async () => {
    const result = await parsePartyRunLog(lines(
      generate(10, 1), enter(12, 'Strand'),
      log(30, 'Generating level 1 area "Hideout" with seed 3', 'DEBUG'),
      generate(80, 2), enter(82, 'Strand'), enter(102, 'Hideout'),
    ), window)
    expect(result.review.maps).toHaveLength(1)
    expect(result.skippedVisits).toBe(1)
    expect(result.review.maps[0].visits[0].started_at).toBe(new Date(start.getTime() + 82_000).toISOString())
  })

  it('counts both interrupted map observations when a later generation replaces an unwritten entry', async () => {
    const result = await parsePartyRunLog(lines(
      generate(10, 1), enter(12, 'Strand'),
      generate(20, 2),
      generate(30, 3), enter(32, 'Strand'), enter(45, 'Hideout'),
    ), window)
    expect(result.skippedVisits).toBe(2)
    expect(result.review.maps[0].visits).toEqual([{ started_at: utcAt(32), ended_at: utcAt(45) }])
  })

  it('clips an overlapping teammate visit and drops visits outside the recorder window', async () => {
    const result = await parsePartyRunLog(lines(
      generate(-50, 1), enter(-49, 'Strand'), enter(-45, 'Hideout'),
      generate(-12, 2), enter(-10, 'Strand'), enter(40, 'Hideout'),
      generate(1158, 3), enter(1160, 'Strand'), enter(1220, 'Hideout'),
      generate(1225, 4), enter(1227, 'Strand'), enter(1240, 'Hideout'),
    ), window, { clipToWindow: true })
    expect(result.review.maps).toEqual([
      { area: 'MapWorldsStrand', area_level: 83, visits: [{ started_at: window.started_at, ended_at: utcAt(40) }] },
      { area: 'MapWorldsStrand', area_level: 83, visits: [{ started_at: utcAt(1160), ended_at: window.finished_at }] },
    ])
    expect(result.window).toBeUndefined()
  })
})

describe('parseLatestPartyRunLog', () => {
  it('finds the latest complete mapping block and keeps only normalized maps and UTC times', async () => {
    const result = await parseLatestPartyRunLog(lines(
      generate(-604800, 1), enter(-604798, 'Older map'), enter(-604700, 'Hideout'),
      generate(10, 222), enter(12, 'Strand'),
      log(16, ': OtherPlayer has joined the area.'), log(24, '@From Nick: a private message'),
      enter(72, 'Hideout'),
      generate(80, 222), enter(82, 'Strand'), enter(102, 'Side area'),
      generate(110, 333), enter(112, 'Strand'), enter(172, 'Hideout'),
      generate(180, 444), enter(182, 'Strand'),
    ))
    expect(result.window).toEqual({ started_at: utcAt(12), finished_at: utcAt(172) })
    expect(result.review.maps.map(({ visits }) => visits.length)).toEqual([2, 1])
    expect(result.skippedVisits).toBe(1)
    expect(result.recentRuns?.map(({ window }) => window.started_at)).toEqual([utcAt(-604798)])
    expect(result.recentRuns?.[0].skippedVisits).toBe(0)
    expect(JSON.stringify(result)).not.toMatch(/Older map|OtherPlayer|Nick|private message|Hideout|Side area|seed/)
  })

  it('starts a new block only after more than 30 minutes between complete visits', async () => {
    const result = await parseLatestPartyRunLog(lines(
      generate(0, 1), enter(1, 'Strand'), enter(61, 'Hideout'),
      generate(1860, 2), enter(1861, 'Strand'), enter(1921, 'Hideout'),
      generate(3721, 3), enter(3722, 'Strand'), enter(3782, 'Hideout'),
    ))
    expect(result.window).toEqual({ started_at: utcAt(3722), finished_at: utcAt(3782) })
    expect(result.review.maps).toHaveLength(1)

    const continuous = await parseLatestPartyRunLog(lines(
      generate(0, 1), enter(1, 'Strand'), enter(61, 'Hideout'),
      generate(1860, 2), enter(1861, 'Strand'), enter(1921, 'Hideout'),
    ))
    expect(continuous.review.maps).toHaveLength(2)
    expect(continuous.recentRuns).toBeUndefined()
  })

  it('retains the eight newest completed blocks in reverse chronological order', async () => {
    async function* longHistory() {
      for (let index = 0; index < 11; index++) {
        const offset = index * 1901
        yield generate(offset, 1, 80 + index % 4)
        yield enter(offset + 1, 'Strand')
        yield enter(offset + 61, 'Hideout')
      }
    }
    const result = await parseLatestPartyRunLog(longHistory())
    expect(result.window?.started_at).toBe(utcAt(10 * 1901 + 1))
    expect(result.recentRuns?.map(({ window }) => window.started_at)).toEqual(
      [9, 8, 7, 6, 5, 4, 3].map(index => utcAt(index * 1901 + 1)),
    )
    expect(result.recentRuns?.[0].review.maps[0].area_level).toBe(81)
    expect(result.omittedNewerRuns).toBeUndefined()
  })

  it('does not guess at incomplete visits or unsupported entries', async () => {
    await expect(parseLatestPartyRunLog(lines(
      generate(10, 1), enter(12, 'Strand'),
      log(30, 'Generating level 1 area "Hideout" with seed 3', 'DEBUG'),
      generate(40, 2), enter(42, 'Strand'),
    ))).rejects.toThrow('No complete map visits')
    await expect(parseLatestPartyRunLog(lines(log(42, '@From Nick: chat'))))
      .rejects.toThrow('No supported area events')
  })

  it('explains which map evidence is missing when a log contains area events', async () => {
    await expect(parseLatestPartyRunLog(lines(enter(12, 'Strand'), enter(72, 'Hideout'))))
      .rejects.toThrow('No supported map-generation records')
    await expect(parseLatestPartyRunLog(lines(generate(10, 1), enter(180, 'Strand'))))
      .rejects.toThrow('without a matching English area-entry message')
    await expect(parseLatestPartyRunLog(lines(generate(10, 1), enter(12, 'Strand'))))
      .rejects.toThrow('Leave the last map')
  })

  it('bounds the latest report even when an older part of the file exceeds its visit limit', async () => {
    async function* runWithManyVisits() {
      for (let index = 0; index <= 1000; index++) {
        const offset = index * 6
        yield generate(offset, index)
        yield enter(offset + 1, 'Strand')
        yield enter(offset + 4, 'Hideout')
      }
    }
    await expect(parseLatestPartyRunLog(runWithManyVisits())).rejects.toThrow('1,000 map visits')

    async function* multiSessionLog() {
      yield* runWithManyVisits()
      yield generate(9000, 7000)
      yield enter(9001, 'Strand')
      yield enter(9061, 'Hideout')
    }
    const latest = await parseLatestPartyRunLog(multiSessionLog())
    expect(latest.window).toEqual({ started_at: utcAt(9001), finished_at: utcAt(9061) })
    expect(latest.review.maps).toHaveLength(1)
    expect(latest.omittedNewerRuns).toBeUndefined()

    async function* oversizedLatest() {
      yield generate(-3600, 900)
      yield enter(-3599, 'Strand')
      yield enter(-3539, 'Hideout')
      yield* runWithManyVisits()
    }
    const earlier = await parseLatestPartyRunLog(oversizedLatest())
    expect(earlier.window).toEqual({ started_at: utcAt(-3599), finished_at: utcAt(-3539) })
    expect(earlier.omittedNewerRuns).toBe(1)

    await expect(parseLatestPartyRunLog(lines(
      generate(0, 1), enter(1, 'Strand'), enter(25 * 60 * 60, 'Hideout'),
    ))).rejects.toThrow('24 hours')
  })
})

describe('readLogLines', () => {
  it('decodes split UTF-8 and CRLF, including an unterminated last line', async () => {
    const bytes = new TextEncoder().encode('aé\r\nlast')
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 2))
        controller.enqueue(bytes.slice(2, 4))
        controller.enqueue(bytes.slice(4))
        controller.close()
      },
    })
    const result = []
    for await (const line of readLogLines(stream)) result.push(line)
    expect(result).toEqual(['aé', 'last'])
  })
})
