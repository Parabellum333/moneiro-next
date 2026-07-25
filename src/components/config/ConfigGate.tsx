import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { isProduction, isSupabaseConfigured } from '@/lib/env'
import { Logo } from '@/components/ui'

/**
 * Blocks the app when Supabase configuration is missing. In production this is
 * a controlled failure (a calm message, never a crash or a broken app); in
 * development it also names the variables to set.
 */
export function ConfigGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()

  if (isSupabaseConfigured) return children

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-xl border border-border bg-surface p-8 text-center shadow-card">
        <Logo variant="full" className="h-7" />
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-warning-soft text-warning">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-2">
          <h1 className="text-lg font-semibold text-ink">
            {t('common:config.title')}
          </h1>
          <p className="text-sm text-ink-muted">{t('common:config.body')}</p>
        </div>
        {!isProduction && (
          <pre className="w-full overflow-x-auto rounded-lg bg-surface-muted p-3 text-start text-sm text-ink">
            VITE_SUPABASE_URL{'\n'}VITE_SUPABASE_PUBLISHABLE_KEY
          </pre>
        )}
      </div>
    </div>
  )
}
