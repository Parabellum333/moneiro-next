import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, RefreshCw } from 'lucide-react'
import { Alert, Button, Input, Select } from '@/components/ui'
import { formatMoney, normalizeAmountInput } from '@/features/finance/money'
import { useProfileTodayField } from '@/features/profile/useProfileToday'
import { useFxConversion } from '../useFxConversion'
import type { FxRateProvider } from '../fxService'
import type { FxTaxResidency } from '../types'
import { ECB_CURRENCIES } from '../sources'

/**
 * Accessible currency converter (Etapa 3C.6). It shows the direct and inverse
 * reference rate, the source and effective date, and warns when the rate is old,
 * missing or the service is unreachable — never inventing a rate. It makes clear
 * this is a REFERENCE rate, not the bank's actual rate.
 */

const CURRENCIES = [...new Set(['EUR', 'USD', 'RON', 'MDL', 'GBP', 'CHF', 'JPY', ...ECB_CURRENCIES])].sort()

interface Props {
  /** Injectable for tests/harness; defaults to the edge-function provider. */
  provider?: FxRateProvider
  residency?: FxTaxResidency
  /** Fixes the initial date (injectable so the harness is deterministic).
   *  Left unset in production: the field then defaults to — and keeps
   *  following, while untouched — the household reporting day. */
  today?: string
}

export function FxConverter({ provider, residency, today }: Props) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const { state, convert } = useFxConversion({ provider })
  const [amount, setAmount] = useState('100')
  const [from, setFrom] = useState('EUR')
  const [to, setTo] = useState('USD')
  const [date, setDate] = useProfileTodayField(today)

  const run = () => void convert({ amount: normalizeAmountInput(amount), base: from, quote: to, date, residency, source: 'AUTO' })
  const swap = () => {
    setFrom(to)
    setTo(from)
  }

  const options = CURRENCIES.map((c) => ({ value: c, label: c }))
  const conv = state.status === 'ready' ? state.conversion : null

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={t('money:fx.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="fx-amount" />
        <Input label={t('money:fx.date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="fx-date" />
        <Select label={t('money:fx.from')} value={from} onChange={(e) => setFrom(e.target.value)} options={options} data-testid="fx-from" />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Select label={t('money:fx.to')} value={to} onChange={(e) => setTo(e.target.value)} options={options} data-testid="fx-to" />
          </div>
          <Button
            variant="secondary"
            onClick={swap}
            aria-label={t('money:fx.swap')}
            leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />}
            data-testid="fx-swap"
          />
        </div>
      </div>

      <Button onClick={run} loading={state.status === 'loading'} data-testid="fx-convert">
        {t('money:fx.convert')}
      </Button>

      {state.status === 'missing' && <Alert tone="warning">{t('money:fx.missing')}</Alert>}
      {state.status === 'invalid' && <Alert tone="danger">{t('money:fx.invalid')}</Alert>}
      {state.status === 'offline' && (
        <div className="flex flex-col gap-2">
          <Alert tone="danger">{t('money:fx.offline')}</Alert>
          <Button variant="secondary" onClick={run} leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
            {t('money:fx.retry')}
          </Button>
        </div>
      )}

      {conv && (
        <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm text-ink-muted">{t('money:fx.result')}</span>
            <span className="text-xl font-semibold tabular-nums text-ink" data-testid="fx-result">
              {formatMoney(conv.converted, conv.quote, i18n.language)}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-ink-muted">{t('money:fx.rate')}</dt>
            <dd className="text-end tabular-nums text-ink" data-testid="fx-rate">1 {conv.base} = {conv.rate} {conv.quote}</dd>
            <dt className="text-ink-muted">{t('money:fx.inverseRate')}</dt>
            <dd className="text-end tabular-nums text-ink">1 {conv.quote} = {conv.inverseRate} {conv.base}</dd>
            <dt className="text-ink-muted">{t('money:fx.source')}</dt>
            <dd className="text-end text-ink" data-testid="fx-source">{t(`money:fx.sources.${conv.origin}` as 'money:fx.sources.ECB')}</dd>
            <dt className="text-ink-muted">{t('money:fx.effectiveDate')}</dt>
            <dd className="text-end tabular-nums text-ink" data-testid="fx-effective">{conv.effectiveDate}</dd>
          </dl>

          {conv.warnings.includes('stale_rate') && (
            <Alert tone="warning">{t('money:fx.warnings.stale_rate', { days: conv.staleDays })}</Alert>
          )}
          {conv.warnings.includes('previous_rate_used') && (
            <Alert tone="warning">{t('money:fx.warnings.previous_rate_used')}</Alert>
          )}
          {conv.isReference && <p className="text-xs text-ink-subtle">{t('money:fx.referenceDisclaimer')}</p>}
        </div>
      )}
    </div>
  )
}
