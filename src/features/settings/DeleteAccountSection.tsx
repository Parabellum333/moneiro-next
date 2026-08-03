import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Card, CardHeader } from '@/components/ui'
import { useDeletionEligibility } from '@/features/accountDeletion/useDeletionEligibility'
import { useHousehold } from '@/features/finance/useFinance'
import { getPortalLink } from '@/features/billing/checkoutService'
import type { DeletionEligibility } from '@/features/accountDeletion/deletionEligibilityService'
import { formatDate } from '@/i18n/format'
import { DeleteAccountDialog } from './DeleteAccountDialog'

/**
 * Etapa 7C.2a/7C.2c — Settings "Delete account" section
 * (docs/data-lifecycle.md § 7). Unlike ExportSection/PlanSection's
 * owner-only-hide pattern, this section renders for EVERY authenticated
 * user — a non-owner needs to be told why they can't delete the household,
 * not have the section vanish.
 *
 * The "eligible" state's own button opens `DeleteAccountDialog` — the real,
 * destructive confirmation flow (7C.2c). Every other state still renders no
 * delete affordance at all, exactly as 7C.2a originally established.
 */
export function DeleteAccountSection() {
  const { t, i18n } = useTranslation(['common', 'settings'])
  const eligibility = useDeletionEligibility()
  const household = useHousehold()
  const householdId = household.data
  const [openingPortal, setOpeningPortal] = useState(false)
  const [portalError, setPortalError] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  const openPortal = async () => {
    if (openingPortal || !householdId) return
    setOpeningPortal(true)
    setPortalError(false)
    try {
      // Reuses the exact same portal-link service call PlanSection's own
      // "Manage subscription" button already uses — no second
      // implementation of "open the portal".
      const outcome = await getPortalLink(householdId)
      if (outcome.status === 'ok') {
        window.open(outcome.url, '_blank', 'noopener,noreferrer')
      } else {
        setPortalError(true)
      }
    } catch {
      setPortalError(true)
    } finally {
      setOpeningPortal(false)
    }
  }

  return (
    <Card id="delete-account" className="flex flex-col gap-4">
      <CardHeader title={t('settings:deleteAccount.title')} />
      <p className="text-sm text-ink-subtle">{t('settings:deleteAccount.description')}</p>
      <p className="text-sm text-ink-subtle">
        {t('settings:deleteAccount.exportFirst')}{' '}
        <a href="#export" className="font-medium text-primary underline underline-offset-2">
          {t('settings:deleteAccount.exportLink')}
        </a>
      </p>

      {(eligibility.isLoading || eligibility.isPending) && (
        <p className="text-sm text-ink-muted">{t('common:loading')}</p>
      )}

      {!eligibility.isLoading &&
        !eligibility.isPending &&
        (eligibility.isError || !eligibility.data || eligibility.data.status !== 'ok') && (
          <Alert tone="danger">{t('settings:deleteAccount.loadError')}</Alert>
        )}

      {eligibility.data?.status === 'ok' && (
        <DeletionEligibilityContent
          result={eligibility.data.result}
          locale={i18n.language}
          onManageSubscription={() => void openPortal()}
          portalPending={openingPortal}
          portalError={portalError}
          onOpenDeleteDialog={() => setDeleteDialogOpen(true)}
        />
      )}

      <DeleteAccountDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onBlocked={() => void eligibility.refetch()}
      />
    </Card>
  )
}

function DeletionEligibilityContent({
  result,
  locale,
  onManageSubscription,
  portalPending,
  portalError,
  onOpenDeleteDialog,
}: {
  result: DeletionEligibility
  locale: string
  onManageSubscription: () => void
  portalPending: boolean
  portalError: boolean
  onOpenDeleteDialog: () => void
}) {
  const { t } = useTranslation(['common', 'settings'])

  switch (result.reason) {
    case 'eligible':
      return (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <p className="text-sm text-ink">{t('settings:deleteAccount.eligibleMessage')}</p>
          <div>
            <Button variant="danger" onClick={onOpenDeleteDialog}>
              {t('settings:deleteAccount.eligibleAction')}
            </Button>
          </div>
        </div>
      )
    case 'active_subscription':
      return (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Alert tone="warning">{t('settings:deleteAccount.activeSubscriptionMessage')}</Alert>
          <div className="flex flex-col gap-2">
            <div>
              <Button variant="secondary" loading={portalPending} onClick={onManageSubscription}>
                {t('settings:deleteAccount.manageSubscription')}
              </Button>
            </div>
            {portalError && <p className="text-sm text-ink-subtle">{t('settings:deleteAccount.supportFallback')}</p>}
          </div>
        </div>
      )
    case 'grace_period':
      return (
        <div className="border-t border-border pt-4">
          <Alert tone="warning">
            {t('settings:deleteAccount.gracePeriodMessage', {
              date: result.effectiveUntil ? formatDate(new Date(result.effectiveUntil), locale) : '',
            })}
          </Alert>
        </div>
      )
    case 'multiple_members':
      return (
        <div className="border-t border-border pt-4">
          <Alert tone="warning">{t('settings:deleteAccount.multipleMembersMessage')}</Alert>
        </div>
      )
    case 'not_owner':
      return (
        <div className="border-t border-border pt-4">
          <p className="text-sm text-ink-subtle">{t('settings:deleteAccount.notOwnerMessage')}</p>
        </div>
      )
    case 'inconsistent_billing':
      return (
        <div className="border-t border-border pt-4">
          <Alert tone="danger">{t('settings:deleteAccount.inconsistentBillingMessage')}</Alert>
        </div>
      )
    case 'entitlement_unavailable':
      return (
        <div className="border-t border-border pt-4">
          <Alert tone="danger">{t('settings:deleteAccount.entitlementUnavailableMessage')}</Alert>
        </div>
      )
  }
}
