import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { queryClient } from './queryClient'
import { LocaleProvider } from '@/i18n/LocaleProvider'
import { ToastProvider } from '@/components/ui'

/** Composes global providers: data layer, locale/direction, and toasts. */
export function AppProviders({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <ToastProvider dismissLabel={t('common:dismiss')}>
          {children}
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  )
}
