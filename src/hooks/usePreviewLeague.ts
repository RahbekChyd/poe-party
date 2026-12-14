import { useEffect } from 'react'
import { usePoeLeagues } from './usePoeLeagues'
import { usePreviewStore } from '../store/preview-store'
export function usePreviewLeague() {
  const selectedGame = usePreviewStore((state) => state.selectedGame)
  const setSelectedGame = usePreviewStore((state) => state.setSelectedGame)
  const {
    data: leagues = [],
    isLoading,
    isError,
    isFetching,
    refetch,
  } = usePoeLeagues(selectedGame)
  const selectedLeague = usePreviewStore((state) => state.selectedLeague)
  const setSelectedLeague = usePreviewStore((state) => state.setSelectedLeague)

  useEffect(() => {
    if (!leagues.length) return

    if (selectedLeague && leagues.some((league) => league.id === selectedLeague)) {
      return
    }

    const preferredLeague = leagues.find((league) => league.group === 'current') ?? leagues[0]
    setSelectedLeague(preferredLeague.id)
  }, [leagues, selectedLeague, setSelectedLeague])

  return {
    selectedGame,
    setSelectedGame,
    leagues,
    selectedLeague:
      selectedLeague && leagues.some((league) => league.id === selectedLeague)
        ? selectedLeague
        : (leagues.find((league) => league.group === 'current') ?? leagues[0])?.id ?? null,
    setSelectedLeague,
    isLoading,
    isError,
    isFetching,
    refetch,
  }
}
