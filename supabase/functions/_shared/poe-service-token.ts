const POE_TOKEN_URL = 'https://www.pathofexile.com/oauth/token'
const SERVICE_TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000

interface CachedServiceToken {
  accessToken: string
  expiresAtMs: number
}

const serviceTokenCache = new Map<string, CachedServiceToken>()

export async function getPoeServiceAccessToken(scopes: string[]): Promise<string> {
  const normalizedScope = [...new Set(scopes.map((scope) => scope.trim()).filter(Boolean))]
    .sort()
    .join(' ')

  if (!normalizedScope) {
    throw new Error('At least one PoE service scope is required')
  }

  const cachedToken = serviceTokenCache.get(normalizedScope)
  if (cachedToken && cachedToken.expiresAtMs - Date.now() > SERVICE_TOKEN_REFRESH_BUFFER_MS) {
    return cachedToken.accessToken
  }

  const clientId = Deno.env.get('POE_CLIENT_ID')
  const clientSecret = Deno.env.get('POE_CLIENT_SECRET')

  if (!clientId || !clientSecret) {
    throw new Error('Missing PoE OAuth client credentials for service token')
  }

  const tokenRes = await fetch(POE_TOKEN_URL, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
      scope: normalizedScope,
    }),
  })

  if (!tokenRes.ok) {
    throw new Error(`PoE service token request failed with ${tokenRes.status}`)
  }

  const { access_token: accessToken, expires_in: expiresIn } = (await tokenRes.json()) as {
    access_token?: string
    expires_in?: number | null
  }

  if (
    typeof accessToken !== 'string' || !accessToken ||
    (expiresIn !== null && (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0))
  ) {
    throw new Error('PoE service token response was missing access token metadata')
  }

  serviceTokenCache.set(normalizedScope, {
    accessToken,
    expiresAtMs: expiresIn === null ? Infinity : Date.now() + expiresIn * 1000,
  })
  return accessToken
}

export function invalidatePoeServiceAccessToken(accessToken: string): void {
  for (const [scope, cached] of serviceTokenCache) {
    if (cached.accessToken === accessToken) serviceTokenCache.delete(scope)
  }
}
