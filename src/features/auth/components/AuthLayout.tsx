import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/components/ui'
import { SUPPORTED_LANGUAGES } from '@/i18n/config'
import { cn } from '@/lib/cn'

interface AuthLayoutProps {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}

/**
 * Shared frame for auth pages — a centered, readable card that looks like the
 * Moneiro product (not a Supabase template). Responsive down to 320px.
 */
export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  const { t, i18n } = useTranslation()

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="flex items-center justify-between px-4 py-4 sm:px-6">
        <Logo variant="full" className="h-7" />
        <div className="flex items-center gap-1" role="group" aria-label={t('common:language.label')}>
          {SUPPORTED_LANGUAGES.map((lng) => (
            <button
              key={lng}
              type="button"
              onClick={() => void i18n.changeLanguage(lng)}
              aria-pressed={i18n.language.startsWith(lng)}
              className={cn(
                'min-h-touch min-w-touch rounded-md px-3 text-sm font-medium transition-colors ' +
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                i18n.language.startsWith(lng)
                  ? 'bg-primary-soft text-primary'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              {lng.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 py-8">
        <main className="w-full max-w-md">
          <div className="flex flex-col gap-6 rounded-xl border border-border bg-surface p-6 shadow-card sm:p-8">
            <header className="flex flex-col gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-ink">
                {title}
              </h1>
              {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
            </header>
            {children}
          </div>
          {footer && (
            <div className="mt-6 text-center text-sm text-ink-muted">{footer}</div>
          )}
        </main>
      </div>
    </div>
  )
}
