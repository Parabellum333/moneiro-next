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

/** The seven approved app sections, in their locked desktop order. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'today', path: '/app/today', labelKey: 'today', icon: CalendarDays },
  { id: 'money', path: '/app/money', labelKey: 'money', icon: Wallet },
  { id: 'plans', path: '/app/plans', labelKey: 'plans', icon: Target },
  {
    id: 'documents',
    path: '/app/documents',
    labelKey: 'documents',
    icon: FileText,
  },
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

/**
 * Not part of `NAV_ITEMS` by design (the fixed 7-item desktop order,
 * unchanged by Gate 7a per Gate 3a §8) — consumed directly by `Sidebar`
 * (desktop reachability) and `MOBILE_MENU` (the More sheet).
 */
export const HELP_ITEM: NavItem = {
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
 * Mobile bottom bar — Gate 3a §17 decision 2 (OWNER APPROVED): exactly four
 * persistent destinations (Today, Money, Plans, Settings) plus the central
 * Add button — never a fifth. `Moneiro AI` no longer occupies a bottom-bar
 * slot; it remains fully reachable from `MOBILE_MENU` below. `settings` is
 * always exactly four items, in every build.
 */
export const MOBILE_PRIMARY: NavItem[] = [byId('today'), byId('money')]
export const MOBILE_SECONDARY: NavItem[] = [byId('plans'), byId('settings')]

/**
 * Destinations reached from the header menu sheet (mobile) — Gate 3a §17
 * decision 2: Documents, Reports, Moneiro AI, Help. `settings` moved out of
 * this list into the primary bar above; it is intentionally not duplicated
 * here.
 */
export const MOBILE_MENU: NavItem[] = [
  byId('documents'),
  byId('reports'),
  byId('ai'),
  HELP_ITEM,
]
