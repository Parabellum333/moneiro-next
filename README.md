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
