import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CheckCircle2, FileText, ScanLine, ShieldCheck } from 'lucide-react'
import { Alert, Button } from '@/components/ui'
import { useProfile } from '@/features/profile/useProfile'
import {
  useAccounts,
  useCategories,
  useHousehold,
  useHouseholdRole,
} from '@/features/finance/useFinance'
import { suggestOcrLanguage } from '@/features/receipts/ocr/languages'
import { ReceiptsListPage } from '@/features/receipts/txn/ReceiptsListPage'

const ReceiptFlow = lazy(() =>
  import('@/features/receipts/txn/ReceiptFlow').then((module) => ({
    default: module.ReceiptFlow,
  })),
)

/**
 * Gate 26 Documents IA: the route is always a real destination. Receipt
 * capture is discoverable here and still available from global Add, while the
 * photo/raw OCR text stays local and only reviewed structured fields are saved.
 */
export function DocumentsPage() {
  const { t, i18n } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'documents',
  ])
  const [scanOpen, setScanOpen] = useState(false)
  const profile = useProfile()
  const household = useHousehold()
  const accountsQuery = useAccounts()
  const categoriesQuery = useCategories()
  const role = useHouseholdRole()

  const accounts = (accountsQuery.data ?? []).filter((account) => !account.is_archived)
  const canScan = role.data != null && role.data !== 'viewer'
  const contextLoading =
    profile.isLoading ||
    household.isLoading ||
    accountsQuery.isLoading ||
    categoriesQuery.isLoading ||
    role.isLoading
  const contextError =
    profile.isError ||
    household.isError ||
    accountsQuery.isError ||
    categoriesQuery.isError ||
    role.isError
  const hasAccount = accounts.length > 0
  const scanReady =
    canScan &&
    !contextLoading &&
    !contextError &&
    hasAccount &&
    Boolean(household.data)

  const retryContext = () => {
    void Promise.all([
      profile.refetch(),
      household.refetch(),
      accountsQuery.refetch(),
      categoriesQuery.refetch(),
      role.refetch(),
    ])
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex max-w-2xl flex-col gap-2">
          <div className="flex items-center gap-2 text-primary">
            <FileText className="h-5 w-5" aria-hidden="true" />
            <span className="text-sm font-semibold">{t('documents:eyebrow')}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {t('documents:title')}
          </h1>
          <p className="text-sm text-ink-muted sm:text-base">
            {t('documents:description')}
          </p>
        </div>

        {(canScan || role.isLoading) && (
          <Button
            size="lg"
            className="shrink-0"
            leadingIcon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
            loading={contextLoading}
            disabled={!scanReady}
            onClick={() => setScanOpen(true)}
          >
            {t('documents:scanAction')}
          </Button>
        )}
      </header>

      <Alert tone="info" title={t('documents:privacyTitle')}>
        {t('documents:privacyBody')}
      </Alert>

      <ol
        className="grid gap-3 sm:grid-cols-3"
        aria-label={t('documents:flowLabel')}
      >
        <FlowStep
          icon={ScanLine}
          title={t('documents:steps.captureTitle')}
          body={t('documents:steps.captureBody')}
        />
        <FlowStep
          icon={ShieldCheck}
          title={t('documents:steps.reviewTitle')}
          body={t('documents:steps.reviewBody')}
        />
        <FlowStep
          icon={CheckCircle2}
          title={t('documents:steps.saveTitle')}
          body={t('documents:steps.saveBody')}
        />
      </ol>

      {contextError && role.data !== 'viewer' && (
        <Alert tone="danger" title={t('documents:contextErrorTitle')}>
          <div className="flex flex-col items-start gap-2">
            <span>{t('documents:contextErrorBody')}</span>
            <Button variant="ghost" onClick={retryContext}>
              {t('common:retry')}
            </Button>
          </div>
        </Alert>
      )}

      {!contextLoading && role.data === 'viewer' && (
        <Alert tone="info">{t('documents:readOnly')}</Alert>
      )}

      {!contextLoading && !contextError && canScan && !hasAccount && (
        <Alert tone="warning" title={t('documents:needAccountTitle')}>
          <span>
            {t('documents:needAccountBody')}{' '}
            <Link className="font-medium text-primary hover:underline" to="/app/money">
              {t('documents:openMoney')}
            </Link>
          </span>
        </Alert>
      )}

      <section aria-label={t('documents:receiptsSection')}>
        <ReceiptsListPage headingLevel={2} embedded />
      </section>

      {scanOpen && scanReady && household.data && (
        <Suspense fallback={<span className="sr-only">{t('common:loading')}</span>}>
          <ReceiptFlow
            open
            onClose={() => setScanOpen(false)}
            householdId={household.data}
            accounts={accounts}
            categories={categoriesQuery.data ?? []}
            profileCurrency={profile.data?.base_currency ?? 'RON'}
            defaultLanguage={suggestOcrLanguage(profile.data?.locale, i18n.language)}
          />
        </Suspense>
      )}
    </div>
  )
}

function FlowStep({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof ScanLine
  title: string
  body: string
}) {
  return (
    <li className="flex gap-3 rounded-xl border border-border bg-surface p-4">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-ink">{title}</span>
        <span className="text-sm text-ink-muted">{body}</span>
      </div>
    </li>
  )
}
