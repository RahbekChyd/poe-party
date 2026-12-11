import {
  Compass,
  Handshake,
  History,
  LayoutDashboard,
  Search,
  Sparkles,
  Sword,
  Target,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { workspaceFinderBase } from '../party-finder/finderNavigation'

export type DashboardRoute =
  | '/dashboard'
  | '/dashboard/economy'
  | '/dashboard/analysis'
  | '/dashboard/gear'
  | '/dashboard/members'
  | '/dashboard/search'
  | '/dashboard/services'
  | '/dashboard/strategies'
  | '/dashboard/runs'
  | typeof workspaceFinderBase

export interface DashboardNavItem {
  label: string
  to: DashboardRoute
  icon: LucideIcon
}

export interface DashboardNavSection {
  label: 'Today' | 'Runs' | 'Builds' | 'Party' | 'Discover'
  icon: LucideIcon
  items: readonly DashboardNavItem[]
}

export const dashboardNavigation: readonly DashboardNavSection[] = [
  {
    label: 'Today',
    icon: LayoutDashboard,
    items: [
      {
        label: 'Today',
        to: '/dashboard',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: 'Party',
    icon: Users,
    items: [
      {
        label: 'Members',
        to: '/dashboard/members',
        icon: Users,
      },
      {
        label: 'Find a party',
        to: workspaceFinderBase,
        icon: Search,
      },
    ],
  },
  {
    label: 'Runs',
    icon: Target,
    items: [
      {
        label: 'Strategies',
        to: '/dashboard/strategies',
        icon: Target,
      },
      {
        label: 'Economy',
        to: '/dashboard/economy',
        icon: TrendingUp,
      },
    ],
  },
  {
    label: 'Builds',
    icon: Sparkles,
    items: [
      {
        label: 'Analysis',
        to: '/dashboard/analysis',
        icon: Sparkles,
      },
      {
        label: 'Gear Planning',
        to: '/dashboard/gear',
        icon: Sword,
      },
    ],
  },
  {
    label: 'Discover',
    icon: Compass,
    items: [
      {
        label: 'Directory',
        to: '/dashboard/search',
        icon: Search,
      },
      {
        label: 'Services',
        to: '/dashboard/services',
        icon: Handshake,
      },
    ],
  },
] as const

export const dashboardNavigationWithHistory: readonly DashboardNavSection[] = dashboardNavigation.map(
  (section) => section.label === 'Runs'
    ? { ...section, items: [{ label: 'Party runs', to: '/dashboard/runs', icon: History }, ...section.items] }
    : section,
)

export function isDashboardNavItemActive(pathname: string, item: DashboardNavItem) {
  if (item.to === '/dashboard') return pathname === '/dashboard' || pathname === '/dashboard/'
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
}

export function isDashboardSectionActive(pathname: string, section: DashboardNavSection) {
  return section.items.some((item) => isDashboardNavItemActive(pathname, item))
}
