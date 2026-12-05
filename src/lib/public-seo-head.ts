import { createSeoHead, DEFAULT_SEO_DESCRIPTION } from './seo'
import { findSeoRouteByPath } from './public-seo-pages'
export function createPublicSeoHead(path: string, options?: { jsonLd?: Parameters<typeof createSeoHead>[0]['jsonLd'] }) {
  const route = findSeoRouteByPath(path)

  return createSeoHead({
    title: route?.title ?? 'Path of Exile party planner',
    description: route?.description ?? DEFAULT_SEO_DESCRIPTION,
    path,
    jsonLd: options?.jsonLd,
  })
}
