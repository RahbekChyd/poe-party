export interface FinderFilters {
  term: string
  role: string
  region: string
  language: string
}

interface FinderBrowseState {
  userId: string | null
  league?: string
  filters: FinderFilters
  listingId: string
  scrollTop: number
  rowTop?: number
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    finderFromWorkspace?: boolean
    finderFromBoard?: { userId: string | null }
    finderBrowse?: FinderBrowseState
    finderRecruitment?: { userId: string; league?: string; applicationListingId?: string }
  }
}

export const finderBase = '/party-finder'
export const listingPath = (id: string) => `${finderBase}/${id}`
export const listingIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export const blankFinderFilters: FinderFilters = { term: '', role: '', region: '', language: '' }

export function readFinderBrowseState(userId: string | null) {
  const saved = window.history.state?.finderBrowse as FinderBrowseState | undefined
  return saved?.userId === userId ? saved : undefined
}

export function saveFinderBrowseState(state: FinderBrowseState) {
  window.history.replaceState({ ...window.history.state, finderBrowse: state }, '')
}
