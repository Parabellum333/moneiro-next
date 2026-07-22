import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, PlusCircle, Wallet } from 'lucide-react'
import { BottomSheet, Button } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useCategories } from '../useFinance'
import { AccountFormModal } from './AccountFormModal'
import { TransactionFormModal } from './TransactionFormModal'
import { TransferFormModal } from './TransferFormModal'

type OpenModal = 'none' | 'transaction' | 'transfer' | 'account'

/**
 * The central "Add" flow: a choice sheet (transaction / transfer / account)
 * that opens the matching real form. Mounted once in the app shell.
 */
export function AddFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const profile = useProfile()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const [modal, setModal] = useState<OpenModal>('none')

  const accounts = (accountsQuery.data ?? []).filter((a) => !a.is_archived)
  const categories = categoriesQuery.data ?? []
  const defaultCurrency = profile.data?.base_currency ?? 'RON'

  const pick = (which: OpenModal) => {
    onClose()
    setModal(which)
  }

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={t('finance.add.title')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-3">
          <Button
            size="lg"
            fullWidth
            leadingIcon={<PlusCircle className="h-5 w-5" aria-hidden="true" />}
            onClick={() => pick('transaction')}
          >
            {t('finance.add.transaction')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            fullWidth
            leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />}
            onClick={() => pick('transfer')}
          >
            {t('finance.add.transfer')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            fullWidth
            leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
            onClick={() => pick('account')}
          >
            {t('finance.add.account')}
          </Button>
        </div>
      </BottomSheet>

      <TransactionFormModal
        open={modal === 'transaction'}
        onClose={() => setModal('none')}
        accounts={accounts}
        categories={categories}
      />
      <TransferFormModal
        open={modal === 'transfer'}
        onClose={() => setModal('none')}
        accounts={accounts}
      />
      <AccountFormModal
        open={modal === 'account'}
        onClose={() => setModal('none')}
        defaultCurrency={defaultCurrency}
      />
    </>
  )
}
