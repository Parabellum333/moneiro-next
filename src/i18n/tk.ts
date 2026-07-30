import type { TFunction } from 'i18next'

/**
 * Translate a key that is only known at runtime (e.g. a Zod or auth error key
 * carried as a plain string). The typed `t()` only accepts literal keys, so we
 * narrow the signature here in one guarded place. `options` is passed through
 * untouched (interpolation values, `count` for pluralization, …) — Etapa
 * 6A.3b added this so a runtime-selected key (e.g. picking the right
 * PlanLimitDialog unit key per feature) can still interpolate.
 */
export function tk(
  t: TFunction,
  key: string,
  options?: Record<string, unknown>,
): string {
  return (t as unknown as (k: string, o?: Record<string, unknown>) => string)(key, options)
}
