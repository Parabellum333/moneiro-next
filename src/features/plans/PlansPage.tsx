import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Tabs } from '@/components/ui'
import { OverviewTab } from '@/features/planning/components/OverviewTab'
import { RecurringTab } from '@/features/planning/components/RecurringTab'
import { BudgetTab } from '@/features/planning/components/BudgetTab'
import { DebtsTab } from '@/features/planning/components/DebtsTab'
import { GoalsTab } from '@/features/planning/components/GoalsTab'
import { SavingsTab } from '@/features/planning/components/SavingsTab'
import { CalendarTab } from '@/features/planning/components/CalendarTab'

const TAB_VALUES = ['overview', 'calendar', 'recurring', 'budget', 'debts', 'goals', 'savings'] as const

export function PlansPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'planning'])
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const active = TAB_VALUES.includes(requested as (typeof TAB_VALUES)[number])
    ? (requested as string)
    : 'overview'

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('planning:title')}</h1>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Tabs
          aria-label={t('planning:title')}
          value={active}
          onValueChange={(v) => setParams({ tab: v }, { replace: true })}
          items={[
            { value: 'overview', label: t('planning:tabs.overview'), content: <OverviewTab /> },
            { value: 'calendar', label: t('planning:tabs.calendar'), content: <CalendarTab /> },
            { value: 'recurring', label: t('planning:tabs.recurring'), content: <RecurringTab /> },
            { value: 'budget', label: t('planning:tabs.budget'), content: <BudgetTab /> },
            { value: 'debts', label: t('planning:tabs.debts'), content: <DebtsTab /> },
            { value: 'goals', label: t('planning:tabs.goals'), content: <GoalsTab /> },
            { value: 'savings', label: t('planning:tabs.savings'), content: <SavingsTab /> },
          ]}
        />
      </div>
    </div>
  )
}
