import {
  Sparkles,
  CalendarDays,
  Wallet,
  Target,
  FileText,
  BarChart3,
  Settings,
  LifeBuoy,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type navigationEn from '@/i18n/locales/en/navigation'

/** A key under the `navigation` i18n namespace. */
type NavLabelKey = keyof typeof navigationEn

export interface NavItem {
  id: string
  path: string
  labelKey: NavLabelKey
  /** Shorter label for the compact mobile bar; falls back to `labelKey`. */
  shortLabelKey?: NavLabelKey
  icon: LucideIcon
}

/** Full desktop navigation, in order (the seven required app sections). */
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

const HELP_ITEM: NavItem = {
  id: 'help',
  path: '/app/help',
  labelKey: 'help',
  icon: LifeBuoy,
}

const byId = (id: string): NavItem => {
  const item = NAV_ITEMS.find((n) => n.id === id)
  if (!item) throw new Error(`Unknown nav item: ${id}`)
  return item
}

/**
 * Mobile bottom bar — exactly five positions: two primary destinations, the
 * central Add button, then two secondary destinations. No "More" here.
 */
export const MOBILE_PRIMARY: NavItem[] = [byId('today'), byId('money')]
export const MOBILE_SECONDARY: NavItem[] = [byId('plans'), byId('ai')]

/** Destinations reached from the header menu sheet (mobile). */
export const MOBILE_MENU: NavItem[] = [
  byId('documents'),
  byId('reports'),
  byId('settings'),
  HELP_ITEM,
]
