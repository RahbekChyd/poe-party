import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { finderLeagueDirectory } from '../_shared/party-finder-leagues.ts'
import { normalizePoeGame } from '../_shared/poe-game.ts'
import { createPublicLeagueLookup } from './catalog.ts'

const getPublicLeagues = createPublicLeagueLookup()

Deno.serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  const body = await req.json().catch(() => null) as {
    game?: unknown
    purpose?: unknown
    include_account?: unknown
    suggest_character?: unknown
  } | null
  const game = normalizePoeGame(body?.game)

  if (body?.purpose === 'party-finder') {
    if (req.method !== 'POST' || (body.game != null && body.game !== 'poe1' && body.game !== 'poe2')) {
      return new Response(JSON.stringify({ error: 'Choose a supported game for Finder' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    try {
      return await finderLeagueDirectory(
        req,
        game,
        body.include_account === true,
        body.suggest_character === true,
        async () => (await getPublicLeagues(game)).leagues,
      )
    } catch {
      console.error('Finder league directory failed')
      return new Response(JSON.stringify({ error: 'Could not load Finder leagues' }), {
        status: 503,
        headers: { ...corsHeaders, 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' },
      })
    }
  }

  try {
    return new Response(JSON.stringify(await getPublicLeagues(game)), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch {
    console.error('Public league directory failed for', game)
    return new Response(
      JSON.stringify({ error: 'Failed to load public leagues' }),
      {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      },
    )
  }
})
