import { useState, type ReactNode } from 'react'
import { Button } from '@heroui/react/button'
import { Link } from '@tanstack/react-router'
import { Copy } from 'lucide-react'
import { getPoeGameShortLabel } from '../../lib/poe-game'
import logo from '../../assets/poe-party-logo.png'
import { DashboardPage } from '../ui/dashboard'
import { finderListingFacts } from './finderListingDetails'
import { listingPath } from './finderNavigation'
import type { FinderListing } from './usePartyFinder'

export const finderFieldClass = 'w-full rounded-md border border-control bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
export const finderPanelClass = 'rounded-lg border border-divider bg-content1 p-4 sm:p-5'
export const finderLinkClass = 'text-brand-readable underline-offset-4 hover:underline'

export function FinderLayout({ children, inWorkspace, signedIn, fromWorkspace }: {
  children: ReactNode
  inWorkspace?: boolean
  signedIn?: boolean
  fromWorkspace?: boolean
}) {
  if (inWorkspace) return <DashboardPage className="@container">{children}</DashboardPage>

  return (
    <>
      <header className="border-b border-[color:var(--frame-edge)] bg-background">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
          <Link to="/" className="flex min-h-11 items-center gap-2.5 font-semibold">
            <img src={logo} className="size-8 rounded-md" alt="" />
            <span className="font-display">PoE Party</span>
          </Link>
          {signedIn && (
            <Link to="/dashboard" className={`inline-flex min-h-11 items-center text-sm font-medium ${finderLinkClass}`}>
              {fromWorkspace ? 'Back to workspace' : 'Open workspace'}
            </Link>
          )}
        </div>
      </header>
      <main id="main-content" className="@container mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:space-y-7 sm:px-8 sm:py-9">{children}</main>
    </>
  )
}

export function ListingFacts({ listing }: { listing: FinderListing }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {finderListingFacts(listing).map(({ label, value }) => (
        <div key={label} className={label === 'Other' ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
          <dt className="text-sm text-default-600">{label}</dt>
          <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ShareListingButton({ listing }: { listing: FinderListing }) {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>()
  const canCopyDiscordPost = listing.game === 'poe1' && !listing.is_private

  async function copyPost() {
    const url = new URL(listingPath(listing.id), window.location.origin)
    const post = canCopyDiscordPost ? [
      `${listing.title} — ${getPoeGameShortLabel(listing.game)} · ${listing.league}`,
      ...finderListingFacts(listing).map(({ label, value }) => `${label}: ${value}`),
      url.href,
    ].join('\n') : url.href
    try {
      await navigator.clipboard.writeText(post)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" className="min-h-11" onPress={() => void copyPost()}>
        <Copy size={16} aria-hidden="true" />
        {canCopyDiscordPost ? 'Copy Discord post' : 'Copy listing link'}
      </Button>
      <span role="status" className="text-sm text-default-600">
        {copyStatus === 'copied'
          ? (canCopyDiscordPost ? 'Discord post copied.' : 'Listing link copied.')
          : copyStatus === 'failed' ? 'Couldn’t copy the listing.' : ''}
      </span>
      {copyStatus === 'failed' && (
        <Link to="/party-finder/$listingId" params={{ listingId: listing.id }} target="_blank" rel="noopener noreferrer"
          className={`inline-flex min-h-11 items-center text-sm ${finderLinkClass}`}>
          Open share link
        </Link>
      )}
    </div>
  )
}
