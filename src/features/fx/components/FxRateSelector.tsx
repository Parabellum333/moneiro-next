import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Input, Select } from '@/components/ui'
import { normalizeAmountInput } from '@/features/finance/money'
import { useFxConversion } from '../useFxConversion'
import type { FxRateProvider } from '../fxService'
import type { FxRateOrigin, FxTaxResidency } from '../types'

/**
 * Reusable exchange-rate picker for cross-currency flows (Etapa 3C.6). The user
 * chooses the SUGGESTED reference rate, their ACTUAL bank/card rate, or enters
 * one manually — the app never silently forces a rate. It emits the chosen rate
 * plus full provenance so the transaction can record where the rate came from.
 */

export type FxRateMode = 'reference' | 'bank' | 'manual'

export interface FxRateChoice {
  /** base → quote as a decimal string. */
  rate: string
  origin: FxRateOrigin
  fxRateId?: string | null
  provider?: string
  effectiveDate?: string
}

interface Props {
  base: string
  quote: string
  date: string
  residency?: FxTaxResidency
  provider?: FxRateProvider
  onChange: (choice: FxRateChoice | null) => void
  /**
   * Gate 35 — when true the source choice is hidden and the reference rate is
   * the only path (§ 6: Simple keeps the auto reference rate; bank-actual and
   * manual choice are Advanced). The transfer itself is never hidden.
   */
  lockReference?: boolean
}

export function FxRateSelector({ base, quote, date, residency, provider, onChange, lockReference = false }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const { state, convert } = useFxConversion({ provider })
  const [mode, setMode] = useState<FxRateMode>('reference')
  const [manualRate, setManualRate] = useState('')

  // A locked selector can never leave the reference path, even if the prop
  // flips mid-life: the choice UI is hidden (below) and the mode is pinned.
  useEffect(() => {
    if (lockReference) setMode('reference')
  }, [lockReference])

  // Fetch the reference rate whenever the pair/date changes in reference mode.
  useEffect(() => {
    if (mode === 'reference' && base && quote && date) {
      void convert({ amount: '1', base, quote, date, residency, source: 'AUTO' })
    }
  }, [mode, base, quote, date, residency, convert])

  // Emit the current choice.
  useEffect(() => {
    if (mode === 'reference') {
      if (state.status === 'ready') {
        const c = state.conversion
        onChange({ rate: c.rate, origin: c.origin, fxRateId: c.fxRateId, provider: c.provider, effectiveDate: c.effectiveDate })
      } else {
        onChange(null)
      }
    } else {
      const rate = normalizeAmountInput(manualRate)
      onChange(rate && /^\d+(\.\d+)?$/.test(rate) && rate !== '0' ? { rate, origin: mode === 'bank' ? 'BANK_ACTUAL' : 'MANUAL' } : null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state, manualRate])

  const modeOptions = [
    { value: 'reference', label: t('money:fx.selector.reference') },
    { value: 'bank', label: t('money:fx.selector.bankActual') },
    { value: 'manual', label: t('money:fx.selector.manual') },
  ]

  return (
    <div className="flex flex-col gap-2">
      {!lockReference && (
        <Select
          label={t('money:fx.selector.title')}
          value={mode}
          onChange={(e) => setMode(e.target.value as FxRateMode)}
          options={modeOptions}
          hint={t('money:fx.selector.hint')}
          data-testid="fx-rate-mode"
        />
      )}

      {mode === 'reference' ? (
        <>
          {state.status === 'loading' && <p className="text-sm text-ink-muted">{t('money:fx.loading')}</p>}
          {state.status === 'ready' && (
            <div className="rounded-md bg-surface-muted p-2 text-sm">
              <p className="tabular-nums text-ink" data-testid="fx-selector-rate">
                1 {base} = {state.conversion.rate} {quote} · {t(`money:fx.sources.${state.conversion.origin}` as 'money:fx.sources.ECB')}
              </p>
              <p className="mt-1 text-xs text-ink-subtle">{t('money:fx.referenceDisclaimer')}</p>
            </div>
          )}
          {state.status === 'missing' && <Alert tone="warning">{t('money:fx.missing')}</Alert>}
          {state.status === 'offline' && <Alert tone="danger">{t('money:fx.offline')}</Alert>}
        </>
      ) : (
        <Input
          label={t('money:fx.selector.enterRate', { base, quote })}
          inputMode="decimal"
          value={manualRate}
          onChange={(e) => setManualRate(e.target.value)}
          data-testid="fx-manual-rate"
        />
      )}
    </div>
  )
}
