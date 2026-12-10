import { handlePartyFinderDiscord, readPartyFinderDiscordConfiguration } from '../_shared/party-finder-discord.ts'
import { requireAuthenticatedUser } from '../_shared/request-auth.ts'
import { createAdminClient } from '../_shared/supabase-admin.ts'

Deno.serve(request => handlePartyFinderDiscord(request, {
  configuration: () => readPartyFinderDiscordConfiguration(
    Deno.env.get('PARTY_FINDER_DISCORD_ENABLED'),
    Deno.env.get('PARTY_FINDER_DISCORD_WEBHOOK_URL'),
    Deno.env.get('PARTY_FINDER_DISCORD_LISTING_ORIGIN'),
  ),
  authenticate: requireAuthenticatedUser,
  database: () => {
    const admin = createAdminClient()
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await admin.rpc(name, args)
      if (error) throw new Error('Finder Discord request unavailable')
      return data
    }
    return {
      status: (listingId, userId) => rpc('party_finder_discord_status',
        { p_listing_id: listingId, p_actor_id: userId }),
      claim: (listingId, userId) => rpc('claim_party_finder_discord_post',
        { p_listing_id: listingId, p_actor_id: userId }),
      finish: async (listingId, result) => (await rpc('finish_party_finder_discord_post',
        { p_listing_id: listingId, p_result: result })) === true,
    }
  },
  fetch,
}))
