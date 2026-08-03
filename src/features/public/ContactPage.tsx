import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui'
import { legalConfig } from './legalConfig'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

/**
 * Etapa 8C — the unified contact address, operator identity, and response
 * target are all resolved decisions now (docs/public-site-and-legal.md §
 * 6), sourced from `legalConfig`, never retyped here. Deliberately still
 * absent: any postal address — that decision (§ 6 item 14) stays open, and
 * this page shows no placeholder or invented one.
 */
export function ContactPage() {
  const { t } = useTranslation('public')
  usePageMeta(t('contact.meta.title'), t('contact.meta.description'))

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t('contact.title')}</h1>
        <p className="mt-3 text-ink-muted">
          {t('contact.intro', { operatorName: legalConfig.operatorName, operatorCountry: legalConfig.operatorCountry })}
        </p>

        <div className="mt-10 flex flex-col gap-8">
          <div>
            <h2 className="text-lg font-semibold text-ink">{t('contact.contactTitle')}</h2>
            <p className="mt-1 text-sm text-ink-muted">
              {t('contact.contactBody', {
                email: legalConfig.contactEmail,
                responseDays: legalConfig.supportResponseTarget.businessDays,
              })}
            </p>
            <a
              href={`mailto:${legalConfig.contactEmail}`}
              className="mt-2 inline-block text-primary underline underline-offset-2"
            >
              {legalConfig.contactEmail}
            </a>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-ink">{t('contact.legalLinksTitle')}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t('contact.legalLinksBody')}</p>
            <ul className="mt-2 flex flex-col gap-1">
              <li>
                <Link to="/privacy" className="text-primary underline underline-offset-2">
                  {t('contact.privacyLink')}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="text-primary underline underline-offset-2">
                  {t('contact.termsLink')}
                </Link>
              </li>
              <li>
                <Link to="/refund" className="text-primary underline underline-offset-2">
                  {t('contact.refundLink')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <Alert tone="warning" className="mt-10">
          {t('contact.inAppHint')}
        </Alert>
      </div>
    </PublicLayout>
  )
}
