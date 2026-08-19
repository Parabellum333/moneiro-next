import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Card, Input } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { currencyDecimals, formatDecimalString, formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import { computeEmergencyFund } from '../domain/emergencyFund'
import type { EssentialSpendState } from '../useEssentialSpend'
import type { SavingsGoalView } from '../model'

export interface EmergencyFundViewProps {
  goal: SavingsGoalView
  /** Real current amount (dedicated balance or reserved total), in `goal.currency`. */
  current: string
  canWrite: boolean
  spend: EssentialSpendState
  categories: CategoryView[]
  onToggleEssential: (categoryId: string, essential: boolean) => void
}

/**
 * Emergency-fund estimator for an emergency_fund goal. Guidance, not financial
 * advice.
 *
 * Pure view: every input arrives as a prop, so the dev harness can mount the
 * REAL component against fixtures and a capture shows the real thing rather
 * than a drawing of it. The container is `EmergencyFundPanel`.
 *
 * Premium 1.0 Gate 9b-e-d-b rebuilt two things here.
 *
 * F-9b-e-1 — the monthly figure was averaged from `useTransactions()`, the
 * household-wide list capped at 100 rows. The cap lands before any
 * essential/date narrowing, so the average came from whatever the newest
 * hundred transactions happened to contain: 300 essential expenses in the
 * window came out 66.7% understated, and 100 newer non-essential rows in front
 * of them produced "insufficient history" while twenty essential expenses sat
 * there. The totals now arrive from an aggregate over every row.
 *
 * F-9b-e-3 — every figure was formatted with `goal.currency` while the amounts
 * summed were `base_amount`, i.e. the HOUSEHOLD base currency. Those two are
 * unrelated: `savings_goals.currency` follows the linked account. A RON total
 * could be printed as EUR, and `deficit = target - current` subtracted a
 * goal-currency balance from a base-currency target. Figures are now labelled
 * with the currency the aggregate itself reports, and when a legacy goal is
 * denominated in something else this says so and computes no cross-currency
 * comparison at all. No goal row is converted or rewritten.
 */
export function EmergencyFundView({
  goal,
  current,
  canWrite,
  spend,
  categories,
  onToggleEssential,
}: EmergencyFundViewProps) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'savings'])
  const [manual, setManual] = useState('')
  const [manageOpen, setManageOpen] = useState(false)

  const summary = spend.data
  // The authority on what these amounts are denominated in is the aggregate,
  // which reads `households.base_currency` — never the goal, and never the
  // profile copy of it.
  const baseCurrency = summary?.baseCurrency ?? null
  const isMismatched = baseCurrency !== null && baseCurrency !== goal.currency

  const displayCurrency = baseCurrency ?? goal.currency
  const decimals = currencyDecimals(displayCurrency)
  const money = (v: string) => formatMoney(v, displayCurrency, i18n.language)
  // Gate 9b-e-d-b.1 — the window used to be printed as the raw `YYYY-MM-DD`
  // the query happens to use. That is a storage format, not a date: "2026-05-20"
  // is read differently in different countries, and it is not what any of this
  // app's other dates look like. `formatIsoDate` is the app's existing
  // UTC-pinned display transform, so the day rendered is exactly the day
  // stored. The ISO values themselves and the SQL contract are untouched.
  const day = (iso: string) => formatIsoDate(iso, i18n.language, { dateStyle: 'long' })

  const result = useMemo(() => {
    if (!summary) return null
    return computeEmergencyFund({
      clearedTotal: summary.clearedTotal,
      pendingTotal: summary.pendingTotal,
      unconvertedCount: summary.unconvertedCount,
      // The divisor is the window's month count, taken from the same place the
      // window itself came from — never a hard-coded 3 that could drift away
      // from the dates actually queried.
      monthsOfHistory: spend.window.months,
      monthsTarget: goal.emergency_months ?? 6,
      // `current` is in `goal.currency`. When that is not the base currency it
      // must not enter the maths at all, so a zero goes in and the three
      // figures derived from it are not rendered below.
      currentAmount: isMismatched ? '0' : current,
      manualMonthlyEssential: manual.trim() ? manual : null,
      currencyDecimals: decimals,
    })
  }, [summary, spend.window.months, goal.emergency_months, current, manual, decimals, isMismatched])

  return (
    <Card
      elevation="plain"
      className="flex flex-col gap-3 p-4"
      data-preview-surface="emergency-fund"
      data-emergency-base-currency={baseCurrency ?? ''}
      data-emergency-goal-currency={goal.currency}
      data-emergency-mismatch={String(isMismatched)}
      data-emergency-state={
        spend.isLoading ? 'loading' : spend.isError ? 'error' : spend.isStaleError ? 'stale' : 'ready'
      }
      data-emergency-window-months={String(spend.window.months)}
      data-emergency-cleared-count={summary ? String(summary.clearedCount) : ''}
      data-emergency-pending-count={summary ? String(summary.pendingCount) : ''}
      data-emergency-unconverted-count={summary ? String(summary.unconvertedCount) : ''}
      // The ISO window as DATA, for the capture report to read. It is an
      // attribute, never text: the visible range is the localized one, and
      // the raw-ISO guard scans visible TEXT only.
      data-emergency-window-since={summary?.since ?? ''}
      data-emergency-window-until={summary?.until ?? ''}
      data-emergency-insufficient={String(result?.insufficientHistory ?? false)}
      data-emergency-can-write={String(canWrite)}
    >
      <div className="flex items-center justify-between gap-3">
        {/* h3, not h4. Both call sites put this panel directly under an
            <h2>: `GoalDetailPage` wraps it in `<Section>`, and `GoalsTab`
            renders it under its own list heading. An <h4> there skips a
            level, which the a11y scan flags as `heading-order` — a real
            finding on a real page, not a harness artefact. Styling unchanged. */}
        <h3 className="text-sm font-semibold text-ink">{t('savings:emergency.title')}</h3>
        <Badge tone="neutral">{t('savings:emergency.monthsCover', { count: goal.emergency_months ?? 6 })}</Badge>
      </div>

      {spend.isLoading && (
        <p className="text-sm text-ink-subtle" role="status">{t('savings:emergency.loading')}</p>
      )}

      {spend.isError && (
        <div data-emergency-alert="load-error">
          <Alert tone="danger">
            <p className="mb-2">{t('savings:emergency.loadError')}</p>
            <Button variant="secondary" onClick={spend.refetch}>{t('common:retry')}</Button>
          </Alert>
        </div>
      )}

      {/* A failed REFRESH is not a failed panel: the figures below were really
          computed, they are simply not the newest. Rendering this as a danger
          state would tell the reader their numbers are wrong when they are not. */}
      {spend.isStaleError && (
        <div data-emergency-alert="stale-error">
          <Alert tone="warning">
            <p className="mb-2">{t('savings:emergency.staleError')}</p>
            <Button variant="secondary" onClick={spend.refetch}>{t('common:retry')}</Button>
          </Alert>
        </div>
      )}

      {isMismatched && (
        <div data-emergency-alert="currency-mismatch">
          <Alert tone="warning" title={t('savings:emergency.currencyMismatchTitle')}>
            <p className="mb-2">
              {t('savings:emergency.currencyMismatchBody', {
                goalCurrency: goal.currency,
                baseCurrency,
              })}
            </p>
            <p>{t('savings:emergency.currencyMismatchFix', { baseCurrency })}</p>
          </Alert>
        </div>
      )}

      {summary && result && (
        <>
          {result.insufficientHistory && (
            <div data-emergency-alert="insufficient">
              <Alert tone="warning">{t('savings:emergency.insufficient')}</Alert>
            </div>
          )}
          {result.usedManual && (
            <p className="text-xs text-ink-subtle">{t('savings:emergency.usingManual')}</p>
          )}
          {result.unconvertedCount > 0 && (
            <div data-emergency-alert="unconverted">
              <Alert tone="info">{t('savings:emergency.unconverted', { count: result.unconvertedCount })}</Alert>
            </div>
          )}

          <dl className="flex flex-col gap-1 text-sm">
            <Row label={t('savings:emergency.monthly')} value={money(result.monthlyEssential)} field="monthly" currency={displayCurrency} />
            <Row label={t('savings:emergency.target')} value={money(result.target)} field="target" currency={displayCurrency} strong />
            {/* Withheld while the goal is denominated in another currency:
                each of these three subtracts or divides across currencies. */}
            {!isMismatched && <Row label={t('savings:emergency.current')} value={money(result.current)} field="current" currency={displayCurrency} />}
            {!isMismatched && <Row label={t('savings:emergency.deficit')} value={money(result.deficit)} field="deficit" currency={displayCurrency} />}
            {!isMismatched && (
              <Row
                label={t('savings:emergency.monthsCovered')}
                // Exact scale-4 internally, at most two decimals on screen,
                // trailing zeros dropped and a locale decimal separator. The
                // rounding is BigInt half-up — no float, no toFixed().
                value={formatDecimalString(result.monthsCovered, i18n.language, 2)}
                field="monthsCovered"
              />
            )}
            {result.pendingExcluded !== '0.0000' && (
              <Row label={t('savings:emergency.pending')} value={money(result.pendingExcluded)} field="pending" currency={displayCurrency} />
            )}
            <Row
              label={t('savings:emergency.windowLabel')}
              value={t('savings:emergency.windowRange', {
                since: day(summary.since),
                until: day(summary.until),
              })}
              field="window"
            />
          </dl>

          <p className="text-xs text-ink-subtle">
            {t('savings:emergency.basedOn', { count: summary.clearedCount })}{' '}
            {t('savings:emergency.inBaseCurrency', { currency: summary.baseCurrency })}
          </p>
        </>
      )}

      {canWrite && (
        <Input
          /*
           * The currency is in the LABEL, so it is part of the accessible
           * name rather than a decoration beside the field. It is the
           * aggregate's base currency, never `goal.currency` — for a legacy
           * EUR goal in a RON household this field is still RON, because
           * that is the currency the essential-spend maths is in, and
           * nothing here converts between the two.
           *
           * Before the summary lands there is no authoritative currency to
           * name, so the plain label is used rather than a guessed one.
           */
          label={
            baseCurrency
              ? t('savings:emergency.manualLabelCurrency', { currency: baseCurrency })
              : t('savings:emergency.manualLabel')
          }
          inputMode="decimal"
          hint={t('savings:emergency.manualHint')}
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          data-emergency-manual-currency={baseCurrency ?? ''}
        />
      )}

      {canWrite && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setManageOpen((v) => !v)}
            className="min-h-touch self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            data-emergency-action="manage-categories"
            aria-expanded={manageOpen}
          >
            {manageOpen ? t('savings:emergency.hideCategories') : t('savings:emergency.manageCategories')}
          </button>
          {manageOpen && (
            <ul className="flex flex-col gap-1">
              {categories
                .filter((c) => c.kind === 'expense' && !c.is_archived)
                .map((c) => (
                  <li key={c.id} data-emergency-category={c.id} className="flex items-center justify-between gap-3 rounded-md border border-border p-2 text-sm">
                    <span className="text-ink">{categoryLabel(c, (k) => tk(t, k))}</span>
                    <button
                      type="button"
                      onClick={() => onToggleEssential(c.id, !c.is_essential)}
                      aria-pressed={c.is_essential}
                      className={c.is_essential
                        ? 'min-h-touch rounded-md border border-primary bg-primary-soft px-3 text-xs font-medium text-primary'
                        : 'min-h-touch rounded-md border border-border px-3 text-xs font-medium text-ink-muted'}
                    >
                      {c.is_essential ? t('savings:emergency.essential') : t('savings:emergency.markEssential')}
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <p className="text-xs text-ink-subtle">{t('savings:emergency.notAdvice')}</p>
    </Card>
  )
}

/**
 * `data-emergency-field` and `data-emergency-currency` exist for the
 * owner-review capture run and the a11y scan, which assert the contract from
 * the RENDERED page rather than from the fixture that fed it. They carry no
 * behaviour and no styling.
 */
function Row({
  label,
  value,
  field,
  currency,
  strong,
}: {
  label: string
  value: string
  field: string
  currency?: string
  strong?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd
        className={strong ? 'font-semibold text-ink' : 'font-medium text-ink'}
        data-emergency-field={field}
        data-emergency-currency={currency ?? ''}
      >
        {value}
      </dd>
    </div>
  )
}
