import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Button } from '@heroui/react/button'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { ArrowLeft, ChevronRight, LockKeyhole, Plus, Search, Users } from 'lucide-react'
import { getLoginHref } from '../../lib/auth-redirect'
import { usePoeGameAccess } from '../../hooks/usePoeGameAccess'
import { getPoeGameShortLabel, isPoeGame, POE_GAME_OPTIONS, type PoeGame } from '../../lib/poe-game'
import { DISCORD_URL } from '../../lib/seo'
import { useGroupStore } from '../../store/group-store'
import { usePartyRunRankingBoards } from '../party-runs/usePartyRunRankings'
import { DashboardPageHeader } from '../ui/dashboard'
import { ListBox, SelectField } from '../ui/heroui-native'
import { ApplicationRow, FinderOrganizer } from './FinderRecruitment'
import { FinderLayout, ListingFacts, ShareListingButton, finderFieldClass, finderLinkClass, finderPanelClass } from './FinderShared'
import {
  finderLanguages, finderListingFacts, finderRegions, finderRoleOptions, initialFinderListingDetails,
} from './finderListingDetails'
import {
  blankFinderFilters, finderBase, finderRoutes, listingIdPattern, listingPath, readFinderBrowseState, saveFinderBrowseState,
  type FinderFilters, type FinderSearch,
} from './finderNavigation'
import {
  usePartyFinderAction, usePartyFinderApplications, usePartyFinderGroups, usePartyFinderLeagueDirectory, usePartyFinderListing,
  usePartyFinderListings, usePartyFinderUser, usePartyFinderWorkspace, type FinderListing,
} from './usePartyFinder'

function FinderChoice({ label, all, value, options, onChange, id }: {
  id?: string
  label: string
  all?: string
  value?: string
  options: { id: string; label: string }[]
  onChange: (choice: string) => void
}) {
  return (
    <SelectField
      id={id}
      className="min-w-0 [&_[data-slot=select-trigger]]:min-h-11 [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
      label={label}
      placeholder={all ?? `Choose a ${label.toLowerCase()}`}
      selectedKey={value || (all ? 'all' : null)}
      isDisabled={options.length === 0}
      onSelectionChange={key => { if (typeof key === 'string') onChange(key === 'all' && all ? '' : key) }}
      popoverClassName="!max-h-64 overflow-y-auto overscroll-contain"
    >
      {all && <ListBox.Item id="all" textValue={all}>{all}<ListBox.ItemIndicator /></ListBox.Item>}
      {options.map(({ id, label: option }) => (
        <ListBox.Item id={id} key={id} textValue={option}>
          <span className="wrap-anywhere">{option}</span>
          <ListBox.ItemIndicator />
        </ListBox.Item>
      ))}
    </SelectField>
  )
}

function FinderListingRow({ listing, userId, inWorkspace, onOpen, linkRef }: {
  listing: FinderListing
  userId: string | null
  inWorkspace: boolean
  onOpen: (event: MouseEvent<HTMLAnchorElement>, id: string) => void
  linkRef?: React.Ref<HTMLAnchorElement>
}) {
  const facts = finderListingFacts(listing)
  const openRoles = facts.find(({ label }) => label === 'Open roles')?.value
  const region = facts.find(({ label }) => label === 'Region' || label === 'Gateway')?.value
  const language = facts.find(({ label }) => label === 'Language')?.value
  const titleId = `finder-listing-${listing.id}`
  const routes = finderRoutes(inWorkspace)
  return (
    <article className="min-w-0 border-b border-divider">
      <Link to={routes.detail} params={{ listingId: listing.id }} state={prev => ({
        finderFromWorkspace: prev.finderFromWorkspace,
        finderFromBoard: { userId, board: routes.board, game: listing.game },
      })}
        onClick={event => onOpen(event, listing.id)} ref={linkRef} aria-labelledby={titleId}
        className="group grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-md px-2 py-4 hover:bg-content1 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:gap-x-5 sm:px-4"
      >
        <div className="col-start-1 row-start-1 min-w-0">
          <h2 id={titleId} className="text-lg font-semibold wrap-anywhere group-hover:text-brand-readable">{listing.title}</h2>
          {openRoles && <p className="mt-1 text-sm font-medium text-brand-readable wrap-anywhere">{openRoles}</p>}
        </div>
        <div className="col-start-1 row-start-2 flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-sm text-default-600 wrap-anywhere sm:col-start-2 sm:row-start-1">
          {region && <span className="min-w-0">{region}</span>}
          {region && language && <span aria-hidden="true">·</span>}
          {language && <span className="min-w-0">{language}</span>}
        </div>
        <ChevronRight className="col-start-2 row-start-1 text-default-600 group-hover:text-brand-readable sm:col-start-3" size={18} aria-hidden="true" />
      </Link>
    </article>
  )
}

export function PartyFinderPage({ game: requestedGame, view, tab, inWorkspace = false }: FinderSearch & { inWorkspace?: boolean }) {
  const userId = usePartyFinderUser()
  const activeGroupId = useGroupStore(state => state.activeGroupId)
  const workspace = usePartyFinderWorkspace(userId, activeGroupId)
  const { availableGames } = usePoeGameAccess({ publicDiscovery: true })
  const workspaceGame = isPoeGame(workspace.data?.game) ? workspace.data.game : undefined
  const gameOptions = workspaceGame === 'poe2' ? POE_GAME_OPTIONS : availableGames
  const searchGame = gameOptions.some(option => option.id === requestedGame) ? requestedGame : undefined
  const game = searchGame ?? workspaceGame ?? 'poe1'
  if (userId === undefined) {
    return <FinderLayout inWorkspace={inWorkspace}><p role="status">Loading recruiting parties…</p></FinderLayout>
  }
  const key = `${userId ?? 'guest'}:${inWorkspace ? activeGroupId ?? '' : ''}:${game}`
  return <FinderBoard key={key} userId={userId} activeGroupId={activeGroupId} inWorkspace={inWorkspace}
    game={game} searchGame={searchGame} gameOptions={gameOptions}
    activeLeague={workspaceGame === game ? workspace.data?.league : undefined}
    workspaceReady={!userId || !activeGroupId || !workspace.isPending} view={view} tab={tab} />
}

function FinderBoard({
  userId, activeGroupId, inWorkspace, game, searchGame, gameOptions, activeLeague, workspaceReady, view, tab,
}: {
  userId: string | null
  activeGroupId: string | null
  inWorkspace: boolean
  game: PoeGame
  searchGame?: PoeGame
  gameOptions: { id: PoeGame; label: string }[]
  activeLeague?: string
  workspaceReady: boolean
} & Pick<FinderSearch, 'view' | 'tab'>) {
  const locationState = useRouterState({ select: state => state.location.state })
  const navigate = useNavigate()
  const routes = finderRoutes(inWorkspace)
  const browseGroupId = inWorkspace ? activeGroupId : undefined
  const [restored] = useState(() => readFinderBrowseState(userId, game, browseGroupId))
  const recruitmentState = locationState.finderRecruitment?.userId === userId ? locationState.finderRecruitment : undefined
  const [filters, setFilters] = useState(restored?.filters ?? blankFinderFilters)
  const [selectedLeague, setSelectedLeague] = useState(recruitmentState?.league ?? restored?.league)
  const [postingGroupId, setPostingGroupId] = useState<string>()
  const filterInput = useRef<HTMLInputElement>(null)
  const targetListing = useRef<HTMLAnchorElement>(null)
  const didRestore = useRef(false)
  const recruitment = view === 'recruitment'
  const applicationsTab = tab ?? 'sent'
  const directory = usePartyFinderLeagueDirectory(userId, {
    game, enabled: workspaceReady, suggestCharacter: !!userId && !activeLeague,
  })
  const rankingBoards = usePartyRunRankingBoards(game === 'poe1' && !recruitment && directory.isSuccess)
  const leagues = directory.isSuccess ? directory.data.leagues : []
  const board = leagues.find(league => league.id === selectedLeague)
    ?? leagues.find(league => league.id === activeLeague)
    ?? leagues.find(league => league.id === directory.data?.suggested_league)
    ?? leagues.find(league => !league.is_private)
    ?? leagues[0]
  const listings = usePartyFinderListings(game, recruitment ? undefined : board?.id, userId)
  const groups = usePartyFinderGroups(userId, game, board?.id)
  const applications = usePartyFinderApplications(userId, game, directory.isSuccess && recruitment)
  const visibleApplications = applications.isSuccess ? applications.data.filter(application =>
    (!application.is_private || leagues.some(league => league.id === application.league))
    && (applicationsTab === 'sent' ? application.is_applicant : !application.is_applicant),
  ) : []
  const finderGroups = groups.isSuccess ? groups.data : []
  const postingGroup = finderGroups.find(group => group.id === activeGroupId) ?? finderGroups[0]
  const boardListings = listings.isSuccess ? listings.data : undefined
  const visibleListings = useMemo(() => {
    const term = filters.term.trim().toLowerCase()
    return (boardListings ?? []).filter(listing => {
      if (term && ![listing.title, ...finderListingFacts(listing).map(({ value }) => value)]
        .some(value => value.toLowerCase().includes(term))) return false
      if (!(filters.role || filters.region || filters.language)) return true
      const details = initialFinderListingDetails(listing)
      return (!filters.role || details.roles.includes(filters.role))
        && (!filters.region || details.region === filters.region)
        && (!filters.language || details.languages.includes(filters.language))
    })
  }, [boardListings, filters])

  useLayoutEffect(() => {
    if (didRestore.current || !restored || recruitment || !listings.isSuccess || board?.id !== restored.league
      || (userId && groups.isPending)) return
    const frame = requestAnimationFrame(() => {
      didRestore.current = true
      const returnFocus = targetListing.current ?? filterInput.current
      returnFocus?.focus({ preventScroll: true })
      const scroller = returnFocus?.closest<HTMLElement>('.workspace-reading') ?? window
      const top = targetListing.current && restored.rowTop !== undefined
        ? (scroller instanceof HTMLElement ? scroller.scrollTop : window.scrollY) +
          targetListing.current.getBoundingClientRect().top - restored.rowTop
        : restored.scrollTop
      scroller.scrollTo({ top, behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [restored, recruitment, listings.isSuccess, board?.id, userId, groups.isPending])

  function rememberBrowse(event: MouseEvent<HTMLAnchorElement>, listingId: string) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return
    const scroller = event.currentTarget.closest<HTMLElement>('.workspace-reading')
    saveFinderBrowseState({
      userId, groupId: browseGroupId, game, league: board?.id, filters, listingId,
      scrollTop: scroller?.scrollTop ?? window.scrollY,
      rowTop: event.currentTarget.getBoundingClientRect().top,
    })
  }

  function changeFilter(key: keyof FinderFilters, value: string) {
    setFilters(current => ({ ...current, [key]: value }))
  }

  const gamePicker = gameOptions.length > 1 && (
    <FinderChoice id="finder-game" label="Game" value={game} options={gameOptions} onChange={choice => {
      if (!isPoeGame(choice) || choice === game) return
      void navigate({
        to: routes.board, search: { game: choice, view, tab }, replace: true,
        state: prev => ({ finderFromWorkspace: prev.finderFromWorkspace }),
      }).then(() => {
        requestAnimationFrame(() => document.getElementById('finder-game')?.focus())
      })
    }} />
  )

  return (
    <FinderLayout inWorkspace={inWorkspace} signedIn={!!userId} fromWorkspace={locationState.finderFromWorkspace}>
      <DashboardPageHeader
        title={recruitment ? 'Recruitment' : 'Find a party'}
        description={recruitment ? undefined : 'Find a farming party by league and open role.'}
        actions={!recruitment && ((game === 'poe1' && !!rankingBoards.data?.length) || postingGroup) && (
          <div className="flex flex-wrap gap-2">
            {game === 'poe1' && !!rankingBoards.data?.length && <Link to="/party-rankings" className="button button--secondary min-h-11">Weekly rankings</Link>}
            {postingGroup && <Link to={routes.board} search={{ game: searchGame, view: 'recruitment' }}
              state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace })} className="button button--primary min-h-11"
              onClick={() => setPostingGroupId(postingGroup.id)}>
              {!postingGroup.listing_open && <Plus size={16} aria-hidden="true" />}
              {postingGroup.listing_open ? 'Manage listing' : 'Post a listing'}
            </Link>}
          </div>
        )}
      />
      {userId && (
        <nav aria-label="Finder" className="flex gap-2 border-b border-divider">
          <Link to={routes.board} search={{ game: searchGame, view: undefined, tab: undefined }} activeOptions={{ exact: true, explicitUndefined: true }} aria-current={!recruitment ? 'page' : undefined}
            className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium text-default-600 hover:text-foreground aria-[current=page]:border-accent aria-[current=page]:text-brand-readable"
            state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace })}
            onClick={() => setPostingGroupId(undefined)}>Browse parties</Link>
          <Link to={routes.board} search={{ game: searchGame, view: 'recruitment' }} aria-current={recruitment ? 'page' : undefined}
            className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium text-default-600 hover:text-foreground aria-[current=page]:border-accent aria-[current=page]:text-brand-readable"
            state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace })}
            onClick={() => setPostingGroupId(undefined)}>Recruitment</Link>
        </nav>
      )}

      {directory.data?.account_unavailable && directory.isSuccess && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-default-600">Couldn’t verify access to your private leagues.</p>
          <Button size="sm" variant="secondary" className="min-h-11" onPress={() => void directory.refetch()}>Check league access</Button>
        </div>
      )}
      {!selectedLeague && activeLeague && board && board.id !== activeLeague && (
        <p role="status" className="text-sm text-default-600">Recruitment is unavailable for your workspace’s league.</p>
      )}
      {directory.isError && <FinderRetry message="Couldn’t load recruitment leagues." retry={() => void directory.refetch()} />}
      {recruitment ? (
        userId ? (
          <div className="grid min-w-0 gap-7 @min-[54rem]:grid-cols-2">
            <section aria-labelledby="finder-listing-heading" className="min-w-0 space-y-4">
              <h2 id="finder-listing-heading" className="text-xl font-semibold">Your listings</h2>
              {gamePicker}
              <FinderChoice label="League" value={board?.id} onChange={league => {
                setSelectedLeague(league)
                setPostingGroupId(undefined)
              }}
                options={leagues.map(({ id, is_private }) => ({ id, label: is_private ? `${id} · Private league` : id }))} />
              {groups.isPending && board && <p role="status">Loading your listings…</p>}
              {groups.isError && <FinderRetry message="Couldn’t load your listings." retry={() => void groups.refetch()} />}
              {groups.isSuccess && !finderGroups.length && <p className="text-sm text-default-600">You don’t manage a party in this league.</p>}
              {finderGroups.map(group => <FinderOrganizer key={group.id} game={game} group={group} inWorkspace={inWorkspace} startEditing={postingGroupId === group.id} />)}
            </section>
            <section aria-labelledby="finder-applications" className="min-w-0">
              <h2 id="finder-applications" className="text-xl font-semibold">Applications</h2>
              <nav className="mt-3 flex gap-2 border-b border-divider" aria-label="Applications">
                {(['sent', 'received'] as const).map(item =>
                  <Link key={item} to={routes.board} search={{ game: searchGame, view: 'recruitment', tab: item === 'sent' ? undefined : item }}
                    activeOptions={{ exact: true, explicitUndefined: true }}
                    state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace })}
                    aria-current={applicationsTab === item ? 'page' : undefined}
                    className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium capitalize text-default-600 hover:text-foreground aria-[current=page]:border-accent aria-[current=page]:text-brand-readable"
                  >{item === 'sent' ? 'Sent' : 'Received'}</Link>,
                )}
              </nav>
              {(directory.isPending || (directory.isSuccess && applications.isPending)) && <p role="status" className="mt-4">Loading applications…</p>}
              {applications.isError && <div className="mt-4"><FinderRetry message="Couldn’t load applications." retry={() => void applications.refetch()} /></div>}
              {applications.isSuccess && !visibleApplications.length && (
                <p className="mt-4 text-sm text-default-600">{applicationsTab === 'sent' ? 'You haven’t sent any applications.' : 'No applications received yet.'}</p>
              )}
              {visibleApplications.map(application => (
                <ApplicationRow key={application.id} application={application}
                  targeted={applicationsTab === 'sent' && recruitmentState?.applicationListingId === application.listing_id} />
              ))}
            </section>
          </div>
        ) : <a className={finderLinkClass} href={getLoginHref(`${routes.board}?view=recruitment${searchGame ? `&game=${searchGame}` : ''}`)}>Sign in with PoE to manage recruitment</a>
      ) : (
        <>
          <div className={`grid min-w-0 grid-cols-1 items-end gap-3 ${gamePicker
            ? '@min-[36rem]:grid-cols-[minmax(8rem,0.8fr)_minmax(10rem,1fr)_minmax(0,1.4fr)]'
            : '@min-[36rem]:grid-cols-[minmax(10rem,1fr)_minmax(0,1.5fr)] @min-[54rem]:grid-cols-[minmax(10rem,1fr)_minmax(0,1.5fr)_repeat(3,minmax(0,0.8fr))]'}`}>
            {gamePicker}
            <FinderChoice label="League" value={board?.id} onChange={setSelectedLeague}
              options={leagues.map(({ id, is_private }) => ({ id, label: is_private ? `${id} · Private league` : id }))} />
            <label className="min-w-0 space-y-1 text-sm font-medium">
              <span>Filter listings</span>
              <span className="relative block">
                <Search size={16} className="pointer-events-none absolute top-3.5 left-3 text-default-600" aria-hidden="true" />
                <input ref={filterInput} type="search" className={`${finderFieldClass} min-h-11 pl-9`}
                  value={filters.term} placeholder="Search title or notes" onChange={event => changeFilter('term', event.target.value)} />
              </span>
            </label>
            <div className={`grid grid-cols-3 gap-3 ${gamePicker ? '@min-[36rem]:col-span-3' : '@min-[36rem]:col-span-2 @min-[54rem]:col-span-3'}`}>
              <FinderChoice label="Role" all="Any" value={filters.role} options={finderRoleOptions(game, true)} onChange={value => changeFilter('role', value)} />
              <FinderChoice label="Region" all="Any" value={filters.region} options={finderRegions} onChange={value => changeFilter('region', value)} />
              <FinderChoice label="Language" all="Any" value={filters.language} options={finderLanguages} onChange={value => changeFilter('language', value)} />
            </div>
          </div>
          <section aria-label="Recruiting parties">
            {(directory.isPending || (board && listings.isPending)) && <p role="status">Loading recruiting parties…</p>}
            {listings.isError && <FinderRetry message="Couldn’t load recruitment listings." retry={() => void listings.refetch()} />}
            {directory.isSuccess && !board && <p>Recruitment listings are unavailable for the moment.</p>}
            {board && boardListings?.length === 0 && (
              <div className={`${finderPanelClass} space-y-2`}>
                <Users size={20} className="text-brand-readable" aria-hidden="true" />
                <h2 className="text-lg font-semibold">No parties recruiting yet</h2>
                <p className="text-sm text-default-600 wrap-anywhere">{board.id}</p>
                {game === 'poe1' && !postingGroup && !board.is_private && (
                  <a className={`inline-flex min-h-11 items-center ${finderLinkClass}`} href={DISCORD_URL} target="_blank" rel="noreferrer">PoE Party Discord</a>
                )}
              </div>
            )}
            {!!boardListings?.length && (
              <div className="flex min-h-11 items-center justify-between gap-2 border-b border-divider pb-2">
                <p role="status" className="text-sm text-default-600">
                  {visibleListings.length ? `${visibleListings.length} ${visibleListings.length === 1 ? 'party' : 'parties'} recruiting` : 'No listings match your search.'}
                </p>
                {Object.values(filters).some(Boolean) && (
                  <Button variant="tertiary" className="min-h-11" onPress={() => {
                    setFilters(blankFinderFilters)
                    filterInput.current?.focus()
                  }}>Clear filters</Button>
                )}
              </div>
            )}
            {visibleListings.map(listing => (
              <FinderListingRow key={listing.id} listing={listing} userId={userId} inWorkspace={inWorkspace} onOpen={rememberBrowse}
                linkRef={listing.id === restored?.listingId ? targetListing : undefined} />
            ))}
          </section>
        </>
      )}
    </FinderLayout>
  )
}

function FinderRetry({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm">{message}</p>
      <Button variant="secondary" className="min-h-11" onPress={retry}>Try again</Button>
    </div>
  )
}

export function PartyFinderListingPage({ listingId, inWorkspace = false }: { listingId: string; inWorkspace?: boolean }) {
  const userId = usePartyFinderUser()
  if (userId === undefined) {
    return <FinderLayout inWorkspace={inWorkspace}><p role="status">Loading listing…</p></FinderLayout>
  }
  return <ListingDetail key={userId ?? 'guest'} listingId={listingId} userId={userId} inWorkspace={inWorkspace} />
}

function ListingDetail({ listingId, userId, inWorkspace }: { listingId: string; userId: string | null; inWorkspace: boolean }) {
  const validId = listingIdPattern.test(listingId)
  const locationState = useRouterState({ select: state => state.location.state })
  const routes = finderRoutes(inWorkspace)
  const historyBoard = locationState.finderFromBoard
  const returnToBoard = historyBoard?.userId === userId && (historyBoard.board ?? finderBase) === routes.board
  const verifyPrivateLeagues = validId && !!userId && !(returnToBoard && historyBoard.game === 'poe2')
  const directory = usePartyFinderLeagueDirectory(userId, { enabled: verifyPrivateLeagues })
  const listingEnabled = validId && (!verifyPrivateLeagues || directory.isSuccess || directory.isError)
  const listingQuery = usePartyFinderListing(listingId, userId, listingEnabled)
  const candidate = listingQuery.data
  const listing = listingQuery.isSuccess && candidate && (
    !candidate.is_private ||
    (candidate.game === 'poe1' && verifyPrivateLeagues && directory.isSuccess &&
      directory.data.leagues.some(league => league.is_private && league.id === candidate.league))
  ) ? candidate : null
  const listingGame = listing?.game ?? 'poe1'
  const activeGroupId = useGroupStore(state => state.activeGroupId)
  const workspace = usePartyFinderWorkspace(userId, activeGroupId)
  const searchGame = listing && (listingGame === 'poe2' || workspace.data?.game === 'poe2') ? listingGame : undefined
  const groups = usePartyFinderGroups(userId, listingGame, listing?.league)
  const applications = usePartyFinderApplications(userId, listingGame, !!listing)
  const leagueAccessUnavailable = verifyPrivateLeagues && (directory.isError || directory.data?.account_unavailable)
  const existingApplication = applications.data?.find(item => item.is_applicant && item.listing_id === listingId)
  const managesListing = groups.data?.some(group => group.listing_id === listingId)
  const action = usePartyFinderAction()
  const report = usePartyFinderAction()
  const [note, setNote] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const status = useRef<HTMLParagraphElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const trialPanel = useRef<HTMLElement>(null)
  const shownDetail = !!listing
  const longListing = listing && finderListingFacts(listing).some(({ value }) => value.length > 200)

  useLayoutEffect(() => {
    if (shownDetail) heading.current?.focus({ preventScroll: true })
  }, [shownDetail])
  useLayoutEffect(() => {
    if (submitted) status.current?.focus()
  }, [submitted])

  async function retryListing() {
    if (verifyPrivateLeagues) await directory.refetch()
    await listingQuery.refetch()
  }

  return (
    <FinderLayout inWorkspace={inWorkspace} signedIn={!!userId} fromWorkspace={locationState.finderFromWorkspace}>
      <Link to={routes.board} search={{ game: searchGame }} state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace })}
        className={`inline-flex min-h-11 items-center gap-2 text-sm font-medium ${finderLinkClass}`}
        onClick={event => {
          if (!returnToBoard || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return
          event.preventDefault()
          window.history.back()
        }}
      ><ArrowLeft size={16} aria-hidden="true" />Find a party</Link>
      {validId && listingQuery.isPending && <p role="status">Loading listing…</p>}
      {!listing && (listingQuery.isError || (listingQuery.isSuccess && leagueAccessUnavailable)) && (
        <FinderRetry message={leagueAccessUnavailable ? 'Couldn’t verify your league access.' : 'Couldn’t load this listing.'}
          retry={() => void retryListing()} />
      )}
      {(!validId || (listingQuery.isSuccess && !listing && !leagueAccessUnavailable)) && (
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">This listing is no longer available.</h1>
          {validId && userId === null && (
            <p className="text-sm text-default-600"><a className={finderLinkClass} href={getLoginHref(listingPath(listingId))}>Sign in with PoE</a>{' '}to check your access.</p>
          )}
        </div>
      )}
      {listing && (
        <>
          <header className="space-y-2 border-b border-divider pb-5">
            <h1 ref={heading} tabIndex={-1} className="dashboard-page-title wrap-anywhere">{listing.title}</h1>
            <p className="flex items-start gap-2 text-sm text-default-600 wrap-anywhere">
              {listing.is_private && <LockKeyhole size={15} className="mt-0.5 shrink-0" aria-hidden="true" />}
              <span className="min-w-0">{getPoeGameShortLabel(listing.game)} · {listing.league}{listing.is_private ? ' · Private league' : ''}</span>
            </p>
            {longListing && <Button variant="secondary" className="mt-1 min-h-11 @min-[54rem]:hidden" onPress={() => {
              trialPanel.current?.focus({ preventScroll: true })
              trialPanel.current?.scrollIntoView({ block: 'start' })
            }}>
              {managesListing ? 'Manage this listing' : existingApplication ? 'Go to your application' : 'Go to trial application'}
            </Button>}
          </header>
          <div className="grid min-w-0 gap-6 @min-[54rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <section aria-label="Recruiting details" className="min-w-0 space-y-5 @min-[54rem]:py-2">
              <ListingFacts listing={listing} />
              <div className="border-t border-divider pt-4"><ShareListingButton listing={listing} /></div>
            </section>
            <div className="min-w-0 space-y-3">
              <section ref={trialPanel} tabIndex={-1} className={`${finderPanelClass} space-y-3`} aria-label="Trial application">
                <h2 className="text-xl font-semibold">{managesListing ? 'You manage this listing' : 'Apply for a trial run'}</h2>
                {managesListing && userId ? (
                  <Link to={routes.board} search={{ game: searchGame, view: 'recruitment' }} className={finderLinkClass}
                    state={prev => ({ finderFromWorkspace: prev.finderFromWorkspace, finderRecruitment: { userId, league: listing.league } })}
                  >View Finder activity</Link>
                ) : !userId ? (
                  <a className="button button--primary min-h-11" href={getLoginHref(listingPath(listingId))}>Sign in with PoE to apply</a>
                ) : groups.isPending || applications.isPending ? (
                  <p role="status" className="text-sm text-default-600">Checking application status…</p>
                ) : listing.viewer_is_party_member ? (
                  <p className="text-sm text-default-600">You’re already a member of this party.</p>
                ) : existingApplication || submitted ? (
                  <>
                    <p ref={status} role="status" tabIndex={-1} className="font-medium">
                      {submitted ? 'Application sent.' : 'Your application'}
                    </p>
                    {existingApplication && <p className="text-sm capitalize text-default-600">{existingApplication.status}</p>}
                    <Link to={routes.board} search={{ game: searchGame, view: 'recruitment', tab: 'sent' }} className={finderLinkClass}
                      state={prev => ({
                        finderFromWorkspace: prev.finderFromWorkspace,
                        finderRecruitment: { userId, applicationListingId: listingId },
                      })}>View your application</Link>
                  </>
                ) : groups.isError || applications.isError || listing.viewer_is_party_member !== false ? (
                  <FinderRetry message="Couldn’t check whether you can apply for this listing." retry={() => {
                    if (groups.isError) void groups.refetch()
                    if (applications.isError) void applications.refetch()
                    if (listing.viewer_is_party_member !== false) void retryListing()
                  }} />
                ) : (
                  <form className="space-y-3" onSubmit={event => {
                    event.preventDefault()
                    if (note.trim()) action.mutate({ type: 'apply', listingId, note: note.trim() }, {
                      onSuccess: () => setSubmitted(true),
                    })
                  }}>
                    <label className="grid gap-1 text-sm font-medium">
                      Your role, availability, and farming experience
                      <textarea name="note" className={finderFieldClass} required maxLength={400} rows={3}
                        value={note} onChange={event => setNote(event.target.value)} readOnly={action.isPending} />
                    </label>
                    <p className="text-sm text-default-600">Party admins can see your note. Your PoE account name is shared with the organizer who accepts.</p>
                    <Button type="submit" className="min-h-11" isDisabled={action.isPending || !note.trim()}>
                      {action.isPending ? 'Sending application…' : 'Send application'}
                    </Button>
                    {action.error && <p role="alert" className="text-sm text-danger">{action.error.message}</p>}
                  </form>
                )}
              </section>
              {userId && (
                <details className="border-t border-divider px-1">
                  <summary className="min-h-11 cursor-pointer py-3 text-sm text-default-600">Report listing</summary>
                  {report.isSuccess ? <p role="status" className="text-sm">Report sent.</p> : (
                    <form className="space-y-3" onSubmit={event => {
                      event.preventDefault()
                      const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
                      if (reason) report.mutate({ type: 'report', listingId, reason })
                    }}>
                      <label className="grid gap-1 text-sm">
                        Reason for reporting
                        <textarea name="reason" className={finderFieldClass} required maxLength={300} rows={3} />
                      </label>
                      <Button type="submit" variant="secondary" className="min-h-11" isDisabled={report.isPending}>
                        {report.isPending ? 'Sending report…' : 'Send report'}
                      </Button>
                      {report.error && <p role="alert" className="text-sm text-danger">{report.error.message}</p>}
                    </form>
                  )}
                </details>
              )}
            </div>
          </div>
        </>
      )}
    </FinderLayout>
  )
}
