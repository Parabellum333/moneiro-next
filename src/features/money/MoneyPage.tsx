import { useTranslation } from 'react-i18next'
import { Wallet } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'

export function MoneyPage() {
  const { t } = useTranslation()
  return <PagePlaceholder title={t('placeholders.money')} icon={Wallet} />
}
