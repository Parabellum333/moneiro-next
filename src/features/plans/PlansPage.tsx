import { useTranslation } from 'react-i18next'
import { Target } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function PlansPage() {
  const { t } = useTranslation()
  return <PagePlaceholder title={t('placeholders.plans')} icon={Target} />
}
