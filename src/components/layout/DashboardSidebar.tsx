import { Link, useRouterState } from '@tanstack/react-router'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { dashboardNavigation, dashboardNavigationWithHistory, isDashboardNavItemActive } from './dashboard-navigation'
import { WorkspaceSidebarGroup } from './WorkspaceFrame'

export function DashboardSidebar() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const { game, isSolo } = useActiveGroupContext()
  const navigation = game === 'poe1' && !isSolo ? dashboardNavigationWithHistory : dashboardNavigation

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
                activeOptions={{ exact: true }}
                aria-current={isDashboardNavItemActive(pathname, item) ? 'page' : undefined}
                className="workspace-sidebar-link"
              >
                <Icon size={16} aria-hidden="true" />
                {isSolo && item.to === '/dashboard/members' ? 'Characters' : item.label}
              </Link>
            )
          })}
        </WorkspaceSidebarGroup>
      ))}
    </nav>
  )
}
