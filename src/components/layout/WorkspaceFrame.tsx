import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { cn } from '../../lib/utils'
import logo from '../../assets/poe-party-logo.png'
import './workspace-frame.css'

interface WorkspaceFrameProps {
  brand: ReactNode
  sidebar: ReactNode
  context: ReactNode
  utilities: (placement: WorkspaceMenuPlacement) => ReactNode
  dock?: ReactNode | ((desktop: boolean) => ReactNode)
  footer: ReactNode
  children: ReactNode
}

export type WorkspaceMenuPlacement = 'top end' | 'bottom end'

const desktopQuery = '(min-width: 64rem)'

function subscribeToDesktop(change: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

function getDesktopSnapshot() {
  return window.matchMedia(desktopQuery).matches
}

function getServerDesktopSnapshot() {
  return true
}

export function WorkspaceFrame({ brand, sidebar, context, utilities, dock, footer, children }: WorkspaceFrameProps) {
  const { pathname, hash } = useRouterState({
    select: (state) => state.resolvedLocation ?? state.location,
  })
  const reading = useRef<HTMLDivElement>(null)
  const desktop = useSyncExternalStore(subscribeToDesktop, getDesktopSnapshot, getServerDesktopSnapshot)
  const dockContent = typeof dock === 'function' ? dock(desktop) : dock

  useLayoutEffect(() => {
    if (!hash) reading.current?.scrollTo({ top: 0, left: 0 })
  }, [pathname, hash])

  return (
    <div className="workspace-frame">
      <a
        href="#main-content"
        className="button button--primary sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to main content
      </a>
      <div className="workspace-body">
        <div ref={reading} className="workspace-reading">
          <aside className="workspace-sidebar-rail" aria-label="Workspace sidebar">
            <div className="workspace-sidebar-content">
              <div className="workspace-sidebar-brand">{brand}</div>
              {sidebar}
            </div>
          </aside>
          <main id="main-content" tabIndex={-1} className="workspace-content">
            {children}
          </main>
          {footer}
        </div>
      </div>
      <div className="workspace-controls" data-has-dock={dockContent ? '' : undefined}>
        <div className="workspace-context">{context}</div>
        <div className="workspace-tools">{utilities(desktop ? 'bottom end' : 'top end')}</div>
      </div>
      {dockContent ? <div className="workspace-dock">{dockContent}</div> : null}
    </div>
  )
}

export function WorkspaceBrand({ to, className }: { to: '/' | '/dashboard'; className?: string }) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: true }}
      aria-label={to === '/' ? 'PoE Party home' : 'PoE Party dashboard'}
      className={cn('workspace-brand', className)}
    >
      <img src={logo} alt="" className="size-8 rounded-lg" />
      <span className="hidden lg:inline">PoE Party</span>
    </Link>
  )
}

export function WorkspaceSidebarGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="workspace-sidebar-group" role={label ? 'group' : undefined} aria-label={label}>
      {label && <p className="workspace-sidebar-label" aria-hidden="true">{label}</p>}
      {children}
    </div>
  )
}
