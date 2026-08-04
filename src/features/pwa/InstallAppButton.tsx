import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import type { ButtonVariant } from '@/components/ui'
import { promptInstall } from './installController'
import { useInstallPrompt } from './useInstallPrompt'

/**
 * Etapa 9C — the app's own discreet install affordance
 * (docs/pwa-architecture.md § 5.7). Renders nothing when installation
 * isn't a real option right now: already installed, or neither a captured
 * `beforeinstallprompt` (Android/Chromium/desktop) nor iOS is available.
 * Never shown on first load — only wherever a caller chooses to place it
 * (Settings, the public site footer), and never more aggressively than a
 * single inline button.
 */
export function InstallAppButton({ variant = 'secondary' }: { variant?: ButtonVariant }) {
  const { t } = useTranslation('pwa')
  const { canInstall, installed, isIOS, promptPending } = useInstallPrompt()
  const [iosOpen, setIosOpen] = useState(false)

  if (installed || (!canInstall && !isIOS)) return null

  const onClick = () => {
    if (isIOS) {
      setIosOpen(true)
      return
    }
    void promptInstall()
  }

  return (
    <>
      <Button
        variant={variant}
        onClick={onClick}
        disabled={promptPending}
        loading={promptPending}
        leadingIcon={<Download className="h-5 w-5" aria-hidden="true" />}
      >
        {t('install.cta')}
      </Button>

      {isIOS && (
        <Modal
          open={iosOpen}
          onClose={() => setIosOpen(false)}
          title={t('install.iosTitle')}
          closeLabel={t('install.close')}
        >
          <ol className="flex list-decimal flex-col gap-3 ps-5 text-sm text-ink-muted">
            <li>{t('install.iosStep1')}</li>
            <li>{t('install.iosStep2')}</li>
            <li>{t('install.iosStep3')}</li>
          </ol>
        </Modal>
      )}
    </>
  )
}
