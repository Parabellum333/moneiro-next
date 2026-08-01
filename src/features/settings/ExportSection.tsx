import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download } from 'lucide-react'
import { Alert, Button, Card, CardHeader, useToast } from '@/components/ui'
import { useHouseholdRole } from '@/features/finance/useFinance'
import { downloadBlob, exportHousehold } from '@/features/dataExport/exportService'
import type { ExportErrorReason } from '@/features/dataExport/exportService'
import { tk } from '@/i18n/tk'

/**
 * Etapa 7C.1 — Settings "Export your data" section (docs/data-lifecycle.md
 * § 3). Owner-only, exactly like PlanSection's billing actions. The whole
 * request/download is one continuous flow from the user's point of view,
 * modeled as four visible states (idle → generating → downloading →
 * success, or → error) so a slow generation and the local save are never
 * ambiguous to the person waiting.
 */

const ERROR_KEY: Record<ExportErrorReason, string> = {
  not_owner: 'settings:export.errorNotOwner',
  unauthorized: 'settings:export.errorUnauthorized',
  export_too_large: 'settings:export.errorTooLarge',
  generic: 'settings:export.errorGeneric',
}

type ExportStatus = 'idle' | 'generating' | 'downloading' | 'success' | 'error'

export function ExportSection() {
  const { t } = useTranslation(['common', 'settings'])
  const role = useHouseholdRole()
  const { toast } = useToast()
  const [status, setStatus] = useState<ExportStatus>('idle')
  const [errorReason, setErrorReason] = useState<ExportErrorReason | null>(null)

  if (role.data !== 'owner') return null

  const busy = status === 'generating' || status === 'downloading'

  const runExport = async () => {
    if (busy) return // belt-and-suspenders — the button is already disabled while busy
    setStatus('generating')
    setErrorReason(null)
    const outcome = await exportHousehold()
    if (outcome.status === 'error') {
      setStatus('error')
      setErrorReason(outcome.reason)
      return
    }
    setStatus('downloading')
    downloadBlob(outcome.blob, outcome.filename)
    setStatus('success')
    toast({ message: t('settings:export.success'), tone: 'positive' })
  }

  return (
    <Card id="export" className="flex flex-col gap-4">
      <CardHeader title={t('settings:export.title')} />
      <p className="text-sm text-ink-subtle">{t('settings:export.description')}</p>

      {status === 'error' && errorReason && (
        <Alert tone="danger">{tk(t, ERROR_KEY[errorReason])}</Alert>
      )}
      {status === 'success' && (
        <Alert tone="positive">{t('settings:export.success')}</Alert>
      )}

      <div>
        <Button
          variant="secondary"
          loading={busy}
          disabled={busy}
          leadingIcon={<Download className="h-5 w-5" aria-hidden="true" />}
          onClick={() => void runExport()}
        >
          {status === 'generating'
            ? t('settings:export.generating')
            : status === 'downloading'
              ? t('settings:export.downloading')
              : t('settings:export.action')}
        </Button>
      </div>
    </Card>
  )
}
