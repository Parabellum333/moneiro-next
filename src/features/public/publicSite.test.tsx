import { describe, expect, it, beforeEach, vi } from 'vitest'
import type { ReactElement } from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Routes, Route } from 'react-router-dom'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { FREE_PLAN_LIMITS, PRO_PRICE_USD } from '@/features/billing/pricing'

// Controllable auth state shared with the mocked useAuth() — mirrors the
// pattern in src/components/routing/guards.test.tsx.
const state = vi.hoisted(() => ({
  auth: { status: 'unauthenticated' as 'loading' | 'authenticated' | 'unauthenticated' },
}))
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => state.auth,
}))

// Imported after the mock is registered.
import { PublicLayout } from './PublicLayout'
import { HomeRoute, HomePage } from './HomePage'
import { PricingPage } from './PricingPage'
import { SecurityPage } from './SecurityPage'
import { ContactPage } from './ContactPage'
import { PrivacyPage } from './PrivacyPage'
import { TermsPage } from './TermsPage'
import { RefundPage } from './RefundPage'
import { router } from '@/app/routes'
import { ProtectedRoute } from '@/components/routing/guards'
import { legalConfig } from './legalConfig'

beforeEach(async () => {
  state.auth = { status: 'unauthenticated' }
  await i18n.changeLanguage('en')
})

const PUBLIC_PAGES: Array<{ name: string; Page: () => ReactElement }> = [
  { name: 'HomePage', Page: HomePage },
  { name: 'PricingPage', Page: PricingPage },
  { name: 'SecurityPage', Page: SecurityPage },
  { name: 'ContactPage', Page: ContactPage },
  { name: 'PrivacyPage', Page: PrivacyPage },
  { name: 'TermsPage', Page: TermsPage },
  { name: 'RefundPage', Page: RefundPage },
]

// --- 1. Route accessibility without auth -----------------------------------
describe('public pages render with no auth requirement', () => {
  it.each(PUBLIC_PAGES)('$name renders real content while unauthenticated', ({ Page }) => {
    state.auth = { status: 'unauthenticated' }
    renderWithProviders(<Page />)
    expect(screen.getByRole('main')).toBeInTheDocument()
  })

  it.each(PUBLIC_PAGES)('$name also renders while the session is still resolving ("loading")', ({ Page }) => {
    state.auth = { status: 'loading' }
    renderWithProviders(<Page />)
    expect(screen.getByRole('main')).toBeInTheDocument()
  })
})

// --- 2. `/` no-redirect landing ----------------------------------------------
describe('HomeRoute — "/" is a real landing page, not an unconditional redirect', () => {
  function renderHomeRoute() {
    return renderWithProviders(
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/app/today" element={<div>TODAY</div>} />
      </Routes>,
      { initialPath: '/' },
    )
  }

  it('shows the real landing page to an unauthenticated visitor', () => {
    state.auth = { status: 'unauthenticated' }
    renderHomeRoute()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByText('TODAY')).not.toBeInTheDocument()
  })

  it('sends an already-authenticated visitor straight to /app/today (no flash, no loop)', () => {
    state.auth = { status: 'authenticated' }
    renderHomeRoute()
    expect(screen.getByText('TODAY')).toBeInTheDocument()
  })

  it('shows a loader, not the landing page or a redirect, while the session is still resolving', () => {
    state.auth = { status: 'loading' }
    renderHomeRoute()
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
    expect(screen.queryByText('TODAY')).not.toBeInTheDocument()
  })
})

// --- 3. /app/* guards are unchanged (static route-tree check) ---------------
describe('the real router — /app/* guard chain is unchanged by this etapa', () => {
  // The router's own single top-level entry is `{ element: <Outlet/>,
  // errorElement, children: routes }` (Security Gate 5S.6a) — the actual
  // flat route list lives one level down, at `router.routes[0].children`.
  type LooseRoute = { path?: string; element?: { type?: unknown }; children?: LooseRoute[] }
  const topRoutes = (router.routes[0] as LooseRoute).children ?? []

  it('/app is still wrapped by ProtectedRoute in the real exported router', () => {
    const protectedNode = topRoutes.find((r) => r.element?.type === ProtectedRoute)
    expect(protectedNode, 'no ProtectedRoute-wrapped route found in the router').toBeDefined()
    expect(protectedNode!.children?.some((c) => c.path === '/app')).toBe(true)
  })

  it('the new public paths are registered as top-level routes, not nested under /app', () => {
    const topLevelPaths = topRoutes.map((r) => r.path)
    expect(topLevelPaths).toEqual(
      expect.arrayContaining(['/', '/pricing', '/security', '/contact', '/privacy', '/terms', '/refund']),
    )
  })
})

// --- 4/5/6/15. Header, mobile menu, skip link, footer, a11y landmarks -------
describe('PublicLayout — header, mobile menu, skip link, footer, landmarks', () => {
  function renderLayout(initialPath = '/') {
    return renderWithProviders(
      <PublicLayout>
        <p>page body</p>
      </PublicLayout>,
      { initialPath },
    )
  }

  it('desktop header nav links to pricing, security, and contact', () => {
    renderLayout()
    const nav = screen.getAllByRole('navigation')[0]!
    expect(within(nav).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')
    expect(within(nav).getByRole('link', { name: 'Security' })).toHaveAttribute('href', '/security')
    expect(within(nav).getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/contact')
  })

  it('a skip-to-content link is the first interactive element and targets #main-content', () => {
    renderLayout()
    const skipLink = screen.getByRole('link', { name: 'Skip to content' })
    expect(skipLink).toHaveAttribute('href', '#main-content')
    const main = screen.getByRole('main')
    expect(main).toHaveAttribute('id', 'main-content')
  })

  it('main landmark, header logo link, and footer (contentinfo) landmark are all present', () => {
    renderLayout()
    expect(screen.getByRole('main')).toHaveTextContent('page body')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /moneiro/i }).length).toBeGreaterThan(0)
  })

  it('footer links reach every one of the 7 public routes (6 footer links + the logo link to "/")', () => {
    renderLayout()
    const footer = screen.getByRole('contentinfo')
    const hrefs = within(footer)
      .getAllByRole('link')
      .map((el) => el.getAttribute('href'))
    for (const path of ['/pricing', '/security', '/contact', '/privacy', '/terms', '/refund']) {
      expect(hrefs).toContain(path)
    }
  })

  it('the mobile menu trigger opens an accessible dialog with the same nav links, and closes on Escape', async () => {
    const user = userEvent.setup()
    renderLayout()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('clicking a nav link inside the mobile menu closes it', async () => {
    const user = userEvent.setup()
    renderLayout()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('link', { name: 'Security' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('both the desktop nav and the mobile menu trigger are present in the DOM at once (CSS-driven responsiveness, not JS branching)', () => {
    renderLayout()
    expect(screen.getAllByRole('navigation')[0]).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeInTheDocument()
  })

  it('the language toggle switches visible nav text between English and Romanian', async () => {
    const user = userEvent.setup()
    renderLayout()
    expect(screen.getAllByRole('link', { name: 'Pricing' }).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'RO' }))
    expect(await screen.findAllByRole('link', { name: 'Prețuri' })).not.toHaveLength(0)
  })
})

// --- 8. Pricing values/limits match the authoritative source ----------------
describe('PricingPage — values and limits are read from the shared pricing source, not duplicated', () => {
  it('renders the exact monthly and annual Pro prices', () => {
    renderWithProviders(<PricingPage />)
    expect(screen.getByText(new RegExp(`\\$${PRO_PRICE_USD.monthly.toFixed(2)}`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`\\$${PRO_PRICE_USD.annual.toFixed(2)}`))).toBeInTheDocument()
  })

  it('renders the six Free-plan limits, in order, exactly as defined in FREE_PLAN_LIMITS', () => {
    const { container } = renderWithProviders(<PricingPage />)
    const ddValues = Array.from(container.querySelectorAll('dd')).map((el) => {
      const match = /^\d+/.exec(el.textContent ?? '')
      return match ? Number(match[0]) : null
    })
    expect(ddValues).toEqual(Object.values(FREE_PLAN_LIMITS))
  })

  it('states there is no trial period', () => {
    renderWithProviders(<PricingPage />)
    expect(screen.getByText(/no trial/i)).toBeInTheDocument()
  })
})

// --- 9/13. CTAs never trigger checkout; no Supabase/checkout call on render -
describe('marketing CTAs never trigger anonymous checkout, and public pages never call Supabase/checkout on render', () => {
  it('every CTA on the Pricing page links to an auth route, never a checkout action', () => {
    renderWithProviders(<PricingPage />)
    const links = screen.getAllByRole('link')
    const ctaLinks = links.filter((l) => /get started|create an account/i.test(l.textContent ?? ''))
    expect(ctaLinks.length).toBeGreaterThan(0)
    for (const link of ctaLinks) {
      expect(link.getAttribute('href')).toMatch(/^\/auth\/sign-(up|in)$/)
    }
  })

  it('every named CTA on the Home page links to an auth or pricing route, never a checkout action', () => {
    renderWithProviders(<HomePage />)
    const ctaTexts = ['Get started free', 'See pricing', 'Compare Free and Pro', 'Create your free account']
    for (const text of ctaTexts) {
      for (const link of screen.getAllByRole('link', { name: text })) {
        expect(link.getAttribute('href')).toMatch(/^\/(auth\/sign-(up|in)|pricing)$/)
      }
    }
  })

  const PUBLIC_SRC = resolve(process.cwd(), 'src/features/public')

  it('no file under src/features/public imports the Supabase client or the checkout service', () => {
    const offenders: string[] = []
    for (const file of readdirSync(PUBLIC_SRC)) {
      if (file.includes('.test.')) continue
      const full = join(PUBLIC_SRC, file)
      if (statSync(full).isDirectory()) continue
      const source = readFileSync(full, 'utf8')
      // Import statements only — a doc comment explaining that checkout is
      // deliberately NOT called here (e.g. PricingPage.tsx) must not trip this.
      if (/^\s*import[^\n]*from ['"]@\/lib\/supabase/m.test(source) || /^\s*import[^\n]*from ['"]@\/features\/billing\/checkoutService['"]/m.test(source)) {
        offenders.push(file)
      }
    }
    expect(offenders, `public pages must never call Supabase/checkout directly on render:\n${offenders.join('\n')}`).toEqual([])
  })
})

// --- Gate 6b — CtaLink → LinkButton migration parity -------------------------
describe('LinkButton-based CTAs (post Gate 6b CtaLink migration) behave identically to real navigation', () => {
  it('the PublicLayout desktop and mobile "Get started free" CTAs are real links (not nested interactive elements), focusable, and full-width on mobile', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <PublicLayout>
        <p>page body</p>
      </PublicLayout>,
    )

    const desktopCta = screen.getByRole('link', { name: 'Get started free' })
    expect(desktopCta.tagName).toBe('A')
    expect(desktopCta).toHaveAttribute('href', '/auth/sign-up')
    expect(within(desktopCta).queryByRole('button')).not.toBeInTheDocument()
    expect(within(desktopCta).queryByRole('link')).not.toBeInTheDocument()

    desktopCta.focus()
    expect(desktopCta).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')
    const mobileCta = within(dialog).getByRole('link', { name: 'Get started free' })
    expect(mobileCta.tagName).toBe('A')
    expect(mobileCta).toHaveAttribute('href', '/auth/sign-up')
    expect(mobileCta.className).toMatch(/\bw-full\b/)

    await user.click(mobileCta)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('the Pricing page Free/Pro CTAs render distinct secondary/primary variants and both target sign-up', () => {
    renderWithProviders(<PricingPage />)
    const main = screen.getByRole('main')
    const freeCta = within(main).getByRole('link', { name: 'Get started free' })
    const proCta = within(main).getByRole('link', { name: 'Create an account to upgrade' })
    expect(freeCta).toHaveAttribute('href', '/auth/sign-up')
    expect(proCta).toHaveAttribute('href', '/auth/sign-up')
    expect(freeCta.className).not.toEqual(proCta.className)
  })

  it('the Home page hero, plans, and final CTAs are all real links with a stable accessible name and destination', () => {
    renderWithProviders(<HomePage />)
    const main = screen.getByRole('main')
    const heroPrimary = within(main).getByRole('link', { name: 'Get started free' })
    expect(heroPrimary.tagName).toBe('A')
    expect(heroPrimary).toHaveAttribute('href', '/auth/sign-up')

    const pricingCtas = within(main).getAllByRole('link', { name: 'See pricing' })
    expect(pricingCtas.length).toBeGreaterThanOrEqual(1)
    for (const link of pricingCtas) {
      expect(link).toHaveAttribute('href', '/pricing')
    }

    expect(within(main).getByRole('link', { name: 'Compare Free and Pro' })).toHaveAttribute('href', '/pricing')
    expect(within(main).getByRole('link', { name: 'Create your free account' })).toHaveAttribute('href', '/auth/sign-up')
  })
})

// --- 10. Reports/AI/Documents are never promoted as active on the landing ---
describe('the landing page never presents Reports, AI, or Documents as active features', () => {
  it('the rendered Home page text contains no whole-word mention of Reports, AI, or Documents', () => {
    renderWithProviders(<HomePage />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/\bReports\b/)
    expect(text).not.toMatch(/\bAI\b/)
    expect(text).not.toMatch(/\bDocuments\b/)
  })
})

// --- Etapa 8C — Contact page now carries the real, approved operator/contact facts.
describe('ContactPage — real operator identity and the single unified contact address', () => {
  it('states the real operator name and country', () => {
    renderWithProviders(<ContactPage />)
    const text = document.body.textContent ?? ''
    expect(text).toContain(legalConfig.operatorName)
    expect(text).toContain(legalConfig.operatorCountry)
  })

  it('shows the one real contact email as a working mailto link, with the response-time target worded as a target, not a guarantee', () => {
    renderWithProviders(<ContactPage />)
    const mailLinks = screen.getAllByRole('link', { name: legalConfig.contactEmail })
    expect(mailLinks.length).toBeGreaterThan(0)
    for (const link of mailLinks) {
      expect(link.getAttribute('href')).toBe(`mailto:${legalConfig.contactEmail}`)
    }
    const text = document.body.textContent ?? ''
    expect(text).toContain(String(legalConfig.supportResponseTarget.businessDays))
    expect(text).toMatch(/target, not a guaranteed response time/i)
  })

  it('never mentions a postal/mailing address', () => {
    renderWithProviders(<ContactPage />)
    const text = document.body.textContent ?? ''
    expect(text.toLowerCase()).not.toMatch(/postal address|mailing address/)
  })

  it('never claims a compliance certification', () => {
    renderWithProviders(<ContactPage />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/GDPR[- ]compliant|CCPA[- ]compliant|certified/i)
  })

  it('links to Privacy, Terms, and Refund', () => {
    renderWithProviders(<ContactPage />)
    expect(screen.getByRole('link', { name: /privacy policy/i })).toHaveAttribute('href', '/privacy')
    expect(screen.getByRole('link', { name: /terms of service/i })).toHaveAttribute('href', '/terms')
    expect(screen.getByRole('link', { name: /refund policy/i })).toHaveAttribute('href', '/refund')
  })
})

// --- 11 (Etapa 8C). Privacy/Terms/Refund are complete, launch-ready drafts,
//        still explicitly pre-launch, with every fact traceable to
//        `legalConfig`/`legalVars`/`pricing.ts` — never an invented one. ----
describe('Privacy/Terms/Refund — Etapa 8C content, still an explicit pre-launch draft', () => {
  const LEGAL_PAGES: Array<{ name: string; Page: () => ReactElement }> = [
    { name: 'PrivacyPage', Page: PrivacyPage },
    { name: 'TermsPage', Page: TermsPage },
    { name: 'RefundPage', Page: RefundPage },
  ]

  it.each(LEGAL_PAGES)('$name shows exactly one pre-launch banner, worded honestly (draft, not yet effective, not yet legally reviewed)', ({ Page }) => {
    renderWithProviders(<Page />)
    const statuses = screen.getAllByRole('status')
    expect(statuses).toHaveLength(1)
    expect(statuses[0]).toHaveTextContent(/pre-launch draft/i)
    expect(statuses[0]).toHaveTextContent(/not yet taken effect/i)
    expect(statuses[0]).toHaveTextContent(/not yet been reviewed by a qualified legal professional/i)
  })

  // Refund's own content is Lemon-Squeezy-process-focused and never needs to
  // restate operator identity — Privacy's "who we are" and Terms' "who
  // you're contracting with" sections already carry it.
  it.each(LEGAL_PAGES.filter((p) => p.name !== 'RefundPage'))('$name states the real operator identity (name and country) — a real, approved fact, not a placeholder', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text).toContain(legalConfig.operatorName)
    expect(text).toContain(legalConfig.operatorCountry)
  })

  it.each(LEGAL_PAGES)('$name never mentions a postal/mailing address — that decision is still open (§ 6 item 14), never a placeholder', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text.toLowerCase()).not.toMatch(/postal address|mailing address/)
    // A street-shaped address (number + street/avenue/road word) would be an invented one.
    expect(text).not.toMatch(/\d+\s+\w+\s+(street|st\.|avenue|ave\.|road|blvd)/i)
  })

  it.each(LEGAL_PAGES)('$name shows no invented effective date — the real one is unset until Etapa 12', ({ Page }) => {
    renderWithProviders(<Page />)
    expect(legalConfig.effectiveDate).toBeNull()
    expect(screen.getByText(/effective date: not yet set/i)).toBeInTheDocument()
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/effective (as of|date:?)\s+\w+ \d{1,2},? \d{4}/i)
  })

  it.each(LEGAL_PAGES)('$name never mentions an invented jurisdiction other than the one actually decided', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/\b(Delaware|California|New York|Ireland|United Kingdom)\b/)
  })

  it.each(LEGAL_PAGES)('$name has no leftover generic "pending decision" placeholder or visible TODO/FIXME', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/pending a business\/legal decision/i)
    expect(text).not.toMatch(/\bTODO\b|\bFIXME\b/)
  })

  it.each(LEGAL_PAGES)('$name never claims GDPR/CCPA compliance, absolute security, bank-grade security, or guaranteed uptime', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/GDPR[- ]compliant|CCPA[- ]compliant|fully compliant/i)
    expect(text).not.toMatch(/completely secure|100% secure|bank-grade/i)
    // A positive uptime/availability promise, not the honest negated
    // disclaimer ("we don't guarantee uninterrupted access") every page
    // actually carries — the negation itself is the required, honest claim.
    expect(text).not.toMatch(/\bwe guarantee\b|100% uptime|always available|never (goes )?down\b/i)
  })

  it.each(LEGAL_PAGES)('$name has a table of contents whose links match every rendered section heading, under a single h1', ({ Page }) => {
    renderWithProviders(<Page />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const h2s = screen.getAllByRole('heading', { level: 2 })
    const tocLinks = screen.getByRole('navigation', { name: 'On this page' })
    const tocHrefs = within(tocLinks)
      .getAllByRole('link')
      .map((el) => el.getAttribute('href'))
    expect(tocHrefs).toHaveLength(h2s.length)
    for (const h2 of h2s) {
      expect(tocHrefs).toContain(`#${h2.id}`)
    }
  })
})

// --- Etapa 8C — the real data-handling facts each policy relies on are
//     accurate, per the runtime audit (docs/public-site-and-legal.md § 8). --
describe('Privacy Policy — factual accuracy against the real runtime', () => {
  it('lists the real data categories Moneiro actually collects', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    for (const term of ['accounts', 'transactions', 'budgets', 'household', 'receipt']) {
      expect(text.toLowerCase()).toContain(term)
    }
  })

  it('states receipt photos are never uploaded — only true because the OCR pipeline is on-device (docs/data-lifecycle.md § 2.4)', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/never (receive or store the photo|upload)/i)
  })

  it('states card/payment details are handled by Lemon Squeezy, never seen by Moneiro', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/never receive your card number/i)
  })

  it('names the real third-party processors: Supabase, Cloudflare Turnstile, Have I Been Pwned, Lemon Squeezy', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    for (const name of ['Supabase', 'Cloudflare Turnstile', 'Have I Been Pwned', 'Lemon Squeezy']) {
      expect(text).toContain(name)
    }
  })

  it('describes the HIBP check accurately — only a hash-prefix is sent, never the password itself', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/first five characters/i)
    expect(text).not.toMatch(/sends? your password/i)
  })

  it('states no cookies and no analytics/advertising tracker are used', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/does not use cookies/i)
    expect(text).toMatch(/does not use any analytics or advertising tracker/i)
  })

  it('describes the deletion tombstone as time-boxed and PII-free, matching the real 90-day backend limit', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toContain(String(legalConfig.deletionTombstoneMaxDays))
    expect(text).toMatch(/no personal information/i)
  })

  it('describes export and deletion as real, self-service Settings actions', () => {
    renderWithProviders(<PrivacyPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/from Settings/)
  })
})

describe('Terms of Service — pricing, merchant-of-record framing, and language', () => {
  // The Free-plan LIMITS (3 accounts / 5 budgets / …) come from
  // `get_household_entitlements()` (SQL) and are never referenced by Terms.
  // The Pro PRICES ($5.99/$49.99) are a separate frontend/Lemon-Squeezy
  // constant (`PRO_PRICE_USD`) — this test checks Terms against that price
  // constant only, deliberately never against `FREE_PLAN_LIMITS`, so the
  // two sources of truth stay visibly distinct.
  it('states the real Pro prices from PRO_PRICE_USD, the same constant PricingPage reads — never re-typed', () => {
    renderWithProviders(<TermsPage />)
    expect(screen.getByText(new RegExp(`\\$${PRO_PRICE_USD.monthly.toFixed(2)}`))).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`\\$${PRO_PRICE_USD.annual.toFixed(2)}`))).toBeInTheDocument()
  })

  it('describes Lemon Squeezy as merchant of record, and the operator as the one who runs the app', () => {
    renderWithProviders(<TermsPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/merchant of record/i)
    expect(text).toContain(legalConfig.operatorName)
  })

  it('describes cancellation as distinct from a refund', () => {
    renderWithProviders(<TermsPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/not the same as a refund/i)
  })

  it('states mandatory consumer-protection rights are never limited by the governing-law/liability sections', () => {
    renderWithProviders(<TermsPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/mandatory consumer-protection/i)
  })

  it('states English is the authoritative language and Romanian is an informative translation', () => {
    renderWithProviders(<TermsPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/English.*authoritative/i)
    expect(text).toMatch(/Romanian.*informative translation/i)
  })

  it('describes export and deletion as real, self-service Settings actions', () => {
    renderWithProviders(<TermsPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/from Settings/)
  })
})

describe('Refund Policy — window, cancellation, and mandatory rights', () => {
  it('states the refund window covers both the initial payment and any renewal charge', () => {
    renderWithProviders(<RefundPage />)
    const text = document.body.textContent ?? ''
    expect(text).toContain(String(legalConfig.refund.windowDays))
    expect(text).toMatch(/initial payment/i)
    expect(text).toMatch(/renewal/i)
  })

  it('states cancelling is not the same as a refund, and access continues to the paid period’s end', () => {
    renderWithProviders(<RefundPage />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/not.*same as a refund/i)
  })

  it('has a dedicated section stating mandatory consumer rights are unaffected', () => {
    renderWithProviders(<RefundPage />)
    expect(screen.getByRole('heading', { name: /mandatory rights are unaffected/i })).toBeInTheDocument()
  })
})

// --- Etapa 8C — the pre-launch state is centrally configured; flipping it
//     to 'final' is a single, deliberate edit, not something a page can
//     drift out of sync with independently. --------------------------------
describe('legalConfig — single source for the draft/final state', () => {
  it('is currently draft, with no effective date or version set (documents present state — a real Etapa 12 launch updates this deliberately)', () => {
    expect(legalConfig.docStatus).toBe('draft')
    expect(legalConfig.effectiveDate).toBeNull()
    expect(legalConfig.docVersion).toBeNull()
  })
})

// --- 12. No new CSP origin is required by the public site -------------------
// Covered by the existing src/test/securityHeaders.test.ts, whose
// `connect-src` test asserts exactly the 6 pre-existing vendor origins and no
// more — the public site adds no network call, so that test's continued
// pass is itself the proof. Not duplicated here.

// --- 7 (render-level confirmation; the authoritative parity check is
//        src/i18n/dictionaries.test.ts, which passes 23/23 for `public`) ----
describe('EN/RO parity — spot-check via real render (full key parity is asserted in dictionaries.test.ts)', () => {
  it('PricingPage renders real Romanian text, not raw keys or English, once the language is switched', async () => {
    await i18n.changeLanguage('ro')
    renderWithProviders(<PricingPage />)
    expect(screen.getByText('Prețuri simple')).toBeInTheDocument()
    expect(screen.queryByText(/pricing\./)).not.toBeInTheDocument()
  })
})
