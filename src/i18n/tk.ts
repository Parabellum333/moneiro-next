import type { TFunction } from 'i18next'

/**
 * Translate a key that is only known at runtime (e.g. a Zod or auth error key
 * carried as a plain string). The typed `t()` only accepts literal keys, so we
 * narrow the signature here in one guarded place.
 */
export function tk(t: TFunction, key: string): string {
  return (t as unknown as (k: string) => string)(key)
}
