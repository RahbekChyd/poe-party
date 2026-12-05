import { useEffect, useRef, useState, type DragEvent } from 'react'
import { FileUp, Loader2, LockKeyhole } from 'lucide-react'
import {
  forgetLogFile,
  getRememberedLogFile,
  selectRememberedLogFile,
  supportsRememberedLogFile,
} from '../../lib/party-run-log-file'
import type { PartyRunLogResult, PartyRunLogWindow } from '../../lib/party-run-log'
import { RunRecap } from './RunRecap'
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
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const [parsing, setParsing] = useState(false)
  const [openingFile, setOpeningFile] = useState(false)
  const [manual, setManual] = useState(false)
  const [rememberedFile, setRememberedFile] = useState<Awaited<ReturnType<typeof getRememberedLogFile>>>()
  const worker = useRef<Worker | null>(null)
  const fileScope = useRef<symbol>(undefined)
  const dragDepth = useRef(0)
  const fileControlsDisabled = busy || parsing || openingFile
  const previousRuns = result?.recentRuns ?? []
  const omittedNewerRuns = result?.omittedNewerRuns ?? 0
  const candidate = candidateIndex > 0 ? previousRuns[candidateIndex - 1] ?? result : result
  const previewWindow = candidate?.window ?? (run?.finished_at
    ? { started_at: run.started_at, finished_at: run.finished_at }
    : undefined)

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

  function rejectFileSelection(message: string) {
    setResult(undefined)
    setCandidateIndex(0)
    setError(message)
  }

  function parse(file: File) {
    if (!/\.txt$/i.test(file.name)) {
      rejectFileSelection('Choose a .txt file from the Path of Exile logs folder.')
      return
    }
    worker.current?.terminate()
    worker.current = null
    setResult(undefined)
    setCandidateIndex(0)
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

  function dragEnter(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current++
    if (!fileControlsDisabled) setDragging(true)
  }

  function dragLeave(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  function dropFile(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (fileControlsDisabled) return
    const files = event.dataTransfer.files
    if (files.length === 1) parse(files[0])
    else rejectFileSelection('Choose one client log at a time.')
  }

  return (
    <div className="min-w-0 space-y-4">
      <div
        className={`flex min-w-0 flex-col gap-4 rounded-lg border border-dashed px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${dragging ? 'border-primary bg-selected' : 'border-control bg-surface'}`}
        onDragEnter={dragEnter}
        onDragLeave={dragLeave}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = fileControlsDisabled ? 'none' : 'copy'
        }}
        onDrop={dropFile}
      >
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-divider bg-content1 text-brand-readable">
            {parsing ? <Loader2 className="motion-safe:animate-spin" size={18} aria-hidden="true" /> : <FileUp size={18} aria-hidden="true" />}
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold">
              {parsing ? 'Reading Client.txt…' : dragging ? 'Drop to read this log' : 'Drop Client.txt here'}
            </p>
            <p className="text-sm leading-5 text-default-600">
              {mode === 'import'
                ? 'Review the mapping sessions in your log.'
                : mode === 'contribution'
                  ? 'Compare your map visits during this run.'
                  : 'Read the recorder’s log after leaving the last map.'}
            </p>
          </div>
        </div>
        <label className={`button ${result ? 'button--secondary' : 'button--primary'} relative min-h-11 w-full cursor-pointer justify-center has-disabled:cursor-default has-disabled:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary sm:w-auto sm:shrink-0`}>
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
      </div>
      {(supportsRememberedLogFile || mode === 'timed') && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
      </div>}
      {parsing && <p role="status" className="sr-only">Reading maps from your log…</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
      {candidate && !manual && (
        <div className="space-y-4 border-t border-divider pt-5">
          {mode === 'import' && omittedNewerRuns > 0 && (
            <p className="text-sm text-warning">
              {omittedNewerRuns === 1 ? 'A newer session exceeded the import limit.' : `${omittedNewerRuns} newer sessions exceeded the import limit.`}
            </p>
          )}
          <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p role="status" className="text-lg font-semibold">Review detected maps</p>
              {mode === 'import' && candidate.window && <DetectedRunWindow window={candidate.window} />}
            </div>
            {candidate.review.maps.length > 0 && (
              <button type="button" className="button button--primary min-h-11" disabled={fileControlsDisabled}
                onClick={() => onSave(candidate.review, candidate.window)}>
                {mode === 'contribution' ? 'Add log to recap' : 'Save run recap'}
              </button>
            )}
          </div>
          {mode === 'import' && previousRuns.length > 0 && result && (
            <label className="flex max-w-md flex-col gap-1.5 text-sm font-medium">
              Detected session
              <select
                className="min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                value={candidateIndex}
                disabled={fileControlsDisabled}
                onChange={(event) => setCandidateIndex(Number(event.currentTarget.value))}
              >
                {[result, ...previousRuns].map(({ window, review }, index) => (
                  <option key={window?.started_at ?? 'latest'} value={index}>
                    {window && `${runDateTime.format(new Date(window.started_at))} · `}
                    {review.maps.length} {review.maps.length === 1 ? 'map' : 'maps'}
                    {index === 0 ? (omittedNewerRuns > 0 ? ' (latest available)' : ' (latest)') : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {candidate.review.maps.length === 0 ? (
            <p className="text-sm text-default-600">
              No complete map visits were detected. {mode === 'timed' ? 'Check the file or enter a manual recap.' : 'Check the file and try again.'}
            </p>
          ) : <RunRecap key={candidate.window?.started_at} summary={candidate.review} window={previewWindow} />}
          {candidate.skippedVisits > 0 && (
            <p className="text-sm text-default-600">
              Skipped {candidate.skippedVisits} {candidate.skippedVisits === 1 ? 'visit' : 'visits'} with incomplete or ambiguous data.
            </p>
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
      <div className="space-y-2">
        <p className="flex items-start gap-2 text-sm leading-5 text-default-600">
          <LockKeyhole size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          Your file stays on this device. Saving shares the map summary with your workspace.
        </p>
        <details className="text-sm text-default-600">
          <summary className="w-fit cursor-pointer text-brand-readable">Find Client.txt</summary>
          <p className="mt-2 max-w-prose leading-6">
            Open <code>logs/Client.txt</code> in the Path of Exile installation folder on the computer you played on.
            In Steam, open Manage → Browse local files. Use the English game client with area messages enabled.
          </p>
        </details>
      </div>
    </div>
  )
}
