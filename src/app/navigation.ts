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
import { receiptScanEnabled, showPlaceholderPages } from '@/lib/env'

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

/** The seven required app sections, in order — unfiltered. */
const ALL_NAV_ITEMS: NavItem[] = [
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

/**
 * Etapa 7B.1 — no nav entry should ever promise a page that isn't real in
 * this build: Reports/AI are still `PagePlaceholder` stubs (hidden unless
 * `showPlaceholderPages`, i.e. dev server or Vitest); Documents is real only
 * behind its existing `receiptScanEnabled` flag. Pure and exported so the
 * filtering logic is directly unit-testable without env mocking — `NAV_ITEMS`
 * below is just this applied once with the real build flags.
 */
export function filterNavItemsForBuild(
  items: NavItem[],
  flags: { showPlaceholderPages: boolean; receiptScanEnabled: boolean },
): NavItem[] {
  return items.filter((item) => {
    if (item.id === 'documents') return flags.receiptScanEnabled
    if (item.id === 'reports' || item.id === 'ai') return flags.showPlaceholderPages
    return true
  })
}

/** Full desktop navigation, in order — filtered for the current build. */
export const NAV_ITEMS: NavItem[] = filterNavItemsForBuild(ALL_NAV_ITEMS, {
  showPlaceholderPages,
  receiptScanEnabled,
})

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

/** Empty array when `id` was filtered out of `NAV_ITEMS` for this build, otherwise a single-item array — spread into place so a hidden item leaves no gap. */
const maybeById = (id: string): NavItem[] => {
  const item = NAV_ITEMS.find((n) => n.id === id)
  return item ? [item] : []
}

/**
 * Mobile bottom bar — up to five positions: two primary destinations, the
 * central Add button, then up to two secondary destinations. No "More" here.
 * Fewer than five when AI is hidden for this build (7B.1) — the bar still
 * lays out correctly with fewer items.
 */
export const MOBILE_PRIMARY: NavItem[] = [byId('today'), byId('money')]
export const MOBILE_SECONDARY: NavItem[] = [byId('plans'), ...maybeById('ai')]

/** Destinations reached from the header menu sheet (mobile). */
export const MOBILE_MENU: NavItem[] = [
  ...maybeById('documents'),
  ...maybeById('reports'),
  byId('settings'),
  HELP_ITEM,
]
