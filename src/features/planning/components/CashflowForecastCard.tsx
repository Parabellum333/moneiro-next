import { useTranslation } from 'react-i18next'
import { Alert, Card, ErrorState, Skeleton } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import { forecastChartGeometry } from '../cashflowForecast'
import { comparisonGeometry } from '../whatIf'
import type { CurrencyForecast } from '../cashflowForecast'

const W = 320
const H = 100
const PAD = 4

function ForecastChart({
  forecast,
  scenario,
}: {
  forecast: CurrencyForecast
  scenario?: CurrencyForecast
}) {
  const single = forecastChartGeometry(forecast, W, H, PAD)
  const pair = scenario ? comparisonGeometry(forecast, scenario, W, H, PAD) : null
  const g = {
    line: pair ? pair.base : single.line,
    zeroY: pair ? pair.zeroY : single.zeroY,
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-24 w-full"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
    >
      {g.zeroY !== null && (
        <line
          x1={PAD}
          x2={W - PAD}
          y1={g.zeroY}
          y2={g.zeroY}
          className="stroke-danger"
          strokeWidth={1}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <polyline
        points={g.line}
        fill="none"
        className={
          pair
            ? 'stroke-ink-subtle'
            : forecast.firstNegative
              ? 'stroke-danger'
              : 'stroke-primary'
        }
        strokeWidth={pair ? 1.5 : 2.5}
        strokeDasharray={pair ? '3 3' : undefined}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {pair && (
        <polyline
          points={pair.scenario}
          fill="none"
          className={scenario?.firstNegative ? 'stroke-danger' : 'stroke-primary'}
          strokeWidth={2.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  )
}

export interface CashflowForecastCardProps {
  forecasts: CurrencyForecast[]
  language: string
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  /** Track C, CI-A8 — scenario forecasts drawn over the baseline, when set. */
  scenario?: CurrencyForecast[] | null
}

/**
 * Track C, CI-A3 — spendable balance projected over the scheduled items, one
 * block per currency. The line is decorative; the first shortfall, the lowest
 * point and the horizon-end balance are all stated in words.
 */
export function CashflowForecastCard({
  forecasts,
  language,
  isLoading,
  isError,
  onRetry,
  scenario = null,
}: CashflowForecastCardProps) {
  const { t } = useTranslation(['common', 'planning'])
  const money = (amount: string, currency: string) =>
    formatMoney(amount, currency, language)
  const day = (date: string) => formatIsoDate(date, language)

  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby="cashflow-forecast-title"
    >
      <h2 id="cashflow-forecast-title" className="text-lg font-semibold text-ink">
        {t('planning:forecast.title')}
      </h2>
      {isError ? (
        <ErrorState
          tone="warning"
          title={t('planning:forecast.errorTitle')}
          onRetry={onRetry}
          retryLabel={t('common:retry')}
        >
          {t('planning:forecast.errorBody')}
        </ErrorState>
      ) : isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : forecasts.length === 0 ? (
        <p className="text-sm text-ink-subtle">{t('planning:forecast.empty')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {forecasts.map((f) => {
            const last = f.points[f.points.length - 1]!
            return (
              <Card
                key={f.currency}
                className="flex flex-col gap-3"
                data-forecast-currency={f.currency}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-ink-muted">
                    {f.currency}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {t('planning:forecast.today', {
                      amount: money(f.start, f.currency),
                    })}
                  </span>
                </div>
                <ForecastChart
                  forecast={f}
                  scenario={scenario?.find((s) => s.currency === f.currency)}
                />
                {scenario && (
                  <p className="text-xs text-ink-subtle">
                    {t('planning:whatIf.chartLegend')}
                  </p>
                )}
                {f.firstNegative ? (
                  <Alert
                    tone="warning"
                    title={t('planning:forecast.shortfallTitle')}
                  >
                    {t('planning:forecast.shortfallBody', {
                      date: day(f.firstNegative.date),
                      amount: money(f.firstNegative.balance, f.currency),
                    })}
                  </Alert>
                ) : (
                  <p className="text-sm text-ink">
                    {t('planning:forecast.lowest', {
                      date: day(f.lowest.date),
                      amount: money(f.lowest.balance, f.currency),
                    })}
                  </p>
                )}
                <p className="text-sm text-ink-muted">
                  {t('planning:forecast.end', {
                    date: day(last.date),
                    amount: money(f.end, f.currency),
                  })}
                </p>
              </Card>
            )
          })}
        </div>
      )}
      <p className="text-sm text-ink-subtle">{t('planning:forecast.note')}</p>
    </section>
  )
}
