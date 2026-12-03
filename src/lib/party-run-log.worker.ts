import { parseLatestPartyRunLog, parsePartyRunLog, readLogLines, type PartyRunLogWindow } from './party-run-log'

type ParseRequest = { file: File } & (
  | { started_at?: undefined; finished_at?: undefined; clipToWindow?: undefined }
  | (PartyRunLogWindow & { clipToWindow?: boolean })
)

self.onmessage = async ({ data }: MessageEvent<ParseRequest>) => {
  try {
    if (data.file.size > 256 * 1024 * 1024) {
      throw new Error('This log is larger than 256 MB. Try LatestClient.txt or enter a manual recap.')
    }
    const lines = readLogLines(data.file.stream())
    const result = data.started_at === undefined
      ? await parseLatestPartyRunLog(lines)
      : await parsePartyRunLog(lines, data, { clipToWindow: data.clipToWindow })
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The log could not be read.' })
  }
}
