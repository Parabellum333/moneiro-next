import { useTranslation } from 'react-i18next'
import { Alert } from '@/components/ui'
import { publicConfig } from './publicConfig'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

/**
 * Etapa 8B — structure and categories only. `publicConfig.supportEmail`/
 * `privacyEmail` stay `null` (docs/public-site-and-legal.md § 6 items 3–4)
 * until a real address is decided — this page shows an honest "pending"
 * state instead of a fabricated address or an unapproved response-time
 * promise (§ 6 item 9). Once Etapa 8C sets a real value, this page renders
 * it automatically — no page-level change needed.
 */
export function ContactPage() {
  const { t } = useTranslation('public')
  usePageMeta(t('contact.meta.title'), t('contact.meta.description'))

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t('contact.title')}</h1>
        <Alert tone="info" className="mt-4">
          {t('contact.intro')}
        </Alert>

        <div className="mt-10 flex flex-col gap-8">
          <div>
            <h2 className="text-lg font-semibold text-ink">{t('contact.supportTitle')}</h2>
            {publicConfig.supportEmail ? (
              <a href={`mailto:${publicConfig.supportEmail}`} className="mt-1 inline-block text-primary underline underline-offset-2">
                {publicConfig.supportEmail}
              </a>
            ) : (
              <p className="mt-1 text-sm text-ink-muted">{t('contact.supportPending')}</p>
            )}
          </div>

          <div>
            <h2 className="text-lg font-semibold text-ink">{t('contact.privacyTitle')}</h2>
            {publicConfig.privacyEmail ? (
              <a href={`mailto:${publicConfig.privacyEmail}`} className="mt-1 inline-block text-primary underline underline-offset-2">
                {publicConfig.privacyEmail}
              </a>
            ) : (
              <p className="mt-1 text-sm text-ink-muted">{t('contact.privacyPending')}</p>
            )}
          </div>

          {publicConfig.supportResponseTime && (
            <p className="text-sm text-ink-subtle">{publicConfig.supportResponseTime}</p>
          )}
        </div>

        <Alert tone="warning" className="mt-10">
          {t('contact.inAppHint')}
        </Alert>
      </div>
    </PublicLayout>
  )
}
