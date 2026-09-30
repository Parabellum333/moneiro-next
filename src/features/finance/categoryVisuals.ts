import type { LucideIcon } from 'lucide-react'
import {
  Baby,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  CircleEllipsis,
  Coffee,
  Dumbbell,
  Film,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Music,
  PawPrint,
  PiggyBank,
  Plane,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Utensils,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react'
import type { CategoryView } from './model'

/**
 * Track C, CI-C10 — category icons and colours.
 *
 * The keys mirror the database allowlists (migration
 * 20260930180000_category_visuals.sql). A category without a stored choice
 * gets a default derived from its system key, so every seeded category has a
 * sensible look from day one. The icon is decorative: the category's name is
 * always shown next to it, so colour never carries meaning on its own.
 */

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart,
  utensils: Utensils,
  car: Car,
  home: Home,
  zap: Zap,
  'heart-pulse': HeartPulse,
  'shopping-bag': ShoppingBag,
  film: Film,
  'graduation-cap': GraduationCap,
  plane: Plane,
  receipt: Receipt,
  'circle-ellipsis': CircleEllipsis,
  briefcase: Briefcase,
  gift: Gift,
  wallet: Wallet,
  coffee: Coffee,
  baby: Baby,
  'paw-print': PawPrint,
  dumbbell: Dumbbell,
  smartphone: Smartphone,
  shirt: Shirt,
  fuel: Fuel,
  bus: Bus,
  'piggy-bank': PiggyBank,
  landmark: Landmark,
  music: Music,
  'book-open': BookOpen,
  wrench: Wrench,
}

export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICONS)

/** Soft background + strong foreground per colour key (contrast-checked tokens). */
export const CATEGORY_COLORS: Record<string, string> = {
  cobalt: 'bg-blue-100 text-blue-800',
  turquoise: 'bg-teal-100 text-teal-800',
  amber: 'bg-amber-100 text-amber-900',
  coral: 'bg-orange-100 text-orange-900',
  violet: 'bg-violet-100 text-violet-800',
  green: 'bg-green-100 text-green-800',
  slate: 'bg-slate-100 text-slate-800',
  rose: 'bg-rose-100 text-rose-800',
}

export const CATEGORY_COLOR_KEYS = Object.keys(CATEGORY_COLORS)

const DEFAULT_ICON_BY_KEY: Record<string, string> = {
  salary: 'briefcase',
  business: 'landmark',
  gifts: 'gift',
  other_income: 'wallet',
  groceries: 'shopping-cart',
  dining: 'utensils',
  transport: 'car',
  housing: 'home',
  utilities: 'zap',
  health: 'heart-pulse',
  shopping: 'shopping-bag',
  entertainment: 'film',
  education: 'graduation-cap',
  travel: 'plane',
  fees: 'receipt',
  other_expense: 'circle-ellipsis',
}

const DEFAULT_COLOR_BY_KEY: Record<string, string> = {
  salary: 'green',
  business: 'green',
  gifts: 'rose',
  other_income: 'turquoise',
  groceries: 'green',
  dining: 'coral',
  transport: 'cobalt',
  housing: 'violet',
  utilities: 'amber',
  health: 'rose',
  shopping: 'coral',
  entertainment: 'violet',
  education: 'cobalt',
  travel: 'turquoise',
  fees: 'slate',
  other_expense: 'slate',
}

export interface CategoryVisual {
  icon: string
  color: string
}

export type CategoryVisualSource = Pick<CategoryView, 'key' | 'kind'> & { icon?: string | null; color?: string | null }

export function categoryVisual(category: CategoryVisualSource): CategoryVisual {
  const icon =
    (category.icon && CATEGORY_ICONS[category.icon] ? category.icon : null) ??
    (category.key ? DEFAULT_ICON_BY_KEY[category.key] : undefined) ??
    (category.kind === 'income' ? 'wallet' : 'circle-ellipsis')
  const color =
    (category.color && CATEGORY_COLORS[category.color] ? category.color : null) ??
    (category.key ? DEFAULT_COLOR_BY_KEY[category.key] : undefined) ??
    (category.kind === 'income' ? 'green' : 'slate')
  return { icon, color }
}
