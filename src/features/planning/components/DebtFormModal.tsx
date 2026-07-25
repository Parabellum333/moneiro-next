import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { useUpsertDebt } from '../usePlanning'
import type { DebtDetailView, DebtStrategy } from '../model'

interface Props {
  open: boolean
  onClose: () => void
  accountId: string
  debt: DebtDetailView | null
}

const APR_RE = /^\d{1,3}(\.\d{1,6})?$/
const AMOUNT_RE = /^\d{1,15}(\.\d{1,4})?$/

export function DebtFormModal({ open, onClose, accountId, debt }: Props) {
  const { t } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money', 'debts'])
  const upsert = useUpsertDebt()

  const [creditor, setCreditor] = useState(debt?.creditor ?? '')
  const [apr, setApr] = useState(debt?.apr ?? '0')
  const [minPayment, setMinPayment] = useState(debt?.min_payment ?? '')
  const [dueDay, setDueDay] = useState(debt?.due_day?.toString() ?? '')
  const [statementDay, setStatementDay] = useState(debt?.statement_day?.toString() ?? '')
  const [strategy, setStrategy] = useState<string>(debt?.strategy ?? '')
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    const aprN = apr.trim().replace(',', '.')
    if (!APR_RE.test(aprN)) { setError('money:validation.amountInvalid'); return }
    const min = minPayment.trim().replace(',', '.')
    if (min && !AMOUNT_RE.test(min)) { setError('money:validation.amountInvalid'); return }
    const dd = dueDay ? Number(dueDay) : null
    const sd = statementDay ? Number(statementDay) : null
    if ((dd !== null && (dd < 1 || dd > 31)) || (sd !== null && (sd < 1 || sd > 31))) {
      setError('money:validation.amountInvalid'); return
    }
    setError(null)
    upsert.mutate(
      {
        accountId,
        creditor: creditor.trim() || null,
        initialPrincipal: null,
        apr: aprN,
        minPayment: min || null,
        dueDay: dd,
        statementDay: sd,
        startDate: debt?.start_date ?? null,
        strategy: (strategy || null) as DebtStrategy | null,
      },
      { onSuccess: onClose },
    )
  }

  return (
    <Modal open={open} onClose={onClose} title={debt ? t('debts:debt.edit') : t('debts:debt.configure')} closeLabel={t('common:close')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('common:cancel')}</Button><Button onClick={save} loading={upsert.isPending}>{t('common:save')}</Button></>}>
      <div className="flex flex-col gap-4">
        {(error || upsert.isError) && <Alert tone="danger">{t('common:saveError')}</Alert>}
        <Input label={t('debts:debt.creditor')} value={creditor} onChange={(e) => setCreditor(e.target.value)} />
        <Input label={t('debts:debt.apr')} inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value)} />
        <Input label={t('debts:debt.minPayment')} inputMode="decimal" value={minPayment} onChange={(e) => setMinPayment(e.target.value)} />
        <Input label={t('debts:debt.dueDay')} inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
        <Input label={t('debts:debt.statementDay')} inputMode="numeric" value={statementDay} onChange={(e) => setStatementDay(e.target.value)} />
        <Select label={t('debts:debt.strategy')} value={strategy} onChange={(e) => setStrategy(e.target.value)}
          placeholder={t('common:selectPlaceholder')}
          options={[
            { value: 'minimum', label: t('debts:debt.strategyMinimum') },
            { value: 'snowball', label: t('debts:debt.strategySnowball') },
            { value: 'avalanche', label: t('debts:debt.strategyAvalanche') },
          ]} />
      </div>
    </Modal>
  )
}
