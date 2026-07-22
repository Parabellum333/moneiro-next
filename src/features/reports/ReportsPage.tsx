import { useTranslation } from 'react-i18next'
import { BarChart3 } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function ReportsPage() {
  const { t } = useTranslation()
  return <PagePlaceholder title={t('placeholders.reports')} icon={BarChart3} />
}
