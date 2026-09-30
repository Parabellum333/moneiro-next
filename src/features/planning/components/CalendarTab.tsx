import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  Skeleton,
} from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import { categoryLabel } from '@/features/finance/model'
import type { AccountView, CategoryView } from '@/features/finance/model'
import {
  useAccounts,
  useCategories,
  useHouseholdRole,
} from '@/features/finance/useFinance'
import { useEnsureHorizon } from '../usePlanning'
import { useBillCalendar } from '../useBillCalendar'
import { useCashflowForecast } from '../useCashflowForecast'
import { CashflowForecastCard } from './CashflowForecastCard'
import { WhatIfPanel } from './WhatIfPanel'
import { forecastCashflow } from '../cashflowForecast'
import { applyScenario, compareScenario } from '../whatIf'
import type { ScenarioChange } from '../whatIf'
import {
  groupByDay,
  isOutflow,
  itemsInRange,
  monthGrid,
  shiftMonth,
  totalsByCurrency,
} from '../billCalendar'
import type { CalendarItem, CalendarItemKind } from '../billCalendar'

/** Occurrences are materialized 62 days ahead; the calendar never pretends further. */
const HORIZON_DAYS = 62

const KIND_TONE: Record<
  CalendarItemKind,
  'danger' | 'positive' | 'neutral' | 'warning'
> = {
  expense: 'danger',
  debt: 'warning',
  income: 'positive',
  transfer: 'neutral',
}

function itemLabel(
  item: CalendarItem,
  categories: CategoryView[],
  accounts: AccountView[],
  t: TFunction,
): string {
  if (item.merchant) return item.merchant
  if (item.kind === 'debt') {
    const account = accounts.find((a) => a.id === item.accountId)
    return account?.name ?? tk(t, 'planning:calendar.kindDebt')
  }
  const category = categories.find((c) => c.id === item.categoryId)
  if (category) return categoryLabel(category, (k) => tk(t, k))
  return tk(
    t,
    `planning:calendar.kind${item.kind[0]!.toUpperCase()}${item.kind.slice(1)}`,
  )
}

export interface CalendarViewProps {
  today: string
  month: string // YYYY-MM
  selectedDay: string
  items: CalendarItem[]
  categories: CategoryView[]
  accounts: AccountView[]
  language: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  onMonthChange: (month: string) => void
  onSelectDay: (day: string) => void
}

/**
 * Track C, CI-A1 — the Plans calendar as a pure, prop-driven view: a Monday-
 * first month grid of scheduled items, the selected day's list, and the
 * month's incoming/outgoing totals per currency (never converted).
 */
export function CalendarView({
  today,
  month,
  selectedDay,
  items,
  categories,
  accounts,
  language,
  canGoBack,
  canGoForward,
  isLoading,
  isError,
  onRetry,
  onMonthChange,
  onSelectDay,
}: CalendarViewProps) {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'planning',
  ])

  if (isError) {
    return (
      <ErrorState
        tone="warning"
        title={t('planning:calendar.errorTitle')}
        onRetry={onRetry}
        retryLabel={t('common:retry')}
      >
        {t('planning:calendar.errorBody')}
      </ErrorState>
    )
  }
  if (isLoading) return <Skeleton className="h-96 w-full" />

  const weeks = monthGrid(month)
  const monthItems = itemsInRange(items, `${month}-01`, `${month}-31`)
  const byDay = groupByDay(items)
  const totals = totalsByCurrency(monthItems)
  const dayItems = byDay.get(selectedDay) ?? []
  const monthTitle = formatIsoDate(`${month}-01`, language, {
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="flex flex-col gap-6" data-testid="plans-calendar">
      <div className="flex items-center justify-between gap-3">
        <h2
          className="text-lg font-semibold text-ink first-letter:uppercase"
          aria-live="polite"
        >
          {monthTitle}
        </h2>
        <div className="flex items-center gap-1">
          <IconButton
            label={t('planning:calendar.previousMonth')}
            icon={<ChevronLeft aria-hidden="true" className="h-5 w-5" />}
            disabled={!canGoBack}
            onClick={() => onMonthChange(shiftMonth(month, -1))}
          />
          <IconButton
            label={t('planning:calendar.nextMonth')}
            icon={<ChevronRight aria-hidden="true" className="h-5 w-5" />}
            disabled={!canGoForward}
            onClick={() => onMonthChange(shiftMonth(month, 1))}
          />
        </div>
      </div>

      <Card className="p-2 sm:p-4">
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">
            {t('planning:calendar.gridCaption', { month: monthTitle })}
          </caption>
          <thead>
            <tr>
              {weeks[0]!.map((cell) => (
                <th
                  key={cell.date}
                  scope="col"
                  className="pb-2 text-center text-xs font-medium uppercase text-ink-subtle"
                >
                  {formatIsoDate(cell.date, language, { weekday: 'short' })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]!.date}>
                {week.map((cell) => {
                  const list = byDay.get(cell.date) ?? []
                  const outflows = list.filter((i) => isOutflow(i.kind)).length
                  const incomes = list.filter((i) => i.kind === 'income').length
                  const overdue = list.some((i) => i.isOverdue)
                  const selected = cell.date === selectedDay
                  const isToday = cell.date === today
                  return (
                    <td key={cell.date} className="p-0.5">
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={t('planning:calendar.dayLabel', {
                          date: formatIsoDate(cell.date, language, {
                            dateStyle: 'full',
                          }),
                          count: list.length,
                        })}
                        onClick={() => onSelectDay(cell.date)}
                        className={[
                          'flex min-h-11 w-full flex-col items-center justify-start gap-1 rounded-lg px-0.5 py-1.5 text-sm',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                          cell.inMonth ? 'text-ink' : 'text-ink-subtle',
                          selected
                            ? 'bg-primary text-primary-contrast'
                            : 'hover:bg-surface-muted',
                          isToday && !selected ? 'ring-1 ring-primary' : '',
                        ].join(' ')}
                      >
                        <span className="font-medium">
                          {Number(cell.date.slice(8))}
                        </span>
                        <span
                          className="flex h-2 items-center gap-0.5"
                          aria-hidden="true"
                        >
                          {overdue && (
                            <span className="h-1.5 w-1.5 rounded-full bg-danger" />
                          )}
                          {outflows > 0 && !overdue && (
                            <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                          )}
                          {incomes > 0 && (
                            <span className="h-1.5 w-1.5 rounded-full bg-positive" />
                          )}
                        </span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="calendar-day-title">
        <h3 id="calendar-day-title" className="text-base font-semibold text-ink">
          {formatIsoDate(selectedDay, language, { dateStyle: 'full' })}
        </h3>
        {dayItems.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={t('planning:calendar.dayEmptyTitle')}
            description={t('planning:calendar.dayEmptyBody')}
          />
        ) : (
          <Card>
            <ul className="flex flex-col divide-y divide-border">
              {dayItems.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-base text-ink">
                      {itemLabel(item, categories, accounts, t)}
                    </span>
                    <span className="flex items-center gap-2 text-sm text-ink-muted">
                      <Badge tone={KIND_TONE[item.kind]}>
                        {tk(
                          t,
                          `planning:calendar.kind${item.kind[0]!.toUpperCase()}${item.kind.slice(1)}`,
                        )}
                      </Badge>
                      {item.isOverdue && (
                        <Badge tone="danger">
                          {t('planning:calendar.overdue')}
                        </Badge>
                      )}
                    </span>
                  </div>
                  <span className="shrink-0 text-base font-semibold text-ink">
                    {item.kind === 'income'
                      ? '+'
                      : item.kind === 'transfer'
                        ? ''
                        : '−'}
                    {formatMoney(item.amount, item.currency, language)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section
        className="flex flex-col gap-3"
        aria-labelledby="calendar-month-totals"
      >
        <h3 id="calendar-month-totals" className="text-base font-semibold text-ink">
          {t('planning:calendar.monthTotals')}
        </h3>
        {totals.length === 0 ? (
          <p className="text-sm text-ink-subtle">
            {t('planning:calendar.monthEmpty')}
          </p>
        ) : (
          <Card>
            <dl className="flex flex-col divide-y divide-border">
              {totals.map((row) => (
                <div
                  key={row.currency}
                  className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <dt className="text-sm font-medium text-ink">{row.currency}</dt>
                  <dd className="flex flex-wrap gap-x-4 text-sm text-ink-muted">
                    <span>
                      {t('planning:calendar.incoming')}{' '}
                      <span className="font-semibold text-ink">
                        {formatMoney(row.incoming, row.currency, language)}
                      </span>
                    </span>
                    <span>
                      {t('planning:calendar.outgoing')}{' '}
                      <span className="font-semibold text-ink">
                        {formatMoney(row.outgoing, row.currency, language)}
                      </span>
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
        <p className="text-sm text-ink-subtle">
          {t('planning:calendar.horizonNote')}
        </p>
      </section>
    </div>
  )
}

/** Container: live data, month navigation bounded by the occurrence horizon. */
export function CalendarTab() {
  const { t: tFn, i18n } = useTranslation(['common', 'planning'])
  const calendar = useBillCalendar()
  const forecast = useCashflowForecast()
  const categories = useCategories()
  const accounts = useAccounts()
  const role = useHouseholdRole()
  const canWrite = role.data != null && role.data !== 'viewer'
  // Same materialization the Recurring tab performs, gated the same way.
  useEnsureHorizon(HORIZON_DAYS, calendar.today, canWrite)

  const currentMonth = calendar.today.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [selectedDay, setSelectedDay] = useState(calendar.today)
  // Track C, CI-A8 — hypothetical changes, kept in memory only.
  const [changes, setChanges] = useState<ScenarioChange[]>([])
  const scenarioForecasts =
    changes.length > 0 && !forecast.isLoading
      ? forecastCashflow({
          today: calendar.today,
          accounts: accounts.data ?? [],
          items: applyScenario(calendar.items, changes),
        })
      : null
  const comparisons = scenarioForecasts
    ? compareScenario(forecast.forecasts, scenarioForecasts)
    : []
  const ruleOptions = [
    ...new Map(
      calendar.items
        .filter((i) => i.kind !== 'debt')
        .map((i) => [
          i.sourceId,
          {
            id: i.sourceId,
            label: `${itemLabel(i, categories.data ?? [], accounts.data ?? [], tFn)} · ${formatMoney(i.amount, i.currency, i18n.language)}`,
          },
        ]),
    ).values(),
  ]

  // Earliest month with an item (overdue items can be older than this month).
  const firstItemMonth = calendar.items[0]?.date.slice(0, 7) ?? currentMonth
  const minMonth = firstItemMonth < currentMonth ? firstItemMonth : currentMonth
  const [y, m, d] = calendar.today.split('-').map(Number)
  const horizonEnd = new Date(Date.UTC(y!, m! - 1, d! + HORIZON_DAYS))
    .toISOString()
    .slice(0, 7)

  return (
    <div className="flex flex-col gap-8">
      <CashflowForecastCard
        forecasts={forecast.forecasts}
        language={i18n.language}
        isLoading={forecast.isLoading}
        isError={forecast.isError}
        onRetry={forecast.retry}
        scenario={scenarioForecasts}
      />
      {!forecast.isLoading &&
        !forecast.isError &&
        forecast.forecasts.length > 0 && (
          <WhatIfPanel
            today={calendar.today}
            currencies={forecast.forecasts.map((f) => f.currency)}
            rules={ruleOptions}
            changes={changes}
            comparisons={comparisons}
            language={i18n.language}
            onAdd={(change) => setChanges((list) => [...list, change])}
            onRemove={(id) => setChanges((list) => list.filter((c) => c.id !== id))}
            onReset={() => setChanges([])}
          />
        )}
      <CalendarView
        today={calendar.today}
        month={month}
        selectedDay={selectedDay}
        items={calendar.items}
        categories={categories.data ?? []}
        accounts={accounts.data ?? []}
        language={i18n.language}
        canGoBack={month > minMonth}
        canGoForward={month < horizonEnd}
        isLoading={calendar.isLoading}
        isError={calendar.isError}
        onRetry={calendar.retry}
        onMonthChange={(next) => {
          setMonth(next)
          setSelectedDay(next === currentMonth ? calendar.today : `${next}-01`)
        }}
        onSelectDay={(day) => {
          setSelectedDay(day)
          if (day.slice(0, 7) !== month) setMonth(day.slice(0, 7))
        }}
      />
    </div>
  )
}
