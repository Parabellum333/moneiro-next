import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Inbox, RotateCcw, Scale } from 'lucide-react'
import {
  Alert,
  BackLink,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import {
  RECONCILE_LINE_FILTERS,
  RECONCILE_LINE_STATUS_TONE,
  RECONCILE_SPLIT_GRID_CLASS,
  RECONCILIATION_STATUS_TONE,
} from '../reconcileContract'
import type { ReconcileLineFilter } from '../reconcileContract'
import { canConfirmCandidate } from '../reconcileModel'
import type { CandidateView, ReconcileLineView, ReconcileSummaryView } from '../reconcileModel'
import type { ReconciliationResult } from '../domain/reconciliationMath'

/**
 * Premium 1.0 Gate 9b-c-a — the reconciliation surface, as a PURE view.
 *
 * No hooks beyond `useTranslation`, no query, no mutation, no router state:
 * everything it draws arrives as props, which is what lets the dev preview
 * mount the real surface instead of a lookalike. `ReconcilePage` is the
 * container and returns exactly this component.
 *
 * It derives no money. Every figure is either a count of the rows it was given
 * or a value `computeLiveReconciliation` produced; the suggestions and their
 * reasons are the matching engine's, passed through untouched.
 */

export interface ReconcileIdentity {
  accountName: string
  currency: string
  /**
   * The reconciliation's status, or null when the account has none yet.
   *
   * Identity is about the ACCOUNT, not about a reconciliation: an account with
   * nothing started still has a page, and it is the start surface. Tying the
   * two together is what made that surface unreachable in the first draft.
   */
  status: string | null
  /** The linked statement's own label, or null for a manual reconciliation. */
  importLabel: string | null
  importHref: string | null
  periodLabel: string | null
  openingLabel: string | null
  closingLabel: string | null
}

/** One section's independent failure, so one broken read cannot blank the page. */
export interface SectionErrors {
  lines: boolean
  candidates: boolean
  summary: boolean
  imports: boolean
}

export interface ReconcileViewProps {
  identity: ReconcileIdentity | null
  isLoading: boolean
  accountMissing: boolean
  /** No draft/reopened reconciliation yet — the start surface is shown. */
  startSurface: ReactNode
  sectionErrors: SectionErrors
  summary: ReconcileSummaryView
  /** The engine's own result. Null while there is no open reconciliation. */
  result: ReconciliationResult | null
  lines: ReconcileLineView[]
  visibleLines: ReconcileLineView[]
  filter: ReconcileLineFilter
  onFilterChange: (filter: ReconcileLineFilter) => void
  search: string
  onSearchChange: (search: string) => void
  selectedLineId: string | null
  onSelectLine: (lineId: string | null) => void
  /** Candidates for the selected line, already scored and ordered by the engine. */
  candidates: CandidateView[]
  linesTruncated: boolean
  candidatesTruncated: boolean
  readOnly: boolean
  canReopen: boolean
  /** What the client can see about finalizing; the server decides for real. */
  finalizeLooksReady: boolean
  finalizePending: boolean
  reopenPending: boolean
  /** Which line-level mutation is in flight, so its controls can lock. */
  pendingLineAction: { lineId: string; action: string } | null
  finalizeError: string | null
  onFinalize: () => void
  onReopen: () => void
  onAdjust: () => void
  onConfirmCandidate: (lineId: string, candidate: CandidateView) => void
  onSplit: (lineId: string) => void
  onUnconfirm: (matchId: string, lineId: string) => void
  onIgnore: (lineId: string) => void
  onRestore: (lineId: string) => void
  onCreateTransaction: (lineId: string) => void
  txLabel: (transactionId: string) => string
  language: string
  backHref: string
}

export function ReconcileView(props: ReconcileViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const { identity, isLoading, accountMissing, backHref } = props

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to={backHref}>{t('reconciliation:actions.back')}</BackLink>
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (accountMissing || !identity) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink to="/app/money">{t('reconciliation:actions.back')}</BackLink>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('reconciliation:reconcile.title')}
        </h1>
        <ErrorState tone="warning" title={t('reconciliation:reconcile.none')} linkTo="/app/money" linkLabel={t('reconciliation:actions.back')}>
          {t('reconciliation:reconcile.noneHint')}
        </ErrorState>
      </div>
    )
  }

  return (
    /* Gate 9b-c-a — the preview audit reads these, never the rendered prose. */
    <div
      className="flex flex-col gap-6"
      data-reconcile-surface="reconcile"
      data-reconcile-status={identity.status ?? 'none'}
      data-reconcile-readonly={props.readOnly ? 'true' : 'false'}
      data-loaded-count={props.summary.loadedCount}
      data-matched-count={props.summary.tally.matched}
      data-ignored-count={props.summary.tally.ignored}
      data-lines-truncated={props.linesTruncated ? 'true' : 'false'}
      data-candidates-truncated={props.candidatesTruncated ? 'true' : 'false'}
      data-mutation-state={mutationState(props)}
    >
      <BackLink to={backHref}>{t('reconciliation:actions.back')}</BackLink>

      <ReconcileHeader identity={identity} />

      {props.result ? (
        <>
          <SummarySection {...props} />
          <LinesSection {...props} />
        </>
      ) : (
        <section className="flex flex-col gap-3" aria-labelledby="reconcile-start-heading">
          <h2 id="reconcile-start-heading" className="text-lg font-semibold text-ink">
            {t('reconciliation:reconcile.manualTitle')}
          </h2>
          {props.sectionErrors.imports && (
            <Alert tone="warning">{t('reconciliation:reconcile.importsUnavailable')}</Alert>
          )}
          {/* A failed create has to be visible HERE: the summary section that
              normally carries `finalizeError` does not exist until a
              reconciliation does, so without this the error had nowhere to go
              and the user saw a silent no-op. */}
          {props.finalizeError && <Alert tone="danger">{props.finalizeError}</Alert>}
          {props.startSurface}
        </section>
      )}
    </div>
  )
}

/** Which mutation, if any, the surface is currently waiting on. */
function mutationState(props: ReconcileViewProps): string {
  if (props.finalizePending) return 'finalize-pending'
  if (props.reopenPending) return 'reopen-pending'
  if (props.pendingLineAction) return `${props.pendingLineAction.action}-pending`
  if (props.finalizeError) return 'error'
  return 'idle'
}

function ReconcileHeader({ identity }: { identity: ReconcileIdentity }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const tone =
    RECONCILIATION_STATUS_TONE[identity.status as keyof typeof RECONCILIATION_STATUS_TONE] ?? 'neutral'
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">
        {t('reconciliation:reconcile.title')}
      </h1>
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
        <span className="font-medium text-ink">{identity.accountName}</span>
        <span aria-hidden="true">·</span>
        <span>{identity.currency}</span>
        {identity.status && (
          <Badge tone={tone}>
            {t(`reconciliation:reconcile.status.${identity.status}` as 'reconciliation:reconcile.status.draft')}
          </Badge>
        )}
      </div>
      {/* The lifecycle in words — never colour alone. */}
      {identity.status && (
        <p className="max-w-prose text-xs text-ink-subtle">
          {t(
            `reconciliation:reconcile.statusExplain.${identity.status}` as 'reconciliation:reconcile.statusExplain.draft',
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        {identity.importLabel && identity.importHref ? (
          <a
            href={identity.importHref}
            className="inline-flex min-h-touch items-center rounded-md text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t('reconciliation:commit.viewImport')}: {identity.importLabel}
          </a>
        ) : (
          <span>{t('reconciliation:reconcile.manualNoImport')}</span>
        )}
        {identity.periodLabel && (
          <>
            <span aria-hidden="true">·</span>
            <span>{identity.periodLabel}</span>
          </>
        )}
      </div>
    </header>
  )
}

function SummarySection(props: ReconcileViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const { identity, result, summary } = props
  if (!identity || !result) return null
  if (identity.openingLabel === null || identity.closingLabel === null) return null
  const money = (value: string) => formatMoney(value, identity.currency, props.language)
  const balanced = result.canComplete

  return (
    <section className="flex flex-col gap-3" aria-labelledby="reconcile-summary-heading">
      <h2 id="reconcile-summary-heading" className="text-lg font-semibold text-ink">
        {t('reconciliation:reconcile.summary')}
      </h2>

      {props.sectionErrors.summary ? (
        <ErrorState tone="warning" title={t('reconciliation:reconcile.summaryUnavailable')}>
          {t('reconciliation:reconcile.summaryUnavailableHint')}
        </ErrorState>
      ) : (
        <>
          {/* Said BEFORE the figures: a capped read makes every number below a
              number about the rows loaded, not about the statement. */}
          {summary.partial && (
            <Alert tone="warning">{t('reconciliation:bounded.summary')}</Alert>
          )}

          <Card
            elevation="plain"
            className={
              'flex flex-col gap-3 border p-4 ' +
              (balanced ? 'border-positive/40 bg-positive/5' : 'border-border')
            }
          >
            <div className="flex items-center gap-2">
              <Scale
                className={'h-5 w-5 ' + (balanced ? 'text-positive' : 'text-ink-subtle')}
                aria-hidden="true"
              />
              <span
                className={'text-sm font-medium ' + (balanced ? 'text-positive' : 'text-ink-muted')}
              >
                {balanced
                  ? t('reconciliation:reconcile.balanced')
                  : t('reconciliation:reconcile.notBalanced')}
              </span>
            </div>

            <dl className="grid gap-2 text-sm">
              <MoneyRow label={t('reconciliation:reconcile.opening')} value={identity.openingLabel} />
              <MoneyRow
                label={t('reconciliation:reconcile.movements')}
                value={money(result.reconciledMovements)}
              />
              <MoneyRow
                label={t('reconciliation:reconcile.calculated')}
                value={money(result.calculatedClosingBalance)}
                strong
              />
              <MoneyRow label={t('reconciliation:reconcile.closing')} value={identity.closingLabel} />
              <MoneyRow
                label={t('reconciliation:reconcile.difference')}
                value={money(result.difference)}
                tone={result.balanced ? 'positive' : 'danger'}
                strong
              />
            </dl>

            {Number(result.pendingTotal) !== 0 && (
              <p className="text-xs text-ink-muted">
                {t('reconciliation:reconcile.pending')}: {money(result.pendingTotal)}
              </p>
            )}

            <dl className="grid gap-3 sm:grid-cols-4">
              <Fact label={t('reconciliation:reconcile.factLoaded')} value={String(summary.loadedCount)} field="loaded" />
              <Fact
                label={t('reconciliation:reconcile.factOpen')}
                value={String(summary.tally.open)}
                tone={summary.tally.open > 0 ? 'warning' : 'muted'}
                field="open"
              />
              <Fact label={t('reconciliation:reconcile.factMatched')} value={String(summary.tally.matched)} field="matched" />
              <Fact label={t('reconciliation:reconcile.factIgnored')} value={String(summary.tally.ignored)} field="ignored" />
            </dl>
          </Card>
        </>
      )}

      {props.readOnly ? (
        <Alert tone="info">{t('reconciliation:reconcile.completedReadonly')}</Alert>
      ) : (
        <>
          <p className="max-w-prose text-xs text-ink-subtle">
            {t('reconciliation:reconcile.serverAuthority')}
          </p>
          {props.finalizeError && <Alert tone="danger">{props.finalizeError}</Alert>}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              leadingIcon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
              onClick={props.onFinalize}
              loading={props.finalizePending}
              disabled={props.finalizePending || !props.finalizeLooksReady}
            >
              {t('reconciliation:reconcile.finalize')}
            </Button>
            <Button variant="secondary" onClick={props.onAdjust} disabled={props.finalizePending}>
              {t('reconciliation:reconcile.addAdjustment')}
            </Button>
          </div>
          {!props.finalizeLooksReady && (
            <p className="text-xs text-ink-subtle">{t('reconciliation:reconcile.cannotFinalize')}</p>
          )}
        </>
      )}

      {props.canReopen && (
        <div className="flex flex-col gap-2">
          <Button
            variant="secondary"
            leadingIcon={<RotateCcw className="h-5 w-5" aria-hidden="true" />}
            onClick={props.onReopen}
            loading={props.reopenPending}
            disabled={props.reopenPending}
          >
            {t('reconciliation:reconcile.reopen')}
          </Button>
          <p className="max-w-prose text-xs text-ink-subtle">
            {t('reconciliation:reconcile.reopenHint')}
          </p>
        </div>
      )}
    </section>
  )
}

function LinesSection(props: ReconcileViewProps) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const selected = props.visibleLines.find((line) => line.id === props.selectedLineId) ?? null

  return (
    <section className="flex flex-col gap-3" aria-labelledby="reconcile-lines-heading">
      <h2 id="reconcile-lines-heading" className="text-lg font-semibold text-ink">
        {t('reconciliation:reconcile.lines')}
      </h2>

      {props.sectionErrors.lines ? (
        <ErrorState tone="warning" title={t('reconciliation:reconcile.linesUnavailable')}>
          {t('reconciliation:reconcile.linesUnavailableHint')}
        </ErrorState>
      ) : (
        <>
          <div
            role="tablist"
            aria-label={t('reconciliation:reconcile.filterLabel')}
            className="inline-flex flex-wrap gap-1 rounded-lg bg-surface-muted p-1"
          >
            {RECONCILE_LINE_FILTERS.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={props.filter === id}
                onClick={() => props.onFilterChange(id)}
                className={
                  'min-h-touch rounded-md px-4 text-sm font-medium transition-colors ' +
                  (props.filter === id
                    ? 'bg-surface text-ink shadow-card'
                    : 'text-ink-muted hover:text-ink')
                }
              >
                {t(`reconciliation:reconcile.filter.${id}` as 'reconciliation:reconcile.filter.all')}
              </button>
            ))}
          </div>

          <Input
            label={t('reconciliation:detail.search')}
            value={props.search}
            onChange={(event) => props.onSearchChange(event.target.value)}
          />

          <p role="status" className="text-xs text-ink-subtle">
            {props.linesTruncated
              ? t('reconciliation:reconcile.showingCountTruncated', {
                  visible: props.visibleLines.length,
                  total: props.summary.loadedCount,
                })
              : t('reconciliation:reconcile.showingCount', {
                  visible: props.visibleLines.length,
                  total: props.summary.loadedCount,
                })}
          </p>

          {props.linesTruncated && (
            <Alert tone="warning">
              {t('reconciliation:bounded.lines', { count: props.summary.loadedCount })}
            </Alert>
          )}

          {props.lines.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={t('reconciliation:reconcile.noLines')}
              description={t('reconciliation:reconcile.noLinesHint')}
            />
          ) : props.visibleLines.length === 0 ? (
            <Alert tone="info">{t('reconciliation:detail.noneMatchFilter')}</Alert>
          ) : (
            <div className={RECONCILE_SPLIT_GRID_CLASS} data-reconcile-split="true">
              <ul className="flex min-w-0 flex-col gap-3">
                {props.visibleLines.map((line) => (
                  <LineRow
                    key={line.id}
                    line={line}
                    selected={line.id === props.selectedLineId}
                    onSelect={() =>
                      props.onSelectLine(line.id === props.selectedLineId ? null : line.id)
                    }
                    props={props}
                  />
                ))}
              </ul>
              <Inspector line={selected} props={props} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

function LineRow({
  line,
  selected,
  onSelect,
  props,
}: {
  line: ReconcileLineView
  selected: boolean
  onSelect: () => void
  props: ReconcileViewProps
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const tone = RECONCILE_LINE_STATUS_TONE[line.status as keyof typeof RECONCILE_LINE_STATUS_TONE] ?? 'neutral'
  const money = formatMoney(line.amount, line.currency, props.language)
  const busy = props.pendingLineAction?.lineId === line.id

  return (
    <li
      className={
        'flex min-w-0 flex-col gap-2 rounded-lg border p-3 ' +
        (selected ? 'border-primary bg-primary/5' : 'border-border')
      }
      data-line-id={line.id}
      data-line-status={line.status}
    >
      {/* One control selects the line; the actions below are siblings, never
          nested inside it. */}
      <button
        type="button"
        onClick={onSelect}
        aria-expanded={selected}
        className="flex min-h-touch min-w-0 flex-col gap-1 rounded-md text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <span className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          {/* `min-w-0` + `break-words`: the DESCRIPTION yields, so the amount
              beside it never has to. */}
          <span className="min-w-0 break-words font-medium text-ink">{line.description}</span>
          <span
            data-financial-field="amount"
            className={
              'shrink-0 whitespace-nowrap font-semibold tabular-nums ' +
              (line.direction.direction === 'in' ? 'text-positive' : 'text-ink')
            }
          >
            {money}
          </span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span data-financial-field="date" className="tabular-nums">
            {line.bookingLabel}
          </span>
          {line.merchant && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{line.merchant}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span data-financial-field="direction">
            {t(
              `reconciliation:preview.${line.direction.direction === 'in' ? 'in' : 'out'}` as 'reconciliation:preview.in',
            )}
          </span>
        </span>
      </button>

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>
          {t(`reconciliation:detail.status.${line.status}` as 'reconciliation:detail.status.unmatched')}
        </Badge>
        {line.ignoredReason && (
          <span className="text-xs text-ink-muted">
            {t('reconciliation:detail.ignoredReason')}: {line.ignoredReason}
          </span>
        )}
      </div>

      {line.confirmedMatches.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md bg-surface-muted p-2 text-sm">
          {line.confirmedMatches.map((match) => (
            <li key={match.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-ink">
                {t('reconciliation:detail.matchedTo')}: {props.txLabel(match.transaction_id)}
              </span>
              {line.permissions.unconfirm && (
                <Button
                  variant="ghost"
                  onClick={() => props.onUnconfirm(match.id, line.id)}
                  disabled={busy}
                  loading={busy && props.pendingLineAction?.action === 'unconfirm'}
                >
                  {t('reconciliation:detail.unconfirm')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <LineActions line={line} busy={busy} props={props} />
    </li>
  )
}

function LineActions({
  line,
  busy,
  props,
}: {
  line: ReconcileLineView
  busy: boolean
  props: ReconcileViewProps
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const pending = props.pendingLineAction
  const { permissions } = line
  if (
    !permissions.split &&
    !permissions.ignore &&
    !permissions.restore &&
    !permissions.createTransaction
  ) {
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {permissions.createTransaction && (
        <Button
          variant="secondary"
          onClick={() => props.onCreateTransaction(line.id)}
          disabled={busy}
          loading={busy && pending?.action === 'create'}
        >
          {t('reconciliation:detail.create')}
        </Button>
      )}
      {permissions.split && (
        <Button
          variant="secondary"
          onClick={() => props.onSplit(line.id)}
          disabled={busy}
          loading={busy && pending?.action === 'split'}
        >
          {t('reconciliation:detail.split')}
        </Button>
      )}
      {permissions.ignore && (
        <Button
          variant="ghost"
          onClick={() => props.onIgnore(line.id)}
          disabled={busy}
          loading={busy && pending?.action === 'ignore'}
        >
          {t('reconciliation:detail.ignore')}
        </Button>
      )}
      {permissions.restore && (
        <Button
          variant="ghost"
          onClick={() => props.onRestore(line.id)}
          disabled={busy}
          loading={busy && pending?.action === 'restore'}
        >
          {t('reconciliation:detail.restore')}
        </Button>
      )}
    </div>
  )
}

/**
 * The candidate inspector.
 *
 * It shows the engine's OWN ranking and its OWN reasons. It never rescores,
 * re-ranks or filters further — narrowing here on any scoring dimension would
 * silently hide a valid match. A candidate that cannot be used (already
 * reconciled) is shown as such rather than removed, and the currency and
 * account are always visible, so a cross-account or cross-currency row can
 * never look eligible.
 */
function Inspector({ line, props }: { line: ReconcileLineView | null; props: ReconcileViewProps }) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])

  return (
    <aside
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby="reconcile-inspector-heading"
      data-reconcile-inspector={line ? 'open' : 'closed'}
    >
      <h3 id="reconcile-inspector-heading" className="text-sm font-semibold text-ink">
        {t('reconciliation:detail.suggestions')}
      </h3>

      {props.sectionErrors.candidates ? (
        <ErrorState tone="warning" title={t('reconciliation:reconcile.candidatesUnavailable')}>
          {t('reconciliation:reconcile.candidatesUnavailableHint')}
        </ErrorState>
      ) : !line ? (
        <Card elevation="plain" className="p-4">
          <p className="text-sm text-ink-muted">{t('reconciliation:reconcile.selectLine')}</p>
        </Card>
      ) : (
        <Card elevation="plain" className="flex flex-col gap-3 p-4">
          <p className="text-xs text-ink-muted">
            {t('reconciliation:reconcile.candidatesFor', { description: line.description })}
          </p>

          {props.candidatesTruncated && (
            <Alert tone="info">{t('reconciliation:bounded.candidates')}</Alert>
          )}

          {props.candidates.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('reconciliation:detail.noSuggestions')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {props.candidates.map((candidate) => (
                <li
                  key={candidate.transactionId}
                  className={
                    'flex flex-col gap-2 rounded-md border p-2 ' +
                    (canConfirmCandidate(candidate)
                      ? 'border-border/60'
                      : // Not colour alone: a dashed border and a muted ground
                        // distinguish an unavailable candidate at a glance, and
                        // the reason below says it in words.
                        'border-dashed border-border bg-surface-muted/50')
                  }
                  data-candidate-id={candidate.transactionId}
                  data-candidate-eligibility={candidate.eligibility}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-sm text-ink">{candidate.label}</span>
                    <span
                      data-financial-field="candidate-amount"
                      className="shrink-0 whitespace-nowrap text-sm tabular-nums text-ink"
                    >
                      {formatMoney(candidate.allocatedAmount, candidate.currency, props.language)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-xs text-ink-muted">
                    <span className="tabular-nums">{candidate.occurredLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{candidate.currency}</span>
                  </div>
                  {/* The engine's own reasons, verbatim. */}
                  <ul className="flex flex-wrap gap-1">
                    {candidate.reasons.map((reason) => (
                      <li
                        key={reason}
                        className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-ink-muted"
                      >
                        {t(
                          `reconciliation:detail.reason.${reason}` as 'reconciliation:detail.reason.amount_exact',
                        )}
                      </li>
                    ))}
                  </ul>
                  {/* The reason, in words — read before the action, and by a
                      screen reader as the button's own description. */}
                  {!canConfirmCandidate(candidate) && (
                    <p
                      id={`candidate-reason-${candidate.transactionId}`}
                      className="text-xs text-warning"
                    >
                      {t('reconciliation:reconcile.candidateAlreadyReconciled')}
                    </p>
                  )}
                  {line.permissions.confirm &&
                    (canConfirmCandidate(candidate) ? (
                      <Button
                        onClick={() => props.onConfirmCandidate(line.id, candidate)}
                        disabled={props.pendingLineAction !== null}
                        loading={
                          props.pendingLineAction?.lineId === line.id &&
                          props.pendingLineAction.action === 'confirm'
                        }
                      >
                        {t('reconciliation:detail.confirm')}
                      </Button>
                    ) : (
                      /* Gate 9b-c-a.1 — an ineligible candidate must not present
                         a primary action that looks available.
                         `confirm_statement_match` caps the total at the
                         transaction's own effect, so one-click confirm here is
                         normally REFUSED by the database; offering it would turn
                         that refusal into an ordinary click. Splitting the amount
                         is still possible through the allocation editor, which is
                         what the reason above points at. */
                      <Button
                        variant="secondary"
                        disabled
                        aria-describedby={`candidate-reason-${candidate.transactionId}`}
                      >
                        {t('reconciliation:reconcile.candidateUnavailable')}
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </aside>
  )
}

function MoneyRow({
  label,
  value,
  strong,
  tone,
}: {
  label: string
  value: string
  strong?: boolean
  tone?: 'positive' | 'danger'
}) {
  const toneClass = tone === 'positive' ? 'text-positive' : tone === 'danger' ? 'text-danger' : 'text-ink'
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd
        data-financial-field="summary"
        className={
          'shrink-0 whitespace-nowrap tabular-nums ' + (strong ? 'font-semibold ' : '') + toneClass
        }
      >
        {value}
      </dd>
    </div>
  )
}

function Fact({
  label,
  value,
  tone,
  field,
}: {
  label: string
  value: string
  tone?: 'warning' | 'muted'
  field: string
}) {
  const valueClass =
    tone === 'warning' ? 'text-warning' : tone === 'muted' ? 'text-ink-muted' : 'text-ink'
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd
        className={'truncate text-sm font-medium tabular-nums ' + valueClass}
        data-financial-field={field}
      >
        {value}
      </dd>
    </div>
  )
}
