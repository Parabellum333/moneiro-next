import { useTranslation } from 'react-i18next'
import { Sparkles } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function AiPage() {
  const { t } = useTranslation()
  return <PagePlaceholder title={t('placeholders.ai')} icon={Sparkles} />
}
