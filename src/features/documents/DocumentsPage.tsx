import { useTranslation } from 'react-i18next'
import { FileText } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function DocumentsPage() {
  const { t } = useTranslation()
  return <PagePlaceholder title={t('placeholders.documents')} icon={FileText} />
}
