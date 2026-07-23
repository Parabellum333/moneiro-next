import { configSignature } from './profileMapping'
import type { ProfileConfig } from './profileMapping'

/**
 * Pure planning for the one-time localStorage → DB profile migration. The server
 * is the source of truth: a local profile is skipped when the server already has
 * one with the same name or the same configuration signature (and duplicates
 * within the local set collapse too). Nothing is deleted here — the caller
 * removes a local profile only after its server copy is created.
 */

export interface LocalProfileView {
  id: string
  name: string
  config: ProfileConfig
}

export interface ServerProfileView {
  name: string
  config: ProfileConfig
}

export interface SyncPlan {
  toCreate: LocalProfileView[]
  duplicates: LocalProfileView[]
}

export function planProfileSync(local: LocalProfileView[], server: ServerProfileView[]): SyncPlan {
  const serverNames = new Set(server.map((s) => s.name.trim().toLowerCase()))
  const serverSigs = new Set(server.map((s) => configSignature(s.config)))
  const seenSig = new Set<string>()
  const toCreate: LocalProfileView[] = []
  const duplicates: LocalProfileView[] = []
  for (const l of local) {
    const sig = configSignature(l.config)
    if (serverNames.has(l.name.trim().toLowerCase()) || serverSigs.has(sig) || seenSig.has(sig)) {
      duplicates.push(l)
    } else {
      toCreate.push(l)
      seenSig.add(sig)
    }
  }
  return { toCreate, duplicates }
}
