export function normalizePoeItemImageUrl(
  value: unknown,
  source: 'poe' | 'ninja' = 'poe',
): string | null {
  const url = typeof value === 'string' ? value.trim() : ''
  if (!url) return null
  if (url.startsWith('//')) return `https:${url}`
  if (url.startsWith('https://')) return url
  if (url.startsWith('http://')) return `https://${url.slice(7)}`
  if (/^\/?(?:gen\/image|image\/Art)\//i.test(url)) {
    return `https://web.poecdn.com/${url.replace(/^\//, '')}`
  }
  if (url.startsWith('/')) return source === 'ninja' ? `https://poe.ninja${url}` : url
  return null
}
