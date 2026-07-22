import { useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Wallet, ScanLine } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { MobileNavigation } from './MobileNavigation'
import { BottomSheet, Button, Logo } from '@/components/ui'

/**
 * Application frame: persistent sidebar on desktop/tablet, bottom navigation on
 * phones, with a shared scrollable content region rendering the active route.
 */
export function AppShell() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [addOpen, setAddOpen] = useState(false)

  const go = (path: string) => {
    setAddOpen(false)
    navigate(path)
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:text-ink focus:shadow-pop"
      >
        {t('a11y.skipToContent')}
      </a>

      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center border-b border-border bg-surface px-4 md:hidden">
          <Logo variant="full" className="h-6" />
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:pb-10"
        >
          <Outlet />
        </main>
      </div>

      <MobileNavigation onAdd={() => setAddOpen(true)} />

      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('nav.add')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-3">
          <Button
            size="lg"
            fullWidth
            leadingIcon={<Wallet className="h-5 w-5" aria-hidden="true" />}
            onClick={() => go('/app/money')}
          >
            {t('today.addAccount')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            fullWidth
            leadingIcon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
            onClick={() => go('/app/documents')}
          >
            {t('today.scanReceipt')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
