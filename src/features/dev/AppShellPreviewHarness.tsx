import { useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { AppShell } from '@/components/layout/AppShell'
import { ActivePathOverrideProvider } from '@/components/layout/NavItemLink'
import { GoalsTodayView } from '@/features/planning/components/GoalsTodayCard'
import { TodayDashboard } from '@/features/today/TodayDashboard'
import { TodayFirstRun } from '@/features/today/TodayPage'
import { SpendingPaceCard } from '@/features/today/components/SpendingPaceCard'
import {
  FIXTURE_DEPOSIT,
  FIXTURE_GOAL_PRIMARY,
  FIXTURE_GOAL_PROGRESS,
  FIXTURE_PACE,
  isTodayScenario,
  TODAY_SCENARIOS,
  TODAY_SCENARIO_LABEL,
  todayFixtureFor,
} from './todayFixtures'
import type { TodayScenario } from './todayFixtures'
import { MoneyView } from '@/features/money/MoneyView'
import type { MoneyTab } from '@/features/money/moneyContract'
import { PlanLimitDialog } from '@/features/billing/components/PlanLimitDialog'
import { AccountDetailView } from '@/features/money/AccountDetailPage'
import { buildLedgerView } from '@/features/money/ledgerModel'
import {
  isLedgerScenario,
  LEDGER_ACCOUNT_NAMES,
  LEDGER_CATEGORY_NAMES,
  LEDGER_SCENARIOS,
  LEDGER_SCENARIO_LABEL,
  ledgerFixtureFor,
} from './ledgerFixtures'
import type { LedgerScenario } from './ledgerFixtures'
import { EmergencyFundView } from '@/features/planning/components/EmergencyFundView'
import {
  EMERGENCY_SCENARIOS,
  EMERGENCY_SCENARIO_LABEL,
  emergencyFixtureFor,
  isEmergencyScenario,
} from './emergencyFixtures'
import type { EmergencyScenario } from './emergencyFixtures'
import { TransactionsTab } from '@/features/money/components/TransactionsTab'
import {
  TRANSACTIONS_PAGE_SCENARIOS,
  TRANSACTIONS_PAGE_SCENARIO_LABEL,
  isTransactionsPageScenario,
  transactionsPageFixtureFor,
} from './transactionsPageFixtures'
import type { TransactionsPageScenario } from './transactionsPageFixtures'
import { DebtsView } from '@/features/planning/components/DebtsView'
import { DebtContractView } from '@/features/planning/components/DebtContractView'
import { DebtPaymentHistory } from '@/features/planning/components/DebtPaymentHistory'
import { CardSimulatorPanel } from '@/features/planning/components/CardSimulatorPanel'
import { PrepaymentSimulator } from '@/features/planning/components/PrepaymentSimulator'
import { RateHistorySection } from '@/features/planning/components/RateHistorySection'
import {
  DEBT_SCENARIOS,
  DEBT_SCENARIO_LABEL,
  debtFixtureFor,
  isDebtScenario,
} from './debtFixtures'
import type { DebtScenario } from './debtFixtures'
import {
  MODE_SCENARIO_NOTES,
  isModeScenario,
  profileFixture,
} from './modeFixtures'
import type { ModeScenario } from './modeFixtures'
import { profileQueryKey } from '@/features/profile/useProfile'
import { ModeSection } from '@/features/settings/ModeSection'
import { StepPreferences } from '@/features/onboarding/OnboardingPage'
import {
  AdvancedRecordNotice,
  AdvancedRedirectNotice,
} from '@/features/displayMode/AdvancedRouteGuard'
import { draftFromAccount } from '@/features/finance/components/accountDraft'
import { TransactionFormModal } from '@/features/finance/components/TransactionFormModal'
import {
  isMoneyScenario,
  MONEY_SCENARIOS,
  MONEY_SCENARIO_LABEL,
  moneyFixtureFor,
  RON_TRANSACTIONS,
} from './moneyFixtures'
import type { MoneyScenario } from './moneyFixtures'
import type { TransactionFilterState } from '@/features/money/transactionFilters'
import { FIXTURE_CATEGORIES, RON_ACCOUNTS } from './moneyFixtures'
import { StatementsListView } from '@/features/reconciliation/components/StatementsListView'
import { StatementDetailView } from '@/features/reconciliation/components/StatementDetailView'
import { StatementLineItem } from '@/features/reconciliation/components/StatementLineItem'
import {
  ImportConfirmStep,
  ImportFileStep,
  ImportPreviewStep,
  WizardStepper,
} from '@/features/reconciliation/components/ImportWizardSteps'
import { CsvMappingForm } from '@/features/reconciliation/components/CsvMappingForm'
import { COMMON_DATE_FORMATS } from '@/features/reconciliation/parsers/dates'
import {
  buildStatementRows,
  filterLines,
  isoDayOf,
  periodLabel,
  tallyLines,
} from '@/features/reconciliation/statementsModel'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import type { LineFilter } from '@/features/reconciliation/statementsContract'
import type { CsvMapping } from '@/features/reconciliation/parsers/csv'
import {
  FIXTURE_ACCOUNT_NAMES,
  isStatementScenario,
  STATEMENT_SCENARIOS,
  STATEMENT_SCENARIO_LABEL,
  statementFixtureFor,
} from './statementFixtures'
import type { StatementScenario } from './statementFixtures'
import { IgnoreLineModal } from '@/features/reconciliation/components/IgnoreLineModal'
import { ReconcileView } from '@/features/reconciliation/components/ReconcileView'
import { buildLineViews, groupMatchesByLine, summarize } from '@/features/reconciliation/reconcileModel'
import {
  FIXTURE_CLOSING,
  FIXTURE_OPENING,
  FIXTURE_PERIOD,
  isReconcileScenario,
  RECONCILE_SCENARIOS,
  RECONCILE_SCENARIO_LABEL,
  reconcileFixtureFor,
} from './reconcileFixtures'
import type { ReconcileScenario } from './reconcileFixtures'
import type { ReconcileLineFilter } from '@/features/reconciliation/reconcileContract'
import { filterLineViews } from '@/features/reconciliation/reconcileModel'

/**
 * Gate 7a.1 — dev-only fixture content for the `/dev/app-shell` harness.
 * Not shipped in production (routed only under `import.meta.env.DEV ||
 * VITE_E2E`, same as every other `src/features/dev/*Harness.tsx`). Purely
 * static/synthetic: no financial figures, no username, no Supabase query or
 * mutation — exists only to prove AppShell's own spacing/overlap/scroll
 * behavior (max-width, page padding, distance from sidebar, room above the
 * bottom bar, whether the FAB covers content), never to preview real
 * Today/Money page content or design (redesigning those pages is explicitly
 * out of this gate's scope).
 */
const PREVIEW_ROWS = Array.from({ length: 14 }, (_, i) => `Fixture row ${i + 1} of 14`)

/** A tiny, entirely synthetic CSV — enough for `CsvMappingForm` to show real
 *  column choosers. Parsed in-process by the real CSV row splitter; no file,
 *  no worker, no hash, no upload. */
const PREVIEW_CSV = [
  'Date,Amount,Description,Merchant',
  '2026-03-02,-128.40,Fixture grocery store,Fixture Market',
  '2026-03-03,4200.00,Fixture salary,',
  '2026-03-05,-80.00,Fixture transport pass,Fixture Transit',
].join(String.fromCharCode(10))

const PREVIEW_MAPPING: CsvMapping = {
  hasHeader: true,
  dateFormat: COMMON_DATE_FORMATS[0],
  signMode: 'signed',
  invertSign: false,
  delimiter: ',',
  decimalSeparator: undefined,
  thousandsSeparator: undefined,
  columns: { bookingDate: 0, amount: 1, description: 2, merchant: 3 },
}

const CONTEXTS = ['today', 'money', 'settings'] as const
type PreviewContext = (typeof CONTEXTS)[number]

function isPreviewContext(value: string | undefined): value is PreviewContext {
  return (CONTEXTS as readonly string[]).includes(value ?? '')
}

const CONTEXT_LABEL: Record<PreviewContext, string> = {
  today: 'Today',
  money: 'Money',
  settings: 'Settings',
}

/**
 * Gate 7a.2 — plain <Link>s (not NavItemLink: these aren't real NAV_ITEMS
 * destinations, just this harness's own way to trigger a real client-side
 * pathname change between fixture contexts, so AppShell's route-change
 * focus/scroll behavior is exercised for real — both for manual exploration
 * and for Playwright).
 *
 * Gate 8a extends the same switcher with the Today dashboard scenarios, so
 * moving between them is a genuine URL change inside the real AppShell — no
 * new route, no query param, no DOM manipulation.
 */
function PreviewSwitcher({ current }: { current: string }) {
  const entries: { slug: string; label: string }[] = [
    ...CONTEXTS.map((c) => ({ slug: c, label: CONTEXT_LABEL[c] })),
    ...TODAY_SCENARIOS.map((s) => ({ slug: s, label: TODAY_SCENARIO_LABEL[s] })),
    ...MONEY_SCENARIOS.map((s) => ({ slug: s, label: MONEY_SCENARIO_LABEL[s] })),
    ...LEDGER_SCENARIOS.map((s) => ({ slug: s, label: LEDGER_SCENARIO_LABEL[s] })),
    ...STATEMENT_SCENARIOS.map((s) => ({ slug: s, label: STATEMENT_SCENARIO_LABEL[s] })),
    ...RECONCILE_SCENARIOS.map((s) => ({ slug: s, label: RECONCILE_SCENARIO_LABEL[s] })),
    ...EMERGENCY_SCENARIOS.map((s) => ({ slug: s, label: EMERGENCY_SCENARIO_LABEL[s] })),
    ...TRANSACTIONS_PAGE_SCENARIOS.map((s) => ({ slug: s, label: TRANSACTIONS_PAGE_SCENARIO_LABEL[s] })),
    ...DEBT_SCENARIOS.map((s) => ({ slug: s, label: DEBT_SCENARIO_LABEL[s] })),
  ]
  return (
    <nav aria-label="Dev preview context switcher" className="flex flex-wrap gap-2">
      {entries.map((entry) => (
        <Link
          key={entry.slug}
          to={`/dev/app-shell/${entry.slug}`}
          data-testid={`preview-switch-${entry.slug}`}
          className={
            entry.slug === current
              ? 'rounded-md bg-primary-soft px-3 py-1.5 text-sm font-medium text-primary'
              : 'rounded-md px-3 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface-muted'
          }
        >
          {entry.label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Gate 8a — the real `TodayDashboard` (and the real first-run branch of
 * `TodayPage`), rendered from static fixtures with no backend at all. The
 * Safe-to-Spend figures come from the real `computeSafeToSpend()` applied to
 * those fixtures (see `todayFixtures.ts`), so this preview can never show a
 * number production would not produce.
 *
 * Gate 8a.1 — in CLEAN CAPTURE MODE (`?capture=clean`) the switcher is not
 * rendered at all, so the previewed page starts immediately under the real
 * header, exactly where it does in the product. Owner-review captures are
 * taken in this mode: the switcher is this harness's own control surface, and
 * on a 390px viewport it consumed enough height to move the real fold. The
 * scenario itself still comes from the real pathname — the flag only
 * suppresses harness chrome, it never selects or alters content, and nothing
 * outside this harness reads it.
 */
function TodayPreview({ scenario, clean }: { scenario: TodayScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const { goalsFixture, ...props } = todayFixtureFor(scenario, i18n.language)

  return (
    <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
      {!clean && <PreviewSwitcher current={scenario} />}
      {scenario === 'today-first-run' ? (
        <TodayFirstRun greeting="" />
      ) : (
        <TodayDashboard
          {...props}
          pace={
            scenario === 'today-empty' ? undefined : (
              <SpendingPaceCard
                pace={scenario === 'today-loading' ? undefined : FIXTURE_PACE}
                language={i18n.language}
                isLoading={scenario === 'today-loading'}
                isError={false}
              />
            )
          }
          goals={
            goalsFixture === 'hidden' ? null : (
              <GoalsTodayView
                primary={goalsFixture === 'populated' ? FIXTURE_GOAL_PRIMARY : null}
                progress={goalsFixture === 'populated' ? FIXTURE_GOAL_PROGRESS : null}
                deposit={goalsFixture === 'populated' ? FIXTURE_DEPOSIT : null}
                showEmpty
              />
            )
          }
        />
      )}
    </div>
  )
}

/**
 * Gate 9a — the real `MoneyView` (its real tabs, its real accounts list and
 * master-detail, the real `TransactionList`, the real search/filter bar and
 * the real `TransactionFormModal`), rendered from static fixtures with no
 * backend at all.
 *
 * Tab and account selection are held in local state here rather than the URL:
 * this preview is mounted under `/dev/app-shell/:context?`, whose own path
 * segment already carries the scenario. The production page keeps them in the
 * URL (`MoneyPage`), which is where deep-linking is tested for real.
 *
 * `capture=clean` suppresses only this harness's own switcher — never any
 * page content, and never by DOM manipulation.
 */
function MoneyPreview({ scenario, clean }: { scenario: MoneyScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = moneyFixtureFor(scenario)
  const [tab, setTab] = useState<MoneyTab>(fixture.tab)
  const [selected, setSelected] = useState<string | null>(fixture.selectedAccountId)
  const [showArchivedTransactions, setShowArchivedTransactions] = useState(false)
  // Gate 9b-e-e-b — the filter state is real component state, seeded from the
  // fixture. A capture of a filtered surface is therefore the product's own
  // filtered render, reached through the same prop the container drives.
  const [filters, setFilters] = useState<TransactionFilterState>(fixture.filters)

  const activeAccounts = fixture.accounts.data.filter((a) => !a.is_archived)

  // Gate 9a.1, Finding B — the account-detail scenario renders the REAL view
  // behind `/app/money/:accountId` (`AccountDetailView`, which
  // `AccountDetailPage` itself returns), never a lookalike rebuilt here. Only
  // the container's hooks are replaced by fixture values.
  if (
    scenario === 'money-account-detail' ||
    scenario === 'money-account-detail-archived'
  ) {
    const account = fixture.accounts.data.find((a) => a.id === fixture.selectedAccountId) ?? null
    return (
      <div
        className="flex flex-col gap-6"
        data-preview-mode={clean ? 'clean' : 'default'}
        data-route-under-test="/app/money/:accountId"
      >
        {!clean && <PreviewSwitcher current={scenario} />}
        <AccountDetailView
          account={account}
          debt={null}
          savings={null}
          draft={account ? draftFromAccount(account, null, null) : null}
          language={i18n.language}
          isLoading={false}
          editOpen={false}
          onEdit={() => undefined}
          onCloseEdit={() => undefined}
          onArchive={() => undefined}
          onRestore={() => undefined}
          onNavigate={() => undefined}
        />
      </div>
    )
  }

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test="/app/money"
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      <MoneyView
        activeTab={tab}
        onTabChange={setTab}
        selectedAccountId={selected}
        onSelectAccount={setSelected}
        accounts={fixture.accounts}
        transactions={fixture.transactions}
        showArchivedTransactions={showArchivedTransactions}
        onShowArchivedTransactionsChange={setShowArchivedTransactions}
        filters={filters}
        onFiltersChange={setFilters}
        currencyOptions={fixture.currencyOptions}
        categories={fixture.categories}
        language={i18n.language}
        defaultCurrency="RON"
        showAdvancedTools
      />

      {/* The create/edit scenarios open the SAME shared form the product uses
          — never a lookalike. Edit is seeded with a fixture transaction. */}
      {fixture.openForm !== 'none' && (
        <TransactionFormModal
          open
          onClose={() => undefined}
          accounts={activeAccounts}
          categories={fixture.categories}
          txn={fixture.openForm === 'edit' ? RON_TRANSACTIONS[0] : null}
        />
      )}

      {/* The real Free-plan limit dialog, with static props — the entitlement
          hook itself is never called here, so no query is issued. */}
      {fixture.showLimitDialog && (
        <PlanLimitDialog
          open
          onClose={() => undefined}
          feature="accounts"
          limitType="active_count"
          limit={3}
          current={3}
          role="owner"
          manageHref="/app/money"
        />
      )}
    </div>
  )
}


/**
 * Gate 9b-b — the REAL Statements surfaces, from static fixtures.
 *
 * Every scenario mounts the same component production mounts:
 * `StatementsListView` (what `StatementsListPage` returns), the real wizard
 * steps from `ImportWizardSteps.tsx` (what `StatementImportPage` renders),
 * `CsvMappingForm` itself, and `StatementDetailView` wrapping the real
 * `StatementLineItem`s. Nothing is rebuilt for the screenshot.
 *
 * No file is read, no worker starts, no hash is computed and no query is
 * issued for the statement data — the fixtures ARE the parsed/queried result.
 * `data-route-under-test` records which real route each scenario stands for,
 * so the capture report can prove a scenario was taken on the surface it
 * claims.
 */
function StatementsPreview({ scenario, clean }: { scenario: StatementScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = statementFixtureFor(scenario)
  const [filter, setFilter] = useState<LineFilter>('all')
  const [search, setSearch] = useState('')
  const [mapping, setMapping] = useState<CsvMapping>(PREVIEW_MAPPING)

  const language = i18n.language
  const account = RON_ACCOUNTS[0] ?? null
  const lines = fixture.detail.lines
  const visible = filterLines(lines, filter, search)

  // Gate 9b-b.1 — the display rows are built by the REAL model from ISO
  // fixtures, so `formatIsoDate` and the reader's locale are genuinely
  // exercised. V1 shipped pre-formatted English strings, which is exactly how
  // "4 Mar 2026" ended up inside a Romanian interface.
  const listRows = buildStatementRows({
    imports: fixture.list.imports,
    counts: fixture.list.counts,
    exactFor: fixture.list.exactFor,
    accountNames: FIXTURE_ACCOUNT_NAMES,
    language,
  })

  const imp = fixture.detail.import
  const detailIdentity = imp
    ? {
        accountName: FIXTURE_ACCOUNT_NAMES.get(imp.account_id) ?? null,
        currency: imp.currency,
        format: String(imp.format).toUpperCase(),
        fileName: imp.file_name,
        status: imp.status,
        importedLabel: formatIsoDate(isoDayOf(imp.created_at), language),
        periodLabel: periodLabel(imp.period_start, imp.period_end, language),
        openingBalance:
          imp.statement_opening_balance != null ? String(imp.statement_opening_balance) : null,
        closingBalance:
          imp.statement_closing_balance != null ? String(imp.statement_closing_balance) : null,
      }
    : null

  const money = (value: string) => formatMoney(value, 'RON', language)
  const previewRows = fixture.importStep.rows.map((row) => ({
    bookingLabel: formatIsoDate(row.bookingDate, language),
    description: row.description,
    amount: row.amount,
    amountLabel: money(row.amount),
  }))

  const frame = (children: ReactNode) => (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test={fixture.routeUnderTest}
      data-preview-surface={fixture.surface}
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      {children}
    </div>
  )

  if (fixture.surface === 'list') {
    return frame(
      <>
        <StatementsListView
          rows={listRows}
          isLoading={fixture.list.isLoading}
          isError={fixture.list.isError}
          importsTruncated={fixture.list.importsTruncated}
          countsTruncated={fixture.list.countsTruncated}
          hasAccounts={fixture.list.hasAccounts}
          onImport={() => undefined}
        />
        {/* The real Free-plan dialog with static props — the entitlement hook
            is never called here, so no query is issued. */}
        {fixture.list.showLimitDialog && (
          <PlanLimitDialog
            open
            onClose={() => undefined}
            feature="statement_imports"
            limitType="monthly_quota"
            limit={3}
            current={3}
            role="owner"
            manageHref="/app/money/statements"
          />
        )}
      </>,
    )
  }

  if (fixture.surface === 'import') {
    const step = fixture.importStep
    return frame(
      <>
        <header className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {i18n.t('reconciliation:wizard.title')}
          </h1>
          <p className="max-w-prose text-sm text-ink-muted">{i18n.t('reconciliation:wizard.privacy')}</p>
        </header>

        <WizardStepper current={step.step} includeMapping={step.includeMapping} />

        {step.step === 'file' && (
          <ImportFileStep
            accountId="acc-checking"
            accountOptions={RON_ACCOUNTS.filter((a) => !a.is_archived).map((a) => ({
              value: a.id,
              label: `${a.name} · ${a.currency}`,
            }))}
            onAccountChange={() => undefined}
            fileState="ready"
            fileName="fixture-statement.csv"
            detectedFormat="csv"
            errorMessage={null}
            repeatWarning={false}
            onPickFile={() => undefined}
            onCancel={() => undefined}
            onNext={() => undefined}
          />
        )}

        {step.step === 'map' && (
          <CsvMappingForm
            text={PREVIEW_CSV}
            delimiter=","
            mapping={mapping}
            onChange={setMapping}
            accountId={null}
            onProfileApplied={() => undefined}
            onBack={() => undefined}
            onNext={() => undefined}
          />
        )}

        {step.step === 'preview' && (
          <ImportPreviewStep
            summary={step.summary}
            currency="RON"
            openingLabel={money('8200.0000')}
            closingLabel={money('8420.5000')}
            rows={previewRows}
            shownRows={step.shownRows}
            isLiability={false}
            errors={step.errors}
            fingerprintsTruncated={step.fingerprintsTruncated}
            onBack={() => undefined}
            onNext={() => undefined}
          />
        )}

        {step.step === 'confirm' && (
          <ImportConfirmStep
            accountName="Fixture checking"
            currency="RON"
            format="CSV"
            periodLabel={periodLabel('2026-03-01', '2026-03-31', language) ?? '—'}
            openingLabel={money('8200.0000')}
            closingLabel={money('8420.5000')}
            profileName={null}
            summary={step.summary}
            repeatWarning={false}
            commitError={null}
            committing={false}
            onBack={() => undefined}
            onConfirm={() => undefined}
          />
        )}
      </>,
    )
  }

  return frame(
    <StatementDetailView
      identity={detailIdentity}
      loadedCount={lines.length}
      isLoading={fixture.detail.isLoading}
      isError={fixture.detail.isError}
      notFound={fixture.detail.notFound}
      tally={tallyLines(lines)}
      visibleCount={visible.length}
      filter={filter}
      onFilterChange={setFilter}
      search={search}
      onSearchChange={setSearch}
      linesTruncated={fixture.detail.linesTruncated}
      candidatesTruncated={fixture.detail.candidatesTruncated}
      reconcileHref={account ? `/app/money/${account.id}/reconcile` : null}
      onReconcile={() => undefined}
      language={language}
    >
      {visible.map((line) => (
        <StatementLineItem
          key={line.id}
          line={line}
          account={account}
          accounts={RON_ACCOUNTS}
          categories={FIXTURE_CATEGORIES}
          candidates={[]}
          matchesForLine={[]}
          txLabel={(id) => id.slice(0, 8)}
          householdId="dev-preview-household-fixture"
          locked={detailIdentity?.status === 'committed' || detailIdentity?.status === 'archived'}
        />
      ))}
    </StatementDetailView>,
  )
}


/**
 * Gate 9b-c-a — the REAL reconciliation surface, from static fixtures.
 *
 * Every scenario mounts `ReconcileView` — exactly what `ReconcilePage` returns
 * — and builds its rows with the REAL `buildLineViews`, `formatIsoDate` and
 * `formatMoney`, so the locale and the money formatter are genuinely
 * exercised rather than faked with literals (the Gate 9b-b.1 lesson).
 *
 * No query, no mutation and no backend: the fixtures ARE the queried result,
 * and every callback is inert. `data-route-under-test` records which real route
 * each scenario stands for, so the capture report can prove a screenshot was
 * taken on the surface it claims.
 */
function ReconcilePreview({ scenario, clean }: { scenario: ReconcileScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = reconcileFixtureFor(scenario)
  const language = i18n.language

  const [filter, setFilter] = useState<ReconcileLineFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedLineId, setSelectedLineId] = useState<string | null>(fixture.selectedLineId)
  // The one non-inert callback: Gate 9b-c-a.1 has to prove the row action
  // really opens the real dialog — focus trap, scroll lock and footer included
  // — which only mounting the production modal can show. Nothing is submitted
  // from the preview; the mutation inside it is never reached.
  const [ignoreLineId, setIgnoreLineId] = useState<string | null>(null)
  // Published as `data-confirm-calls` so the capture pass can PROVE, not
  // assume, that clicking a withheld candidate action reaches no handler.
  const [confirmCalls, setConfirmCalls] = useState(0)

  const money = (value: string) => formatMoney(value, fixture.currency, language)

  const lineViews = buildLineViews({
    lines: fixture.lines,
    matchesByLine: groupMatchesByLine(fixture.matches),
    isLiability: fixture.isLiability,
    readOnly: fixture.readOnly,
    language,
  })
  const visibleLines = filterLineViews(lineViews, filter, search)

  // The candidate dates are ISO in the fixture; formatted here with the real
  // helper so a locale regression shows up in the capture.
  const candidates = fixture.candidates.map((candidate) => ({
    ...candidate,
    occurredLabel: formatIsoDate(candidate.occurredOn.slice(0, 10), language),
  }))

  const identity = {
    ...fixture.identity,
    periodLabel:
      fixture.identity.status === null
        ? null
        : `${formatIsoDate(FIXTURE_PERIOD.start, language)} – ${formatIsoDate(FIXTURE_PERIOD.end, language)}`,
    openingLabel: fixture.identity.status === null ? null : money(FIXTURE_OPENING),
    closingLabel: fixture.identity.status === null ? null : money(FIXTURE_CLOSING),
  }

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test={fixture.routeUnderTest}
      data-preview-surface="reconcile"
      data-confirm-calls={confirmCalls}
      data-testid="reconcile-preview-surface"
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      <ReconcileView
        identity={identity}
        isLoading={false}
        accountMissing={false}
        startSurface={
          <Card elevation="plain" className="flex flex-col gap-4 p-4">
            <p className="max-w-prose text-xs text-ink-subtle">
              {i18n.t('reconciliation:reconcile.manualHint')}
            </p>
            <div className="flex justify-end">
              <Button disabled>{i18n.t('reconciliation:reconcile.create')}</Button>
            </div>
          </Card>
        }
        sectionErrors={fixture.sectionErrors}
        summary={summarize(fixture.lines, fixture.partial)}
        result={fixture.result}
        lines={lineViews}
        visibleLines={visibleLines}
        filter={filter}
        onFilterChange={setFilter}
        search={search}
        onSearchChange={setSearch}
        selectedLineId={selectedLineId}
        onSelectLine={setSelectedLineId}
        candidates={candidates}
        linesTruncated={fixture.linesTruncated}
        candidatesTruncated={fixture.candidatesTruncated}
        readOnly={fixture.readOnly}
        canReopen={fixture.canReopen}
        finalizeLooksReady={fixture.finalizeLooksReady}
        finalizePending={fixture.finalizePending}
        reopenPending={false}
        pendingLineAction={fixture.pendingLineAction}
        finalizeError={
          fixture.finalizeError ? i18n.t('reconciliation:errors.generic') : null
        }
        onFinalize={() => undefined}
        onReopen={() => undefined}
        onAdjust={() => undefined}
        onConfirmCandidate={() => setConfirmCalls((count) => count + 1)}
        onSplit={() => undefined}
        onUnconfirm={() => undefined}
        onIgnore={(lineId) => setIgnoreLineId(lineId)}
        onRestore={() => undefined}
        onCreateTransaction={() => undefined}
        txLabel={(id) => `Fixture ${id.slice(0, 10)}`}
        language={language}
        backHref="/app/money/acc-checking"
      />
      {ignoreLineId !== null && (
        <IgnoreLineModal open onClose={() => setIgnoreLineId(null)} lineId={ignoreLineId} />
      )}
    </div>
  )
}

/**
 * Gate 9b-d-a — the per-account LEDGER, on the real account-detail view.
 *
 * Mounts `AccountDetailView` — exactly what `AccountDetailPage` returns — and
 * feeds it a model built by the REAL `buildLedgerView()` from static fixture
 * rows. Nothing here computes a balance, a sign or a running total, so a
 * regression in the model shows up in the capture instead of being papered
 * over by the fixture. No query, no mutation, no backend; every callback is
 * inert.
 */
function LedgerPreview({ scenario, clean }: { scenario: LedgerScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = ledgerFixtureFor(scenario)

  const ledger = fixture.isLoading || fixture.isError
    ? null
    : buildLedgerView({
        list: fixture.list,
        accountId: fixture.account.id,
        initialBalance: fixture.account.initial_balance,
      })

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test={fixture.routeUnderTest}
      data-preview-surface="account-ledger"
      data-ledger-canonical-balance={fixture.account.balance}
      data-ledger-account-currency={fixture.account.currency}
      data-ledger-fixture-pages={String(fixture.pageCount)}
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      <AccountDetailView
        account={fixture.account}
        debt={null}
        savings={null}
        draft={draftFromAccount(fixture.account, null, null)}
        language={i18n.language}
        isLoading={false}
        editOpen={false}
        onEdit={() => undefined}
        onCloseEdit={() => undefined}
        onArchive={() => undefined}
        onNavigate={() => undefined}
        ledger={ledger}
        ledgerLoading={fixture.isLoading}
        ledgerError={fixture.isError}
        accountName={(id) => LEDGER_ACCOUNT_NAMES[id] ?? null}
        categoryLabel={(id) => LEDGER_CATEGORY_NAMES[id] ?? null}
        hasNextPage={fixture.hasNextPage}
        isFetchingNextPage={fixture.isFetchingNextPage}
        isNextPageError={fixture.isNextPageError}
        pageCount={fixture.pageCount}
        onLoadMore={() => undefined}
      />
    </div>
  )
}

/**
 * Gate 9b-e-d-b — the EMERGENCY FUND panel, on the real component.
 *
 * Mounts the REAL `EmergencyFundView` — exactly what `EmergencyFundPanel`
 * renders once its queries resolve — and feeds it static fixture totals. The
 * real `computeEmergencyFund()` derives every figure inside the view, so a
 * regression in the formula, the currency labelling or the mismatch handling
 * shows up in the capture instead of being papered over by the fixture. No
 * query, no mutation, no backend; the category toggle is inert.
 */
function EmergencyPreview({ scenario, clean }: { scenario: EmergencyScenario; clean: boolean }) {
  const { t } = useTranslation(['savings'])
  const fixture = emergencyFixtureFor(scenario)

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test={fixture.routeUnderTest}
      data-preview-surface="emergency-fund-scenario"
      data-emergency-scenario={scenario}
      data-emergency-can-write={String(fixture.canWrite)}
      data-emergency-window-months={String(fixture.spend.window.months)}
      data-emergency-today={fixture.spend.window.until}
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      {/* The same heading shape the real goal detail page has: an <h1> for the
          goal and an <h2> for the emergency-fund section. Without it the
          capture would be a card floating in an <h1>-less page, and the a11y
          scan would rightly flag the heading order.

          Gate 9b-e-d-b.1 — `fixture.note` explains the SCENARIO to a reviewer.
          That is dev copy, not product copy, and an owner-review capture must
          show only what a user would see. In clean mode it is not rendered at
          all: not hidden with CSS, not removed from the DOM afterwards —
          simply never emitted. The section heading uses the real translation
          for the same reason, so every word in a clean capture comes from the
          product's own dictionary. */}
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{fixture.goal.title}</h1>
        {!clean && (
          <p className="text-sm text-ink-muted" data-dev-note="emergency-scenario">
            {fixture.note}
          </p>
        )}
      </header>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">{t('savings:emergency.title')}</h2>
      <EmergencyFundView
        goal={fixture.goal}
        current={fixture.current}
        canWrite={fixture.canWrite}
        spend={fixture.spend}
        categories={fixture.categories}
        onToggleEssential={() => undefined}
      />
      </section>
    </div>
  )
}

/**
 * Gate 9b-e-e-b — Money -> Transactions, PAGINATED, on the real component.
 *
 * Mounts the REAL `TransactionsTab` — exactly what `MoneyView` renders — with
 * a fixture page state and real, editable filter state.
 *
 * Gate 9b-e-g — NO filter is simulated here any more, search included: the
 * database applies all seven, so every scenario supplies exactly the rows the
 * database would have returned and the component renders them unnarrowed.
 * That is also what makes the search-found-deep scenario meaningful — its rows
 * are ones a browser-side filter could never have reached. No query, no
 * mutation, no backend; `fetchNextPage` is inert.
 */
function TransactionsPagePreview({
  scenario,
  clean,
}: {
  scenario: TransactionsPageScenario
  clean: boolean
}) {
  const { i18n } = useTranslation()
  const fixture = transactionsPageFixtureFor(scenario)
  const [showArchivedTransactions, setShowArchivedTransactions] = useState(fixture.showArchived)
  const [filters, setFilters] = useState<TransactionFilterState>(fixture.filters)

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test={fixture.routeUnderTest}
      data-preview-surface="transactions-page-scenario"
      data-txn-scenario={scenario}
      data-txn-currency-options={fixture.currencyOptions.join(',')}
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      {/* The same heading shape the real Money page has, so the capture is a
          page and the a11y scan sees a valid heading order.

          `fixture.note` explains the SCENARIO to a reviewer. That is dev copy,
          not product copy, so in clean mode it is never emitted at all. */}
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Bani</h1>
        {!clean && (
          <p className="text-sm text-ink-muted" data-dev-note="transactions-scenario">
            {fixture.note}
          </p>
        )}
      </header>
      <TransactionsTab
        pagination={fixture.pagination}
        showArchived={showArchivedTransactions}
        onShowArchivedChange={setShowArchivedTransactions}
        filters={filters}
        onFiltersChange={setFilters}
        accounts={fixture.accounts}
        categories={fixture.categories}
        currencyOptions={fixture.currencyOptions}
        language={i18n.language}
      />
    </div>
  )
}


/**
 * Premium 1.0 Gate 10-b — the REAL `DebtsView` and `DebtContractView`, rendered
 * from static fixtures with no backend at all.
 *
 * Both are pure views since this gate, which is exactly what makes this
 * possible: every state below — including a FAILED load and PENDING totals,
 * neither of which was reachable before — comes from props.
 *
 * The history is the real `DebtPaymentHistory` too, fed the rows a keyset page
 * would have returned. Nothing here re-implements a component, and nothing here
 * computes a financial figure: the payoff estimates come from the real
 * `estimatePayoff()` and the schedules from the real `generateSchedule()`.
 *
 * `capture=clean` suppresses only this harness's own switcher — never any page
 * content, and never by DOM manipulation.
 */
function DebtsPreview({ scenario, clean }: { scenario: DebtScenario; clean: boolean }) {
  const { i18n } = useTranslation()
  const fixture = debtFixtureFor(scenario)
  const noop = () => {}

  if (fixture.kind === 'debts') {
    return (
      <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
        {!clean && <PreviewSwitcher current={scenario} />}
        {/* A real <h1>: the preview replaces the whole Plans page body, and the
            a11y scan needs a valid heading order above DebtsView's own <h2>. */}
        <header className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Planuri</h1>
          {!clean && (
            <p className="text-sm text-ink-muted" data-dev-note="debts-scenario">
              {fixture.note}
            </p>
          )}
        </header>
        <DebtsView
          debts={fixture.debts}
          canWrite={fixture.canWrite}
          showContractEditing={fixture.showContractEditing ?? true}
          showCardCharge={fixture.showCardCharge ?? true}
          isLoading={fixture.isLoading}
          isError={fixture.isError}
          language={i18n.language}
          onRetry={noop}
          onDetails={noop}
          onConfigure={noop}
          onArchive={noop}
          onPay={noop}
          onCharge={noop}
          renderHistory={(account) => {
            const props = fixture.historyByAccount[account.id]
            if (!props) return null
            return <DebtPaymentHistory {...props} />
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
      {!clean && <PreviewSwitcher current={scenario} />}
      {!clean && (
        <p className="text-sm text-ink-muted" data-dev-note="debts-scenario">
          {fixture.note}
        </p>
      )}
      <DebtContractView
        account={fixture.account}
        debt={fixture.debt}
        language={i18n.language}
        isLoading={fixture.isLoading}
        isError={fixture.isError}
        owed={fixture.owed}
        progressPct={fixture.progressPct}
        totals={fixture.totals}
        totalsLoading={fixture.totalsLoading}
        contractual={fixture.contractual}
        current={fixture.current}
        onEditContract={noop}
        canWrite={fixture.canWrite}
        history={<DebtPaymentHistory {...fixture.history} />}
        cardSimulator={
          fixture.account ? <CardSimulatorPanel account={fixture.account} debt={fixture.debt} /> : null
        }
        prepaymentSimulator={
          fixture.canWrite && fixture.account && fixture.debt ? (
            <PrepaymentSimulator
              account={fixture.account}
              debt={fixture.debt}
              ratePeriods={fixture.ratePeriods}
              onUseAmount={noop}
            />
          ) : null
        }
        rateHistory={
          fixture.debt ? (
            <RateHistorySection debt={fixture.debt} periods={fixture.ratePeriods} canWrite={false} />
          ) : null
        }
      />
    </div>
  )
}

function PreviewContent({ context, clean }: { context: PreviewContext; clean: boolean }) {
  return (
    <div className="flex flex-col gap-6" data-preview-mode={clean ? 'clean' : 'default'}>
      <PageHeader
        title={`${CONTEXT_LABEL[context]} (dev preview)`}
        description="Static fixture content — proves shell spacing only, not real page design."
      />
      {!clean && <PreviewSwitcher current={context} />}
      {/* Real <h2>, not skipped: PageHeader's <h1> is directly followed by
          CardHeader's own <h3> below — without this, that would be the same
          heading-order gap already flagged and fixed elsewhere in the app
          (Gate 5's empty:Money fix, Onboarding's own baselined finding). */}
      <h2 className="text-lg font-semibold text-ink">Preview sections</h2>
      <Card>
        <CardHeader title="Fixture card A" description="A representative card-sized block." />
        <p className="text-sm text-ink-muted">Synthetic content, no real data.</p>
      </Card>
      <Card>
        <CardHeader title="Fixture card B" description="A second representative card-sized block." />
        <Button variant="secondary" disabled>
          Demo action (inert)
        </Button>
      </Card>
      <Card>
        <CardHeader title="Fixture list (scroll proof)" description="Enough rows to require scrolling." />
        <ul className="flex flex-col gap-2">
          {PREVIEW_ROWS.map((row) => (
            <li key={row} className="rounded-md border border-border px-3 py-2 text-sm text-ink-muted">
              {row}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm font-medium text-ink" data-testid="preview-scroll-end">
          End of fixture content — if you can read this above the bottom bar/FAB, nothing is covering it.
        </p>
      </Card>
    </div>
  )
}

/**
 * Reads the real path param (`/dev/app-shell/:context?`) — a genuine route
 * segment, not a query string. Gate 8a widened the accepted set with the
 * Today dashboard scenarios; anything unrecognized still falls back to the
 * plain `today` shell fixture, exactly as before.
 */
type ResolvedPreview =
  | { kind: 'shell'; context: PreviewContext }
  | { kind: 'today'; scenario: TodayScenario }
  | { kind: 'money'; scenario: MoneyScenario }
  | { kind: 'statements'; scenario: StatementScenario }
  | { kind: 'reconcile'; scenario: ReconcileScenario }
  | { kind: 'ledger'; scenario: LedgerScenario }
  | { kind: 'emergency'; scenario: EmergencyScenario }
  | { kind: 'transactions-page'; scenario: TransactionsPageScenario }
  | { kind: 'debts'; scenario: DebtScenario }
  | { kind: 'mode'; scenario: ModeScenario }

function useResolvedPreview(): ResolvedPreview {
  const { context } = useParams<{ context?: string }>()
  if (isTodayScenario(context)) return { kind: 'today', scenario: context }
  if (isMoneyScenario(context)) return { kind: 'money', scenario: context }
  if (isStatementScenario(context)) return { kind: 'statements', scenario: context }
  if (isReconcileScenario(context)) return { kind: 'reconcile', scenario: context }
  if (isLedgerScenario(context)) return { kind: 'ledger', scenario: context }
  if (isEmergencyScenario(context)) return { kind: 'emergency', scenario: context }
  if (isTransactionsPageScenario(context)) return { kind: 'transactions-page', scenario: context }
  if (isDebtScenario(context)) return { kind: 'debts', scenario: context }
  if (isModeScenario(context)) return { kind: 'mode', scenario: context }
  return { kind: 'shell', context: isPreviewContext(context) ? context : 'today' }
}

/** Which real nav destination this preview should mark active. Every Today
 *  scenario maps to the single real Today path — never to its own slug. */
function activePathFor(preview: ResolvedPreview): string {
  if (preview.kind === 'today') return '/app/today'
  if (preview.kind === 'money') return '/app/money'
  // Every Statements and Reconciliation scenario lives under Money in the real nav.
  if (preview.kind === 'statements') return '/app/money'
  if (preview.kind === 'reconcile') return '/app/money'
  if (preview.kind === 'ledger') return '/app/money'
  // The emergency fund lives on a goal detail page, under Planning.
  if (preview.kind === 'emergency') return '/app/planning'
  if (preview.kind === 'transactions-page') return '/app/money'
  // Debts and the debt contract page both live under Plans in the real nav.
  if (preview.kind === 'debts') return '/app/plans'
  // The display-mode control lives in Settings — Gate 3a §17.6, group #3.
  if (preview.kind === 'mode') return '/app/settings'
  return `/app/${preview.context}`
}

/**
 * Gate 8a.1 — CLEAN CAPTURE MODE, opted into with `?capture=clean`.
 *
 * Read HERE and nowhere else: no production component, route, provider or
 * shell reads `capture`, and this whole module is stripped from a real build
 * (`import.meta.env.DEV || VITE_E2E`, see `src/app/routes.tsx` and
 * `devRoutesIsolation.test.ts`). It suppresses this harness's own scenario
 * switcher so an owner-review capture shows the product's real fold, and it
 * does nothing else — the scenario still comes from the real pathname, the
 * content is byte-identical in both modes, and nothing is hidden by DOM
 * manipulation or injected CSS after render.
 *
 * The default (no flag) mode keeps the switcher, so manual exploration and
 * the click-through Playwright checks are unaffected.
 */
function useCleanCaptureMode(): boolean {
  const [searchParams] = useSearchParams()
  return searchParams.get('capture') === 'clean'
}

/**
 * Seeds the household query's cache directly, synchronously, before
 * `<AppShell/>` (and its internal `HouseholdGate`) ever calls `useHousehold`
 * — this harness is unauthenticated (mounted outside `ProtectedRoute`), so
 * `useAuth().user` is `null` and the real query key is `['household',
 * undefined]`. Seeding it here means `HouseholdGate` resolves immediately
 * with fixture data instead of hanging on a real (placeholder-URL) network
 * round-trip — zero Supabase contact, zero backend contact.
 */

/**
 * Premium 1.0 Gate 12-b — the Simple/Advanced preview.
 *
 * It seeds the REAL profile query and renders the REAL components:
 * `ModeSection`, onboarding's own step 3, and the two § 7 notices. Nothing
 * here is a lookalike — the same rule Gate 8a set when it exported
 * `TodayFirstRun` instead of rebuilding it, because a preview that draws its
 * own version of a screen can look correct while the product is wrong.
 *
 * The DEBT-side visibility invariants (an active debt, a configured strategy
 * shown as fact, a narrowed history) are previewed through the existing debt
 * scenarios, which already render the real `DebtsView` end to end.
 */
function ModePreview({ scenario, clean }: { scenario: ModeScenario; clean: boolean }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const profile = profileFixture(scenario)

  // Synchronously, before anything calls `useDisplayMode` — the same pattern
  // and the same zero-network guarantee as `useSeedHouseholdFixture` below.
  queryClient.setQueryData(profileQueryKey(user?.id), profile)

  const isOnboarding = scenario === 'mode-onboarding-simple' || scenario === 'mode-onboarding-advanced'

  return (
    <div
      className="flex flex-col gap-6"
      data-preview-mode={clean ? 'clean' : 'default'}
      data-route-under-test="/app/settings"
      data-mode-scenario={scenario}
      data-mode-state={profile.simple_mode ? 'simple' : 'advanced'}
    >
      {!clean && <PreviewSwitcher current={scenario} />}
      {/* Onboarding's own step renders the page <h1> (StepHeader), so adding
          one here would give the preview two — and every capture asserts
          exactly one. */}
      {!isOnboarding && (
        <header className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {MODE_SCENARIO_NOTES[scenario]}
          </h1>
        </header>
      )}

      {scenario === 'mode-deeplink-redirect' && (
        <AdvancedRedirectNotice reason="statements.nav" />
      )}
      {scenario === 'mode-record-readonly' && <AdvancedRecordNotice />}

      {isOnboarding ? (
        <Card className="flex flex-col gap-6 p-6">
          <StepPreferences
            mode={scenario === 'mode-onboarding-simple' ? 'simple' : 'advanced'}
            onMode={() => {}}
            summary={{
              displayName: 'Ana',
              country: 'Rom\u00e2nia',
              fiscal: 'Rom\u00e2nia',
              locale: 'ro',
              currency: 'RON',
              timezone: 'Europe/Bucharest',
            }}
          />
        </Card>
      ) : (
        <ModeSection />
      )}
    </div>
  )
}

function useSeedHouseholdFixture(): void {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  queryClient.setQueryData(['household', user?.id], 'dev-preview-household-fixture')
}

/**
 * `<Outlet/>` target for the `/dev/app-shell/:context?` route (registered
 * as this route's own index child in `routes.tsx`) — renders the fixture
 * content for whichever context the real path segment requests.
 */
export function AppShellPreviewOutlet() {
  const preview = useResolvedPreview()
  const clean = useCleanCaptureMode()
  if (preview.kind === 'today') return <TodayPreview scenario={preview.scenario} clean={clean} />
  if (preview.kind === 'money') return <MoneyPreview scenario={preview.scenario} clean={clean} />
  if (preview.kind === 'statements') {
    return <StatementsPreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'ledger') {
    return <LedgerPreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'reconcile') {
    return <ReconcilePreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'emergency') {
    return <EmergencyPreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'transactions-page') {
    return <TransactionsPagePreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'debts') {
    return <DebtsPreview scenario={preview.scenario} clean={clean} />
  }
  if (preview.kind === 'mode') {
    return <ModePreview scenario={preview.scenario} clean={clean} />
  }
  return <PreviewContent context={preview.context} clean={clean} />
}

/**
 * The `/dev/app-shell/:context?` route's own top-level element — wraps the
 * real `AppShell` in `ActivePathOverrideProvider` so `Sidebar`/
 * `MobileNavigation` mark the requested context's nav item genuinely
 * active (via `NavItemLink`, not DOM manipulation): a second, nested
 * Router isn't supported by react-router, so this context is the real,
 * deterministic mechanism available for driving active-state here,
 * sourced entirely from this route's own real path segment — clicking
 * the context-switcher links above performs a genuine client-side
 * pathname change while `AppShell` stays mounted, the same shape as a
 * real in-app navigation, exercising `useRouteChangeFocus` for real.
 */
export function AppShellPreviewHarness() {
  const preview = useResolvedPreview()
  useSeedHouseholdFixture()

  return (
    <ActivePathOverrideProvider value={activePathFor(preview)}>
      <AppShell />
    </ActivePathOverrideProvider>
  )
}
