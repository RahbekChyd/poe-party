import { PoeApiClient } from '../_shared/poe-api-client.ts'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { ensureFreshPoeAccessToken } from '../_shared/poe-token-store.ts'
import { requireAuthenticatedUser } from '../_shared/request-auth.ts'
import { getPoeRealm } from '../_shared/poe-game.ts'

Deno.serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    const authenticatedUser = await requireAuthenticatedUser(req)
    if (authenticatedUser instanceof Response) return authenticatedUser

    const body = await req.json().catch(() => null)
    const game = body?.game ?? 'poe1'
    if (game !== 'poe1' && game !== 'poe2') {
      return Response.json({ error: 'Invalid game' }, { status: 400, headers: corsHeaders })
    }

    const accessToken = await ensureFreshPoeAccessToken(authenticatedUser.id)
    const poeClient = new PoeApiClient(accessToken)
    const { leagues } = await poeClient.getAccountLeagues(undefined, getPoeRealm(game))

    return new Response(JSON.stringify({ leagues }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Account leagues error:', err)
    return new Response(JSON.stringify({ error: 'Failed to load account leagues' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
