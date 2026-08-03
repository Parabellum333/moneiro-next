import { useTranslation } from 'react-i18next'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

const SECTIONS = [
  { key: 'isolation', titleKey: 'security.isolationTitle', bodyKey: 'security.isolationBody' },
  { key: 'captcha', titleKey: 'security.captchaTitle', bodyKey: 'security.captchaBody' },
  { key: 'headers', titleKey: 'security.headersTitle', bodyKey: 'security.headersBody' },
  { key: 'password', titleKey: 'security.passwordTitle', bodyKey: 'security.passwordBody' },
  { key: 'export', titleKey: 'security.exportTitle', bodyKey: 'security.exportBody' },
  { key: 'deletion', titleKey: 'security.deletionTitle', bodyKey: 'security.deletionBody' },
  { key: 'receipts', titleKey: 'security.receiptsTitle', bodyKey: 'security.receiptsBody' },
] as const

/**
 * Etapa 8B — every claim here is a real, already-shipped/verified practice
 * (docs/public-site-and-legal.md § 4.7 / § 1.3–1.4) — never a certification
 * or compliance claim. No detail here goes beyond what a public CSP/network
 * inspection would already reveal (no internal architecture, no secret
 * names, no attack-surface-widening specifics).
 */
export function SecurityPage() {
  const { t } = useTranslation('public')
  usePageMeta(t('security.meta.title'), t('security.meta.description'))

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t('security.title')}</h1>
        <p className="mt-3 text-ink-muted">{t('security.intro')}</p>

        <div className="mt-10 flex flex-col gap-8">
          {SECTIONS.map((section) => (
            <div key={section.key}>
              <h2 className="text-lg font-semibold text-ink">{t(section.titleKey)}</h2>
              <p className="mt-1 text-sm text-ink-muted">{t(section.bodyKey)}</p>
            </div>
          ))}
        </div>

        <div className="mt-12 rounded-xl border border-border bg-surface p-6">
          <h2 className="text-base font-semibold text-ink">{t('security.disclaimerTitle')}</h2>
          <p className="mt-1 text-sm text-ink-muted">{t('security.disclaimerBody')}</p>
        </div>
      </div>
    </PublicLayout>
  )
}
