import { useTranslation } from 'react-i18next'
import { Alert, LinkButton } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { formatMoney } from '@/features/finance/money'
import { formatIsoDate } from '@/i18n/format'
import type { TodayAlert } from '../todayAlerts'
import { TodaySection } from './TodaySection'

/**
 * Premium 1.0 Gate 8a — renders the alerts `deriveTodayAlerts()` produced.
 *
 * Severity is never carried by colour alone: every alert states its condition
 * in words (its own title + body) and `Alert` itself pairs the tone with a
 * distinct icon and, for `danger`, `role="alert"` (`status` otherwise). A
 * screen-reader user gets the same information a sighted user does.
 *
 * Every alert ends in a real destination that already exists in the app —
 * never a "learn more", never a recommendation.
 */
export function TodayAlertList({
  alerts,
  language,
}: {
  alerts: TodayAlert[]
  language: string
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  if (alerts.length === 0) return null

  return (
    <TodaySection id="today-alerts" title={t('money:today.alertsTitle')}>
      <ul className="flex flex-col gap-3">
        {alerts.map((alert) => (
          // Gate 8a.1 — an explicit marker so tooling (the owner-preview
          // capture report, e2e assertions) counts FINANCIAL alerts as
          // financial alerts. `role="alert"` alone is ambiguous: `Alert`
          // uses it for a danger-tone financial message just as a section
          // failure would.
          <li key={alert.id} data-today-alert={alert.id} data-today-alert-tone={alert.tone}>
            <Alert tone={alert.tone} title={tk(t, alert.titleKey)}>
              <div className="flex flex-col items-start gap-3">
                <p>
                  {tk(t, alert.bodyKey, {
                    count: alert.count,
                    amount:
                      alert.amount && alert.currency
                        ? formatMoney(alert.amount, alert.currency, language)
                        : undefined,
                    // Stored days are rendered in the UI locale, never as raw ISO.
                    date: alert.date ? formatIsoDate(alert.date, language) : undefined,
                    currency: alert.currency,
                  })}
                </p>
                <LinkButton to={alert.action.to} variant="secondary">
                  {tk(t, alert.action.labelKey)}
                </LinkButton>
              </div>
            </Alert>
          </li>
        ))}
      </ul>
    </TodaySection>
  )
}
