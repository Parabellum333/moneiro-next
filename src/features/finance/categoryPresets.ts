import type { CategoryKind, CategoryView } from './model'

/**
 * Track C, CI-C9 — ready-made category sets (student, family, freelancer).
 *
 * A set adds ordinary custom categories, named in the language the person is
 * using when they add it. Categories the household already has (same name,
 * any case) are skipped, so adding a set twice changes nothing. Nothing is
 * deleted or renamed; each category can be archived later like any other.
 */

export type PresetId = 'student' | 'family' | 'freelancer'

export interface PresetCategory {
  /** Translation key under `money:presets.names`. */
  nameKey: string
  kind: CategoryKind
}

export const CATEGORY_PRESETS: Readonly<Record<PresetId, readonly PresetCategory[]>> = {
  student: [
    { nameKey: 'dorm', kind: 'expense' },
    { nameKey: 'studyBooks', kind: 'expense' },
    { nameKey: 'publicTransport', kind: 'expense' },
    { nameKey: 'goingOut', kind: 'expense' },
    { nameKey: 'scholarship', kind: 'income' },
    { nameKey: 'familySupport', kind: 'income' },
  ],
  family: [
    { nameKey: 'childcare', kind: 'expense' },
    { nameKey: 'kidsClothes', kind: 'expense' },
    { nameKey: 'kidsActivities', kind: 'expense' },
    { nameKey: 'gifts', kind: 'expense' },
    { nameKey: 'childAllowance', kind: 'income' },
  ],
  freelancer: [
    { nameKey: 'equipment', kind: 'expense' },
    { nameKey: 'taxesContributions', kind: 'expense' },
    { nameKey: 'accounting', kind: 'expense' },
    { nameKey: 'coworking', kind: 'expense' },
    { nameKey: 'clientFees', kind: 'income' },
  ],
}

export const PRESET_IDS: readonly PresetId[] = ['student', 'family', 'freelancer']

export interface NamedPresetCategory {
  name: string
  kind: CategoryKind
}

/** The set's categories, named, minus the ones the household already has. */
export function missingFromPreset(
  preset: readonly PresetCategory[],
  existing: readonly Pick<CategoryView, 'name'>[],
  nameOf: (nameKey: string) => string,
): NamedPresetCategory[] {
  const taken = new Set(
    existing.map((c) => (c.name ?? '').trim().toLocaleLowerCase()).filter((n) => n !== ''),
  )
  const result: NamedPresetCategory[] = []
  for (const item of preset) {
    const name = nameOf(item.nameKey).trim()
    const folded = name.toLocaleLowerCase()
    if (name === '' || taken.has(folded)) continue
    taken.add(folded)
    result.push({ name, kind: item.kind })
  }
  return result
}
