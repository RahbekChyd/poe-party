import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@heroui/react/button'
import { Link } from '@tanstack/react-router'
import { Check, LockKeyhole, Plus } from 'lucide-react'
import type { PoeGame } from '../../lib/poe-game'
import { FinderListingForm } from './FinderListingForm'
import { FinderDiscordPost } from './FinderDiscordPost'
import { ShareListingButton, finderLinkClass, finderPanelClass } from './FinderShared'
import { finderRoutes } from './finderNavigation'
import { usePartyFinderAction, type FinderApplication, type FinderGroup } from './usePartyFinder'

const expiryFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function FinderOrganizer({ game, group, inWorkspace, startEditing = false }: {
  game: PoeGame
  group: FinderGroup
  inWorkspace: boolean
  startEditing?: boolean
}) {
  const { listing, listing_open: live } = group
  const action = usePartyFinderAction()
  const [editing, setEditing] = useState(startEditing)
  const [closing, setClosing] = useState(false)
  const [outcome, setOutcome] = useState('')
  const editor = useRef<HTMLDivElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const manage = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (editing) editor.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus()
  }, [editing])
  useLayoutEffect(() => {
    if (outcome) status.current?.focus()
  }, [outcome])
  useLayoutEffect(() => {
    if (closing) confirm.current?.focus()
  }, [closing])

  function startEdit() {
    action.reset()
    setOutcome('')
    setEditing(true)
  }

  return (
    <article className={`${finderPanelClass} space-y-4`} aria-label={`Recruitment for ${group.name}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold wrap-anywhere">{group.name}</h3>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-default-600 wrap-anywhere">
            {group.is_private && <LockKeyhole size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
            <span className="min-w-0">{group.league} · {group.is_private ? 'Verified league members' : 'Public listing'}</span>
          </p>
        </div>
        <Button ref={manage} className="min-h-11" variant={live ? 'secondary' : 'primary'} isDisabled={editing || action.isPending} onPress={startEdit}>
          {!live && <Plus size={16} aria-hidden="true" />}
          {live ? 'Manage listing' : 'Post a listing'}
        </Button>
      </div>
      {outcome && <p ref={status} role="status" tabIndex={-1} className="flex items-center gap-2 text-sm text-success outline-none">
        <Check size={16} aria-hidden="true" />{outcome}
      </p>}
      {live && listing && !editing && (
        <div className="space-y-3 border-t border-divider pt-4">
          <p className="font-medium wrap-anywhere">{listing.title}</p>
          <p className="text-sm text-default-600">Live · Expires <time dateTime={listing.expires_at}>{expiryFormat.format(new Date(listing.expires_at))}</time></p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <ShareListingButton listing={listing} />
            <Link to={finderRoutes(inWorkspace).detail} params={{ listingId: listing.id }} className={`inline-flex min-h-11 items-center text-sm font-medium ${finderLinkClass}`}>
              {inWorkspace || listing.is_private ? 'View listing' : 'View public listing'}
            </Link>
            {!closing && (
              <Button ref={close} className="min-h-11" variant="tertiary" onPress={() => {
                action.reset()
                setClosing(true)
              }}>Close listing</Button>
            )}
          </div>
          {game === 'poe1' && !listing.is_private && <FinderDiscordPost key={listing.id} listingId={listing.id} />}
          {closing && (
            <div className="space-y-2 border-t border-divider pt-3">
              <p className="text-sm">Close recruitment for this listing?</p>
              <div className="flex flex-wrap gap-2">
                <Button ref={confirm} variant="danger-soft" className="min-h-11" isDisabled={action.isPending}
                  onPress={() => action.mutate({ type: 'close', listingId: listing.id }, { onSuccess: () => {
                    setClosing(false)
                    setOutcome('Listing closed.')
                  } })}>{action.isPending ? 'Closing listing…' : 'Confirm close'}</Button>
                <Button variant="tertiary" className="min-h-11" isDisabled={action.isPending} onPress={() => {
                  setClosing(false)
                  action.reset()
                  requestAnimationFrame(() => close.current?.focus())
                }}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {!live && !editing && <p className="text-sm text-default-600">No live listing.</p>}
      {editing && (
        <div ref={editor} className="border-t border-divider pt-4">
          <p className="text-sm leading-6 text-default-600">
            Listings stay live for seven days. Keep contact details and workspace invites out of the listing.
          </p>
          <FinderListingForm
            game={game}
            listing={listing}
            isPrivate={group.is_private}
            isPending={action.isPending}
            submitLabel={live ? 'Save and renew' : 'Publish for seven days'}
            onSubmit={(title, details) => action.mutate({ type: 'publish', groupId: group.id, title, details }, {
              onSuccess: () => {
                setOutcome(live ? 'Listing renewed.' : 'Listing published.')
                setEditing(false)
              },
            })}
          >
            <Button className="min-h-11" variant="tertiary" isDisabled={action.isPending} onPress={() => {
              setEditing(false)
              action.reset()
              requestAnimationFrame(() => manage.current?.focus())
            }}>Cancel</Button>
          </FinderListingForm>
        </div>
      )}
      {action.error && <p role="alert" className="text-sm text-danger">{action.error.message}</p>}
    </article>
  )
}

type Decision = 'accepted' | 'declined' | 'withdraw' | 'trial_played' | 'played_again'
const applicationStatus: Record<FinderApplication['status'], string> = {
  pending: 'Awaiting response',
  accepted: 'Accepted for a trial',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  closed: 'Listing closed',
}
const decisionStatus: Record<Decision, string> = {
  accepted: 'Application accepted for trial.',
  declined: 'Application declined.',
  withdraw: 'Application withdrawn.',
  trial_played: 'Trial marked as played.',
  played_again: 'Second run marked as played.',
}

export function ApplicationRow({ application, targeted }: { application: FinderApplication; targeted: boolean }) {
  const action = usePartyFinderAction()
  const [confirmation, setConfirmation] = useState<'declined' | 'withdraw'>()
  const [outcome, setOutcome] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  const status = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    if (targeted) heading.current?.focus()
  }, [targeted])
  useLayoutEffect(() => {
    if (confirmation) confirm.current?.focus()
  }, [confirmation])
  useLayoutEffect(() => {
    if (outcome) status.current?.focus()
  }, [outcome])

  function decide(decision: Decision) {
    setOutcome('')
    action.mutate({ type: 'decide', applicationId: application.id, action: decision }, { onSuccess: () => {
      setConfirmation(undefined)
      setOutcome(decisionStatus[decision])
    } })
  }

  return (
    <article className="min-w-0 space-y-3 border-b border-divider py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 ref={heading} tabIndex={-1} className="font-semibold wrap-anywhere">{application.title}</h3>
          <p className="mt-1 text-sm text-default-600 wrap-anywhere">{application.league}</p>
        </div>
        <span className="rounded-md bg-content1 px-2.5 py-1 text-sm text-default-700">{applicationStatus[application.status]}</span>
      </div>
      <p className="max-w-prose whitespace-pre-wrap text-sm wrap-anywhere">{application.note}</p>
      {application.contact_name && (
        <p className="text-sm wrap-anywhere">{application.is_applicant ? 'Organizer' : 'Applicant'} PoE account <strong>{application.contact_name}</strong></p>
      )}
      {application.status === 'accepted' && (
        <p className="text-sm text-default-600">
          {application.played_again
            ? 'Played together again.'
            : application.trial_played
              ? 'Trial played.'
              : 'Arrange your trial in-game. An organizer can share a workspace invite after you play.'}
        </p>
      )}
      {confirmation ? (
        <div className="space-y-2">
          <p className="text-sm">{confirmation === 'withdraw' ? 'Withdraw your application?' : 'Decline this application?'}</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={confirm} variant="danger-soft" className="min-h-11" isDisabled={action.isPending}
              onPress={() => decide(confirmation)}>{action.isPending ? 'Updating…' : confirmation === 'withdraw' ? 'Confirm withdrawal' : 'Confirm decline'}</Button>
            <Button variant="tertiary" className="min-h-11" isDisabled={action.isPending} onPress={() => {
              setConfirmation(undefined)
              action.reset()
              requestAnimationFrame(() => opener.current?.focus())
            }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {application.is_applicant && ['pending', 'accepted'].includes(application.status) && (
            <Button ref={opener} className="min-h-11" variant="secondary" onPress={() => setConfirmation('withdraw')}>Withdraw</Button>
          )}
          {!application.is_applicant && application.status === 'pending' && (
            <>
              <p className="w-full text-sm text-default-600">Accepting shares your PoE account name with the applicant.</p>
              <Button className="min-h-11" isDisabled={action.isPending} onPress={() => decide('accepted')}>
                {action.isPending ? 'Accepting…' : 'Accept for trial'}
              </Button>
              <Button ref={opener} className="min-h-11" variant="secondary" isDisabled={action.isPending}
                onPress={() => setConfirmation('declined')}>Decline</Button>
            </>
          )}
          {!application.is_applicant && application.status === 'accepted' && !application.played_again && (
            <Button className="min-h-11" variant="secondary" isDisabled={action.isPending}
              onPress={() => decide(application.trial_played ? 'played_again' : 'trial_played')}>
              {action.isPending ? 'Updating…' : application.trial_played ? 'Mark second run played' : 'Mark trial played'}
            </Button>
          )}
        </div>
      )}
      {outcome && <p ref={status} role="status" tabIndex={-1} className="text-sm text-success outline-none">{outcome}</p>}
      {action.error && <p role="alert" className="text-sm text-danger">{action.error.message}</p>}
    </article>
  )
}
