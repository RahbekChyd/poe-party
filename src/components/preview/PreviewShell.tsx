import { useState, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Button } from '@heroui/react/button'
import { Popover } from '@heroui/react/popover'
import {
  Coins,
  Handshake,
  LayoutDashboard,
  Menu,
  Search,
  Sparkles,
  Sword,
  Target,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '../../lib/utils'
import { getLoginHref } from '../../lib/auth-redirect'
import { trackPublicEvent } from '../../lib/analytics'
import { Footer } from '../layout/Footer'
import { ErrorBoundary } from '../layout/ErrorBoundary'
import { WorkspaceBrand, WorkspaceFrame, WorkspaceSidebarGroup } from '../layout/WorkspaceFrame'
import { getPoeGameShortLabel } from '../../lib/poe-game'
import { previewWorkspace } from '../../lib/preview-fixtures'
import { GuestGateModal } from './PreviewShared'

interface PreviewNavItem {
  label: string
  to:
    | '/preview'
    | '/preview/analysis'
    | '/preview/economy'
    | '/preview/gear'
    | '/preview/members'
    | '/preview/search'
    | '/preview/services'
    | '/preview/strategies'
  icon: LucideIcon
  exact?: boolean
}

const publicItems: readonly PreviewNavItem[] = [
  { label: 'Strategies', to: '/preview/strategies', icon: Target },
  { label: 'Directory', to: '/preview/search', icon: Search },
  { label: 'Analysis', to: '/preview/analysis', icon: Sparkles },
  { label: 'Services', to: '/preview/services', icon: Handshake },
]

const privateWorkspaceItems: readonly PreviewNavItem[] = [
  { label: 'Overview', to: '/preview', icon: LayoutDashboard, exact: true },
  { label: 'Members', to: '/preview/members', icon: Users },
  { label: 'Economy', to: '/preview/economy', icon: Coins },
  { label: 'Gear', to: '/preview/gear', icon: Sword },
]

function isItemActive(pathname: string, item: PreviewNavItem) {
  return pathname === item.to || pathname === `${item.to}/` ||
    (!item.exact && pathname.startsWith(`${item.to}/`))
}

function PreviewSidebar({ pathname }: { pathname: string }) {
  return (
    <nav className="workspace-sidebar" aria-label="Workspace sample">
      {[
        { label: 'Sample party', items: privateWorkspaceItems },
        { label: 'Explore', items: publicItems },
      ].map(({ label, items }) => (
        <WorkspaceSidebarGroup key={label} label={label}>
          {items.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                aria-current={isItemActive(pathname, item) ? 'page' : undefined}
                className="workspace-sidebar-link"
              >
                <Icon size={16} aria-hidden="true" />
                {item.label}
              </Link>
            )
          })}
        </WorkspaceSidebarGroup>
      ))}
    </nav>
  )
}

function MobileExplore({ pathname, isSample }: { pathname: string; isSample: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const sections = [
    { label: 'Public tools', items: publicItems },
    ...(!isSample ? [{ label: 'Workspace samples', items: privateWorkspaceItems }] : []),
  ]

  return (
    <Popover isOpen={isOpen} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="sm"
        aria-label={isOpen ? 'Close explore menu' : 'Open explore menu'}
        className={isSample
          ? 'mobile-nav-tab text-default-500 flex h-auto min-h-12 w-full flex-col gap-1 rounded-md p-1 text-[11px]'
          : 'min-h-11 gap-1.5'}
      >
        {isOpen ? <X size={17} aria-hidden="true" /> : <Menu size={17} aria-hidden="true" />}
        Explore
      </Button>
      <Popover.Content placement="top end" className="border-divider w-80 max-w-[calc(100vw-1rem)] rounded-lg border">
        <Popover.Dialog aria-label="Explore PoE Party">
          <nav aria-label="Explore PoE Party on mobile" className="grid gap-3">
            {sections.map(({ label, items }) => (
              <WorkspaceSidebarGroup key={label} label={label}>
                <div className="grid grid-cols-2 gap-1">
                  {items.map((item) => {
                    const Icon = item.icon
                    const isActive = isItemActive(pathname, item)
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        activeOptions={{ exact: true }}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => setOpen(false)}
                        className={cn(
                          'flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-transparent px-2 text-sm font-medium wrap-anywhere',
                          isActive
                            ? 'border-control bg-selected text-highlight font-semibold forced-colors:border-[Highlight]'
                            : 'text-default-600 hover:bg-surface-hover hover:text-foreground',
                        )}
                      >
                        <Icon size={16} className="shrink-0" aria-hidden="true" /> {item.label}
                      </Link>
                    )
                  })}
                </div>
              </WorkspaceSidebarGroup>
            ))}
          </nav>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}

export function PreviewShell({ children }: { children: ReactNode }) {
  const { pathname, href } = useRouterState({ select: (state) => state.location })
  const isSample = privateWorkspaceItems.some((item) => isItemActive(pathname, item))
  const loginHref = getLoginHref(href)

  return (
    <>
      <GuestGateModal />
      <WorkspaceFrame
        brand={<WorkspaceBrand to="/" />}
        sidebar={<PreviewSidebar pathname={pathname} />}
        context={isSample ? (
          <div className="min-w-0">
            <p className="text-foreground truncate text-sm leading-tight font-semibold">
              {previewWorkspace.leagueLabel}
            </p>
            <p className="text-default-500 mt-0.5 truncate text-xs leading-tight">
              {getPoeGameShortLabel(previewWorkspace.game)} · Sample party
            </p>
          </div>
        ) : (
          <div className="workspace-public-home">
            <WorkspaceBrand to="/" className="min-h-11 min-w-11 justify-center" />
          </div>
        )}
        utilities={(placement) => (
          <div className="flex items-center gap-1">
            {!isSample && placement === 'top end' && (
              <MobileExplore pathname={pathname} isSample={false} />
            )}
            <a
              className={cn(
                'button button--sm min-h-11',
                isSample && placement === 'top end' ? 'button--outline' : 'button--tertiary',
                isSample && 'text-brand-readable',
              )}
              href={loginHref}
              onClick={() =>
                trackPublicEvent('public_sign_in_click', {
                  source: pathname,
                  placement: 'header',
                })
              }
            >
              {isSample ? 'Connect account' : 'Sign in'}
            </a>
          </div>
        )}
        dock={isSample ? (desktop) => !desktop && (
          <nav aria-label="Workspace sample" className="grid grid-cols-5">
            {privateWorkspaceItems.map((item) => {
              const Icon = item.icon
              const isActive = isItemActive(pathname, item)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: true }}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'mobile-nav-tab flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-md border border-transparent px-1 text-[11px] font-medium',
                    isActive
                      ? 'border-control bg-selected text-highlight font-semibold forced-colors:border-[Highlight]'
                      : 'text-default-500',
                  )}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              )
            })}
            <MobileExplore pathname={pathname} isSample />
          </nav>
        ) : undefined}
        footer={<Footer />}
      >
        <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
      </WorkspaceFrame>
    </>
  )
}
