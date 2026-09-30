import { useTranslation } from 'react-i18next'
import { Badge, Card, ErrorState, LinkButton, Skeleton } from '@/components/ui'
import { formatMoney } from '@/features/finance/money'
import { paceChartGeometry } from '@/features/planning/spendingPace'
import type { SpendingPace } from '@/features/planning/spendingPace'
import { TodaySection } from './TodaySection'

const W = 320
const H = 120
const PAD = 4

function PaceChart({ pace }: { pace: SpendingPace }) {
  const g = paceChartGeometry(pace, W, H, PAD)
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-32 w-full"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
    >
      {g.budgetY !== null && (
        <line
          x1={PAD}
          x2={W - PAD}
          y1={g.budgetY}
          y2={g.budgetY}
          className="stroke-warning"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <polyline
        points={g.previous}
        fill="none"
        className="stroke-ink-subtle"
        strokeWidth={1.5}
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
      />
      {g.projection !== '' && (
        <polyline
          points={g.projection}
          fill="none"
          className="stroke-primary opacity-40"
          strokeWidth={2}
          strokeDasharray="2 4"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <polyline
        points={g.current}
        fill="none"
        className="stroke-primary"
        strokeWidth={2.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export interface SpendingPaceCardProps {
  pace: SpendingPace | undefined
  language: string
  isLoading: boolean
  isError: boolean
  onRetry?: () => void
}

/**
 * Track C, CI-A6 — "where this month is heading". The chart is decorative;
 * every number it draws is also stated in words below it, so the card reads
 * the same without the picture.
 */
export function SpendingPaceCard({ pace, language, isLoading, isError, onRetry }: SpendingPaceCardProps) {
  const { t } = useTranslation(['common', 'money'])

  return (
    <TodaySection
      id="today-pace"
      title={t('money:today.paceTitle')}
      action={
        <LinkButton to="/app/reports" variant="ghost">
          {t('money:today.paceViewReports')}
        </LinkButton>
      }
    >
      {isError ? (
        <div data-today-state="error" data-today-section="pace">
          <ErrorState
            tone="warning"
            title={t('money:today.sectionErrorTitle')}
            onRetry={onRetry}
            retryLabel={t('common:retry')}
          >
            {t('money:today.sectionErrorBody')}
          </ErrorState>
        </div>
      ) : isLoading || !pace ? (
        <div data-today-state="loading" data-today-section="pace">
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <Card className="flex flex-col gap-4" data-today-section="pace">
          <PaceChart pace={pace} />
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-hidden="true">
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-primary" />
              {t('money:today.paceLegendCurrent')}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t border-dashed border-ink-subtle" />
              {t('money:today.paceLegendPrevious')}
            </li>
            {pace.budgetPlanned !== null && (
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t border-dashed border-warning" />
                {t('money:today.paceLegendBudget')}
              </li>
            )}
          </ul>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col">
              <dt className="text-sm text-ink-muted">
                {t('money:today.paceToDate', { day: pace.dayOfMonth })}
              </dt>
              <dd className="text-xl font-semibold text-ink">
                {formatMoney(pace.currentToDate, pace.currency, language)}
              </dd>
              <dd className="text-sm text-ink-muted">
                {pace.deltaVsPrevious.startsWith('-')
                  ? t('money:today.paceLessThanPrevious', {
                      amount: formatMoney(pace.deltaVsPrevious.slice(1), pace.currency, language),
                    })
                  : pace.deltaVsPrevious === '0.0000'
                    ? t('money:today.paceSameAsPrevious')
                    : t('money:today.paceMoreThanPrevious', {
                        amount: formatMoney(pace.deltaVsPrevious, pace.currency, language),
                      })}
              </dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-sm text-ink-muted">{t('money:today.paceEstimate')}</dt>
              <dd className="text-xl font-semibold text-ink">
                {formatMoney(pace.estimatedMonthEnd, pace.currency, language)}
              </dd>
              {pace.budgetPlanned !== null && (
                <dd className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                  {t('money:today.paceBudget', {
                    amount: formatMoney(pace.budgetPlanned, pace.currency, language),
                  })}
                  {pace.alreadyOverBudget ? (
                    <Badge tone="danger">{t('money:today.paceOverBudget')}</Badge>
                  ) : pace.estimateOverBudget ? (
                    <Badge tone="warning">{t('money:today.paceHeadingOver')}</Badge>
                  ) : (
                    <Badge tone="positive">{t('money:today.paceOnTrack')}</Badge>
                  )}
                </dd>
              )}
            </div>
          </dl>
          <p className="text-xs text-ink-subtle">{t('money:today.paceEstimateNote')}</p>
        </Card>
      )}
    </TodaySection>
  )
}
