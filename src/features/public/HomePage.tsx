import { useTranslation } from 'react-i18next'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { FullScreenLoader } from '@/components/routing/FullScreenLoader'
import { LinkButton } from '@/components/ui'
import { PublicLayout } from './PublicLayout'
import { usePageMeta } from './usePageMeta'

/**
 * Etapa 8B — `/`'s own route element. Mirrors `PublicOnlyRoute`'s exact
 * pattern (same `status` branches, same `FullScreenLoader` while resolving,
 * same `replace` redirect) so an authenticated visitor is sent straight
 * into `/app/today` with no flash of the landing page and no redirect
 * loop — `/app/today` never routes back here. An unauthenticated (or still
 * `loading`, briefly) visitor sees the real landing page underneath,
 * public and reachable with zero auth requirement.
 */
export function HomeRoute() {
  const { status } = useAuth()

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated') return <Navigate to="/app/today" replace />

  return <HomePage />
}

const FEATURES = [
  { key: 'feature1', titleKey: 'home.feature1Title', bodyKey: 'home.feature1Body' },
  { key: 'feature2', titleKey: 'home.feature2Title', bodyKey: 'home.feature2Body' },
  { key: 'feature3', titleKey: 'home.feature3Title', bodyKey: 'home.feature3Body' },
  { key: 'feature4', titleKey: 'home.feature4Title', bodyKey: 'home.feature4Body' },
  { key: 'feature5', titleKey: 'home.feature5Title', bodyKey: 'home.feature5Body' },
  { key: 'feature6', titleKey: 'home.feature6Title', bodyKey: 'home.feature6Body' },
] as const

export function HomePage() {
  const { t } = useTranslation('public')
  usePageMeta(t('home.meta.title'), t('home.meta.description'))

  return (
    <PublicLayout>
      <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6 px-4 py-16 text-center sm:px-6 sm:py-24">
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-5xl">
          {t('home.hero.title')}
        </h1>
        <p className="max-w-2xl text-lg text-ink-muted">{t('home.hero.subtitle')}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <LinkButton to="/auth/sign-up" variant="primary">
            {t('home.hero.ctaPrimary')}
          </LinkButton>
          <LinkButton to="/pricing" variant="secondary">
            {t('home.hero.ctaSecondary')}
          </LinkButton>
        </div>
      </section>

      <section className="border-t border-border bg-surface">
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="mb-8 text-center text-2xl font-semibold text-ink">
            {t('home.featuresTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div key={feature.key} className="flex flex-col gap-2 rounded-xl border border-border bg-canvas p-6">
                <h3 className="text-base font-semibold text-ink">{t(feature.titleKey)}</h3>
                <p className="text-sm text-ink-muted">{t(feature.bodyKey)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-4xl px-4 py-16 text-center sm:px-6">
        <h2 className="mb-3 text-2xl font-semibold text-ink">{t('home.plansTitle')}</h2>
        <p className="mb-6 text-ink-muted">{t('home.plansBody')}</p>
        <LinkButton to="/pricing" variant="secondary">
          {t('home.plansCta')}
        </LinkButton>
      </section>

      <section className="border-t border-border bg-surface">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-4 px-4 py-16 text-center sm:px-6">
          <h2 className="text-2xl font-semibold text-ink">{t('home.finalCtaTitle')}</h2>
          <LinkButton to="/auth/sign-up" variant="primary">
            {t('home.finalCta')}
          </LinkButton>
        </div>
      </section>
    </PublicLayout>
  )
}
