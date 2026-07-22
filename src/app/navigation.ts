import {
  Sparkles,
  CalendarDays,
  Wallet,
  Target,
  FileText,
  BarChart3,
  Settings,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Dictionary } from '@/i18n/locales/ro'

/** A key under the `nav` dictionary namespace. */
type NavLabelKey = keyof Dictionary['nav']

export interface NavItem {
  id: string
  path: string
  labelKey: NavLabelKey
  /** Shorter label for the compact mobile bar; falls back to `labelKey`. */
  shortLabelKey?: NavLabelKey
  icon: LucideIcon
}

/** Full desktop navigation, in order. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'today', path: '/app/today', labelKey: 'today', icon: CalendarDays },
  { id: 'money', path: '/app/money', labelKey: 'money', icon: Wallet },
  { id: 'plans', path: '/app/plans', labelKey: 'plans', icon: Target },
  { id: 'documents', path: '/app/documents', labelKey: 'documents', icon: FileText },
  { id: 'reports', path: '/app/reports', labelKey: 'reports', icon: BarChart3 },
  {
    id: 'ai',
    path: '/app/ai',
    labelKey: 'ai',
    shortLabelKey: 'aiShort',
    icon: Sparkles,
  },
  { id: 'settings', path: '/app/settings', labelKey: 'settings', icon: Settings },
]

const byId = (id: string): NavItem => {
  const item = NAV_ITEMS.find((n) => n.id === id)
  if (!item) throw new Error(`Unknown nav item: ${id}`)
  return item
}

/** Primary items shown directly in the mobile bottom bar (Add sits between). */
export const MOBILE_PRIMARY: NavItem[] = [byId('today'), byId('money')]
export const MOBILE_SECONDARY: NavItem[] = [byId('plans'), byId('ai')]

/** Items grouped under the mobile "More" sheet. */
export const MOBILE_MORE: NavItem[] = [
  byId('documents'),
  byId('reports'),
  byId('settings'),
]
