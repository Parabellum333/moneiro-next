# Moneiro — public website & legal/trust pages: audit and architecture

**Etapa 8A — audit and architecture only. Nothing in this document has been
implemented, deployed, or legally reviewed.**

> **This document is not legal advice and creates no legal conclusion.**
> Every statement about GDPR, CCPA, or any other law describes what
> official/primary sources say those laws generally require of a notice —
> it never claims Moneiro (or this document) satisfies them. Every
> section that needs a human legal/business decision is called out
> explicitly in § 6, and no page contract in § 4 may be treated as final
> or publishable until those decisions are made and the resulting text is
> reviewed by a qualified person. See "Sources" at the end of §§ 3 and 6
> for the primary references this document draws on.

## 0. Scope of this etapa

Audit and architecture only, per the instructions that opened Etapa 8A:
no page was implemented, no route was added, no code/UI/config changed,
no deploy or DNS action taken, and Supabase remote / Lemon Squeezy
dashboards were not touched. This document is the single source of truth
for what Etapa 8B (implementation) and Etapa 8C (content finalization +
remote/publish, gated behind Etapa 12's own deploy authorization) will
build.

## 1. Current-state inventory (from a full audit of this repository)

### 1.1 Public surface today

**There is no public surface.** `/` is a hard, unconditional
`<Navigate to="/app/today" replace />` (`src/app/routes.tsx`) — an
unauthenticated visitor is bounced straight into the auth gate. No route
exists, real or stubbed, for a landing page, pricing page, contact page,
Privacy Policy, Terms of Service, Refund Policy, or cookie/analytics
disclosure. There is no footer component anywhere in the codebase, and no
Settings section, dialog, or component links to any of these pages —
confirmed by an exhaustive grep of `src/` for "pricing", "privacy",
"terms", "refund", "support@", "contact", "cookies", "legal" (see § 1.5).

### 1.2 Full route table (`src/app/routes.tsx`)

| Route | Guard |
|---|---|
| `/` | Public — but `<Navigate to="/app/today" replace />`, not a real page |
| `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password` | `PublicOnlyRoute` |
| `/auth/verify-email`, `/auth/reset-password` | Public regardless of auth state |
| `/onboarding` | `OnboardingGuard` |
| `/app/*` (today, money + sub-routes, plans + sub-routes, documents, reports, ai, settings, help) | `ProtectedRoute` |
| `*` | Public, `NotFoundPage` |
| `/dev/*` (18 routes) | Dev-only, excluded from production builds |

No `/pricing`, `/privacy`, `/terms`, `/refund`, `/contact`, `/security`,
`/legal`, `/cookies`, or `/about` route exists in any form.

### 1.3 What Moneiro actually collects — by data category

From `docs/data-lifecycle.md` § 2's full resource inventory,
`docs/security.md`, and `docs/billing-architecture.md`:

| Category | What | Where it lives | Notes |
|---|---|---|---|
| **Auth/identity** | email, password hash, session/JWT, `amr` | Supabase `auth.users`/`auth.sessions` (GoTrue) | Password itself never touches Moneiro's own `public` schema or logs |
| **Profile** | display name (optional), country/fiscal-residence code, locale, base currency, timezone | `public.profiles` | RLS-restricted to the owner |
| **Household** | household name, member roles | `public.households`, `public.household_members` | Every household today has exactly one member (no invite flow yet) |
| **Financial core** | accounts, categories, transactions (+ splits), recurring rules/occurrences, budgets, debts + payment/rate history, savings goals + deposit/rate/interest history, bank statement imports/lines/matches, reconciliation items/audit events, statement import profiles | 23 `public.*` tables | The actual product data — never sent to any third party |
| **Receipts** | structured fields (merchant, amount, date, line items) + a SHA-256 dedup hash | `public.receipts`/`receipt_items`/`receipt_audit_events` | **No photo/file is ever uploaded or stored server-side** — OCR runs on-device (Tesseract.js, loaded from `cdn.jsdelivr.net`/`tessdata.projectnaptha.com`); confirmed by two independent passes finding zero Supabase Storage usage anywhere in the codebase |
| **Password-strength check (HIBP)** | the first 5 hex characters of a locally-computed SHA-1 password hash (k-anonymity) | Sent to `api.pwnedpasswords.com` on sign-up/password-reset only | Full password/full hash never leaves the browser; response never persisted |
| **CAPTCHA (Turnstile)** | browser/interaction signals Cloudflare's widget collects to compute a token | Cloudflare, via `challenges.cloudflare.com` | Token itself lives only in page React state for one submit; never in storage/cookies/URL/logs. Live on `moneiro-dev` today (§ 1.4) |
| **Billing** | Lemon Squeezy customer id, subscription id/status/dates, checkout-intent state | `public.billing_customers`/`subscriptions`/`billing_checkout_intents` | **No card number, billing address, or payment credential is ever seen by Moneiro** — Lemon Squeezy is Merchant of Record (§ 3.1); Moneiro only mirrors the subscription *status* via signed webhooks |
| **Webhook ledger** | Lemon Squeezy event signature + resource id (idempotency only) | `public.subscription_webhook_events` | No raw webhook body, no PII |
| **Export** | a ZIP (CSV + manifest) of the requesting owner's own financial-core tables | Generated on demand, streamed directly in the HTTP response | Never written to Storage/a temp table; excludes every billing/Lemon-Squeezy column and every `auth.users`-provenance column |
| **Account/household deletion tombstone** | HMAC-SHA256 of a former Lemon Squeezy customer/subscription id (never the raw id) | `public.account_deletion_tombstones`, capped at 90 days, auto-purged via `pg_cron` | Exists only so a late webhook for an already-deleted household is a safe no-op |
| **Logs** | method/status/URL/execution-time only (Supabase Edge Function logs) | Supabase project logs | Confirmed, repeatedly, across every Edge Function: zero PII, zero raw body, zero token ever logged |
| **Analytics/cookies** | **none** | — | No analytics SDK, no tracking pixel, no first-party or third-party cookie of any kind exists anywhere in this codebase (confirmed by `docs/launch-roadmap.md`'s own exhaustive audit and this etapa's own re-check) |

### 1.4 Third-party processors — confirmed from code, not assumed

| Processor | Role | What it receives | Status |
|---|---|---|---|
| **Supabase** (Auth + Postgres + Edge Functions, EU region `eu-central-1`) | Infrastructure/processor for all app data | Everything in § 1.3 except Lemon Squeezy's own payment data | `moneiro-dev` only (dev/test) — **no production project exists** |
| **Cloudflare** (Turnstile CAPTCHA) | CAPTCHA processor | Browser/interaction signals for one challenge; see § 1.3 | Live on `moneiro-dev` since 2026-07-27 |
| **HaveIBeenPwned (Cloudflare-hosted API)** | Client-side password-strength check | First 5 hex chars of a SHA-1 hash, k-anonymity | Live, client-only |
| **Lemon Squeezy** | **Merchant of Record** for all paid transactions (§ 3.1) | Whatever a buyer enters at LS's own hosted checkout (name, email, card/payment method, billing address) — **never seen by Moneiro** | Test Mode only on `moneiro-dev`; Live Mode never activated |

No hosting/CDN provider is chosen yet for the public site itself (open
decision, § 6). Tesseract.js's CDN dependencies (`cdn.jsdelivr.net`,
`tessdata.projectnaptha.com`) serve static OCR model files only — no data
flows *to* them, only static assets download *from* them.

### 1.5 Every existing reference to pricing/support/privacy/terms/refund/contact in the app

- **Pricing**: hardcoded client-side only —
  `src/features/settings/PlanSection.tsx`: `PRO_PRICE_USD = { monthly:
  5.99, annual: 49.99 }`, USD, no trial period (Etapa 6B.3d decision:
  Free is Moneiro's own permanent evaluation tier, not a time-boxed
  trial). i18n keys `settings:plan.upgradeMonthly`/`upgradeAnnual` in
  `src/i18n/locales/{en,ro}/settings.ts`.
- **"Contact support"**: appears as plain, non-linked prose in several
  error/fallback strings (`settings:export.errorTooLarge`,
  `settings:deleteAccount.supportFallback`, `.inconsistentBillingMessage`,
  `.entitlementUnavailableMessage`, and the delete-account dialog's own
  `errorInconsistentState`/`errorGeneric`) — **there is no support email,
  contact form, or link anywhere in the app**; these strings currently
  point nowhere.
- **Privacy/Terms/Refund**: zero references of any kind — no page, no
  link, no placeholder, no mention in Settings, no footer (none exists).
- **Cookies**: zero references — consistent with zero cookies existing.

### 1.6 CSP and headers already prepared (not yet deployed)

`public/_headers` (Cloudflare Pages format, has zero effect until an
actual deploy happens):

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self' https://*.supabase.co https://api.pwnedpasswords.com https://challenges.cloudflare.com https://cdn.jsdelivr.net https://tessdata.projectnaptha.com; worker-src 'self' https://cdn.jsdelivr.net; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Frame-Options: DENY
```

New public pages must not require any origin outside this list. If a
future decision (e.g. an analytics tool, § 6) adds one, this file needs a
corresponding, deliberate update — never a silent widening.

### 1.7 Build/routing mechanics relevant to new public pages

`vite.config.ts` has no `build.outDir`/`base`/routing config — pure
defaults (`dist/`, `publicDir: 'public'`). No SPA-fallback/rewrite rule
exists yet; Cloudflare Pages (if chosen, § 6) needs one for client-side
routing to work on a hard refresh at e.g. `/pricing`. `react-router-dom`
6.x is already the routing library in use — new public routes are
ordinary `<Route>` entries alongside the existing ones, not a separate
app.

## 2. Gap analysis

| Gap | Impact | Blocks |
|---|---|---|
| No `/`, `/pricing`, `/privacy`, `/terms`, `/refund`, `/contact`, `/security` routes | An unauthenticated visitor has no way to learn about, evaluate, or trust the product before signing up | Public launch (Etapa 12); Lemon Squeezy store activation (§ 3.1 needs a live Privacy Policy + Terms before Live Mode review) |
| No Privacy Policy | No lawful/transparent notice of what data is collected, no data-subject-rights contact path | GDPR/CCPA-adjacent transparency expectations (§ 3.3/3.4) — not evaluated for compliance here, only for existence |
| No Terms of Service | No contractual basis for the Free/Pro relationship, no liability/warranty disclaimer, no account-eligibility (age/jurisdiction) statement | Same as above |
| No Refund Policy | Lemon Squeezy allows sellers to set their own policy but a store needs one to be reviewed (§ 3.1) | Live Mode activation |
| No support/contact channel | Every "contact support" string in the app points nowhere | User trust; also several existing error messages become dead-ends |
| No hosting/DNS decision | Cannot deploy any public page even after it's built | Etapa 8C, Etapa 12 |
| Billing-retention-duration decision still open (`docs/data-lifecycle.md` § 8 item 3) | Privacy Policy's own retention-period disclosure (a GDPR Art. 13(2)(a) element, § 3.3) cannot be written accurately until this is decided | Privacy Policy content finalization (Etapa 8C) |
| No legal entity/operator name, address, or governing law decided (§ 6) | Every legal document needs "who is the controller/seller" as its very first fact | All three legal pages |
| No refund policy decided (beyond "Lemon Squeezy allows sellers to set their own") | Refund page cannot be written | Refund page, Lemon Squeezy activation |

**No contradiction was found between `docs/launch-roadmap.md`,
`docs/data-lifecycle.md`, `docs/security.md`, and
`docs/billing-architecture.md`** — all four agree Moneiro is Lemon
Squeezy Merchant-of-Record, all four agree no production project/Live
Mode exists yet, and all four already flag the same open decisions (e.g.
billing retention duration) consistently. This document does not report
`PUBLIC SITE REQUIREMENTS CONFLICT`.

## 3. Official sources audited for this etapa

No text below is copied from any of these sources; each is summarized in
this document's own words and linked so a human reviewer can verify
directly. None of these summaries are legal conclusions about Moneiro.

### 3.1 Lemon Squeezy — Merchant of Record and store activation

- Lemon Squeezy acts as the Merchant of Record for every sale on the
  platform: it is the legal seller, handles sales-tax/VAT/GST collection
  and remittance, PCI compliance, and chargeback/dispute handling —
  [Docs: Merchant of Record](https://docs.lemonsqueezy.com/help/payments/merchant-of-record),
  [A Free Guide to Merchant of Record](https://www.lemonsqueezy.com/guide-to-merchant-of-record),
  [Merchant of Record vs Seller of Record](https://www.lemonsqueezy.com/blog/merchant-of-record-vs-seller-of-record).
  This matches `docs/billing-architecture.md`'s own stated architecture
  exactly.
- Before activating a store for live sales, Lemon Squeezy runs KYC/KYB
  review (business identity, product legitimacy) and expects the
  seller's own site to already have Privacy Policy and Terms &
  Conditions pages in place; approval typically takes 2–3 business days
  — [Docs: Activate Your Store](https://docs.lemonsqueezy.com/help/getting-started/activate-your-store).
  This document's direct fetch of that page returned HTTP 403 during this
  audit (likely bot-protection, not a content issue) — the summary above
  is from Lemon Squeezy's own indexed page content via search, not a
  full read; **re-verify this page directly, logged in, before Etapa 12's
  Live Mode activation.**
- Sellers set their own refund policy; Lemon Squeezy separately reserves
  the right to issue a refund within 60 days itself, to prevent
  chargebacks, regardless of the seller's stated policy —
  [Docs: Refunds and Chargebacks](https://docs.lemonsqueezy.com/help/payments/refunds-chargebacks),
  [Docs: Refund Order](https://docs.lemonsqueezy.com/help/orders/refund-order).
- Lemon Squeezy's own Terms and Privacy pages (for reference on their own
  contractual language, not to copy from):
  [Terms](https://www.lemonsqueezy.com/terms),
  [Privacy](https://www.lemonsqueezy.com/privacy),
  [Buyer Terms & Conditions](https://www.lemonsqueezy.com/buyer-terms).

### 3.2 Cloudflare Turnstile — privacy posture

- Cloudflare states Turnstile does not use cookies and does not harvest
  data for ad retargeting; it evaluates signals like IP address, page
  interaction, and browser characteristics to compute a token — summarized
  from [Cloudflare Turnstile GDPR and Privacy Compliance (Friendly
  Captcha)](https://friendlycaptcha.com/insights/cloudflare-turnstile-gdpr/)
  and [Is Cloudflare Turnstile GDPR-Compliant? (captcha.eu)](https://www.captcha.eu/is-cloudflare-turnstile-gdpr-compliant/).
  Using Turnstile does not make a site automatically compliant with any
  law by itself — third-party summaries agree a site operator still
  needs its own lawful basis and disclosure. Cloudflare's own Turnstile
  documentation should be consulted directly (not just third-party
  summaries) before finalizing Privacy Policy language about it —
  flagged as a to-do for Etapa 8C, not resolved here.

### 3.3 GDPR Article 13 — what a privacy notice generally must contain when data is collected directly from the person

Per [Article 13 (gdpr-text.com)](https://gdpr-text.com/read/article-13/)
and analysis at
[GDPR Article 13: What Data Controllers Must Disclose (LegalClarity)](https://legalclarity.org/gdpr-article-13-what-data-controllers-must-disclose/)
and
[Privacy Notices Under EU GDPR (GDPRLedger)](https://www.gdprledger.com/guides/privacy-notices-gdpr):
controller identity/contact, DPO contact where applicable, purposes and
lawful basis for each, legitimate-interest reasoning where relied on,
recipients/categories of recipients, international transfers and
safeguards, retention period or the criteria for determining it,
data-subject rights (access/rectification/erasure/restriction/
portability/objection), the right to withdraw consent where consent is
the basis, the right to lodge a complaint with a supervisory authority,
whether providing the data is a statutory/contractual requirement, and
whether automated decision-making/profiling is used. **This is a
description of what the law generally requires as content categories —
it is not a determination that GDPR applies to Moneiro, nor that any
draft produced from this list would satisfy it.**

### 3.4 CCPA/CPRA — "Notice at Collection" required elements

Per [CCPA Notice at Collection: Required Business Disclosures
(Clym)](https://www.clym.io/blog/ccpa-notice-at-collection),
[Cal. Code Regs. tit. 11 § 7012 (Cornell
LII)](https://www.law.cornell.edu/regulations/california/11-CCR-7012),
and
[Satisfying the Notice at Collection Requirement (TermsFeed)](https://www.termsfeed.com/blog/ccpa-notice-collection-requirement-privacy-policy/):
categories of personal information collected (including sensitive
categories), the purpose(s) for collecting/using it, whether it is sold
or shared, the retention period per category, and — if data is sold/
shared — a link to the opt-out-of-sale/sharing mechanism. This can be a
labeled section within a general Privacy Policy rather than a separate
page, provided a direct link goes to that exact section. **Same caveat as
§ 3.3: this is a content-category summary, not an applicability or
compliance determination for Moneiro.**

### 3.5 Supabase — subprocessors / DPA

Supabase operates under its own Data Processing Addendum, with a
subprocessor list in that document's own Schedule — [Supabase DPA
(PDF)](https://supabase.com/downloads/docs/Supabase+DPA+250805.pdf),
[Supabase legal/DPA page](https://supabase.com/legal/dpa), [Supabase
Transfer Impact Assessment
(PDF)](https://supabase.com/downloads/docs/Supabase+TIA+250314.pdf).
Third-party summaries name AWS, Google, Fly.io, and HubSpot as examples
of subprocessors — **the authoritative, current list is Schedule 3 of
Supabase's own DPA PDF above; re-check it directly at Etapa 8C**, since
subprocessor lists change over time and this document does not
reproduce it from memory.

## 4. Public site route map and page contracts

All routes below are new, top-level (outside `/app/*`), and — per Etapa
8's own instructions and `docs/launch-roadmap.md` § 7 — real pages an
unauthenticated visitor reaches directly, never an auth-gate bounce.
`/` stops being a hard redirect once this ships; it becomes the landing
page below, with its own CTA into `/auth/sign-in`/`/auth/sign-up`.

Every page shares: RO/EN via the existing i18n system (new namespace,
e.g. `public` or `marketing` — a naming decision for Etapa 8B, not fixed
here), a shared header (logo, nav to Pricing/Privacy/Terms/Refund/
Contact/Security, a "Sign in" CTA) and shared footer (the same links,
copyright line, "Made with Moneiro" is out of scope), WCAG 2.1 AA-level
targets (semantic landmarks, skip-to-content link matching the existing
`#main-content` pattern already used in `/app/*`, visible focus rings,
color contrast honoring the existing design-token system, no
mouse-only interactions), and a responsive contract of desktop
(1440/1366), tablet (768), and phone (430/390/320) — the exact same
breakpoint set `e2e/responsive.spec.ts` already tests the authenticated
app against.

### 4.1 `/` — Landing page

- **Scop**: the first thing any visitor (not just a signed-in user) sees.
  Explain what Moneiro is, build enough trust to sign up, and route
  clearly to Pricing/Sign-up/Sign-in.
- **Secțiuni**: hero (one-sentence value proposition + primary CTA),
  3–5 feature highlights (drawn from real shipped features only — Money/
  Plans/Documents/Reports, receipt scanning, FX conversion, statement
  reconciliation — never an unshipped/placeholder feature like the
  gated "AI" or "advanced reports" placeholders), a short "why trust
  us" / data-handling teaser linking to `/security` and `/privacy`
  (not a substitute for either), a pricing teaser linking to `/pricing`,
  footer.
- **CTA**: primary "Get started free" → `/auth/sign-up`; secondary "Sign
  in" → `/auth/sign-in`.
- **Informații necesare**: final product name/tagline, which shipped
  features to highlight (product decision, not blocked on legal), at
  least one real or placeholder screenshot/illustration.
- **SEO**: title "Moneiro — [tagline TBD]"; description summarizing the
  product in ≤160 chars. Exact copy is an Etapa 8B/8C content task.
- **Relația cu aplicația autentificată**: an already-authenticated user
  hitting `/` should redirect into `/app/today` (the CURRENT behavior,
  preserved for them specifically) — only an unauthenticated visitor sees
  the new landing page. This requires a small routing change in Etapa
  8B (check auth status before deciding `/`'s render), not implemented
  here.
- **Accesibilitate**: `<h1>` = the hero headline; landmark regions
  (`<header>`/`<main>`/`<footer>`); every image has real alt text.

### 4.2 `/pricing`

- **Scop**: let a visitor compare Free vs Pro without needing to sign up
  first.
- **Secțiuni**: a Free/Pro comparison table sourced from the SAME limits
  already defined in `billing-architecture.md`/`PlanSection.tsx` (3
  accounts / 5 budgets / 5 recurring rules / 3 goals / 1 statement
  import per month / 10 receipt scans per month on Free; unlimited on
  Pro) — **never a second, hand-maintained copy of these numbers**;
  Etapa 8B should have this page read the same constants `PlanSection.tsx`
  uses, or a shared source, so the two can never drift. Monthly/annual
  toggle with the real prices ($5.99/mo, $49.99/yr). FAQ (refund policy
  link, cancellation-via-portal explanation, "no trial, Free is
  permanent" explanation). CTA into sign-up.
- **CTA**: "Get started free" and "Upgrade" (routes to sign-up for a
  logged-out visitor; an already-authenticated visitor's "Upgrade" should
  route into `/app/settings#plan`, matching the existing in-app upgrade
  flow rather than duplicating checkout logic on a public page).
- **Informații necesare**: none blocked on legal decisions — this page
  can be content-finalized in Etapa 8B using numbers that already exist
  in code.
- **Relația cu aplicația autentificată**: must never diverge from what
  `PlanSection.tsx` actually enforces — a discrepancy here is a trust/
  legal risk (advertising a limit the app doesn't actually enforce, or
  vice versa).

### 4.3 `/privacy` — Privacy Policy

- **Scop**: the controller-identity, data-collected, purpose, retention,
  and rights disclosure a visitor/user needs — see § 3.3/3.4 for the
  content-category references this should be checked against once
  drafted by/with a qualified person.
- **Secțiuni** (structure only — content requires § 6 decisions first):
  who we are (legal name/address, § 6); what we collect (draw directly
  from § 1.3's table — this document's own inventory is the accurate
  source, not a re-guess); why (purpose per category); who else touches
  it (§ 1.4's processor table, plus Lemon Squeezy as MoR for payment
  data specifically); retention (resolved in Etapa 8C.1 — see § 6 item 15
  and § 9 — no longer blocked); your rights (export —
  link to the real, shipped Settings → Export feature; deletion — link
  to the real, shipped Settings → Delete account feature; both already
  live on `moneiro-dev`); international transfers if applicable (depends
  on § 6's jurisdiction decisions); children's-use statement (depends on
  § 6's minimum-age decision); changes to this policy + effective date;
  contact (§ 6's privacy-email decision).
- **CTA**: none — a reference page, linked from footer/Settings/checkout.
- **Legal note**: **this page must be drafted with, or reviewed by, a
  qualified person before publishing** — this document only supplies the
  factual inventory (§ 1.3–1.4) and the official content-category
  references (§ 3.3–3.4) a drafter would need; it does not draft the
  policy itself.

### 4.4 `/terms` — Terms of Service

- **Scop**: the contractual basis for using Moneiro — account
  eligibility, acceptable use, the Free/Pro relationship, disclaimers,
  liability limits, termination (including the real, shipped
  self-service account/household deletion), governing law.
- **Secțiuni**: acceptance of terms; account eligibility (age, § 6);
  description of service (Free vs Pro, no-trial policy, feature scope —
  should explicitly avoid promising anything the placeholder-gated
  "AI"/"advanced reports" features don't yet deliver); user
  responsibilities (accurate data entry — Moneiro is a personal-finance
  tool, not a source of truth independent of the user's own bank);
  payment terms (deferring to Lemon Squeezy as Merchant of Record for
  the actual transaction — § 3.1 — and linking `/refund`); termination
  (both a user-initiated deletion, already shipped, and any
  Moneiro-initiated termination for breach); disclaimers/limitation of
  liability; governing law and dispute resolution (§ 6); changes +
  effective date; contact.
- **CTA**: none — reference page.
- **Legal note**: same as § 4.3 — requires qualified drafting/review.

### 4.5 `/refund` — Refund Policy

- **Scop**: state Moneiro's actual refund policy for Pro subscriptions,
  consistent with what Lemon Squeezy's own dashboard/portal can actually
  execute (§ 3.1) and with the real webhook behavior already implemented
  (`billing-architecture.md`'s refund invariant: full refund revokes
  access, partial refund never does).
- **Secțiuni**: what's refundable (subscription charges only — Moneiro
  sells no other paid product), the window/conditions (§ 6 — an open
  decision; Lemon Squeezy's own 60-day chargeback-prevention right
  applies regardless of whatever window Moneiro states, § 3.1), how to
  request one (today: Lemon Squeezy's own Customer Portal or emailing
  the refund contact from § 6 — Moneiro has no in-app refund button by
  design), what happens to data/access after a refund (references the
  real webhook behavior — full refund revokes Pro access, does not
  delete data), effective date.
- **CTA**: link to the Lemon Squeezy Customer Portal (via the existing
  `portal-link` Edge Function flow) and/or the support contact.
- **Legal note**: the actual refund WINDOW/POLICY TEXT is a business
  decision (§ 6), not something this document sets.

### 4.6 `/contact`

- **Scop**: give every "contact support" string already in the app (§
  1.5) somewhere real to point to, and give visitors a pre-signup contact
  path.
- **Secțiuni**: a simple contact form OR a direct mailto (decision, § 6:
  does Etapa 8B build a real form — which would need its own spam/
  delivery-mechanism decision and is meaningfully more implementation
  work — or start with a mailto link, upgradable later); separate
  addresses/routing for general support vs. privacy-rights requests if §
  6 decides they should differ; expected response time (§ 6).
- **CTA**: submit (form) or `mailto:` (link).
- **Informații necesare**: support email address (§ 6), privacy email
  address if separate (§ 6), response-time commitment (§ 6).

### 4.7 `/security`

- **Scop**: the trust-building technical counterpart to `/privacy` —
  written for a more technical/skeptical visitor, in plain language, no
  compliance claims.
- **Secțiuni**: infrastructure (Supabase, EU region — § 1.4), encryption
  in transit (HTTPS/HSTS — already reflected in `_headers`, § 1.6),
  authentication hardening already shipped (password policy, optional
  MFA capability at the project level — though not yet built into the
  app's own UI per `docs/security.md`, CAPTCHA via Turnstile, leaked-
  password protection via HIBP client-side check), no card data ever
  touches Moneiro (Lemon Squeezy handles payment, § 1.4), receipts never
  leave the device as a photo (§ 1.3), a real, shipped self-service
  export and deletion capability (link to the real Settings features),
  and an explicit "this describes our practices, not a certification"
  disclaimer — **never claim SOC 2 / ISO 27001 / PCI-DSS / GDPR/CCPA
  "compliant" outright unless and until that is actually true and a human
  has approved the claim.**
- **CTA**: none primarily — maybe a link to report a vulnerability (needs
  a security-contact decision, § 6, distinct from general support).

### 4.8 `/auth/sign-in` (existing route, not new)

Already exists and is out of scope for new implementation — every public
page's "Sign in" CTA routes here. No change proposed.

## 5. i18n plan

New namespace (working name `public`, to be finalized in Etapa 8B) added
to `LAZY_NAMESPACES` in `src/i18n/index.ts`, following the exact same
lazy-loading convention every other feature namespace already uses — no
change to the core/preloaded namespace set. EN is authoritative per this
project's own established convention (`src/i18n/locales/en/*.ts` files
carry the canonical key set; RO mirrors it). Every string on every page
in § 4 needs both languages before Etapa 8C content is considered
"parity-complete" — matching the acceptance-criteria pattern
`docs/launch-roadmap.md` § 7 already set for Etapa 8 ("i18n parity
(ro/en) for all new copy").

## 6. Human decisions required before implementation of legal content

These block **content**, not the page shells/routes/i18n scaffolding —
Etapa 8B can build every page's structure and wire the pricing/feature
data that already exists in code without waiting on these. Etapa 8C
(content finalization) cannot finish `/privacy`, `/terms`, `/refund`, or
parts of `/contact`/`/security` until they're answered.

**Status, precisely — two different kinds of "open" must not be
conflated**:

- **Product/legal policy decisions, approved and applied**: items 1–9,
  10, 12, 14, and 15 (item 15 resolved in Etapa 8C.1, not the original
  8C pass — see its own note below). Each is recorded inline below and
  applied in `src/features/public/legalConfig.ts` (single source, never
  re-typed per page).
- **Resolved-by-policy, not yet resolved-by-value**: item 13 (the
  effective date) — the POLICY is decided ("use the real Etapa 12 launch
  date, never an invented one"), but the actual date does not exist yet.
- **Publication gates genuinely still pending, not decided by anyone
  yet**: item 11 (hosting/DNS provider — domain is decided, provider is
  not) and item 16 (postal address).

Nothing below was reopened or changed from what was approved — this
etapa recorded and applied the decisions exactly as given, it did not
make them. **This document does not claim "all decisions are resolved"**
— items 11, 13, and 16 are real, outstanding launch gates, tracked
precisely as such in § 9.5.

1. **Legal entity/operator name** — who is "Moneiro" as a legal party
   (a registered company, a sole proprietorship, an individual)?
   **RESOLVED (Etapa 8C)**: Andrei Teleaga, an individual (natural
   person), not a registered company.
2. **Country and registered/legal address** for that entity.
   **RESOLVED (Etapa 8C), country only**: Republic of Moldova. A
   registered/postal address was explicitly NOT approved — § 6 item 14
   (renumbered from this etapa's own instruction) stays open, and no
   page shows a placeholder or invented one.
3. **Support email address**.
   **RESOLVED (Etapa 8C)**: `moneiro@moneiro.app` — one unified address,
   not support-specific (see item 4).
4. **Privacy/data-rights contact email** (same as support, or separate —
   affects both `/contact` and `/privacy`'s own rights section, and is
   directly relevant to the GDPR Art. 13 controller-contact element, §
   3.3).
   **RESOLVED (Etapa 8C)**: the same address as item 3 —
   `moneiro@moneiro.app` handles support, privacy/data-rights requests,
   export, and deletion questions alike; not a separate address.
5. **Minimum age to use Moneiro** (13, 16, 18, or another figure — varies
   by jurisdiction and product judgment; affects `/terms`).
   **RESOLVED (Etapa 8C)**: 18 years.
6. **Countries/regions Moneiro is offered in** (affects both `/terms`'
   eligibility section and which privacy-law frameworks are even
   plausibly relevant to mention).
   **RESOLVED (Etapa 8C)**: international, wherever the service and its
   payment processing are legally and technically permitted — not
   restricted to a named list of countries.
7. **Governing law and dispute-resolution venue** for `/terms`.
   **RESOLVED (Etapa 8C)**: the law of the Republic of Moldova, without
   limiting any mandatory consumer-protection right the user has under
   the law of their own country of residence.
8. **Exact refund policy**: window (e.g. 14/30 days, or none beyond
   Lemon Squeezy's own 60-day chargeback right), conditions, and whether
   partial-period refunds are ever offered for annual plans.
   **RESOLVED (Etapa 8C)**: a 14-calendar-day window from the initial
   payment OR from any renewal charge (each charge starts its own
   window); requests outside the window may still be sent and are
   reviewed individually, with no guaranteed outcome; mandatory
   consumer rights are unaffected; actual processing is by Lemon Squeezy
   as merchant of record. No separate partial-period-refund carve-out
   for annual plans was approved — the same 14-day rule applies.
9. **Support response-time commitment** (e.g. "within 2 business days",
   or none stated).
   **RESOLVED (Etapa 8C)**: a target of 5 business days, explicitly
   worded everywhere as a target, never a guaranteed SLA.
10. **Whether to add analytics/cookies at all** — today there are zero;
    if Etapa 8B/8C introduces any (even a privacy-respecting one), it
    needs its own CSP update (§ 1.6), its own cookie-notice content, and
    a deliberate yes/no here rather than an implementation-time surprise.
    **RESOLVED (Etapa 8C)**: no — zero analytics, zero advertising
    trackers, zero optional cookies at launch. Only strictly-necessary
    technical storage is used (Supabase's own browser `localStorage`
    session token, the UI-language preference, and — only if the
    bank-statement import feature is used — the user's own CSV
    column-mapping presets, all local-device-only, never a cookie, never
    shared/sold/used for advertising). Re-verified directly against
    `package.json` (no analytics dependency) and a repo-wide
    `document.cookie` grep (zero matches) as part of this etapa's own
    audit — not merely restated from § 1.3.
11. **Hosting/DNS provider** for the public site — already an open item
    in `docs/launch-roadmap.md`'s decision log (item 8); this etapa does
    not resolve it, only re-confirms it's still open and now also blocks
    § 4's own SPA-fallback/rewrite-rule question (§ 1.7).
    **PARTIALLY RESOLVED (Etapa 8C)**: the domain is decided —
    `moneiro.app` — but the hosting/DNS *provider* and the SPA-fallback/
    rewrite-rule mechanics remain open, unchanged from Etapa 8A/8B.
12. **Exact Merchant-of-Record framing for `/terms`/`/refund`** — how
    explicitly to state "Lemon Squeezy is the seller of record for your
    payment; Moneiro is a licensor of the software" (or whatever framing
    is legally accurate) — a legal-drafting decision informed by § 3.1
    but not resolved by it.
    **RESOLVED (Etapa 8C)**: Lemon Squeezy is stated as merchant of
    record — the legal seller of the subscription, handling applicable
    sales tax/VAT, invoices, refunds, and chargebacks; Andrei Teleaga is
    stated as the operator of the Moneiro application, responsible for
    the service and its data, but not the payment processor. This
    framing is applied verbatim in `terms.sectionMorTitle`/`sectionMorBody`
    and is still, like everything else in this section, pending the
    professional legal review flagged in § 6 item 15/§ 9.
13. **Effective date** to print on `/privacy`/`/terms`/`/refund` once
    each is actually finalized and published (not today's date —
    whatever date they actually go live).
    **RESOLVED-BY-POLICY, NOT YET BY VALUE**: the approved instruction is
    explicit — do not invent a date; it will be the real Etapa 12 public-
    launch date. `legalConfig.effectiveDate` stays `null` and
    `docStatus` stays `'draft'` until that real date is known; every
    page states this honestly ("Effective date: not yet set...").
14. **Authoritative legal language**: if RO and EN legal text ever
    disagree in a dispute, which one governs? (Product UI can be
    bilingual with equal footing; a legal document conventionally needs
    one designated authoritative version.)
    **RESOLVED (Etapa 8C)**: English is authoritative; Romanian is an
    informative translation. Mandatory local-language rights a user may
    have are explicitly stated as unaffected (`terms.sectionLanguageBody`).
15. ~~*(Carried forward, not new)* **Billing retention duration**
    (`docs/data-lifecycle.md` § 8 item 3) — still open, and now also
    directly blocks `/privacy`'s retention-period disclosure.~~
    **RESOLVED (Etapa 8C.1)**: no pseudonymized billing retention —
    `billing_customers`/`subscriptions`/`billing_checkout_intents`
    hard-delete with the rest of the household (0-day retention),
    confirmed directly against their own FKs and against
    `finalize_account_deletion()`'s own comment
    (`supabase/migrations/20260802093606_add_account_deletion_backend.sql`).
    This is a real, approved product decision, not an unresolved gap: the
    original `docs/data-lifecycle.md` § 5 recommendation to retain a
    pseudonymized billing record was considered and explicitly rejected
    — see that section's own updated entry for the reasoning. It is a
    **different** thing from the account-deletion tombstone (which IS
    separately implemented — a real, PII-free, max-90-day technical
    marker, `docs/data-lifecycle.md` § "The tombstone" — and exists
    specifically so a late Lemon Squeezy webhook for a deleted subject is
    a safe no-op, not to give Moneiro a local billing-history trail).
    `/privacy`'s retention section already described this accurately
    before this reconciliation (it never claimed Moneiro's own database
    retains billing/invoice records after deletion) — this item's status
    was the one thing out of sync with the content, not the content
    itself.
16. **Postal/registered mailing address** — deliberately renumbered here
    (this etapa's own instruction called it item 14 in isolation; it is
    tracked as its own line so it is never conflated with item 2's
    country-only resolution above). **STILL OPEN.** No page shows a
    placeholder or an invented address. Whether Moneiro's specific legal
    form (an individual operating internationally) requires a published
    postal address under any applicable law is exactly the kind of
    question the mandatory legal review (§ 9) needs to answer before
    publication — this document does not answer it.

## 7. Plan for Etapa 8B / 8C

**Etapa 8B — implementation (code/UI, no legal content, no deploy)**:
add the 7 new routes (§ 4) to `src/app/routes.tsx` with real components
and the shared header/footer; make `/` auth-aware (redirect
authenticated users to `/app/today`, render the landing page for
everyone else); add the `public` i18n namespace with EN placeholder copy
(clearly marked draft, not the final legal text) so the pages are
structurally complete and testable; wire `/pricing`'s numbers to the same
source `PlanSection.tsx` uses; add route tests (matching
`docs/launch-roadmap.md` § 7's own stated Etapa 8 acceptance criteria)
and i18n-namespace tests; verify against the existing CSP (§ 1.6) with no
new origins unless § 6 item 10 decides otherwise. Still zero deploy, zero
DNS, zero remote Supabase/Lemon Squeezy contact.

**Etapa 8C — content finalization and (only after Etapa 12's own
separate authorization) publish**: once § 6's decisions are made,
replace the Etapa 8B placeholder copy with final, human-reviewed legal
text for `/privacy`/`/terms`/`/refund`; finalize `/contact`'s actual
mechanism; finalize `/security`'s claims (never asserting a compliance
certification that isn't real); full RO translation and parity check;
link every existing "contact support" string (§ 1.5) to the real
`/contact` page/email; link `/privacy`/`/terms`/`/refund` from
Settings and from the checkout flow (matching
`docs/launch-roadmap.md` § 7's own Etapa 8 acceptance criteria verbatim).
Actual publishing to a real domain remains gated behind Etapa 12
(hosting/DNS decision, real deploy, its own explicit authorization) —
Etapa 8C produces final, reviewed, deployable content; it does not itself
deploy.

## 8. Etapa 8B — implementation results

**Executed. Code/UI/routing/i18n only — no legal content finalized, no
deploy, no DNS, no remote Supabase/Lemon Squeezy contact, no push.**
HEAD started at `a43cb58` (Etapa 8A's own commit).

- **Routes** (`src/app/routes.tsx`): `/`, `/pricing`, `/security`,
  `/contact`, `/privacy`, `/terms`, `/refund` added as new top-level
  routes, all lazy-loaded the same way every other feature route already
  is (`named(() => import(...))` + the existing `nsGate` Suspense
  wrapper). `/` no longer unconditionally redirects: `HomeRoute`
  (`src/features/public/HomePage.tsx`) mirrors `PublicOnlyRoute`'s own
  `status`-branch pattern exactly — `loading` shows the existing
  `FullScreenLoader`, `authenticated` redirects to `/app/today` (`replace`,
  no flash, no loop), anything else renders the real landing page.
  `/app/*`, the auth routes, onboarding, and every `/dev/*` harness route
  are untouched — confirmed by a dedicated router-structure test (§
  "tests" below) walking the real exported `router` object, not a
  re-implementation.
- **Layout** (`src/features/public/PublicLayout.tsx`): one shared shell
  for all seven pages — skip-to-content link (`#main-content`, matching
  `/app/*`'s own convention), header (logo → `/`, nav to Pricing/
  Security/Contact, language toggle mirroring `AuthLayout.tsx`'s own
  pattern, Sign in, a primary CTA), an accessible mobile menu (`Portal`,
  `useFocusTrap`/`useScrollLock` — the exact same hooks `Modal.tsx`
  already uses, `role="dialog"`/`aria-modal`, closes on Escape/backdrop/
  nav-click), and a footer linking all seven routes plus a copyright
  line. Both the desktop nav and the mobile trigger render unconditionally
  (CSS `md:` breakpoints decide visibility, not JS) — no separate mobile/
  desktop code paths to drift. `AuthProvider` continues to wrap the whole
  app in `App.tsx` (its `getSession()` bootstrap is unchanged for every
  route, public or not) — restructuring that was evaluated and judged
  higher-risk than this etapa's scope justifies; documented inline in
  `PublicLayout.tsx`'s own doc comment, consistent with this document's
  own conditional wording in § 7 ("without waiting on" the human
  decisions, not "must eliminate the existing bootstrap").
- **Pages**: `HomePage`/`PricingPage`/`SecurityPage`/`ContactPage` carry
  real, factual, already-shipped content only (accounts/transactions,
  budgets, recurring rules, savings goals, debt payoff, bank-statement
  reconciliation, on-device receipt scanning, multi-currency — never
  Reports/AI, which stay placeholder-gated in the app itself; Documents is now
  the real in-app receipt destination).
  `PrivacyPage`/`TermsPage`/`RefundPage` share one `LegalDraftPage` shell:
  every render shows a visible "draft — not the final, legally-reviewed
  version" banner (`role="status"`), and every section either has real,
  decision-independent structural copy (e.g. "export/delete your data
  from Settings today") or an explicit "pending a business/legal
  decision" placeholder — never an invented entity name, address, age,
  jurisdiction, refund window, or effective date. `publicConfig.ts`
  (`supportEmail`/`privacyEmail`/`supportResponseTime`) stays `null` by
  design until § 6 items 3/4/9 are answered; `ContactPage` renders an
  honest "being finalized" state instead.
- **Pricing centralization**: `src/features/billing/pricing.ts` (new) now
  holds `PRO_PRICE_USD` (moved out of `PlanSection.tsx`, which previously
  defined it locally) and the new `FREE_PLAN_LIMITS` constant, its six
  values taken directly from `get_household_entitlements()`'s own SQL
  body (`supabase/migrations/20260730082335_billing_entitlements_foundation.sql`),
  not re-typed from this document. `PlanSection.tsx` and `PricingPage.tsx`
  both import from this single source — they cannot independently drift.
- **i18n**: new `public` namespace (`src/i18n/locales/{en,ro}/public.ts`),
  registered in `LAZY_NAMESPACES` and in `i18next.d.ts`'s type map, full
  EN/RO key parity (`src/i18n/dictionaries.test.ts`, auto-discovered, no
  hand-maintained namespace list to forget). **A real bug was found and
  fixed during this etapa**: `src/i18n/lazyBackend.ts`'s on-demand loader
  glob-matches an explicit, hand-maintained list of namespace names —
  `public` had been added to `LAZY_NAMESPACES` but not to this list, so
  the namespace silently failed to load at runtime (every string would
  have rendered as a raw `nav.pricing`-style key to a real visitor). Fixed
  by adding `public` to the glob pattern; a regression test now loads it
  on demand and asserts a real, resolved string (`src/i18n/namespaceLoading.test.ts`).
  `src/i18n/pseudo.test.ts`'s hardcoded namespace count was updated
  18→19 to match.
- **CSP/headers**: no change to `public/_headers` — verified both by the
  existing `src/test/securityHeaders.test.ts` (`connect-src` still
  exactly 6 origins) and by a byte-for-byte diff of `dist/_headers`
  against the source file after a real production build.
- **Tests** (`src/features/public/publicSite.test.tsx`, 44 cases, plus
  the i18n regression tests above): every public route reachable
  unauthenticated (and while the session is still `loading`); `/`
  renders the real landing page for an unauthenticated visitor and
  redirects an authenticated one, with no flash/loop; the real
  `router` object's `/app` chain is still `ProtectedRoute`-wrapped;
  header/mobile-menu/skip-link/footer/landmark behavior; EN↔RO switch
  renders real translated text; Pricing renders the exact Free-limit
  values and Pro prices from `pricing.ts`, in order; every marketing CTA
  resolves only to an auth route or `/pricing`, never a checkout action;
  no file under `src/features/public` imports the Supabase client or the
  checkout service; at that checkpoint the landing page contained no
  whole-word mention of Reports/AI/Documents; Privacy/Terms/Refund show the "not final" banner
  and exactly the expected count of decision-pending sections, with no
  jurisdiction/age/effective-date ever present.
- **Validation**: `git diff --check`, `npm run lint`, `npm run typecheck`,
  `npm test` (full suite, 1717 tests), and `npm run build` all pass
  clean. A separate, real TypeScript compiler crash (`Debug Failure: No
  error for last overload signature`) was hit and root-caused twice
  during implementation — both were runtime-key `t()` call patterns
  (a template-literal cast to a literal type, and an overloaded
  `TFunction` passed where a plain function type was expected) that this
  TypeScript version cannot resolve; both were rewritten to avoid the
  pattern rather than worked around, and are now ordinary, statically-
  typed key lookups.
- **Confirmed**: zero remote Supabase/Lemon Squeezy contact, zero deploy,
  zero DNS action, zero `git push`, `.claude/` untouched, single commit
  only (`feat(launch): add public site foundation`).

## 9. Etapa 8C — legal content results

**Executed. Content only — no deploy, no DNS, no remote Supabase/Lemon
Squeezy contact, no push.** HEAD started at `0d3e7a3` (Etapa 8B's own
commit). Every § 6 human decision above is now recorded and applied;
none was reopened or reinterpreted.

**Not legal advice, and not yet final.** Every claim below is either a
direct fact about this codebase's own runtime (cited to the file/doc that
proves it) or an approved business/product decision — never independent
legal analysis. `/privacy`, `/terms`, and `/refund` are complete,
launch-ready **drafts**: `legalConfig.docStatus` stays `'draft'` and
`legalConfig.effectiveDate` stays `null` until a qualified legal
professional has reviewed them AND Etapa 12's real public-launch date is
known — both conditions, not either alone.

### 9.1 Claim → runtime evidence matrix

Every factual (non-decision) sentence in the new Privacy/Terms/Refund
content traces to one of these, re-verified directly against the current
runtime during this etapa's own audit, not assumed from the Etapa 8A
inventory:

| Claim | Evidence |
|---|---|
| Receipt photos are never uploaded/stored | `docs/data-lifecycle.md` § 2.4 — zero Supabase Storage usage anywhere in `src/`/`supabase/`, confirmed by two independent greps; `record_receipt_expense` sends only structured fields |
| Card/billing details never reach Moneiro | `docs/public-site-and-legal.md` § 1.3/1.4 (this document, prior etapa) — Lemon Squeezy's own hosted checkout collects them; `billing_customers`/`subscriptions` store only Lemon Squeezy ids |
| HIBP receives only a 5-character hash prefix | `docs/security.md` line ~34 — `src/features/auth/pwnedPasswords.ts` computes a client-side SHA-1 and sends only the first 5 hex characters (k-anonymity range query) |
| Turnstile never uses cookies/localStorage/sessionStorage for its token | `docs/security.md` line ~221 — enforced by a dedicated spy-based test, `TurnstileWidget.test.tsx` |
| Session persistence mechanism | `src/lib/supabase/client.ts` — `persistSession: true` with the Supabase JS SDK's own default storage, browser `localStorage` (not a cookie) |
| Zero cookies, zero analytics | Repo-wide `document.cookie` grep (zero matches) + `package.json` grep for known analytics/tracking package names (zero matches), both re-run during this etapa |
| Other `localStorage` usage: UI language (`moneiro.language`) and reconciliation CSV-mapping presets | `src/i18n/index.ts` (`lookupLocalStorage`), `src/features/reconciliation/mappingProfiles.ts` — both local-device-only, never transmitted |
| Export is real, self-service, owner-only, not persisted server-side | `docs/data-lifecycle.md` § 3, § 7 (Etapa 7C.1/7C.1a/7C.1b/7C.1c, all EXECUTED and remote-verified on `moneiro-dev`) |
| Deletion is real, requires re-authentication, hard-deletes financial/household data | `docs/data-lifecycle.md` § 4, § 7 (Etapa 7C.2a/7C.2b/7C.2b.1/7C.2c/7C.2d, all EXECUTED) |
| Deletion tombstone: max 90 days, PII-free, HMAC-only | `docs/data-lifecycle.md` § "The tombstone" — `account_deletion_tombstones` table, `CHECK (expires_at <= created_at + interval '90 days')`, `resource_id_hmac` only, RLS `service_role`-only |
| Billing rows (`billing_customers`/`subscriptions`/`billing_checkout_intents`) are NOT retained after deletion today | `docs/data-lifecycle.md` § 8 item 3, still open — the pseudonymize-and-retain recommendation was never implemented; the actual schema still hard-cascade-deletes these tables with the household. Privacy Policy states this accurately: no claim that Moneiro's own database keeps billing history post-deletion |
| Full refund revokes Pro access; partial refund does not | `docs/billing-architecture.md` "Refund invariant" |
| Cancellation stops renewal but access continues to `ends_at` (grace period) | `docs/billing-architecture.md` § "Status mapping" — `cancelled`, `now() < ends_at` → still Pro |
| Lemon Squeezy is merchant of record: tax/VAT, invoices, refunds, chargebacks | `docs/public-site-and-legal.md` § 3.1 (official Lemon Squeezy documentation, linked there) |
| Pro prices: $5.99/month, $49.99/year, no trial | `src/features/billing/pricing.ts`'s `PRO_PRICE_USD` — the same constant `PlanSection.tsx`/`PricingPage.tsx` already read |
| Free-plan limits (3/5/5/3/1/10) | `src/features/billing/pricing.ts`'s `FREE_PLAN_LIMITS`, sourced from `get_household_entitlements()` (SQL) — **never referenced by Terms**, deliberately, to keep the two sources of truth visibly distinct (see 9.2) |

### 9.2 SQL limits vs. frontend prices — kept deliberately distinct

`FREE_PLAN_LIMITS` (the six Free-plan numbers) is derived from
`get_household_entitlements()`, a SQL function — the database is the
source of truth for what Free actually enforces. `PRO_PRICE_USD` (the
two Pro prices) is a frontend/commercial constant that must also match
whatever Lemon Squeezy is separately configured to charge — SQL has no
opinion on price. `TermsPage.tsx` interpolates `terms.sectionPricingBody`
from `PRO_PRICE_USD` only and never imports `FREE_PLAN_LIMITS`; a
dedicated test (`publicSite.test.tsx`, "SQL limits vs frontend prices"
comment) documents and enforces this separation. Terms' own pricing
section additionally says prices "may change on notice" and must be
reconfirmed against Lemon Squeezy's actual configured variant prices
before Etapa 12's Live Mode activation — this document does not claim
that reconfirmation has already happened.

### 9.3 What changed structurally

- `src/features/public/legalConfig.ts` (new) — the single source for
  operator identity, the unified contact email, the response-time
  target, minimum age, governing law, the refund window, the tombstone
  day count, the domain, the primary legal language, and the
  draft/final + effective-date state. Every legal-fact interpolation
  (`{{operatorName}}`, `{{contactEmail}}`, etc.) reads from here via
  `src/features/public/legalVars.ts` — no page hand-types a fact this
  config already holds.
- `src/features/public/LegalDraftPage.tsx` — reworked: sections now
  carry a stable anchor `id`; a table-of-contents nav lists every
  section as an anchor link; the pre-launch banner and an
  effective-date line are driven by `legalConfig.docStatus`/
  `effectiveDate` rather than being unconditional; `bodyKey` is no
  longer optional (the generic "pending a decision" placeholder is
  gone — every section now has real content, since every fact it could
  have been blocked on is resolved except the ones § 6 documents as
  still genuinely open, which get their own honest sentence, not a
  generic placeholder).
- `src/i18n/locales/{en,ro}/public.ts` — `privacy`/`terms`/`refund`
  rewritten in full (15/27/12 sections respectively, matching this
  etapa's own instruction's section lists exactly), `legalDraft` updated
  for the new banner/TOC/effective-date strings, `contact` rewritten for
  the single real contact channel.
- `src/features/public/{PrivacyPage,TermsPage,RefundPage}.tsx` — each
  now declares its section list with a stable `id` per section (for the
  TOC and heading anchors) and passes `legalVars` (plus, for Terms'
  pricing section only, live-formatted `PRO_PRICE_USD` values) as
  interpolation options.
- `src/features/public/ContactPage.tsx` — rewritten around the single
  real contact email and links to Privacy/Terms/Refund; still shows no
  postal address.
- `src/features/public/publicSite.test.tsx` — the Etapa 8B "structural
  draft" describe block was replaced with Etapa 8C's own suite (operator
  identity, no invented address, no invented effective date, no
  leftover generic placeholder, no forbidden compliance/security-
  absolute/guaranteed-uptime claims, TOC/heading-hierarchy structure,
  factual accuracy against the runtime evidence in 9.1, pricing/limit
  source distinction, refund-window/cancellation/mandatory-rights
  content, and the new Contact page's real content) — 45 new/rewritten
  test cases, full file now 81 tests, all passing.

### 9.4 Validation

`git diff --check`, `npm run lint`, `npm run typecheck`, `npm test`
(full suite, 1754 tests / 162 files), and `npm run build` all pass
clean. `dist/_headers` re-verified byte-identical to `public/_headers`;
a full external-origin scan of every `dist/assets/*.js` file found
nothing beyond the CSP's existing 6 allow-listed origins (plus the
project's own `*.supabase.co` URL and a handful of React/React-Router's
own doc-link URLs embedded in their error messages — not new network
calls); zero analytics/tracker string found; exactly one email address
(`moneiro@moneiro.app`) found anywhere in the built output; the
pre-launch banner text is present in the built `public` chunk.

### 9.5 Gates still remaining before public launch (Etapa 12)

1. **Professional legal review** of the final Privacy/Terms/Refund text
   — this etapa produced complete, factually-grounded drafts, not a
   substitute for that review; every page's own banner says so.
2. **Postal/registered mailing address** decision (§ 6 item 16) — still
   open; whether one is legally required for Moneiro's specific
   operating form is part of the legal review above.
3. **Real effective date** — set only at the actual Etapa 12 public
   launch, in `legalConfig.ts`, alongside flipping `docStatus` to
   `'final'` (§ 6 item 13 — the policy is decided, the value isn't yet).
4. **Price reconfirmation with Lemon Squeezy** — `PRO_PRICE_USD` must be
   checked against Lemon Squeezy's actually-configured Monthly/Annual
   variant prices before Live Mode; this etapa did not contact Lemon
   Squeezy (explicitly forbidden by this etapa's own instructions).
5. **Hosting/DNS provider and SPA-fallback rule** (§ 6 item 11) — still
   open; the domain itself (`moneiro.app`) is decided.

**Not a gate**: billing-retention duration (§ 6 item 15) — resolved in
Etapa 8C.1 (0-day retention for personal billing rows, ≤90-day PII-free
tombstone). Listed here only so a future reader doesn't wonder why it's
absent from this list.

## 10. Acceptance criteria for Etapa 8A (this etapa)

- [x] Full audit of `docs/launch-roadmap.md`, `docs/data-lifecycle.md`,
      `docs/security.md`, `docs/billing-architecture.md`, `README.md`,
      the router, i18n locales, CSP, and Vite config — completed, no
      contradiction found between them.
- [x] Every current public route (and the confirmed absence of the seven
      needed ones) inventoried.
- [x] Every data category Moneiro actually collects, and every
      third-party processor, inventoried directly from code/config —
      never assumed.
- [x] Official sources consulted for Lemon Squeezy requirements,
      Turnstile's privacy posture, GDPR Art. 13 and CCPA notice-at-
      collection content categories, and Supabase's DPA/subprocessor
      reference — every claim linked, none asserted as a compliance
      conclusion for Moneiro.
- [x] Full route map and page-by-page contract for `/`, `/pricing`,
      `/privacy`, `/terms`, `/refund`, `/contact`, `/security`.
- [x] Every human decision that blocks legal content (not page
      structure) listed explicitly, separated from implementation work.
- [x] Etapa 8B/8C split proposed, consistent with `docs/launch-roadmap.md`
      § 7's existing Etapa 8 scope and its own Etapa 12 deploy gate.
- [ ] **Not in scope for 8A, intentionally**: any actual page/route/i18n
      code, any legal text, any deploy, any decision from § 6 — all
      deferred to 8B/8C and to Andrei.

## 11. Gate 13-c-b — superseding current state (2026-08-22)

This section supersedes, without deleting, historical statements in §§ 0–2 and
§§ 7–10 wherever they describe the public surface, hosting, contact channel,
unresolved owner decisions, legal readiness, Production availability, or launch
status differently. Those sections remain the append-only record of the state at
the time of each etapa; this section is the current owner-approved state. It is
not legal advice, legal approval, or a compliance certification.

### 11.1 Operator, contact, audience, and access

- The provisional operator for closed beta is **Andrei Teleaga**, an individual
  in the Republic of Moldova. **AT Nexus SRL is not registered and must not be
  presented as an existing entity.** No IDNO, VAT identifier, legal address,
  registered office, or registration number is asserted. A future transition of
  contracts, data, and intellectual property to an SRL requires professional
  legal review and a separate gate.
- The owner confirms that `moneiro@moneiro.app` is operational and receives
  messages. It is the provisional contact and support channel for beta; no SLA is
  promised, and the owner remains responsible for it.
- Moneiro remains a controlled/invitational closed beta for the Republic of
  Moldova and Romania, in Romanian and English, with a provisional minimum age
  of 18. The application is not documented as technically country-restricted,
  and the current 503 maintenance barrier is not an invite-only mechanism. Any
  invite-only implementation requires its own gate.

### 11.2 Legal documents, jurisdiction, and billing

- Privacy, Terms, and Refund remain visible **drafts** that are ineffective and
  have not been professionally reviewed. Gate 13-c-b sets neither an effective
  date nor a legal document version and does not claim that the current signup
  collects valid acceptance. Acceptance mechanics, document versioning, and
  retention of acceptance evidence require legal advice and a separate gate.
- The Republic of Moldova remains only the provisional governing-law position
  in the drafts. No final or exclusive jurisdiction, GDPR applicability,
  LP195/2024 compliance, WCAG compliance, or consumer-law compliance is asserted.
  Mandatory rights for users in Romania/the EU require professional review.
- Lemon Squeezy remains in Test Mode. Prices and plans may be exercised for
  technical tests but are not a Live commercial offer. No Live product, variant,
  checkout, webhook, or real-money transaction is authorized. The 14-day refund
  wording is not legally final and must be aligned with Lemon Squeezy and
  applicable law before Live billing.
- Sentry remains disabled for the future Production infrastructure until its
  region, retention, Privacy disclosure, and CSP treatment are decided. OCR
  remains disabled for the initial launch; if enabled later, the jsDelivr and
  Project Naptha asset CDNs must be documented accurately.

### 11.3 Conditions that continue to block public launch

The Supabase Production project does not yet exist; its creation belongs to Gate
14-a. Public launch and Live billing remain blocked until all of the following
are complete: registration of the legal entity; correct legal identity details;
professional review of Privacy, Terms, and Refund; effective, dated, and
versioned documents; a decided and implemented acceptance mechanism; Production
configuration; separate Lemon Squeezy Live configuration and validation; and the
tests and rollback work required by later gates. Closed beta must keep the draft
status visible and must not process Live payments.

Professional review remains reserved for operator/controller/trader identity,
the future SRL transition, jurisdiction, GDPR and Moldova data-protection scope,
Romania/EU mandatory rights, consumer and e-commerce disclosures, refund and
withdrawal rules, provider roles/transfers/retention, age eligibility,
translation authority, acceptance enforceability, liability, warranties,
suspension, changes to terms, and intellectual-property ownership. Gate 13-c-b
records the owner's decisions only; it does not make any of those conclusions.

## 12. Gate 14-a.2 — Supabase Production candidate supersession (2026-08-23)

This section supersedes only the current-state statement in § 11.3 that the
Supabase Production project did not exist; the historical Gate 13-c-b record and
all of its legal decisions remain unchanged. The separate `moneiro-prod`
infrastructure exists as a Production candidate on the Free plan, but that
technical fact is not a public, legal, or commercial launch.

The public application remains behind the 503 maintenance barrier, with zero
real users. Any external beta remains blocked. Privacy, Terms, and Refund remain
drafts without professional approval or effective legal status, and Live
billing remains blocked. `moneiro-prod` must not be represented as evidence that
Moneiro has launched, that a commercial offer is live, or that the outstanding
legal and readiness conditions have been satisfied.
