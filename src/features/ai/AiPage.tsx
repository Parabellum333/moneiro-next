import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function AiPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'ai'])
  return <PagePlaceholder title={t('ai:title')} icon={Sparkles} />
}
