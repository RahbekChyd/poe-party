import { useEffect, useRef, useState, type DragEvent } from 'react'
import { ArrowRight, Check, FileCheck2, FileText, FolderOpen, Loader2, LockKeyhole, PenLine } from 'lucide-react'
import {
  forgetLogFile,
  getRememberedLogFile,
  selectRememberedLogFile,
  supportsRememberedLogFile,
} from '../../lib/party-run-log-file'
import type { PartyRunLogResult, PartyRunLogWindow } from '../../lib/party-run-log'
import { RunRecap } from './RunRecap'
import type { PartyRunReview, PartyRunSession } from './usePartyRuns'
import './run-import.css'

type Props = {
  ownerId: string
  busy: boolean
  saveError?: string
  onSave: (summary: PartyRunReview, window?: PartyRunLogWindow) => void
} & (
  | { mode: 'import'; run?: never }
  | { mode: 'timed' | 'contribution'; run: Pick<PartyRunSession, 'started_at' | 'finished_at'> }
)

const runDateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const runTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const sessionOptionTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit',
})

function formatEndTime(start: Date, finish: Date) {
  return (start.toDateString() === finish.toDateString() ? runTime : runDateTime).format(finish)
}

function DetectedRunWindow({ window }: { window: PartyRunLogWindow }) {
  const start = new Date(window.started_at)
  const finish = new Date(window.finished_at)
  return (
    <div className="text-sm text-default-600 tabular-nums" role="group" aria-label="Detected run window">
      <time dateTime={window.started_at}>{runDateTime.format(start)}</time>
      {' to '}
      <time dateTime={window.finished_at}>{formatEndTime(start, finish)}</time>
    </div>
  )
}

export function RunLogReview({ mode, run, ownerId, busy, saveError, onSave }: Props) {
  const [result, setResult] = useState<PartyRunLogResult>()
  const [fileName, setFileName] = useState('')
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
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const manualHeading = useRef<HTMLHeadingElement>(null)
  const fileControlsDisabled = busy || parsing || openingFile
  const previousRuns = result?.recentRuns ?? []
  const omittedNewerRuns = result?.omittedNewerRuns ?? 0
  const candidate = candidateIndex > 0 ? previousRuns[candidateIndex - 1] ?? result : result
  const reviewing = !!result && !manual
  const ReviewHeading = mode === 'contribution' ? 'h5' : 'h3'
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

  useEffect(() => {
    if (manual) manualHeading.current?.focus()
    else if (result) reviewHeading.current?.focus()
  }, [manual, result])

  function rejectFileSelection(message: string) {
    setResult(undefined)
    setFileName('')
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
    setFileName(file.name)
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

  function chooseMethod(manualEntry: boolean) {
    if (manual === manualEntry) return
    setError('')
    setManual(manualEntry)
  }

  return (
    <div className="run-import min-w-0">
      {mode === 'import' && (
        <ol aria-label="Import progress" className="run-import__steps">
          <li aria-current={reviewing ? undefined : 'step'}>
            {reviewing && <Check size={15} aria-hidden="true" />} Choose log
          </li>
          <li aria-hidden="true"><ArrowRight size={14} /></li>
          <li aria-current={reviewing ? 'step' : undefined}>Review session</li>
        </ol>
      )}
      {mode === 'timed' && (
        <div className="run-import__methods" role="group" aria-label="Recap method">
          <button type="button" className="run-import__method" aria-pressed={!manual} disabled={fileControlsDisabled}
            onClick={() => chooseMethod(false)}>
            <FileText size={16} aria-hidden="true" /> Client log
          </button>
          <button type="button" className="run-import__method" aria-pressed={manual} disabled={fileControlsDisabled}
            onClick={() => chooseMethod(true)}>
            <PenLine size={16} aria-hidden="true" /> Enter a manual recap
          </button>
        </div>
      )}
      {!manual && (
        <div
          className={reviewing ? 'run-import__receipt' : 'run-import__drop'}
          data-dragging={dragging || undefined}
          data-reading={parsing || undefined}
          onDragEnter={dragEnter}
          onDragLeave={dragLeave}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            event.dataTransfer.dropEffect = fileControlsDisabled ? 'none' : 'copy'
          }}
          onDrop={dropFile}
        >
          {reviewing ? (
            <div className="flex min-w-0 items-center gap-2.5 text-sm">
              <FileCheck2 size={19} className="shrink-0 text-brand-readable" aria-hidden="true" />
              <span className="wrap-anywhere font-medium">{fileName}</span>
            </div>
          ) : (
            <>
              <div className="run-import__art" aria-hidden="true">
                <div className="run-import__sheet">
                  <span /><span /><span /><span />
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-base font-semibold">
                  {parsing ? 'Reading Client.txt…' : dragging ? 'Drop to read this log' : 'Drop Client.txt here'}
                </p>
                <p className="mt-1 text-sm leading-5 text-default-600">
                  {mode === 'import'
                    ? 'Choose the mapping session you want to review.'
                    : mode === 'contribution'
                      ? 'Find your map visits from this run.'
                      : 'Use the recorder’s log after leaving the last map.'}
                </p>
              </div>
            </>
          )}
          <div className="run-import__picker">
            {!reviewing && rememberedFile && (
              <button type="button" className="button button--primary min-h-11" disabled={fileControlsDisabled}
                onClick={() => void readRememberedFile()}>Use remembered file</button>
            )}
            <label className={`button ${reviewing || rememberedFile ? 'button--ghost' : 'button--primary'} relative min-h-11 cursor-pointer justify-center has-disabled:cursor-default has-disabled:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary`}>
              {parsing ? <Loader2 className="motion-safe:animate-spin" size={16} aria-hidden="true" /> : <FolderOpen size={16} aria-hidden="true" />}
              {reviewing ? 'Change file' : 'Select Client.txt'}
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
        </div>
      )}
      {parsing && <p role="status" className="sr-only">Reading maps from your log…</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p>}
      {candidate && !manual && (
        <div className="run-import__review">
          <div className="run-import__review-heading">
            <ReviewHeading ref={reviewHeading} tabIndex={-1} className="text-lg font-semibold">Review detected maps</ReviewHeading>
            {previewWindow && <DetectedRunWindow window={previewWindow} />}
          </div>
          {mode === 'import' && omittedNewerRuns > 0 && (
            <p className="text-sm text-warning">
              {omittedNewerRuns === 1 ? 'A newer session exceeded the import limit.' : `${omittedNewerRuns} newer sessions exceeded the import limit.`}
            </p>
          )}
          {mode === 'import' && previousRuns.length > 0 && result && (
            <label className="run-import__session flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              Detected session
              <select
                className="min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                value={candidateIndex}
                disabled={fileControlsDisabled}
                onChange={(event) => setCandidateIndex(Number(event.currentTarget.value))}
              >
                {[result, ...previousRuns].map(({ window, review }, index) => (
                  <option key={window?.started_at ?? 'latest'} value={index}>
                    {review.maps.length} {review.maps.length === 1 ? 'map' : 'maps'}
                    {window && ` · ${sessionOptionTime.format(new Date(window.started_at))}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {candidate.review.maps.length === 0 ? (
            <p className="text-sm text-default-600">
              No complete map visits were detected. {mode === 'timed' ? 'Check the file or enter a manual recap.' : 'Check the file and try again.'}
            </p>
          ) : <RunRecap key={candidate.window?.started_at} summary={candidate.review} window={previewWindow} preview />}
          {candidate.skippedVisits > 0 && (
            <p className="text-sm text-default-600">
              Skipped {candidate.skippedVisits} {candidate.skippedVisits === 1 ? 'visit' : 'visits'} with incomplete or ambiguous data.
            </p>
          )}
          {candidate.review.maps.length > 0 && (
            <div className="run-import__save">
              <p className="flex items-start gap-2 text-sm text-default-600">
                <LockKeyhole size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                Your log stays on this device. Your party can see the summary.
              </p>
              <button type="button" className="button button--primary min-h-11" disabled={fileControlsDisabled}
                onClick={() => onSave(candidate.review, candidate.window)}>
                {busy ? 'Saving…' : mode === 'contribution' ? 'Add log to recap' : 'Save run recap'}
              </button>
            </div>
          )}
        </div>
      )}
      {manual && (
        <form className="run-import__manual" onSubmit={(event) => {
          event.preventDefault()
          const inputs = new FormData(event.currentTarget)
          onSave({
            version: 1,
            source: 'manual',
            reported_map_count: Number(inputs.get('maps')),
            reported_minutes: Number(inputs.get('minutes')),
          })
        }}>
          <div className="run-import__manual-head">
            <h3 ref={manualHeading} tabIndex={-1} className="text-lg font-semibold">Manual recap</h3>
            <p className="mt-1 text-sm text-default-600">Enter the party’s totals for this timed run.</p>
          </div>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            Maps played
            <input name="maps" type="number" min="0" max="1000" required
              className="min-h-11 min-w-0 rounded-lg border border-control bg-content1 px-3" />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            Minutes in maps
            <input name="minutes" type="number" min="1" max="1440" required
              className="min-h-11 min-w-0 rounded-lg border border-control bg-content1 px-3" />
          </label>
          <button type="submit" className="run-import__manual-save button button--primary min-h-11" disabled={busy}>{busy ? 'Saving…' : 'Save manual recap'}</button>
        </form>
      )}
      {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
      {!reviewing && !manual && (
        <div className="run-import__help">
          <div>
            <p className="text-sm font-medium">Find Client.txt</p>
            <p className="mt-1 max-w-prose text-sm leading-5 text-default-600">
              On the device you played on, open <code>logs/Client.txt</code> in Path of Exile’s install folder.
              In Steam, choose Manage → Browse local files. Use the English client with area messages enabled.
            </p>
          </div>
          {supportsRememberedLogFile && (
            <button type="button" className="button button--ghost min-h-11" disabled={fileControlsDisabled}
              onClick={() => {
                if (!rememberedFile) {
                  void remember()
                  return
                }
                void forgetLogFile(ownerId).then(() => setRememberedFile(undefined))
                  .catch(() => setError('The remembered file could not be cleared.'))
              }}>{rememberedFile ? 'Forget file' : 'Remember this file'}</button>
          )}
          <p className="run-import__privacy text-sm text-default-600">
            <LockKeyhole size={15} aria-hidden="true" />
            Your log stays on this device.
          </p>
        </div>
      )}
    </div>
  )
}
