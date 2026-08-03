import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 8C.1 — a real inconsistency was found and fixed: the authoritative
 * docs (`docs/public-site-and-legal.md` § 6 item 15, `docs/data-lifecycle.md`
 * § 5/§ 8) described billing-row retention after account deletion as an
 * open decision, while the real runtime (confirmed directly against
 * `finalize_account_deletion()` and the billing tables' own FKs,
 * `supabase/migrations/20260802093606_add_account_deletion_backend.sql`)
 * already hard-deletes billing rows with the rest of the household, and
 * `/privacy`'s own content already described that accurately. This file
 * pins the reconciled state so the two can never silently drift apart
 * again — a static text check on the authoritative docs themselves, the
 * same "read the source of truth directly" pattern
 * `src/lib/supabase/migration.test.ts` already uses for SQL.
 */

const dataLifecycle = readFileSync(resolve(process.cwd(), 'docs/data-lifecycle.md'), 'utf8')
const publicSiteAndLegal = readFileSync(resolve(process.cwd(), 'docs/public-site-and-legal.md'), 'utf8')
const launchRoadmap = readFileSync(resolve(process.cwd(), 'docs/launch-roadmap.md'), 'utf8')

describe('billing-retention policy — authoritative docs no longer disagree with the runtime', () => {
  it('docs/data-lifecycle.md § 5 marks the old pseudonymize-and-retain recommendation as superseded, not current policy', () => {
    expect(dataLifecycle).toMatch(/Superseded by Etapa 8C\.1/)
    expect(dataLifecycle).toMatch(/~~\*\*Recommendation, not a decision\*\*: billing\/subscription history/)
  })

  it('docs/data-lifecycle.md § 5 states the real, approved policy: 0-day billing-row retention', () => {
    expect(dataLifecycle).toMatch(/RESOLVED \(Etapa 8C\.1\)/)
    expect(dataLifecycle).toMatch(/Retention for\s*\n?>?\s*personal billing rows is 0 days/)
  })

  it('docs/data-lifecycle.md § 8 item 3 is marked resolved, not open', () => {
    const item3 = dataLifecycle.slice(dataLifecycle.indexOf('## 8. Human decisions required'))
    expect(item3).toMatch(/~~\*\*Billing retention duration\*\*/)
    expect(item3).toMatch(/RESOLVED \(Etapa 8C\.1\)/)
    expect(item3).not.toMatch(/3\. \*\*Billing retention duration\*\*.*Still open/s)
  })

  it('docs/public-site-and-legal.md § 6 item 15 is marked resolved, not "still open"', () => {
    const section6 = publicSiteAndLegal.slice(
      publicSiteAndLegal.indexOf('## 6. Human decisions required'),
      publicSiteAndLegal.indexOf('## 7. Plan for Etapa 8B'),
    )
    expect(section6).toMatch(/15\. ~~/)
    expect(section6).toMatch(/RESOLVED \(Etapa 8C\.1\)/)
    expect(section6).not.toMatch(/Item 15 \(billing retention\) is\s*\n?unaffected by this etapa and stays open/)
  })

  it('docs/public-site-and-legal.md § 9.5 (remaining launch gates) no longer lists billing retention as a gate', () => {
    const gates = publicSiteAndLegal.slice(
      publicSiteAndLegal.indexOf('### 9.5 Gates still remaining'),
      publicSiteAndLegal.indexOf('## 10. Acceptance criteria'),
    )
    expect(gates).not.toMatch(/\*\*Billing-retention duration\*\*.*still open/)
    expect(gates.replace(/\s+/g, ' ')).toMatch(/Not a gate.*billing-retention duration.*resolved in Etapa 8C\.1/)
  })

  it('docs/public-site-and-legal.md never claims every one of the 15 decisions is uniformly "resolved" without distinguishing policy-only vs. pending-value vs. genuinely-open gates', () => {
    expect(publicSiteAndLegal).toMatch(/two different kinds of "open" must not be\s*\nconflated/)
    expect(publicSiteAndLegal).toMatch(/This document does not claim "all decisions are resolved"/)
  })

  it('docs/launch-roadmap.md no longer presents billing-retention duration as a currently-open decision', () => {
    // The Etapa 8A/7C.2d "Rezultat" entries are historical point-in-time
    // records and are deliberately left untouched — this checks only the
    // LIVE status narrative near the end of the file.
    const liveStatus = launchRoadmap.slice(launchRoadmap.indexOf('## 8. Next immediately-implementable gate'))
    expect(liveStatus).toMatch(/resolved \(Etapa 8C\.1\)/i)
    expect(liveStatus).not.toMatch(/still-open\s*\nbilling-retention-duration decision.*remains open and\s*\nunaffected/)
  })
})

describe('Privacy Policy content — billing rows vs. the deletion tombstone stay clearly distinct', () => {
  const en = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en/public.ts'), 'utf8')
  const ro = readFileSync(resolve(process.cwd(), 'src/i18n/locales/ro/public.ts'), 'utf8')

  it.each([
    { lang: 'en', source: en },
    { lang: 'ro', source: ro },
  ])('$lang retention section never claims Moneiro retains/pseudonymizes billing rows after deletion', ({ source }) => {
    const retentionBody = /sectionRetentionBody: '([^]*?)',\n/.exec(source)?.[1] ?? ''
    expect(retentionBody.length).toBeGreaterThan(0)
    expect(retentionBody.toLowerCase()).not.toMatch(/pseudonymiz|pseudonimiz/)
    expect(retentionBody.toLowerCase()).not.toMatch(/retain.*billing|billing.*retain|reținem.*facturare|facturare.*reținem/)
  })

  it.each([
    { lang: 'en', source: en },
    { lang: 'ro', source: ro },
  ])('$lang retention section describes the tombstone as time-boxed and PII-free, and Lemon Squeezy retention as independent', ({ source }) => {
    const retentionBody = /sectionRetentionBody: '([^]*?)',\n/.exec(source)?.[1] ?? ''
    expect(retentionBody).toContain('{{tombstoneDays}}')
    expect(retentionBody.toLowerCase()).toMatch(/independent/)
  })
})
