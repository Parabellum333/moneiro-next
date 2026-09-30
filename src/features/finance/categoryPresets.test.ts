import { describe, expect, it } from 'vitest'
import en from '@/i18n/locales/en/money'
import ro from '@/i18n/locales/ro/money'
import { CATEGORY_PRESETS, missingFromPreset, PRESET_IDS } from './categoryPresets'

/** Track C, CI-C9 — ready-made category sets. */

const names = en.presets.names as Record<string, string>
const nameOf = (key: string) => names[key] ?? ''

describe('category presets', () => {
  it('every preset name is translated in both languages', () => {
    for (const id of PRESET_IDS) {
      for (const item of CATEGORY_PRESETS[id]) {
        expect((en.presets.names as Record<string, string>)[item.nameKey]).toBeTruthy()
        expect((ro.presets.names as Record<string, string>)[item.nameKey]).toBeTruthy()
      }
    }
  })

  it('skips categories the household already has, in any case', () => {
    const missing = missingFromPreset(CATEGORY_PRESETS.student, [{ name: 'public TRANSPORT' }, { name: null }], nameOf)
    expect(missing.map((m) => m.name)).not.toContain('Public transport')
    expect(missing).toHaveLength(CATEGORY_PRESETS.student.length - 1)
    expect(missing.find((m) => m.name === 'Scholarship')?.kind).toBe('income')
  })

  it('adds nothing a second time', () => {
    const first = missingFromPreset(CATEGORY_PRESETS.family, [], nameOf)
    expect(missingFromPreset(CATEGORY_PRESETS.family, first, nameOf)).toEqual([])
  })
})
