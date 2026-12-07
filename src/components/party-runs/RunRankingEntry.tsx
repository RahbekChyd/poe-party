import { useId, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { usePartyRunRankingPublication, type PartyRunRankingEntry } from './usePartyRunRankings'

export function RunRankingEntry({ groupId, weekStart, entry }: {
  groupId: string
  weekStart: string
  entry: PartyRunRankingEntry
}) {
  const publication = usePartyRunRankingPublication(groupId, weekStart)
  const [editing, setEditing] = useState(false)
  const [alias, setAlias] = useState('')
  const title = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const publishedAlias = entry.public_alias

  if (!entry.can_publish && !publishedAlias) return null

  function close() {
    setEditing(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <section className="space-y-3 border-t border-divider pt-3" aria-labelledby={title}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 id={title} className="font-semibold">Public rankings</h3>
        <p className="mt-1 text-sm text-default-600 wrap-anywhere">
          {publishedAlias ? <>Public alias <strong className="text-foreground">{publishedAlias}</strong></>
            : 'Share your confirmed totals for approved boards in this week.'}
        </p>
      </div>
      {!editing && entry.can_publish && <button type="button" ref={trigger}
        className="button button--secondary min-h-11" onClick={() => {
          publication.reset()
          setAlias(publishedAlias ?? '')
          setEditing(true)
        }}>{publishedAlias ? 'Edit public alias' : 'Publish weekly totals'}</button>}
    </div>
    {editing && <form className="space-y-2" onSubmit={event => {
      event.preventDefault()
      if (alias.trim().length >= 2 && !publication.isPending) publication.mutate(alias.trim(), { onSuccess: close })
    }}>
      <p className="text-sm text-default-600">Visitors can see the alias and confirmed counts. Choose an alias your group agrees to share.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid w-full max-w-60 gap-1 text-sm font-medium">
          Public alias
          <input autoFocus className="min-h-11 rounded-lg border border-control bg-surface px-3" required
            minLength={2} maxLength={40} value={alias} disabled={publication.isPending} onChange={event => setAlias(event.target.value)} />
        </label>
        <button type="submit" className="button button--primary min-h-11"
          disabled={publication.isPending || alias.trim().length < 2}>{publication.isPending ? 'Saving…' : 'Publish alias and totals'}</button>
        <button type="button" className="button button--ghost min-h-11" disabled={publication.isPending} onClick={close}>Cancel</button>
      </div>
    </form>}
    {!editing && publishedAlias && <div className="flex flex-wrap items-center gap-3">
      <Link to="/party-rankings" className="inline-flex min-h-11 items-center text-sm text-brand-readable hover:underline">View rankings</Link>
      <button type="button" className="button button--ghost min-h-11" disabled={publication.isPending}
        onClick={() => publication.mutate(null)}>Withdraw public totals</button>
    </div>}
    {publication.isError && <p role="alert" className="text-sm text-danger">{publication.error.message || 'Public totals could not be updated.'}</p>}
    {publication.isSuccess && <p role="status" className="text-sm text-success">
      {publication.variables ? 'Public totals updated.' : 'Public totals withdrawn.'}
    </p>}
  </section>
}
