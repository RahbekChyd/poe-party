import { useMemo } from 'react'
import { useMyProfile } from './useCurrentUser'
import { getAvailablePoeGameOptions } from '../lib/poe-game'

export function usePoeGameAccess({ publicDiscovery = false } = {}) {
  const { data: profile } = useMyProfile()

  return useMemo(() => {
    const poeAccountName = profile?.poe_account_name ?? null
    const availableGames = getAvailablePoeGameOptions(poeAccountName, publicDiscovery)

    return {
      canUsePoe2: availableGames.some(({ id }) => id === 'poe2'),
      availableGames,
    }
  }, [profile?.poe_account_name, publicDiscovery])
}
