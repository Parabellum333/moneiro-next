import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { tk } from '@/i18n/tk'
import type { HouseholdRole } from '@/features/finance/householdService'
import type { EntitlementFeature, EntitlementLimitType } from '../entitlementError'

export interface PlanLimitDialogProps {
  open: boolean
  onClose: () => void
  feature: EntitlementFeature
  limitType: EntitlementLimitType
  /** The Free plan's limit for this feature. Never null when the dialog is
   *  shown at all (Pro never triggers it — see usePlanLimitGate). */
  limit: number
  /** Authoritative current usage, when known (a server rejection always
   *  provides it; a client-side pre-check passes the live list count). Omit
   *  rather than guess — never invent a number. */
  current: number | null
  role: HouseholdRole | null | undefined
  /** A real "see your existing X" destination, or null if none exists for
   *  this feature — never rendered as a dead/disabled action either way. */
  manageHref: string | null
}

const UNIT_KEY: Record<EntitlementFeature, string> = {
  accounts: 'common:planLimit.unitAccounts',
  budgets: 'common:planLimit.unitBudgets',
  recurring_rules: 'common:planLimit.unitRecurringRules',
  goals: 'common:planLimit.unitGoals',
  statement_imports: 'common:planLimit.unitStatementImports',
  receipt_ocr: 'common:planLimit.unitReceiptOcr',
}

const FEATURE_NAME_KEY: Record<EntitlementFeature, string> = {
  accounts: 'settings:plan.accounts',
  budgets: 'settings:plan.budgets',
  recurring_rules: 'settings:plan.recurringRules',
  goals: 'settings:plan.goals',
  statement_imports: 'settings:plan.statementImports',
  receipt_ocr: 'settings:plan.receiptOcr',
}

/**
 * Etapa 6A.3b — a single, parametrized dialog reused by all six entitlement-
 * gated flows (accounts, budgets, recurring rules, goals, statement imports,
 * receipt OCR). Explains the Free plan limit, states plainly that existing
 * data is never touched, and offers only real destinations — a link to
 * existing data when one exists, and a link to the Settings Plan section
 * for the household owner only (never a fake checkout/upgrade action).
 */
export function PlanLimitDialog({
  open,
  onClose,
  feature,
  limitType,
  limit,
  current,
  role,
  manageHref,
}: PlanLimitDialogProps) {
  const { t } = useTranslation(['common', 'settings'])
  const navigate = useNavigate()

  const unit = tk(t, UNIT_KEY[feature], { count: limit })
  const capLine =
    limitType === 'monthly_quota'
      ? t('common:planLimit.monthlyLine', { unit })
      : t('common:planLimit.capLine', { unit })
  const currentLine =
    current != null ? t('common:planLimit.currentLine', { unit: tk(t, UNIT_KEY[feature], { count: current }) }) : null

  const goTo = (href: string) => {
    onClose()
    navigate(href)
  }

  return (
    <Modal open={open} onClose={onClose} title={t('common:planLimit.title')} closeLabel={t('common:close')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:close')}
          </Button>
          {manageHref && (
            <Button variant="secondary" onClick={() => goTo(manageHref)}>
              {t('common:planLimit.manageExisting')}
            </Button>
          )}
          {role === 'owner' && (
            <Button variant="primary" onClick={() => goTo('/app/settings#plan')}>
              {t('common:planLimit.goToPlan')}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Alert tone="info" title={tk(t, FEATURE_NAME_KEY[feature])}>
          <div className="flex flex-col gap-1">
            <p>{capLine}</p>
            {currentLine && <p>{currentLine}</p>}
          </div>
        </Alert>
        <p className="text-sm text-ink-muted">{t('common:planLimit.existingDataPreserved')}</p>
        {role && role !== 'owner' && (
          <p className="text-sm text-ink-muted">{t('common:planLimit.ownerOnly')}</p>
        )}
      </div>
    </Modal>
  )
}
