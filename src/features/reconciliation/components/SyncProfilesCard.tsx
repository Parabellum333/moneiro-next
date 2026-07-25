import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CloudUpload } from 'lucide-react'
import { Alert, Badge, Button, Card } from '@/components/ui'
import { useHousehold } from '@/features/finance/useFinance'
import { deleteProfile, loadProfiles } from '../mappingProfiles'
import { mappingToProfileConfig } from '../profileMapping'
import { planProfileSync } from '../profileSync'
import type { LocalProfileView } from '../profileSync'
import { useCreateProfile, useImportProfiles } from '../useProfiles'

const DISMISS_KEY = 'moneiro:csv-sync-dismissed:v1'

/**
 * One-time offer to migrate device-local CSV mapping profiles into the account
 * (server = source of truth). A local profile is removed only after its server
 * copy is created; a failed request never loses the local profile.
 */
export function SyncProfilesCard() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const household = useHousehold()
  const serverProfiles = useImportProfiles()
  const createProfile = useCreateProfile()
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const local: LocalProfileView[] = useMemo(() => {
    void tick // re-read after each successful create
    return loadProfiles().map((p) => ({ id: p.id, name: p.name, config: mappingToProfileConfig(p.mapping, []) }))
  }, [tick])

  const plan = useMemo(() => {
    const server = (serverProfiles.data ?? []).map((s) => ({ name: s.name, config: s.config }))
    return planProfileSync(local, server)
  }, [local, serverProfiles.data])

  if (dismissed || local.length === 0 || !household.data) return null

  const sync = async () => {
    setBusy(true)
    setError(null)
    try {
      for (const p of plan.toCreate) {
        await createProfile.mutateAsync({ householdId: household.data!, name: p.name, config: p.config })
        deleteProfile(p.id) // remove local ONLY after the server copy exists
        setTick((n) => n + 1)
      }
      // Duplicates are already on the server — drop the local copies too.
      for (const d of plan.duplicates) deleteProfile(d.id)
      setTick((n) => n + 1)
    } catch {
      setError(t('reconciliation:errors.generic'))
    } finally {
      setBusy(false)
    }
  }

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, 'true')
    } catch {
      /* ignore */
    }
    setDismissed(true)
  }

  return (
    <Card elevation="plain" className="flex flex-col gap-3 border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-center gap-2">
        <CloudUpload className="h-5 w-5 text-primary" aria-hidden="true" />
        <span className="text-sm font-medium text-ink">{t('reconciliation:sync.title')}</span>
      </div>
      <p className="text-sm text-ink-muted">{t('reconciliation:sync.found', { count: local.length })}</p>
      <div className="flex flex-wrap gap-2">
        <Badge tone="positive">{t('reconciliation:sync.willCreate')}: {plan.toCreate.length}</Badge>
        {plan.duplicates.length > 0 && <Badge tone="neutral">{t('reconciliation:sync.duplicates')}: {plan.duplicates.length}</Badge>}
      </div>
      <ul className="flex flex-wrap gap-1">
        {plan.toCreate.map((p) => (
          <li key={p.id} className="rounded-full bg-surface px-2 py-1 text-xs text-ink">{p.name}</li>
        ))}
      </ul>
      {error && <Alert tone="danger">{error}</Alert>}
      <p className="text-xs text-ink-subtle">{t('reconciliation:sync.note')}</p>
      <div className="flex items-center gap-2">
        <Button leadingIcon={<CloudUpload className="h-4 w-4" aria-hidden="true" />} onClick={sync} loading={busy}>
          {t('reconciliation:sync.action')}
        </Button>
        <Button variant="ghost" onClick={dismiss} disabled={busy}>{t('reconciliation:sync.dismiss')}</Button>
      </div>
    </Card>
  )
}
