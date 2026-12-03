import { useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { Button } from '@heroui/react/button'
import { ArrowLeft, Users } from 'lucide-react'
import { getLoginHref } from '../../lib/auth-redirect'
import { DISCORD_URL } from '../../lib/seo'
import { useGroupStore } from '../../store/group-store'
import { ListBox, SelectField } from '../ui/heroui-native'
import {
  usePartyFinderAction,
  usePartyFinderApplications,
  usePartyFinderGroups,
  usePartyFinderLeagueDirectory,
  usePartyFinderListing,
  usePartyFinderListings,
  usePartyFinderUser,
  usePartyFinderWorkspace,
  type FinderFields,
  type FinderListing,
} from './usePartyFinder'

const fieldClass = 'w-full rounded-lg border border-control bg-surface px-3 py-2 text-sm'
const panelClass = 'rounded-xl border border-divider bg-content1 p-4 sm:p-5'
const linkClass = 'text-brand-readable underline-offset-4 hover:underline'
const listingPath = (id: string) => `/party-finder/${id}`

const listingInputs = [
  { key: 'title', label: 'Public listing name', max: 70 },
  { key: 'roles', label: 'Open roles', max: 120, placeholder: 'Aurabot, carry, or flexible' },
  { key: 'activity', label: 'Farming activity and tier', max: 100 },
  { key: 'schedule', label: 'Usual play times and time zone', max: 140 },
  { key: 'gateway', label: 'Gateway', max: 40 },
  { key: 'language', label: 'Language', max: 40 },
  { key: 'loot_split', label: 'Loot split', max: 240 },
] as const

function FinderLayout({ children, detail = false }: { children: ReactNode; detail?: boolean }) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl space-y-6 p-4 sm:p-8">
      <a href={detail ? '/party-finder' : '/'} className={`inline-flex items-center gap-2 text-sm ${linkClass}`}>
        <ArrowLeft size={16} aria-hidden />
        {detail ? 'Find a party' : 'PoE Party'}
      </a>
      {children}
    </main>
  )
}

function ListingFacts({ listing }: { listing: FinderListing }) {
  return (
    <dl className="grid gap-3 break-words text-sm sm:grid-cols-2">
      {listingInputs.slice(1).map(({ key, label }) => (
        <div key={key} className="min-w-0">
          <dt className="text-default-500">{label}</dt>
          <dd>{listing[key]}</dd>
        </div>
      ))}
    </dl>
  )
}

function ShareListingButton({ listing }: { listing: FinderListing }) {
  const [message, setMessage] = useState('')

  async function copyPost() {
    const url = new URL(listingPath(listing.id), window.location.origin)
    const post = listing.is_private ? url.href : [
      `${listing.title} — PoE1 · ${listing.league}`,
      `Open roles: ${listing.roles}`,
      `Farming: ${listing.activity}`,
      `Usual play times: ${listing.schedule}`,
      url.href,
    ].join('\n')
    try {
      await navigator.clipboard.writeText(post)
      setMessage(listing.is_private ? 'Listing link copied.' : 'Discord post copied.')
    } catch {
      setMessage('Copy the listing URL from the address bar to share it.')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" onPress={() => void copyPost()}>
        {listing.is_private ? 'Copy listing link' : 'Copy Discord post'}
      </Button>
      <span role="status" className="text-sm text-default-500">{message}</span>
    </div>
  )
}

function FinderOrganizer({
  groupId, groupName, league, isPrivate, listing, listingOpen, panelRef,
}: {
  groupId: string
  groupName: string
  league: string
  isPrivate: boolean
  listing: FinderListing | null
  listingOpen: boolean
  panelRef?: Ref<HTMLDetailsElement>
}) {
  const action = usePartyFinderAction()

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fields = Object.fromEntries(
      listingInputs.map(({ key }) => [key, String(data.get(key) ?? '').trim()]),
    ) as unknown as FinderFields
    action.mutate({ type: 'publish', groupId, fields })
  }

  return (
    <details ref={panelRef} className={panelClass}>
      <summary className="cursor-pointer font-semibold wrap-anywhere">
        {groupName} · {listingOpen ? 'Manage listing' : 'Post a listing'}
      </summary>
      <form className="mt-4 space-y-4" onSubmit={publish}>
        <p className="text-sm text-default-500 wrap-anywhere">
          This listing is for <strong>{league}</strong> and expires after seven days.
          {' '}{isPrivate ? 'Only verified players in this league can see it.' : 'Anyone can see it.'}
          {' '}Keep contact details and workspace invites out of the listing.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {listingInputs.map(({ key, label, max, ...rest }) => (
            <label key={key} className="grid gap-1 text-sm font-medium">
              {key === 'title' && isPrivate ? 'Listing name' : label}
              <input
                className={fieldClass}
                name={key}
                required
                maxLength={max}
                defaultValue={listing?.[key] ?? ''}
                {...rest}
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isPending={action.isPending}>
            {listingOpen ? 'Save and renew' : 'Publish for seven days'}
          </Button>
          {listingOpen && listing && (
            <>
              <a className={linkClass} href={listingPath(listing.id)}>
                {isPrivate ? 'View listing' : 'View public listing'}
              </a>
              <Button variant="secondary" isDisabled={action.isPending}
                onPress={() => action.mutate({ type: 'close', listingId: listing.id })}
              >
                Close listing
              </Button>
            </>
          )}
        </div>
        {action.error && <p role="alert" className="text-sm text-danger">{action.error.message}</p>}
      </form>
    </details>
  )
}

function FinderApplications({
  applications,
}: {
  applications: NonNullable<ReturnType<typeof usePartyFinderApplications>['data']>
}) {
  const mutation = usePartyFinderAction()
  if (!applications.length) return null

  return (
    <section className="space-y-3" aria-labelledby="finder-applications">
      <h2 id="finder-applications" className="text-xl font-semibold">Applications</h2>
      {mutation.error && <p role="alert" className="text-sm text-danger">{mutation.error.message}</p>}
      {applications.map(application => (
        <article className={`${panelClass} space-y-3 break-words`} key={application.id}>
          <h3 className="font-semibold">{application.title}</h3>
          <p className="text-sm capitalize text-default-500">
            {application.is_applicant ? 'Sent' : 'Received'} · {application.status}
          </p>
          <p className="whitespace-pre-wrap text-sm">{application.note}</p>
          {!application.is_applicant && application.status === 'pending' && (
            <p className="text-sm text-default-500">
              Accepting shares your PoE account name with the applicant so you can arrange a trial.
            </p>
          )}
          {application.contact_name && (
            <p className="text-sm">
              {application.is_applicant ? 'Organizer' : 'Applicant'} PoE account <strong>{application.contact_name}</strong>
            </p>
          )}
          {application.status === 'accepted' && (
            <p className="text-sm text-default-500">
              {application.played_again
                ? 'Played together again.'
                : application.trial_played
                  ? 'Trial played.'
                  : 'Arrange your trial in-game. An organizer can share a workspace invite after you play.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {application.is_applicant && ['pending', 'accepted'].includes(application.status) && (
              <Button size="sm" variant="secondary" isDisabled={mutation.isPending}
                onPress={() => mutation.mutate({ type: 'decide', applicationId: application.id, action: 'withdraw' })}
              >
                Withdraw
              </Button>
            )}
            {!application.is_applicant && application.status === 'pending' && (
              <>
                <Button size="sm" isDisabled={mutation.isPending}
                  onPress={() => mutation.mutate({ type: 'decide', applicationId: application.id, action: 'accepted' })}
                >
                  Accept for trial
                </Button>
                <Button size="sm" variant="secondary" isDisabled={mutation.isPending}
                  onPress={() => mutation.mutate({ type: 'decide', applicationId: application.id, action: 'declined' })}
                >
                  Decline
                </Button>
              </>
            )}
            {!application.is_applicant && application.status === 'accepted' && !application.played_again && (
              <Button size="sm" variant="secondary" isDisabled={mutation.isPending}
                onPress={() => mutation.mutate({
                  type: 'decide', applicationId: application.id,
                  action: application.trial_played ? 'played_again' : 'trial_played',
                })}
              >
                {application.trial_played ? 'Mark second run played' : 'Mark trial played'}
              </Button>
            )}
          </div>
        </article>
      ))}
    </section>
  )
}

export function PartyFinderPage() {
  const userId = usePartyFinderUser()
  return <FinderBoard key={userId ?? 'guest'} userId={userId} />
}

function FinderBoard({ userId }: { userId: ReturnType<typeof usePartyFinderUser> }) {
  const [filter, setFilter] = useState('')
  const [selectedLeague, setSelectedLeague] = useState<string>()
  const filterInput = useRef<HTMLInputElement>(null)
  const postingPanel = useRef<HTMLDetailsElement>(null)
  const activeGroupId = useGroupStore((state) => state.activeGroupId)
  const workspace = usePartyFinderWorkspace(userId, activeGroupId)
  const workspaceReady = !userId || !activeGroupId || !workspace.isPending
  const activeLeague = workspace.data?.game === 'poe1' ? workspace.data.league : undefined
  const directory = usePartyFinderLeagueDirectory(userId, {
    enabled: workspaceReady,
    suggestCharacter: !!userId && !workspace.data,
  })
  const leagues = directory.isSuccess ? directory.data.leagues : []
  const board = leagues.find((league) => league.id === selectedLeague)
    ?? leagues.find((league) => league.id === activeLeague)
    ?? leagues.find((league) => league.id === directory.data?.suggested_league)
    ?? leagues.find((league) => !league.is_private)
    ?? leagues[0]
  const listings = usePartyFinderListings(board?.id, userId)
  const groups = usePartyFinderGroups(userId, board?.id)
  const applications = usePartyFinderApplications(userId, directory.isSuccess)
  const visibleApplications = applications.isSuccess ? applications.data.filter((application) =>
    !application.is_private || leagues.some((league) => league.id === application.league),
  ) : []
  const finderGroups = groups.isSuccess ? groups.data : []
  const postingGroup = finderGroups.find((group) => group.id === activeGroupId) ?? finderGroups[0]
  const boardListings = listings.isSuccess ? listings.data : []
  const term = filter.trim().toLowerCase()
  const visibleListings = boardListings.filter(listing =>
    [listing.title, listing.roles, listing.activity, listing.gateway, listing.language]
      .some(value => value.toLowerCase().includes(term)),
  )

  function openPostingForm() {
    const panel = postingPanel.current
    if (!panel) return
    panel.open = true
    panel.scrollIntoView({ block: 'start' })
    panel.querySelector<HTMLInputElement>('input[name="title"]')?.focus({ preventScroll: true })
  }

  return (
    <FinderLayout>
      <header className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="text-3xl font-semibold">Find a party</h1>
          <p className="text-default-500">Find a regular farming party and see which roles they need.</p>
          {userId && <a className={linkClass} href="/dashboard">Open workspace</a>}
        </div>
        {postingGroup && (
          <Button className="min-h-11 shrink-0" onPress={openPostingForm}>
            {postingGroup.listing_open ? 'Manage listing' : 'Post a listing'}
          </Button>
        )}
      </header>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          className="[&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
          label="League"
          placeholder="Choose a league"
          selectedKey={board?.id ?? null}
          isDisabled={!leagues.length}
          onSelectionChange={(key) => {
            if (typeof key === 'string') setSelectedLeague(key)
          }}
          popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
        >
          {leagues.map(({ id, is_private }) => (
            <ListBox.Item id={id} key={id} textValue={id}>
              <span className="wrap-anywhere">{id}{is_private ? ' · Private league' : ''}</span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </SelectField>
        <label className="grid gap-1 text-sm font-medium">
          Filter listings
          <input ref={filterInput} type="search" className={`${fieldClass} h-10`} value={filter}
            placeholder="Role, activity, gateway, or language"
            disabled={!boardListings.length}
            onChange={event => setFilter(event.target.value)}
          />
        </label>
      </div>
      {directory.data?.account_unavailable && directory.isSuccess && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-default-600">Couldn’t verify access to your private leagues.</p>
          <Button size="sm" variant="secondary" onPress={() => void directory.refetch()}>Check league access</Button>
        </div>
      )}
      {!selectedLeague && activeLeague && board && board.id !== activeLeague && (
        <p role="status" className="text-sm text-default-600">
          Recruitment is unavailable for your workspace’s league.
        </p>
      )}
      <section className="grid gap-4" aria-label="Recruiting parties">
        {(directory.isPending || (board && listings.isPending)) && (
          <p role="status">Loading recruiting parties…</p>
        )}
        {(directory.isError || listings.isError) && (
          <div className={`${panelClass} space-y-3`}>
            <p role="alert">{directory.isError ? 'Couldn’t load recruitment leagues.' : 'Couldn’t load recruitment listings.'}</p>
            <Button
              variant="secondary"
              onPress={() => void (directory.isError ? directory.refetch() : listings.refetch())}
            >
              Try again
            </Button>
          </div>
        )}
        {boardListings.length > 0 && !visibleListings.length && (
          <div className={`${panelClass} space-y-3`}>
            <p role="status">No listings match your search.</p>
            <Button variant="secondary" onPress={() => {
              setFilter('')
              filterInput.current?.focus()
            }}>Clear filters</Button>
          </div>
        )}
        {directory.isSuccess && !board && (
          <div className={panelClass}><p>Recruitment listings are unavailable for the moment.</p></div>
        )}
        {board && listings.isSuccess && !boardListings.length && (
          <div className={`${panelClass} space-y-3`}>
            <h2 className="text-lg font-semibold">No parties recruiting yet</h2>
            <p className="text-sm text-default-600 wrap-anywhere">
              PoE1 · {board.id}{board.is_private ? ' · Private league' : ''}
            </p>
            {!postingGroup && !board.is_private && (
              <a className={`inline-flex min-h-11 items-center ${linkClass}`} href={DISCORD_URL} target="_blank" rel="noreferrer">
                PoE Party Discord
              </a>
            )}
          </div>
        )}
        {visibleListings.map(listing => (
          <article className={`${panelClass} min-w-0 space-y-3`} key={listing.id}>
            <p className="text-sm text-default-500 wrap-anywhere">
              PoE1 · {listing.league}{listing.is_private ? ' · Private league' : ''}
            </p>
            <h2 className="break-words text-xl font-semibold">
              <a className={linkClass} href={listingPath(listing.id)}>{listing.title}</a>
            </h2>
            <ListingFacts listing={listing} />
          </article>
        ))}
      </section>
      {finderGroups.map(group => (
        <FinderOrganizer
          key={`${group.id}:${group.listing_id ?? ''}:${group.listing?.expires_at ?? ''}:${group.listing_open}`}
          groupId={group.id} groupName={group.name} league={group.league} isPrivate={group.is_private} listing={group.listing}
          listingOpen={group.listing_open}
          panelRef={group.id === postingGroup?.id ? postingPanel : undefined}
        />
      ))}
      {userId && (groups.isError || applications.isError) && (
        <p role="alert">Couldn’t load your Finder activity.</p>
      )}
      {userId && <FinderApplications applications={visibleApplications} />}
    </FinderLayout>
  )
}

export function PartyFinderListingPage({ listingId }: { listingId: string }) {
  const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(listingId)
  const userId = usePartyFinderUser()
  const directory = usePartyFinderLeagueDirectory(userId, { enabled: validId })
  const listingQuery = usePartyFinderListing(listingId, userId, validId && directory.isSuccess)
  const listingData = listingQuery.data
  const listing = listingQuery.isSuccess && directory.isSuccess && listingData &&
    (!listingData.is_private || directory.data.leagues.some((league) => league.id === listingData.league))
    ? listingData : null
  const applications = usePartyFinderApplications(userId, !!listing)
  const action = usePartyFinderAction()
  const report = usePartyFinderAction()
  const existingApplication = applications.data?.find(item => item.is_applicant && item.listing_id === listingId)

  async function retryListing() {
    const refreshedDirectory = await directory.refetch()
    if (refreshedDirectory.isSuccess && directory.isSuccess) await listingQuery.refetch()
  }

  return (
    <FinderLayout detail>
      {validId && (directory.isPending || (directory.isSuccess && listingQuery.isPending)) && (
        <p role="status">Loading listing…</p>
      )}
      {(directory.isError || listingQuery.isError || (!listing && directory.data?.account_unavailable)) && (
        <div className={`${panelClass} space-y-3`}>
          <p role="alert">
            {directory.data?.account_unavailable ? 'Couldn’t verify your league access.' : 'Couldn’t load this listing.'}
          </p>
          <Button variant="secondary" onPress={() => void retryListing()}>Try again</Button>
        </div>
      )}
      {(!validId || (directory.isSuccess && !directory.data.account_unavailable && listingQuery.isSuccess && !listing)) && (
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">This listing is no longer available.</h1>
          {validId && userId === null && (
            <p className="text-sm text-default-600">
              <a className={linkClass} href={getLoginHref(listingPath(listingId))}>Sign in with PoE</a>
              {' '}to check your access.
            </p>
          )}
        </div>
      )}
      {listing && (
        <>
          <header className="space-y-2">
            <p className="inline-flex min-w-0 items-center gap-2 text-sm text-default-500">
              <Users size={16} className="shrink-0" aria-hidden />
              <span className="wrap-anywhere">PoE1 · {listing.league}{listing.is_private ? ' · Private league' : ''}</span>
            </p>
            <h1 className="break-words text-3xl font-semibold">{listing.title}</h1>
          </header>
          <section aria-label="Recruiting details" className={panelClass}>
            <ListingFacts listing={listing} />
          </section>
          <ShareListingButton listing={listing} />
          <section className={`${panelClass} space-y-3`}>
            <h2 className="text-xl font-semibold">Apply for a trial run</h2>
            {!userId ? (
              <a className={linkClass} href={getLoginHref(listingPath(listingId))}>Sign in with PoE to apply</a>
            ) : existingApplication ? (
              <a className={linkClass} href="/party-finder">View your application</a>
            ) : (
              <form className="space-y-3" onSubmit={event => {
                event.preventDefault()
                const note = String(new FormData(event.currentTarget).get('note') ?? '').trim()
                action.mutate({ type: 'apply', listingId, note })
              }}>
                <label className="grid gap-1 text-sm font-medium">
                  Your role, availability, and farming experience
                  <textarea name="note" className={fieldClass} required maxLength={400} rows={3} />
                </label>
                <p className="text-sm text-default-500">
                  Group admins can see your note. Your PoE account name is shared with the organizer who accepts.
                </p>
                <Button type="submit" isPending={action.isPending}>Send application</Button>
                {action.error && <p role="alert" className="text-sm text-danger">{action.error.message}</p>}
              </form>
            )}
          </section>
          {userId && (
            <details className={panelClass}>
              <summary className="cursor-pointer text-sm">Report listing</summary>
              {report.isSuccess ? <p role="status" className="mt-3 text-sm">Report sent.</p> : (
                <form className="mt-3 space-y-3" onSubmit={event => {
                  event.preventDefault()
                  const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
                  report.mutate({ type: 'report', listingId, reason })
                }}>
                  <label className="grid gap-1 text-sm">
                    Reason for reporting
                    <textarea name="reason" className={fieldClass} required maxLength={300} rows={3} />
                  </label>
                  <Button type="submit" variant="secondary" isPending={report.isPending}>Send report</Button>
                  {report.error && <p role="alert" className="text-sm text-danger">{report.error.message}</p>}
                </form>
              )}
            </details>
          )}
        </>
      )}
    </FinderLayout>
  )
}
