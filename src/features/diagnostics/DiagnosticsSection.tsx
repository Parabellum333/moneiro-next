import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Card, CardHeader, Switch } from '@/components/ui'
import {
  DIAGNOSTIC_SURFACES,
  defaultBackend,
  getVisits,
  isEnabled,
  resetAll,
  setEnabled,
  type DiagnosticsBackend,
} from './diagnosticsStore'

/**
 * AN-1 — the user-visible face of local diagnostics: opt-in switch, live
 * counts, and full deletion. Rendered in Settings → Privacy & security.
 * Resetting deletes everything INCLUDING the opt-in itself (factory state).
 */
export function DiagnosticsSection({ backend }: { backend?: DiagnosticsBackend | null }) {
  const { t } = useTranslation(['settings', 'navigation'])
  const store = backend === undefined ? defaultBackend() : backend
  const [enabled, setEnabledState] = useState(() => isEnabled(store))
  const [visits, setVisits] = useState(() => getVisits(store))

  const refresh = () => {
    setEnabledState(isEnabled(store))
    setVisits(getVisits(store))
  }

  return (
    <Card className="flex flex-col gap-4" elevation="plain">
      <CardHeader title={t('settings:diagnostics.title')} />
      <p className="text-sm text-ink-muted">{t('settings:diagnostics.description')}</p>
      <div>
        <Switch
          label={t('settings:diagnostics.enable')}
          checked={enabled}
          onChange={(event) => {
            setEnabled(store, event.currentTarget.checked)
            refresh()
          }}
        />
      </div>
      {enabled && (
        <>
          <p className="text-sm text-ink-muted">{t('settings:diagnostics.onNote')}</p>
          <div>
            <h3 className="text-sm font-semibold text-ink">{t('settings:diagnostics.visitsTitle')}</h3>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {DIAGNOSTIC_SURFACES.map((surface) => (
                <li key={surface} className="flex items-center justify-between gap-3">
                  <span className="text-ink-muted">{t(`navigation:${surface}`)}</span>
                  <span className="font-medium tabular-nums text-ink">{visits[surface]}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                resetAll(store)
                refresh()
              }}
            >
              {t('settings:diagnostics.reset')}
            </Button>
          </div>
        </>
      )}
    </Card>
  )
}
