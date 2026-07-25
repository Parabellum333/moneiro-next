import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Modal, Switch } from '@/components/ui'
import { tk } from '@/i18n/tk'
import type { AccountView, SavingsDetailView } from '../model'
import type { DebtDetailView } from '@/features/planning/model'
import {
  useUpdateAccount,
  useUpdateAccountWithDebt,
  useUpdateAccountWithSavings,
} from '../useFinance'
import {
  categoryOf,
  draftFromAccount,
  spendableEligible,
  toDebtCore,
  toDebtTerms,
  toPlainAccountInput,
  toSavingsCore,
  toSavingsTerms,
  validateDraft,
} from './accountDraft'
import type { AccountDraft } from './accountDraft'
import {
  CardCalcPreview,
  CardTermsFields,
  CheckingFields,
  InvestmentNote,
  LoanCalcPreview,
  LoanTermsFields,
  SavingsCalcPreview,
  SavingsTermsFields,
} from './productForms'

interface Props {
  open: boolean
  onClose: () => void
  account: AccountView
  debt: DebtDetailView | null
  savings: SavingsDetailView | null
}

/** Edits an account's core fields and product terms atomically (via the update
 *  RPCs for debt/savings). Currency, type and balance stay fixed so no
 *  transaction history is rewritten. */
export function AccountEditModal({ open, onClose, account, debt, savings }: Props) {
  const { t, i18n } = useTranslation(['translation', 'common', 'navigation', 'errors', 'accessibility', 'money'])
  const [draft, setDraft] = useState<AccountDraft>(() =>
    draftFromAccount(account, debt, savings),
  )
  const [error, setError] = useState<string | null>(null)

  const updatePlain = useUpdateAccount()
  const updateDebt = useUpdateAccountWithDebt()
  const updateSavings = useUpdateAccountWithSavings()

  const set = <K extends keyof AccountDraft>(key: K, value: AccountDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const category = categoryOf(draft.type, draft.otherKind)
  const mutating = updatePlain.isPending || updateDebt.isPending || updateSavings.isPending
  const mutationError = updatePlain.isError || updateDebt.isError || updateSavings.isError

  const save = async () => {
    const err = validateDraft(draft)
    if (err) {
      setError(err)
      return
    }
    setError(null)
    try {
      if (category === 'debt') {
        await updateDebt.mutateAsync({
          accountId: account.id,
          core: toDebtCore(draft),
          terms: toDebtTerms(draft),
        })
      } else if (category === 'savings') {
        await updateSavings.mutateAsync({
          accountId: account.id,
          core: toSavingsCore(draft),
          terms: toSavingsTerms(draft),
        })
      } else {
        // Plain account: keep the stored balance/currency, update editable fields.
        const input = toPlainAccountInput(draft)
        await updatePlain.mutateAsync({
          id: account.id,
          input: { ...input, currency: account.currency, initial_balance: account.initial_balance },
        })
      }
      onClose()
    } catch {
      // Surfaced by mutationError.
    }
  }

  const previews = useMemo(() => {
    if (category === 'debt' && draft.type === 'card')
      return <CardCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
    if (category === 'debt')
      return <LoanCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
    if (category === 'savings')
      return <SavingsCalcPreview draft={draft} currency={account.currency} language={i18n.language} />
    return null
  }, [category, draft, account.currency, i18n.language])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('money:account.editTitle')}
      closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutating}>
            {t('common:cancel')}
          </Button>
          <Button onClick={() => void save()} loading={mutating}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {(error || mutationError) && (
          <Alert tone="danger">{error ? tk(t, error) : t('common:saveError')}</Alert>
        )}
        <Input
          label={t('money:account.name')}
          value={draft.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <Input
          label={t('money:account.institution')}
          value={draft.institution}
          onChange={(e) => set('institution', e.target.value)}
        />
        <Switch
          label={t('money:account.includeInNetWorth')}
          checked={draft.includeInNetWorth}
          onChange={(e) => set('includeInNetWorth', e.target.checked)}
        />
        {spendableEligible(draft) && (
          <Switch
            label={t('money:account.availableForSpending')}
            checked={draft.availableForSpending}
            onChange={(e) => set('availableForSpending', e.target.checked)}
          />
        )}

        {draft.type === 'card' && <CardTermsFields draft={draft} set={set} advanced />}
        {(draft.type === 'loan' || (draft.type === 'other' && category === 'debt')) && (
          <LoanTermsFields draft={draft} set={set} advanced />
        )}
        {draft.type === 'savings' && <SavingsTermsFields draft={draft} set={set} advanced />}
        {draft.type === 'checking' && <CheckingFields draft={draft} set={set} />}
        {draft.type === 'investment' && <InvestmentNote />}

        {previews}
      </div>
    </Modal>
  )
}
