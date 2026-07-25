import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Compass } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui'

export function NotFoundPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <div className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <EmptyState
        icon={Compass}
        title={t('errors:notFoundTitle')}
        description={t('errors:notFoundBody')}
        actions={
          <Button onClick={() => navigate('/app/today')}>
            {t('errors:goHome')}
          </Button>
        }
      />
    </div>
  )
}
