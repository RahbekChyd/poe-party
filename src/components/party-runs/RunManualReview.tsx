import { useEffect, useRef } from 'react'
import type { PartyRunManualReview } from '../../lib/party-run-log'
import './run-import.css'

export function RunManualReview({ busy, saveError, onSave }: {
  busy: boolean
  saveError?: string
  onSave: (summary: PartyRunManualReview) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  return (
    <form className="run-import__manual" onSubmit={(event) => {
      event.preventDefault()
      if (busy) return
      const inputs = new FormData(event.currentTarget)
      onSave({
        version: 1,
        source: 'manual',
        reported_map_count: Number(inputs.get('maps')),
        reported_minutes: Number(inputs.get('minutes')),
      })
    }}>
      <div className="run-import__manual-head">
        <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold">Manual recap</h3>
        <p className="mt-1 text-sm text-default-600">Enter the party’s totals for this timed run.</p>
        {saveError && <p role="alert" className="mt-2 text-sm text-danger">{saveError}</p>}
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
      <button type="submit" className="run-import__manual-save button button--primary min-h-11" disabled={busy}>
        {busy ? 'Saving…' : 'Save manual recap'}
      </button>
    </form>
  )
}
