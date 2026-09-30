import { useTranslation } from 'react-i18next'
import { Compass } from 'lucide-react'
import { EmptyState, LinkButton } from '@/components/ui'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <EmptyState
        icon={Compass}
        title={t('errors:notFoundTitle')}
        description={t('errors:notFoundBody')}
        actions={
          <LinkButton to="/">
            {t('errors:goHome')}
          </LinkButton>
        }
      />
    </div>
  )
}
