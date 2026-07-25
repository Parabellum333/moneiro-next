import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Input, Select } from '@/components/ui'
import { formatMoney, normalizeAmountInput } from '@/features/finance/money'
import { parseDec, decToString, divDec } from '@/features/fx/decimal'
import { convertAmount } from '@/features/fx/fxMath'
import { useFxConversion } from '@/features/fx/useFxConversion'
import type { FxRateProvider } from '@/features/fx/fxService'
import type { FxTaxResidency } from '@/features/fx/types'
import type { ReceiptChargeChoice } from './receiptModel'

/**
 * Etapa 4C — the receipt→account conversion. It REUSES the 3C.6 FX engine (the
 * same edge-function provider + exact decimal math) and lets the user pick the
 * reference rate, the REAL amount their bank charged, or a manual rate — never
 * silently inventing one. Kept separate from the account→base snapshot.
 */

type Mode = 'reference' | 'bank' | 'manual'

interface Props {
  receiptCurrency: string
  accountCurrency: string
  date: string
  receiptTotal: string
  accountDecimals: number
  residency?: FxTaxResidency
  provider?: FxRateProvider
  language: string
  onChange: (choice: ReceiptChargeChoice | null) => void
}

export function ReceiptChargeField({ receiptCurrency, accountCurrency, date, receiptTotal, accountDecimals, residency, provider, language, onChange }: Props) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money'])
  const { state, convert } = useFxConversion({ provider })
  const [mode, setMode] = useState<Mode>('reference')
  const [bankAmount, setBankAmount] = useState('')
  const [manualRate, setManualRate] = useState('')

  // Fetch the reference rate whenever the pair/date/total changes in reference mode.
  useEffect(() => {
    if (mode === 'reference' && receiptCurrency && accountCurrency && date && receiptTotal) {
      void convert({ amount: normalizeAmountInput(receiptTotal), base: receiptCurrency, quote: accountCurrency, date, residency, source: 'AUTO' })
    }
  }, [mode, receiptCurrency, accountCurrency, date, receiptTotal, residency, convert])

  // Emit the current choice.
  useEffect(() => {
    if (mode === 'reference') {
      if (state.status === 'ready') {
        const c = state.conversion
        onChange({ chargeAmount: c.converted, rate: c.rate, origin: c.origin, fxRateId: c.fxRateId, provider: c.provider, effectiveDate: c.effectiveDate })
      } else {
        onChange(null)
      }
    } else if (mode === 'bank') {
      const amt = normalizeAmountInput(bankAmount)
      const total = normalizeAmountInput(receiptTotal)
      const a = parseDec(amt)
      const t2 = parseDec(total)
      const rate = a && t2 && /[1-9]/.test(total) ? divDec(a, t2, 12) : null
      onChange(amt && /^\d+(\.\d+)?$/.test(amt) && amt !== '0' && rate ? { chargeAmount: amt, rate: decToString(rate), origin: 'BANK_ACTUAL' } : null)
    } else {
      const rate = normalizeAmountInput(manualRate)
      const valid = rate && /^\d+(\.\d+)?$/.test(rate) && rate !== '0'
      onChange(valid ? { chargeAmount: convertAmount(normalizeAmountInput(receiptTotal || '0'), rate, accountDecimals), rate, origin: 'MANUAL' } : null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state, bankAmount, manualRate, receiptTotal, accountDecimals])

  const modeOptions = [
    { value: 'reference', label: t('receipts.review.charge.reference') },
    { value: 'bank', label: t('receipts.review.charge.bank') },
    { value: 'manual', label: t('receipts.review.charge.manual') },
  ]

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium text-ink">{t('receipts.review.charge.title', { from: receiptCurrency, to: accountCurrency })}</p>
      <Select label={t('receipts.review.charge.mode')} value={mode} onChange={(e) => setMode(e.target.value as Mode)} options={modeOptions} data-testid="receipt-charge-mode" />

      {mode === 'reference' ? (
        <>
          {state.status === 'loading' && <p className="text-sm text-ink-muted">{t('money:fx.loading')}</p>}
          {state.status === 'ready' && (
            <div className="rounded-md bg-surface-muted p-2 text-sm">
              <p className="tabular-nums text-ink" data-testid="receipt-charge-amount">
                {formatMoney(state.conversion.converted, accountCurrency, language)}
              </p>
              <p className="tabular-nums text-xs text-ink-subtle">
                1 {receiptCurrency} = {state.conversion.rate} {accountCurrency} · {t(`money:fx.sources.${state.conversion.origin}` as 'money:fx.sources.ECB')}
              </p>
              <p className="mt-1 text-xs text-ink-subtle">{t('receipts.review.charge.estimate')}</p>
            </div>
          )}
          {state.status === 'missing' && <Alert tone="warning">{t('money:fx.missing')}</Alert>}
          {state.status === 'offline' && <Alert tone="danger">{t('money:fx.offline')}</Alert>}
        </>
      ) : mode === 'bank' ? (
        <Input
          label={t('receipts.review.charge.bankAmount', { currency: accountCurrency })}
          inputMode="decimal"
          value={bankAmount}
          onChange={(e) => setBankAmount(e.target.value)}
          hint={t('receipts.review.charge.bankHint')}
          data-testid="receipt-charge-bank"
        />
      ) : (
        <Input
          label={t('receipts.review.charge.manualRate', { from: receiptCurrency, to: accountCurrency })}
          inputMode="decimal"
          value={manualRate}
          onChange={(e) => setManualRate(e.target.value)}
          data-testid="receipt-charge-manual"
        />
      )}
    </div>
  )
}
