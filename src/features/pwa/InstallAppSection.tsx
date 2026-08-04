import { useTranslation } from 'react-i18next'
import { Card, CardHeader } from '@/components/ui'
import { InstallAppButton } from './InstallAppButton'
import { useInstallPrompt } from './useInstallPrompt'

/**
 * Etapa 9C — Settings' own discreet install surface, matching every other
 * section's Card/CardHeader shape (ExportSection, PlanSection). Renders
 * nothing at all (not even an empty Card) when installation isn't
 * currently a real option — never an aggressive "please install" nag.
 */
export function InstallAppSection() {
  const { t } = useTranslation('pwa')
  const { canInstall, installed, isIOS } = useInstallPrompt()

  if (installed || (!canInstall && !isIOS)) return null

  return (
    <Card id="install" className="flex flex-col gap-4">
      <CardHeader title={t('install.cta')} description={t('install.body')} />
      <div>
        <InstallAppButton />
      </div>
    </Card>
  )
}
