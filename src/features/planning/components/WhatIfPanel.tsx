import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FlaskConical, X } from 'lucide-react'
import { Alert, Button, Card, IconButton, Input, Select } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import { formatMoney, isPositiveAmount, normalizeAmountInput } from '@/features/finance/money'
import type { ScenarioChange, ScenarioComparison } from '../whatIf'

export interface WhatIfRuleOption {
  id: string
  label: string
}

type Mode = 'expense' | 'income' | 'skip' | 'shift'

export interface WhatIfPanelProps {
  today: string
  currencies: string[]
  rules: WhatIfRuleOption[]
  changes: ScenarioChange[]
  comparisons: ScenarioComparison[]
  language: string
  onAdd: (change: ScenarioChange) => void
  onRemove: (id: string) => void
  onReset: () => void
}

let seq = 0
const nextId = (): string => `s${Date.now().toString(36)}${(seq += 1)}`

/**
 * Track C, CI-A8 — build a hypothetical scenario over the forecast. Every
 * change lives only in this screen's memory; nothing is saved or scheduled.
 */
export function WhatIfPanel({
  today,
  currencies,
  rules,
  changes,
  comparisons,
  language,
  onAdd,
  onRemove,
  onReset,
}: WhatIfPanelProps) {
  const { t } = useTranslation(['common', 'planning'])
  const [mode, setMode] = useState<Mode>('expense')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState(currencies[0] ?? '')
  const [date, setDate] = useState(today)
  const [ruleId, setRuleId] = useState(rules[0]?.id ?? '')
  const [days, setDays] = useState('7')
  const [error, setError] = useState<string | null>(null)

  const ruleLabel = (id: string) => rules.find((r) => r.id === id)?.label ?? id
  const money = (value: string, cur: string) => formatMoney(value, cur, language)
  const day = (value: string) => formatIsoDate(value, language)

  const describe = (c: ScenarioChange): string => {
    if (c.type === 'oneOff') {
      return t(c.kind === 'expense' ? 'planning:whatIf.describeExpense' : 'planning:whatIf.describeIncome', {
        amount: money(c.amount, c.currency),
        date: day(c.date),
      })
    }
    if (c.type === 'skipRule') return t('planning:whatIf.describeSkip', { name: ruleLabel(c.ruleId) })
    return t('planning:whatIf.describeShift', { name: ruleLabel(c.ruleId), count: c.days })
  }

  const add = () => {
    setError(null)
    if (mode === 'expense' || mode === 'income') {
      const normalized = normalizeAmountInput(amount)
      if (!isPositiveAmount(normalized) || !currency || !date) {
        setError(t('planning:whatIf.invalidAmount'))
        return
      }
      onAdd({ id: nextId(), type: 'oneOff', kind: mode, amount: normalized, currency, date })
      setAmount('')
      return
    }
    if (!ruleId) return
    if (mode === 'skip') {
      onAdd({ id: nextId(), type: 'skipRule', ruleId })
      return
    }
    const shift = Number.parseInt(days, 10)
    if (!Number.isInteger(shift) || shift === 0 || Math.abs(shift) > 60) {
      setError(t('planning:whatIf.invalidDays'))
      return
    }
    onAdd({ id: nextId(), type: 'shiftRule', ruleId, days: shift })
  }

  const modeOptions = [
    { value: 'expense', label: t('planning:whatIf.modeExpense') },
    { value: 'income', label: t('planning:whatIf.modeIncome') },
    ...(rules.length > 0
      ? [
          { value: 'skip', label: t('planning:whatIf.modeSkip') },
          { value: 'shift', label: t('planning:whatIf.modeShift') },
        ]
      : []),
  ]

  return (
    <section className="flex flex-col gap-3" aria-labelledby="what-if-title">
      <h2 id="what-if-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
        <FlaskConical className="h-5 w-5 text-primary" aria-hidden="true" />
        {t('planning:whatIf.title')}
      </h2>
      <p className="text-sm text-ink-muted">{t('planning:whatIf.intro')}</p>

      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={t('planning:whatIf.mode')}
            options={modeOptions}
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          />
          {(mode === 'expense' || mode === 'income') && (
            <>
              <Input
                label={t('common:amount')}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Select
                label={t('planning:whatIf.currency')}
                options={currencies.map((c) => ({ value: c, label: c }))}
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              />
              <Input
                label={t('planning:whatIf.date')}
                type="date"
                value={date}
                min={today}
                onChange={(e) => setDate(e.target.value)}
              />
            </>
          )}
          {(mode === 'skip' || mode === 'shift') && (
            <Select
              label={t('planning:whatIf.rule')}
              options={rules.map((r) => ({ value: r.id, label: r.label }))}
              value={ruleId}
              onChange={(e) => setRuleId(e.target.value)}
            />
          )}
          {mode === 'shift' && (
            <Input
              label={t('planning:whatIf.days')}
              hint={t('planning:whatIf.daysHint')}
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          )}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={add}>{t('planning:whatIf.add')}</Button>
          {changes.length > 0 && (
            <Button variant="ghost" onClick={onReset}>
              {t('planning:whatIf.reset')}
            </Button>
          )}
        </div>

        {changes.length > 0 && (
          <ul className="flex flex-col divide-y divide-border" aria-label={t('planning:whatIf.changes')}>
            {changes.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm text-ink">{describe(c)}</span>
                <IconButton
                  label={t('planning:whatIf.remove')}
                  icon={<X className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => onRemove(c.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {changes.length > 0 &&
        comparisons.map((cmp) => (
          <Card key={cmp.currency} className="flex flex-col gap-2" data-whatif-currency={cmp.currency}>
            <span className="text-sm font-medium text-ink-muted">
              {t('planning:whatIf.resultTitle', { currency: cmp.currency })}
            </span>
            <p className="text-base text-ink">
              {t('planning:whatIf.resultEnd', {
                amount: money(cmp.scenarioEnd, cmp.currency),
                delta: `${cmp.endDelta.startsWith('-') ? '' : '+'}${money(cmp.endDelta, cmp.currency)}`,
              })}
            </p>
            <p className="text-sm text-ink-muted">
              {t('planning:whatIf.resultLowest', {
                amount: money(cmp.scenarioLowest.balance, cmp.currency),
                date: day(cmp.scenarioLowest.date),
              })}
            </p>
            {cmp.scenarioFirstNegative && !cmp.baseFirstNegative && (
              <Alert tone="warning">
                {t('planning:whatIf.becomesNegative', { date: day(cmp.scenarioFirstNegative) })}
              </Alert>
            )}
            {cmp.baseFirstNegative && !cmp.scenarioFirstNegative && (
              <Alert tone="positive">{t('planning:whatIf.noLongerNegative')}</Alert>
            )}
          </Card>
        ))}
    </section>
  )
}
