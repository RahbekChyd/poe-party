import { useQuery } from '@tanstack/react-query'
import { fetchNinjaMarketOverview } from '../lib/poe-ninja-client'
import { queryKeys } from '../lib/queryKeys'
import { useNinjaEconomyLeague } from './useThreadData'

export function useNinjaMarketOverview(league: string | null) {
  const { marketLeague, query: leagueQuery } = useNinjaEconomyLeague(league, 'poe2')
  const prices = useQuery({
    queryKey: queryKeys.ninja.marketOverview('poe2', marketLeague),
    queryFn: () => fetchNinjaMarketOverview(marketLeague!),
    enabled: !!marketLeague,
    staleTime: 30 * 60 * 1000,
  })
  return {
    data: prices.data,
    isLoading: leagueQuery.isLoading || prices.isLoading,
    isFetching: leagueQuery.isFetching || prices.isFetching,
    isError: prices.isError || (leagueQuery.isError && !marketLeague),
    isUnlisted: leagueQuery.isSuccess && !marketLeague,
    refetch: marketLeague ? prices.refetch : leagueQuery.refetch,
  }
}
