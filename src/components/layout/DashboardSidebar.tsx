import { Link, useRouterState } from '@tanstack/react-router'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { partyRunsEnabled } from '../../lib/party-runs-availability'
import { dashboardNavigation, dashboardNavigationWithHistory, isDashboardNavItemActive } from './dashboard-navigation'
import { WorkspaceSidebarGroup } from './WorkspaceFrame'

export function DashboardSidebar() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const { capabilities } = useActiveGroupContext()
  const navigation = partyRunsEnabled && capabilities?.supportsPartyRuns ? dashboardNavigationWithHistory : dashboardNavigation

  return (
    <nav className="workspace-sidebar" aria-label="Primary dashboard">
      {navigation.map((section) => (
        <WorkspaceSidebarGroup key={section.label} label={section.label === 'Today' ? undefined : section.label}>
          {section.items.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                state={item.to === '/party-finder' ? { finderFromWorkspace: true } : undefined}
                activeOptions={{ exact: true }}
                aria-current={isDashboardNavItemActive(pathname, item) ? 'page' : undefined}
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
