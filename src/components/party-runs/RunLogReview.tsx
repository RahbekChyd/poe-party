import { useEffect, useRef, useState } from 'react'
import {
  forgetLogFile,
  getRememberedLogFile,
  selectRememberedLogFile,
  supportsRememberedLogFile,
} from '../../lib/party-run-log-file'
import type { PartyRunLogResult } from '../../lib/party-run-log'
import type { PartyRunReview, PartyRunSession } from './usePartyRuns'

interface Props {
  run: PartyRunSession
  busy: boolean
  onSave: (summary: PartyRunReview) => void
}

export function RunLogReview({ run, busy, onSave }: Props) {
  const [result, setResult] = useState<PartyRunLogResult>()
  const [error, setError] = useState('')
  const [parsing, setParsing] = useState(false)
  const [manual, setManual] = useState(false)
  const [rememberedFile, setRememberedFile] = useState<Awaited<ReturnType<typeof getRememberedLogFile>>>()
  const worker = useRef<Worker | null>(null)

  useEffect(() => {
    let active = true
    if (supportsRememberedLogFile) {
      void getRememberedLogFile(run.recorder_id).then((handle) => {
        if (active) setRememberedFile(handle)
      }).catch(() => undefined)
    }
    return () => {
      active = false
      worker.current?.terminate()
      worker.current = null
    }
  }, [run.recorder_id])

  function parse(file: File) {
    worker.current?.terminate()
    setResult(undefined)
    setError('')
    setManual(false)
    setParsing(true)
    const parser = new Worker(new URL('../../lib/party-run-log.worker.ts', import.meta.url), { type: 'module' })
    worker.current = parser
    const complete = () => {
      parser.terminate()
      if (worker.current !== parser) return false
      worker.current = null
      setParsing(false)
      return true
    }
    parser.onmessage = ({ data }: MessageEvent<{ result?: PartyRunLogResult; error?: string }>) => {
      if (!complete()) return
      setResult(data.result)
      setError(data.error ?? '')
    }
    parser.onerror = () => {
      if (complete()) setError('The log could not be read. Try selecting it again.')
    }
    parser.postMessage({ file, started_at: run.started_at, finished_at: run.finished_at })
  }

  async function remember() {
    try {
      const selected = await selectRememberedLogFile(run.recorder_id)
      if (!selected) return
      setRememberedFile(selected.handle)
      parse(selected.file)
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError('The browser could not remember this file. Select it using the file picker.')
      }
    }
  }

  async function importLatest() {
    if (!rememberedFile) return
    try {
      if (await rememberedFile.queryPermission({ mode: 'read' }) !== 'granted' &&
        await rememberedFile.requestPermission({ mode: 'read' }) !== 'granted') {
        setError('File access was declined. Select Client.txt using the file picker.')
        return
      }
      parse(await rememberedFile.getFile())
    } catch {
      setError('The remembered file is unavailable. Select Client.txt using the file picker.')
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-default-600">
        On the computer you played on, open the Path of Exile installation folder and select
        <code> logs/Client.txt</code>. For Steam, use Manage → Browse local files. Keep area messages
        enabled while playing so the log records area transitions. The browser reads only the
        selected file and sends the reviewed map summary when you save.
      </p>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Select Client.txt
        <input
          type="file"
          accept=".txt,text/plain"
          disabled={busy || parsing}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) parse(file)
          }}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {supportsRememberedLogFile && !rememberedFile && (
          <button type="button" className="button button--secondary" disabled={busy || parsing}
            onClick={() => void remember()}>Remember this file</button>
        )}
        {rememberedFile && (
          <>
            <button type="button" className="button button--secondary" disabled={busy || parsing}
              onClick={() => void importLatest()}>Import latest</button>
            <button type="button" className="button button--ghost" disabled={busy || parsing}
              onClick={() => {
                void forgetLogFile(run.recorder_id).then(() => setRememberedFile(undefined))
                  .catch(() => setError('The remembered file could not be cleared.'))
              }}>Forget file</button>
          </>
        )}
        <button type="button" className="button button--ghost" disabled={busy || parsing}
          onClick={() => setManual(!manual)}>
          {manual ? 'Hide manual recap' : 'Enter a manual recap'}
        </button>
      </div>
      {parsing && <p role="status">Reading maps from your log…</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {result && !manual && (
        <div className="space-y-3">
          <p role="status" className="text-sm text-default-600">Log read. Review the detected maps below.</p>
          <RunRecap summary={result.review} />
          {result.skippedVisits > 0 && (
            <p className="text-sm text-default-600">
              {result.skippedVisits} incomplete or ambiguous visits were skipped. Check the detected maps before saving.
            </p>
          )}
          {result.review.maps.length === 0 ? (
            <p className="text-sm text-default-600">
              No complete map visits were detected. Check the file or enter a manual recap.
            </p>
          ) : (
            <button type="button" className="button button--primary" disabled={busy}
              onClick={() => onSave(result.review)}>Save run recap</button>
          )}
        </div>
      )}
      {manual && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
          event.preventDefault()
          const inputs = new FormData(event.currentTarget)
          onSave({
            version: 1,
            source: 'manual',
            reported_map_count: Number(inputs.get('maps')),
            reported_minutes: Number(inputs.get('minutes')),
          })
        }}>
          <label className="flex flex-col gap-1 text-sm">
            Maps played
            <input name="maps" type="number" min="0" max="1000" required
              className="w-28 rounded-lg border border-control bg-content1 p-2" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Minutes in maps
            <input name="minutes" type="number" min="1" max="1440" required
              className="w-28 rounded-lg border border-control bg-content1 p-2" />
          </label>
          <button type="submit" className="button button--primary" disabled={busy}>Save manual recap</button>
        </form>
      )}
    </div>
  )
}

export function RunRecap({ summary }: { summary: PartyRunReview }) {
  if (summary.source === 'manual') {
    return <p>{summary.reported_map_count} maps · {summary.reported_minutes} minutes in maps · Manual recap</p>
  }
  const durations = summary.maps.map((map) => map.visits.reduce(
    (total, visit) => total + Date.parse(visit.ended_at) - Date.parse(visit.started_at), 0,
  ))
  const ordered = [...durations].sort((a, b) => a - b)
  const middle = Math.floor(ordered.length / 2)
  const median = ordered.length % 2 ? ordered[middle] : ((ordered[middle - 1] ?? 0) + (ordered[middle] ?? 0)) / 2
  const minutes = (milliseconds: number) => (milliseconds / 60_000).toLocaleString(undefined, { maximumFractionDigits: 1 })
  const count = summary.maps.length

  return (
    <div className="space-y-1">
      <p>{count} {count === 1 ? 'map' : 'maps'} · {minutes(durations.reduce((sum, duration) => sum + duration, 0))} min in maps</p>
      {summary.maps.length > 0 && (
        <details className="text-sm text-default-600">
          <summary className="cursor-pointer">Map details · {minutes(median)} min median</summary>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {summary.maps.map((map, index) => (
              <li key={map.visits[0].started_at}>
                {map.area.replace(/^MapWorlds/, '').replace(/([a-z])([A-Z])/g, '$1 $2')} · {minutes(durations[index])} min
                {map.visits.length > 1 ? ` · ${map.visits.length} visits` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
