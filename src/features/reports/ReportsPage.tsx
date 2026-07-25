import { useTranslation } from 'react-i18next'
import { BarChart3 } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function ReportsPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reports'])
  return <PagePlaceholder title={t('reports:title')} icon={BarChart3} />
}
