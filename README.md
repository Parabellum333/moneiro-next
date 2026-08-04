# Moneiro

The new Moneiro application — a premium, calm personal-finance app.
This stage delivers the technical foundation, design system and responsive
shell only. No financial logic and no backend connections yet.

> Built from scratch in `moneiro-next/`. It does not share any code, CSS or
> assets with the previous applications in this repository.

## Stack

- **React 18 + TypeScript (strict)** with **Vite 6**
- **React Router 6** — routing
- **TanStack Query 5** — server-state layer (wired, not yet used)
- **React Hook Form + Zod** — forms and validation (available for later stages)
- **i18next / react-i18next** — professional i18n (RO + EN, RTL-ready)
- **lucide-react** — all icons
- **Tailwind CSS 3** driven by CSS design tokens (`src/styles/tokens.css`)
- **Vitest + Testing Library** — unit / component tests
- **Playwright** — responsive verification and screenshots
- **ESLint + Prettier** — linting and formatting

## Getting started

```bash
npm install
npm run dev
```

The dev server runs on Vite's default port. A development-only component
gallery lives at **`/dev/ui`** (excluded from production builds).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check and build for production (`dist/`) |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run ESLint |
| `npm run format` | Format sources with Prettier |
| `npm run typecheck` | Strict TypeScript check, no emit |
| `npm run test` | Run the Vitest suite once |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright responsive checks + screenshots |

> First Playwright run: `npx playwright install chromium`.

## Project structure

```
src/
  app/          Router, providers, query client, navigation config
  components/
    ui/         Design-system primitives (Button, Modal, Toast, …)
    layout/     AppShell, Sidebar, MobileNavigation
  features/     One folder per route (today, money, plans, …) + dev gallery
  i18n/         Config, dictionaries (ro/en), formatters, locale provider
  lib/          Framework-agnostic hooks and helpers
  styles/       Design tokens + global CSS
  test/         Test setup and render helper
e2e/            Playwright specs
```

## Routes

- `/app/today` · `/app/money` · `/app/plans` · `/app/documents`
- `/app/reports` · `/app/ai` · `/app/settings`
- `/app/help` — reached from the mobile header menu sheet
- `/dev/ui` — component gallery (development builds only)
- `/` redirects to `/app/today`; unknown paths render a Not-Found page.

On phones the bottom bar has five positions (Today, Money, a central Add, Plans,
AI); Documents, Reports, Settings and Help live in the header menu sheet.

## Design system

Colors, spacing, radii and shadows are defined once as tokens and consumed via
Tailwind. Palette: very light canvas, white surfaces, navy text, cobalt for the
primary action, turquoise for progress/positive, yellow for warnings only, red
for real problems only. Spacing follows an 8px system; radii are 14–18px;
shadows are intentionally subtle. All interactive targets are ≥44px, no visible
text is below 14px, focus is always visible and the app is fully keyboard
navigable.

## Internationalization

No visible string is hardcoded in a component — everything routes through the
`ro` (canonical) and `en` dictionaries. Language, locale, currency and text
direction are managed centrally (`src/i18n/config.ts`), with an RTL-ready
`dir` wired end-to-end. Numbers, dates and currency use `Intl` helpers; never
build translated sentences by concatenation.

## Environment

Copy `.env.example` to `.env.local` for local development. Only `VITE_`-prefixed
variables reach the client. No real secrets are committed.

## Authentication & profiles (Supabase)

Auth, the personal profile and onboarding run on Supabase.

### 1. Configure `.env.local`

```
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Use a **separate development project** — never the production project, and never
`saveflow`. Both values are safe in the browser bundle. Never put a
`service_role`/secret key, database password or personal access token in the
frontend. If configuration is missing, the app fails safe with a controlled
screen instead of crashing.

### 2. Run the migration on your dev project

The migration creates `public.profiles` with row-level security (each user can
read/insert/update only their own row; `anon` has no access; no `DELETE` from
the browser).

```bash
# Link once (needs your project ref + database password, entered by you):
npx supabase link --project-ref <your-project-ref>
# Apply pending migrations to the linked dev project:
npx supabase db push
```

Locally (requires Docker) you can instead run `npx supabase start` then
`npx supabase db reset`, and execute the RLS test with `npx supabase test db`.

### 3. Redirect URLs (Supabase Dashboard → Authentication → URL Configuration)

Add your app origin(s) to **Redirect URLs**, including these paths:

- `<origin>/auth/verify-email` — email confirmation link
- `<origin>/auth/reset-password` — password-recovery link

For local dev that is `http://localhost:5173/auth/verify-email` and
`http://localhost:5173/auth/reset-password`.

### 4. Email verification

Keep **Confirm email** enabled (Authentication → Providers → Email). New sign-ups
land on `/auth/verify-email`; opening the emailed link confirms the account and
signs the user in. Only email/password is enabled — no OAuth providers are shown
until they are configured and working.

## Launch checklist

Before shipping to production:

- Enable **Prevent use of leaked passwords** before production, if the Supabase
  plan allows (Authentication → Policies; checks passwords against
  HaveIBeenPwned). Accepted as pending for the development project.

See [docs/launch-roadmap.md](./docs/launch-roadmap.md) for the full,
evidence-based launch-readiness audit and the remaining staged plan to a
public launch, [docs/public-site-and-legal.md](./docs/public-site-and-legal.md)
for the public website's route map, page contracts, and the Privacy/
Terms/Refund content — a complete, factually-grounded pre-launch draft,
still pending professional legal review and a real effective date before
publication — and [docs/ci-architecture.md](./docs/ci-architecture.md)
for the CI/CD threat model and workflow architecture.
`.github/workflows/` now exists (`ci.yml`/`e2e.yml`/`supabase-local.yml`)
and every command in it has been verified locally, but this repository
has never been pushed to GitHub — no real GitHub Actions run has ever
executed any of it yet (see that document's own § 8 for the exact line
between "verified locally" and "verified on GitHub").

## Testing

```bash
npm run test                          # unit + component tests
npm run test:e2e                      # Playwright (responsive + screenshots)
npm run test:scripts                  # local tooling + CI-workflow structural checks
npm run test:security:audit-baseline  # npm audit, gated against the checked-in baseline
```

Tests use no real accounts, passwords or emails.

Before pushing a change to `.github/workflows/`, run
`npm run test:scripts` locally — it re-verifies every workflow file
against the same invariants CI itself depends on (pinned actions,
minimal permissions, no secrets, no forbidden remote/deploy command; see
`scripts/ci/workflowSecurity.test.ts`).
