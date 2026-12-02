import { parsePartyRunLog, readLogLines } from './party-run-log'

interface ParseRequest {
  file: File
  started_at: string
  finished_at: string
}

self.onmessage = async ({ data }: MessageEvent<ParseRequest>) => {
  try {
    if (data.file.size > 256 * 1024 * 1024) {
      throw new Error('This log is larger than 256 MB. Try LatestClient.txt or enter a manual recap.')
    }
    const result = await parsePartyRunLog(readLogLines(data.file.stream()), data)
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The log could not be read.' })
  }
}
