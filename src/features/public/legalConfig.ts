/**
 * Etapa 8C — the single source of truth for every legal-document fact that
 * isn't page-specific prose: operator identity, the one unified contact
 * address, and the draft/final publication state. `docs/public-site-and-legal.md`
 * § 6 recorded the human decisions this resolves; changing any of these
 * values means re-reading that record, not editing a page component.
 *
 * `docStatus`/`effectiveDate`/`docVersion` are deliberately still "not yet
 * effective" — the real launch date belongs to Etapa 12 (the actual public
 * deploy), not to this etapa. Nothing here invents a date. A future etapa
 * flips `docStatus` to `'final'` and sets a real `effectiveDate` in this one
 * place; every page that shows the pre-launch banner or an effective-date
 * string reads from here, so there is exactly one flag to flip, not seven
 * pages to hunt through.
 */
export const legalConfig = {
  operatorName: 'Andrei Teleaga',
  operatorType: 'individual' as const,
  operatorCountry: 'Republic of Moldova',

  /** One address for support, privacy/data-rights requests, and general contact. */
  contactEmail: 'moneiro@moneiro.app',
  /** A target, not a contractually guaranteed SLA — worded as such everywhere it's shown. */
  supportResponseTarget: { businessDays: 5 },

  minimumAge: 18,
  availability: 'international, where the service and payments are legally and technically permitted',

  governingLaw: 'Republic of Moldova',
  domain: 'moneiro.app',

  /** English is authoritative if EN/RO legal text ever conflict; RO is an informative translation. */
  primaryLegalLanguage: 'en' as const,

  refund: {
    windowDays: 14,
  },

  /** Deletion tombstone retention — see docs/data-lifecycle.md § "The tombstone". */
  deletionTombstoneMaxDays: 90,

  /**
   * `'draft'` until a human flips this to `'final'` at real publication
   * (Etapa 12). `effectiveDate`/`docVersion` stay `null` until that same
   * moment — never a guessed date, never an incrementing version with no
   * real release behind it.
   */
  docStatus: 'draft' as 'draft' | 'final',
  effectiveDate: null as string | null,
  docVersion: null as number | null,
} as const

export type LegalConfig = typeof legalConfig
