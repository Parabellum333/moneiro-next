/**
 * Etapa 8B — public-site facts that are explicitly PRODUCT/LEGAL decisions,
 * not implementation details. `docs/public-site-and-legal.md` § 6 lists the
 * exact human decisions each of these is blocked on; none may be invented
 * here. Every value stays `null` (rendered as an honest "not yet published"
 * state, never a fabricated address/date) until Etapa 8C sets the real one
 * after the decision is actually made.
 */
export const publicConfig = {
  /** § 6 item 3. General support contact — null until decided. */
  supportEmail: null as string | null,
  /** § 6 item 4. Privacy/data-rights contact — null until decided (may end up equal to supportEmail). */
  privacyEmail: null as string | null,
  /** § 6 item 9. e.g. "within 2 business days" — null until decided. */
  supportResponseTime: null as string | null,
} as const
