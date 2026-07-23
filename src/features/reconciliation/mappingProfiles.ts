import type { CsvMapping } from './parsers/csv'

/**
 * CSV mapping profiles, stored LOCALLY (localStorage) only. They remember the
 * column mapping + parsing options for a bank layout so a repeat import is quick.
 * They never contain credentials, account numbers or any statement data — only
 * the shape of the columns. Local-only by design (no sync, no server row).
 */

const KEY = 'moneiro:csv-profiles:v1'

export interface MappingProfile {
  id: string
  name: string
  mapping: CsvMapping
}

export function loadProfiles(): MappingProfile[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as MappingProfile[]) : []
  } catch {
    return []
  }
}

export function saveProfile(name: string, mapping: CsvMapping): MappingProfile[] {
  const profiles = loadProfiles()
  const id = crypto.randomUUID()
  const next = [...profiles.filter((p) => p.name !== name), { id, name, mapping }]
  persist(next)
  return next
}

export function deleteProfile(id: string): MappingProfile[] {
  const next = loadProfiles().filter((p) => p.id !== id)
  persist(next)
  return next
}

function persist(profiles: MappingProfile[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profiles))
  } catch {
    // Storage may be unavailable (private mode); profiles are best-effort.
  }
}
