import { isPoeGame, type PoeGame } from '../../lib/poe-game'

export interface FinderFilters {
  term: string
  role: string
  region: string
  language: string
}

export interface FinderSearch {
  game?: PoeGame
  view?: 'recruitment'
  tab?: 'sent' | 'received'
}

export function parseFinderSearch(search: Record<string, unknown>): FinderSearch {
  return {
    game: isPoeGame(search.game) ? search.game : undefined,
    view: search.view === 'recruitment' ? 'recruitment' : undefined,
    tab: search.tab === 'sent' || search.tab === 'received' ? search.tab : undefined,
  }
}

export const finderBase = '/party-finder'
export const workspaceFinderBase = '/dashboard/party-finder'
const publicFinderRoutes = { board: finderBase, detail: '/party-finder/$listingId' } as const
const workspaceFinderRoutes = { board: workspaceFinderBase, detail: '/dashboard/party-finder/$listingId' } as const
type FinderRoutes = typeof publicFinderRoutes | typeof workspaceFinderRoutes
export type FinderListingRoute = FinderRoutes['detail']

export function finderRoutes(inWorkspace: boolean): FinderRoutes {
  return inWorkspace ? workspaceFinderRoutes : publicFinderRoutes
}

interface FinderBrowseState {
  userId: string | null
  groupId?: string | null
  game: PoeGame
  league?: string
  filters: FinderFilters
  listingId: string
  scrollTop: number
  rowTop?: number
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    finderFromWorkspace?: boolean
    finderFromBoard?: { userId: string | null; board?: FinderRoutes['board']; game?: PoeGame }
    finderBrowse?: FinderBrowseState
    finderRecruitment?: { userId: string; league?: string; applicationListingId?: string }
  }
}

export const listingPath = (id: string) => `${finderBase}/${id}`
export const listingIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export const blankFinderFilters: FinderFilters = { term: '', role: '', region: '', language: '' }

export function readFinderBrowseState(userId: string | null, game: PoeGame, groupId?: string | null) {
  const saved = window.history.state?.finderBrowse as FinderBrowseState | undefined
  return saved?.userId === userId && saved.groupId === groupId && (saved.game ?? 'poe1') === game
    ? saved : undefined
}

export function saveFinderBrowseState(state: FinderBrowseState) {
  window.history.replaceState({ ...window.history.state, finderBrowse: state }, '')
}
