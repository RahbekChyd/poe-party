import { describe, expect, it } from 'vitest'
import { parsePartyRunLog, readLogLines } from './party-run-log'

const start = new Date(2026, 10, 28, 19, 0)
const finish = new Date(2026, 10, 28, 19, 20)
const window = { started_at: start.toISOString(), finished_at: finish.toISOString() }

function log(offset: number, message: string, level = 'INFO', pid = 72) {
  const date = new Date(start.getTime() + offset * 1000)
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':')
  return `2026/11/28 ${time} ${offset + 6050} 0bd58 [${level} Client ${pid}] ${message}`
}

async function* lines(...input: string[]) {
  yield* input
}

const generate = (offset: number, seed: number) =>
  log(offset, `Generating level 83 area "MapWorldsStrand" with seed ${seed}`, 'DEBUG')
const enter = (offset: number, area: string) => log(offset, `: You have entered ${area}.`)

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
