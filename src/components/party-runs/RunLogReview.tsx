import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import {
  forgetLogFile,
  getRememberedLogFile,
  selectRememberedLogFile,
  supportsRememberedLogFile,
} from '../../lib/party-run-log-file'
import type { PartyRunLogResult, PartyRunLogWindow } from '../../lib/party-run-log'
import type { PartyRunReview, PartyRunSession } from './usePartyRuns'

type Props = {
  ownerId: string
  busy: boolean
  onSave: (summary: PartyRunReview, window?: PartyRunLogWindow) => void
} & (
  | { mode: 'import'; run?: never }
  | { mode: 'timed' | 'contribution'; run: Pick<PartyRunSession, 'started_at' | 'finished_at'> }
)

const runDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const runTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

function DetectedRunWindow({ window }: { window: PartyRunLogWindow }) {
  const start = new Date(window.started_at)
  const finish = new Date(window.finished_at)
  const endFormat = start.toDateString() === finish.toDateString() ? runTime : runDateTime
  return (
    <div className="text-sm text-default-600 tabular-nums" role="group" aria-label="Detected run window">
      <time dateTime={window.started_at}>{runDateTime.format(start)}</time>
      {' to '}
      <time dateTime={window.finished_at}>{endFormat.format(finish)}</time>
    </div>
  )
}

export function RunLogReview({ mode, run, ownerId, busy, onSave }: Props) {
  const [result, setResult] = useState<PartyRunLogResult>()
  const [error, setError] = useState('')
  const [parsing, setParsing] = useState(false)
  const [openingFile, setOpeningFile] = useState(false)
  const [manual, setManual] = useState(false)
  const [rememberedFile, setRememberedFile] = useState<Awaited<ReturnType<typeof getRememberedLogFile>>>()
  const worker = useRef<Worker | null>(null)
  const fileScope = useRef<symbol>(undefined)
  const fileControlsDisabled = busy || parsing || openingFile

  useEffect(() => {
    const scope = Symbol()
    fileScope.current = scope
    if (supportsRememberedLogFile) {
      void getRememberedLogFile(ownerId).then((handle) => {
        if (fileScope.current === scope) setRememberedFile(handle)
      }).catch(() => undefined)
    }
    return () => {
      fileScope.current = undefined
      worker.current?.terminate()
      worker.current = null
    }
  }, [ownerId])

  function parse(file: File) {
    worker.current?.terminate()
    worker.current = null
    setResult(undefined)
    setError('')
    setManual(false)
    if (mode !== 'import' && !run.finished_at) {
      setError('Finish this run before selecting a log.')
      return
    }
    let parser: Worker
    try {
      parser = new Worker(new URL('../../lib/party-run-log.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setError('The log could not be read. Try selecting it again.')
      return
    }
    setParsing(true)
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
    parser.postMessage(mode === 'import' ? { file } : {
      file,
      started_at: run.started_at,
      finished_at: run.finished_at,
      ...(mode === 'contribution' ? { clipToWindow: true } : {}),
    })
  }

  async function remember() {
    const scope = fileScope.current
    setOpeningFile(true)
    try {
      const selected = await selectRememberedLogFile(ownerId)
      if (!selected || fileScope.current !== scope) return
      setRememberedFile(selected.handle)
      parse(selected.file)
    } catch (reason) {
      if (fileScope.current === scope && !(reason instanceof DOMException && reason.name === 'AbortError')) {
        setError('The browser could not remember this file. Select it using the file picker.')
      }
    } finally {
      if (fileScope.current === scope) setOpeningFile(false)
    }
  }

  async function readRememberedFile() {
    if (!rememberedFile) return
    const scope = fileScope.current
    setOpeningFile(true)
    try {
      if (await rememberedFile.queryPermission({ mode: 'read' }) !== 'granted' &&
        await rememberedFile.requestPermission({ mode: 'read' }) !== 'granted') {
        if (fileScope.current === scope) setError('File access was declined. Select Client.txt using the file picker.')
        return
      }
      const file = await rememberedFile.getFile()
      if (fileScope.current === scope) parse(file)
    } catch {
      if (fileScope.current === scope) setError('The remembered file is unavailable. Select Client.txt using the file picker.')
    } finally {
      if (fileScope.current === scope) setOpeningFile(false)
    }
  }

  return (
    <div className="min-w-0 space-y-3">
      <p className="max-w-prose text-sm text-default-600">
        {mode === 'import'
          ? 'Choose your log after mapping to review the maps and timestamps from your latest run.'
          : mode === 'contribution'
            ? 'Choose your own log to compare your map visits during this run.'
            : 'Choose the recorder’s log after leaving the last map.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`button ${result ? 'button--secondary' : 'button--primary'} relative min-h-11 cursor-pointer gap-2 has-disabled:cursor-default has-disabled:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary`}>
          <FileUp size={16} aria-hidden="true" />
          Select Client.txt
          <input
            type="file"
            className="sr-only"
            accept=".txt,text/plain"
            disabled={fileControlsDisabled}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) parse(file)
            }}
          />
        </label>
        {supportsRememberedLogFile && !rememberedFile && (
          <button type="button" className="button button--ghost min-h-11" disabled={fileControlsDisabled}
            onClick={() => void remember()}>Remember this file</button>
        )}
        {rememberedFile && (
          <>
            <button type="button" className="button button--secondary min-h-11" disabled={fileControlsDisabled}
              onClick={() => void readRememberedFile()}>Use remembered file</button>
            <button type="button" className="button button--ghost min-h-11" disabled={fileControlsDisabled}
              onClick={() => {
                void forgetLogFile(ownerId).then(() => setRememberedFile(undefined))
                  .catch(() => setError('The remembered file could not be cleared.'))
              }}>Forget file</button>
          </>
        )}
        {mode === 'timed' && (
          <button type="button" className="button button--ghost min-h-11" disabled={fileControlsDisabled}
            aria-expanded={manual} onClick={() => setManual(!manual)}>
            {manual ? 'Hide manual recap' : 'Enter a manual recap'}
          </button>
        )}
      </div>
      {parsing && <p role="status" className="text-sm">Reading maps from your log…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {result && !manual && (
        <div className="space-y-3 border-t border-divider pt-4">
          <p role="status" className="text-sm font-medium">Review detected maps</p>
          {mode === 'import' && result.window && <DetectedRunWindow window={result.window} />}
          <RunRecap summary={result.review} />
          {result.skippedVisits > 0 && (
            <p className="text-sm text-default-600">
              Skipped {result.skippedVisits} {result.skippedVisits === 1 ? 'visit' : 'visits'} with incomplete or ambiguous data.
            </p>
          )}
          {result.review.maps.length === 0 ? (
            <p className="text-sm text-default-600">
              No complete map visits were detected. {mode === 'timed' ? 'Check the file or enter a manual recap.' : 'Check the file and try again.'}
            </p>
          ) : (
            <button type="button" className="button button--primary" disabled={fileControlsDisabled}
              onClick={() => onSave(result.review, result.window)}>
              {mode === 'contribution' ? 'Add log to recap' : 'Save run recap'}
            </button>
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
      <p className="text-sm text-default-600">Your file stays on this device. Saving shares the map summary with your workspace.</p>
      <details className="text-sm text-default-600">
        <summary className="w-fit cursor-pointer text-brand-readable">Find Client.txt</summary>
        <p className="mt-2 max-w-prose leading-6">
          Open <code>logs/Client.txt</code> in the Path of Exile installation folder on the computer you played on.
          In Steam, open Manage → Browse local files. Use the English game client with area messages enabled.
        </p>
      </details>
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
