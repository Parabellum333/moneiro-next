export interface PublicNavItem {
  id: string
  path: string
  /**
   * The full `public` namespace key (e.g. `'nav.pricing'`), not just the
   * `nav` sub-key — composing this at the `t()` call site via a template
   * literal (`` `nav.${item.labelKey}` ``) crashes this project's TS
   * compiler version on i18next's overloaded `t()` signature, so the full
   * key is stored here instead.
   */
  labelKey: 'nav.pricing' | 'nav.security' | 'nav.contact' | 'nav.privacy' | 'nav.terms' | 'nav.refund'
}

/** Header nav — the three pages a visitor evaluating the product needs. */
export const PUBLIC_HEADER_NAV: PublicNavItem[] = [
  { id: 'pricing', path: '/pricing', labelKey: 'nav.pricing' },
  { id: 'security', path: '/security', labelKey: 'nav.security' },
  { id: 'contact', path: '/contact', labelKey: 'nav.contact' },
]

/** Footer nav — every public route, including the three legal-draft pages the header omits. */
export const PUBLIC_FOOTER_NAV: PublicNavItem[] = [
  { id: 'pricing', path: '/pricing', labelKey: 'nav.pricing' },
  { id: 'security', path: '/security', labelKey: 'nav.security' },
  { id: 'contact', path: '/contact', labelKey: 'nav.contact' },
  { id: 'privacy', path: '/privacy', labelKey: 'nav.privacy' },
  { id: 'terms', path: '/terms', labelKey: 'nav.terms' },
  { id: 'refund', path: '/refund', labelKey: 'nav.refund' },
]
