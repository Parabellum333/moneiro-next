import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRight, PlusCircle, Wallet, Target, PiggyBank, TrendingUp, ArrowLeft, ScanLine, Zap, Plane } from 'lucide-react'
import { BottomSheet, Button } from '@/components/ui'
import { suggestOcrLanguage } from '@/features/receipts/ocr/languages'

// Gate 26: the complete local capture/review flow remains outside the shell
// bundle and is shared with the Documents page.
const ReceiptFlow = lazy(() =>
  import('@/features/receipts/txn/ReceiptFlow').then((m) => ({ default: m.ReceiptFlow })),
)
import { useProfile } from '@/features/profile/useProfile'
import { useAccounts, useCategories, useHousehold, useHouseholdRole } from '../useFinance'
import { useGoals } from '@/features/planning/usePlanning'
import { GoalWizard } from '@/features/planning/components/GoalWizard'
import { GoalReserveModal } from '@/features/planning/components/GoalReserveModal'
import { RecordInterestModal } from '@/features/planning/components/RecordInterestModal'
import type { SavingsGoalView } from '@/features/planning/model'
import type { AccountView } from '../model'
import { AccountWizard } from './AccountWizard'
import { TransactionFormModal } from './TransactionFormModal'
import { TravelModeModal } from './TravelModeModal'
import { useTravelMode } from '../useTravelMode'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { QuickEntryModal } from './QuickEntryModal'
import { TransferFormModal } from './TransferFormModal'
import { formatMoney } from '../money'

type OpenModal = 'none' | 'quick' | 'travel' | 'transaction' | 'transfer' | 'account' | 'goal' | 'reserve' | 'interest' | 'receipt'
type Step = 'menu' | 'pickGoal' | 'pickSavings'

/**
 * The central "Add" flow: a grouped choice sheet (Money / Plans & savings) that
 * opens the matching real form. Contextual — reserve/interest only appear when
 * an eligible goal/account exists (otherwise a real CTA). Viewers never see write
 * actions. Mounted once in the app shell.
 */
export function AddFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])
  const profile = useProfile()
  const household = useHousehold()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const goalsQuery = useGoals()
  const role = useHouseholdRole()
  const travelMode = useTravelMode()
  const today = useProfileToday()
  const [modal, setModal] = useState<OpenModal>('none')
  const [step, setStep] = useState<Step>('menu')
  const [reserveGoal, setReserveGoal] = useState<SavingsGoalView | null>(null)
  const [interestAccount, setInterestAccount] = useState<AccountView | null>(null)
  const accounts = (accountsQuery.data ?? []).filter((a) => !a.is_archived)
  const categories = categoriesQuery.data ?? []
  const defaultCurrency = profile.data?.base_currency ?? 'RON'
  const canWrite = role.data == null || role.data !== 'viewer'
  const canScanReceipt = role.data != null && role.data !== 'viewer'
  const money = (v: string, cur: string) => formatMoney(v, cur, i18n.language)

  const virtualGoals = (goalsQuery.data ?? []).filter((g) => g.funding_mode === 'virtual_reserve' && g.status === 'active')
  const savingsAccounts = accounts.filter((a) => a.type === 'savings')

  const close = () => { setStep('menu'); onClose() }
  const openModal = (which: OpenModal) => { setStep('menu'); onClose(); setModal(which) }

  const reserveOptions = reserveGoal
    ? accounts.filter((a) => !a.is_liability && a.currency === reserveGoal.currency).map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balance, a.currency)}` }))
    : []

  return (
    <>
      <BottomSheet open={open} onClose={close} title={t('money:add.title')} closeLabel={t('common:close')}>
        {step === 'menu' && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('money:add.groupMoney')}</span>
              {canWrite && (
                <Button size="lg" fullWidth leadingIcon={<Zap className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('quick')}>{t('money:quick.menu')}</Button>
              )}
              <Button size="lg" variant={canWrite ? 'secondary' : 'primary'} fullWidth leadingIcon={<PlusCircle className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('transaction')}>{t('money:add.transaction')}</Button>
              <Button size="lg" variant="secondary" fullWidth leadingIcon={<ArrowLeftRight className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('transfer')}>{t('money:add.transfer')}</Button>
              <Button size="lg" variant="secondary" fullWidth leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('account')}>{t('money:add.account')}</Button>
              {canScanReceipt && accounts.length > 0 && household.data && (
                <Button size="lg" variant="secondary" fullWidth leadingIcon={<ScanLine className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('receipt')}>{t('money:add.scanReceipt')}</Button>
              )}
              {canWrite && (
                <Button size="lg" variant="secondary" fullWidth leadingIcon={<Plane className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('travel')}>
                  {travelMode.travel ? t('money:travel.menuActive', { tag: travelMode.travel.tag }) : t('money:travel.menu')}
                </Button>
              )}
            </div>

            {canWrite && (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{t('money:add.groupPlans')}</span>
                <Button size="lg" variant="secondary" fullWidth leadingIcon={<Target className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('goal')}>{t('money:add.goal')}</Button>
                <Button size="lg" variant="secondary" fullWidth leadingIcon={<PiggyBank className="h-5 w-5" aria-hidden="true" />} onClick={() => setStep('pickGoal')}>{t('money:add.reserve')}</Button>
                <Button size="lg" variant="secondary" fullWidth leadingIcon={<TrendingUp className="h-5 w-5" aria-hidden="true" />} onClick={() => setStep('pickSavings')}>{t('money:add.interest')}</Button>
              </div>
            )}
          </div>
        )}

        {step === 'pickGoal' && (
          <div className="flex flex-col gap-2">
            <BackButton onClick={() => setStep('menu')} label={t('money:wizard.back')} />
            {virtualGoals.length === 0 ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-ink-muted">{t('money:add.noVirtualGoal')}</p>
                <Button fullWidth leadingIcon={<Target className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('goal')}>{t('money:add.createGoalCta')}</Button>
              </div>
            ) : (
              virtualGoals.map((g) => (
                <Button key={g.id} variant="secondary" fullWidth onClick={() => { setReserveGoal(g); openModal('reserve') }}>{g.title}</Button>
              ))
            )}
          </div>
        )}

        {step === 'pickSavings' && (
          <div className="flex flex-col gap-2">
            <BackButton onClick={() => setStep('menu')} label={t('money:wizard.back')} />
            {savingsAccounts.length === 0 ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-ink-muted">{t('money:add.noSavings')}</p>
                <Button fullWidth leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />} onClick={() => openModal('account')}>{t('money:add.addSavingsCta')}</Button>
              </div>
            ) : (
              savingsAccounts.map((a) => (
                <Button key={a.id} variant="secondary" fullWidth onClick={() => { setInterestAccount(a); openModal('interest') }}>{a.name}</Button>
              ))
            )}
          </div>
        )}
      </BottomSheet>

      {modal === 'travel' && (
        <TravelModeModal
          open
          onClose={() => setModal('none')}
          today={today}
          accounts={accounts}
          travel={travelMode.travel}
          onStart={travelMode.start}
          onStop={travelMode.stop}
        />
      )}
      {modal === 'quick' && (
        <QuickEntryModal
          open
          onClose={() => setModal('none')}
          householdId={household.data}
          baseCurrency={defaultCurrency}
          accounts={accounts}
          categories={categories}
          onOpenFullForm={() => setModal('transaction')}
        />
      )}
      <TransactionFormModal open={modal === 'transaction'} onClose={() => setModal('none')} accounts={accounts} categories={categories} />
      <TransferFormModal open={modal === 'transfer'} onClose={() => setModal('none')} accounts={accounts} />
      <AccountWizard open={modal === 'account'} onClose={() => setModal('none')} defaultCurrency={defaultCurrency} />
      {/* Mounted only when chosen — the goal wizard pulls the savings/debts
          namespaces, so AddFlow itself never force-loads them at shell startup. */}
      {modal === 'goal' && <GoalWizard open onClose={() => setModal('none')} />}
      {reserveGoal && (
        <GoalReserveModal open={modal === 'reserve'} onClose={() => setModal('none')} goal={reserveGoal} mode="reserve" accountOptions={reserveOptions} />
      )}
      {interestAccount && (
        <RecordInterestModal open={modal === 'interest'} onClose={() => setModal('none')} account={interestAccount} />
      )}
      {modal === 'receipt' && household.data && (
        <Suspense fallback={null}>
          <ReceiptFlow
            open
            onClose={() => setModal('none')}
            householdId={household.data}
            accounts={accounts}
            categories={categories}
            defaultLanguage={suggestOcrLanguage(profile.data?.locale, i18n.language)}
            profileCurrency={defaultCurrency}
          />
        </Suspense>
      )}
    </>
  )
}

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
      <ArrowLeft className="h-4 w-4 rtl-flip" aria-hidden="true" />
      {label}
    </button>
  )
}
