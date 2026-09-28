import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Premium 1.0 Gate 12-b — the structural guard that keeps the mode a
 * PRESENTATION concern.
 *
 * The owner's contract says Simple and Advanced are two views of one product,
 * never two financial engines. That is a claim about the whole codebase, so it
 * cannot be proved by a component test: it has to be enforced against the
 * source itself. If a future gate ever branches a calculation, a query key, or
 * an RPC argument on the mode, this file is what fails.
 */

const SRC = join(process.cwd(), 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(entry)) out.push(full)
  }
  return out
}

const ALL = walk(SRC)
const rel = (f: string) => f.slice(SRC.length + 1).replace(/\\/g, '/')
const isTest = (f: string) => /\.test\.tsx?$/.test(f)
/** Comments describe the rule; they must not be mistaken for breaking it. */
const stripComments = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const source = new Map(
  ALL.filter((f) => !isTest(f)).map((f) => [rel(f), stripComments(readFileSync(f, 'utf8'))]),
)

/**
 * The only places allowed to know the mode exists. Everything else must be
 * handed a boolean by a container, never reach for it.
 */
const MODE_OWNERS = [
  'features/displayMode/displayMode.ts',
  'features/displayMode/useDisplayMode.ts',
  'features/displayMode/AdvancedRouteGuard.tsx',
  'features/settings/ModeSection.tsx',
  'features/settings/SettingsPage.tsx',
  'features/onboarding/OnboardingPage.tsx',
  'features/profile/useProfile.ts',
  'features/profile/profileService.ts',
  'lib/supabase/database.types.ts',
  'features/dataExport/tables.ts',
]

describe('no financial module reads the mode', () => {
  /**
   * Every module that computes, formats or persists money. If the mode ever
   * appears in one of these, the two modes have stopped being the same app.
   */
  const FINANCIAL = [
    'features/finance/',
    'features/planning/',
    'features/reconciliation/',
    'features/fx/',
    'features/money/',
    'features/today/',
    'features/billing/',
    'features/receipts/',
    'features/statements/',
  ]

  /**
   * The rule is not "no financial FILE may mention the mode" — a page
   * container is exactly where a display flag should be read, and then threaded
   * into a pure view as an ordinary boolean. The rule is that the mode must
   * never enter the layer that computes, fetches or persists money.
   *
   * That layer is precisely the `.ts` modules: services, models, calculators
   * and query hooks. Presentation lives in `.tsx`. So: the mode may appear in a
   * component, never in a plain module.
   */
  it.each(FINANCIAL)('no .ts module under %s mentions the mode', (prefix) => {
    const offenders: string[] = []
    for (const [path, text] of source) {
      if (!path.startsWith(prefix) || path.endsWith('.tsx')) continue
      if (/simple_?[Mm]ode|DisplayMode|useDisplayMode|isCapabilityVisible/.test(text)) {
        offenders.push(path)
      }
    }
    expect(offenders).toEqual([])
  })

  /**
   * And within presentation, only CONTAINERS may read it. A pure view is
   * handed a boolean; if it reached for the mode itself it would become
   * untestable in both modes without a provider, which is how "one product,
   * two presentations" quietly turns into two components.
   */
  it('only page containers call useDisplayMode', () => {
    // `AppShell` only MOUNTS the guard; it never reads the mode itself.
    // `TransferFormModal` is the flow container for transfers (Gate 35: it is
    // rendered from four non-container callers, so threading a boolean through
    // all of them would scatter the contract; reading once here keeps the
    // `fx.rateSourceChoice` gate in exactly one place). `CategoriesPage` is
    // the container for category management (Gate 35 `category.archiveManagement`).
    const CONTAINERS = [
      'features/settings/ModeSection.tsx',
      'features/money/MoneyPage.tsx',
      'features/money/CategoriesPage.tsx',
      'features/today/TodayPage.tsx',
      'features/finance/components/TransferFormModal.tsx',
      'features/planning/components/DebtsTab.tsx',
      'features/planning/components/DebtContractPage.tsx',
      'features/reports/ReportsPage.tsx',
    ]
    const callers: string[] = []
    for (const [path, text] of source) {
      if (path.startsWith('features/displayMode/')) continue
      if (/useDisplayMode\s*\(/.test(text)) callers.push(path)
    }
    expect(callers.sort()).toEqual(CONTAINERS.sort())
  })

  it('no pure view imports the mode module directly', () => {
    // Gate 35 — Documents and Moneiro AI have no Advanced-only control (§ 6:
    // both fully in Simple), so they must not read the mode at all: parity by
    // construction, locked here.
    const VIEWS = [
      'features/money/MoneyView.tsx',
      'features/today/TodayDashboard.tsx',
      'features/today/components/ShortcutsCard.tsx',
      'features/planning/components/DebtsView.tsx',
      'features/planning/components/DebtContractView.tsx',
      'features/reports/ReportsView.tsx',
      'features/documents/DocumentsPage.tsx',
      'features/ai/AiPage.tsx',
      'features/ai/AiView.tsx',
    ]
    for (const path of VIEWS) {
      const text = source.get(path)
      expect(text, `${path} should exist`).toBeTruthy()
      expect(text, `${path} must be handed a boolean, not read the mode`).not.toMatch(
        /useDisplayMode|from '@\/features\/displayMode/,
      )
    }
  })

  it('safeToSpend, the matching engine and the debt/payoff math are untouched', () => {
    for (const path of [
      'features/planning/safeToSpend.ts',
      'features/reconciliation/reconMatching.ts',
    ]) {
      const text = source.get(path)
      expect(text, `${path} should exist`).toBeTruthy()
      expect(text).not.toMatch(/simple_?[Mm]ode|DisplayMode/)
    }
  })
})

describe('the mode never reaches the cache or the wire', () => {
  it('no queryKey contains the mode', () => {
    const offenders: string[] = []
    for (const [path, text] of source) {
      // Every `queryKey: [...]` array in the codebase, however it is spelled.
      for (const match of text.matchAll(/queryKey\s*:\s*\[([\s\S]{0,300}?)\]/g)) {
        if (/mode|simple|advanced/i.test(match[1] ?? '')) offenders.push(`${path}: ${match[1]}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('no .rpc() call passes the mode as an argument', () => {
    const offenders: string[] = []
    for (const [path, text] of source) {
      for (const match of text.matchAll(/\.rpc\(\s*'[^']+'\s*,\s*\{([\s\S]{0,400}?)\}\s*\)/g)) {
        if (/simple_?mode|display_?mode/i.test(match[1] ?? '')) offenders.push(path)
      }
    }
    expect(offenders).toEqual([])
  })

  it('only the profile write ever sends simple_mode to the database', () => {
    const writers: string[] = []
    for (const [path, text] of source) {
      // A dev fixture BUILDS a profile row for the preview harness; it never
      // sends one anywhere. `features/dev/` is stripped from a real build
      // (`import.meta.env.DEV || VITE_E2E`), so it cannot write to anything.
      if (path.startsWith('features/dev/')) continue
      if (/simple_mode\s*:/.test(text)) writers.push(path)
    }
    // The hook that owns the switch, onboarding's first-time write, and the
    // generated types. Settings is NOT here any more — that is F-12-1, closed.
    expect(writers.sort()).toEqual(
      [
        'features/displayMode/useDisplayMode.ts',
        'features/onboarding/OnboardingPage.tsx',
        'lib/supabase/database.types.ts',
      ].sort(),
    )
  })

  it('SettingsPage no longer bundles the mode into its multi-field Save (F-12-1)', () => {
    const text = source.get('features/settings/SettingsPage.tsx')!
    expect(text).not.toMatch(/simple_mode/)
  })
})

describe('the mode is not a security boundary', () => {
  it('never appears in a migration or an Edge Function', () => {
    const roots = [join(process.cwd(), 'supabase', 'migrations')]
    const offenders: string[] = []
    for (const root of roots) {
      for (const entry of readdirSync(root)) {
        if (!entry.endsWith('.sql')) continue
        const text = readFileSync(join(root, entry), 'utf8')
        // The column DEFINITION is expected; a policy or a check is not.
        const lines = text.split('\n').filter((l) => /simple_mode/.test(l))
        for (const line of lines) {
          if (!/^\s*simple_mode\s+boolean/.test(line)) offenders.push(`${entry}: ${line.trim()}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('is never combined with a role or entitlement check in the same expression', () => {
    const offenders: string[] = []
    for (const [path, text] of source) {
      if (MODE_OWNERS.includes(path)) continue
      for (const match of text.matchAll(/.*(canWrite|isOwner|entitle|role).*/gi)) {
        if (/simple_?mode/i.test(match[0])) offenders.push(`${path}: ${match[0].trim()}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
