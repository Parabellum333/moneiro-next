import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SlidersHorizontal } from 'lucide-react'
import { Button, Checkbox, Modal, Tabs } from '@/components/ui'
import { useHousehold } from '@/features/finance/useFinance'
import { OverviewTab } from '@/features/planning/components/OverviewTab'
import { RecurringTab } from '@/features/planning/components/RecurringTab'
import { BudgetTab } from '@/features/planning/components/BudgetTab'
import { DebtsTab } from '@/features/planning/components/DebtsTab'
import { GoalsTab } from '@/features/planning/components/GoalsTab'
import { SavingsTab } from '@/features/planning/components/SavingsTab'
import { CalendarTab } from '@/features/planning/components/CalendarTab'
import {
  HIDEABLE_PLANS_TABS,
  PLANS_TABS,
  readHiddenTabs,
  visibleTabs,
  writeHiddenTabs,
} from './plansTabs'
import type { PlansTab } from './plansTabs'

const CONTENT: Record<PlansTab, () => JSX.Element> = {
  overview: () => <OverviewTab />,
  calendar: () => <CalendarTab />,
  recurring: () => <RecurringTab />,
  budget: () => <BudgetTab />,
  debts: () => <DebtsTab />,
  goals: () => <GoalsTab />,
  savings: () => <SavingsTab />,
}

export function PlansPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'planning'])
  const [params, setParams] = useSearchParams()
  const household = useHousehold()
  const requested = params.get('tab')
  const active: PlansTab = PLANS_TABS.includes(requested as PlansTab) ? (requested as PlansTab) : 'overview'

  // Track C, CI-C8 — per-person tab visibility (display only).
  const [hidden, setHidden] = useState<{ id: string | null | undefined; tabs: Set<PlansTab> }>(() => ({
    id: household.data,
    tabs: readHiddenTabs(household.data),
  }))
  const hiddenTabs = hidden.id === household.data ? hidden.tabs : readHiddenTabs(household.data)
  const [customizing, setCustomizing] = useState(false)

  const toggle = (tab: PlansTab, show: boolean) => {
    const next = new Set(hiddenTabs)
    if (show) next.delete(tab)
    else next.add(tab)
    if (household.data) writeHiddenTabs(household.data, next)
    setHidden({ id: household.data, tabs: next })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{t('planning:title')}</h1>
        <Button
          variant="ghost"
          leadingIcon={<SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
          onClick={() => setCustomizing(true)}
        >
          {t('planning:customizeTabs.open')}
        </Button>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Tabs
          aria-label={t('planning:title')}
          value={active}
          onValueChange={(v) => setParams({ tab: v }, { replace: true })}
          items={visibleTabs(hiddenTabs, active).map((tab) => ({
            value: tab,
            label: t(`planning:tabs.${tab}`),
            content: CONTENT[tab](),
          }))}
        />
      </div>

      <Modal
        open={customizing}
        onClose={() => setCustomizing(false)}
        title={t('planning:customizeTabs.title')}
        closeLabel={t('common:close')}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">{t('planning:customizeTabs.intro')}</p>
          {HIDEABLE_PLANS_TABS.map((tab) => (
            <Checkbox
              key={tab}
              label={t(`planning:tabs.${tab}`)}
              checked={!hiddenTabs.has(tab)}
              onChange={(e) => toggle(tab, e.target.checked)}
            />
          ))}
        </div>
      </Modal>
    </div>
  )
}
