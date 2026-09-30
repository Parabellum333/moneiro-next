import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney } from '@/features/finance/money'
import type { MonthlyTotal, RecurringCandidate } from '../recurringDetection'

export interface SubscriptionSuggestionsProps {
  candidates: RecurringCandidate[]
  totals: MonthlyTotal[]
  truncated: boolean
  language: string
  onAccept: (candidate: RecurringCandidate) => void
  onDismiss: (candidate: RecurringCandidate) => void
}

/**
 * Track C, CI-A2 — repeating expenses found in the ledger that have no
 * recurring rule yet. Each row explains itself (how often, how many times,
 * the last charge) and the user decides: turn it into a rule through the
 * normal rule form, or dismiss it. Nothing is created automatically.
 */
export function SubscriptionSuggestions({
  candidates,
  totals,
  truncated,
  language,
  onAccept,
  onDismiss,
}: SubscriptionSuggestionsProps) {
  const { t } = useTranslation(['common', 'planning'])
  if (candidates.length === 0) return null

  return (
    <section className="flex flex-col gap-3" aria-labelledby="subscription-suggestions-title">
      <div className="flex flex-col gap-1">
        <h3
          id="subscription-suggestions-title"
          className="flex items-center gap-2 text-base font-semibold text-ink"
        >
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          {t('planning:detection.title')}
        </h3>
        <ul className="flex flex-col text-sm text-ink-muted">
          {totals.map((row) => (
            <li key={row.currency}>
              {t('planning:detection.summary', {
                count: row.count,
                amount: formatMoney(row.monthly, row.currency, language),
              })}
            </li>
          ))}
        </ul>
      </div>
      <ul className="flex flex-col gap-2">
        {candidates.map((c) => (
          <li key={c.key}>
            <Card elevation="plain" className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-base font-medium text-ink">{c.label}</span>
                <span className="text-sm text-ink-muted">
                  {t('planning:detection.evidence', {
                    frequency: t(`common:frequency.${c.frequency}`),
                    count: c.occurrences,
                    date: formatIsoDate(c.lastDate, language),
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-ink">
                  {formatMoney(c.typicalAmount, c.currency, language)}
                </span>
                <Button variant="secondary" onClick={() => onAccept(c)}>
                  {t('planning:detection.accept')}
                </Button>
                <Button variant="ghost" onClick={() => onDismiss(c)}>
                  {t('planning:detection.dismiss')}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-subtle">
        {truncated ? t('planning:detection.noteTruncated') : t('planning:detection.note')}
      </p>
    </section>
  )
}
