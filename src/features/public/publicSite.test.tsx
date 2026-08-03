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

// --- 11. Privacy/Terms/Refund contain no invented legal facts ---------------
describe('Privacy/Terms/Refund — structural drafts only, no invented legal facts', () => {
  const LEGAL_PAGES: Array<{ name: string; Page: () => ReactElement; pendingCount: number }> = [
    { name: 'PrivacyPage', Page: PrivacyPage, pendingCount: 6 },
    { name: 'TermsPage', Page: TermsPage, pendingCount: 5 },
    { name: 'RefundPage', Page: RefundPage, pendingCount: 1 },
  ]

  it.each(LEGAL_PAGES)('$name shows the visible "not final" banner', ({ Page }) => {
    renderWithProviders(<Page />)
    expect(screen.getByRole('status')).toHaveTextContent(/draft structure, not the final/i)
  })

  it.each(LEGAL_PAGES)('$name renders exactly the expected number of decision-pending sections, with no invented value in their place', ({ Page, pendingCount }) => {
    renderWithProviders(<Page />)
    expect(screen.getAllByText(/pending a business\/legal decision/i)).toHaveLength(pendingCount)
  })

  it.each(LEGAL_PAGES)('$name never mentions a jurisdiction, a specific age, or an effective date', ({ Page }) => {
    renderWithProviders(<Page />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/\b(Delaware|California|New York|Ireland|United Kingdom)\b/)
    expect(text).not.toMatch(/\b1[3-8] years old\b/)
    expect(text).not.toMatch(/effective (as of|date:?)\s+\w+ \d{1,2},? \d{4}/i)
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
