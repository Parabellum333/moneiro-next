import { useTranslation } from 'react-i18next'
import { FileText } from 'lucide-react'
import { PagePlaceholder } from '@/features/common/PagePlaceholder'
import { receiptScanEnabled } from '@/lib/env'
import { ReceiptsListPage } from '@/features/receipts/txn/ReceiptsListPage'

export function DocumentsPage() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'documents'])
  // Etapa 4C — when receipt scanning is enabled, Documents shows the saved
  // receipts; otherwise it stays a placeholder (no false "coming soon" controls).
  if (receiptScanEnabled) return <ReceiptsListPage />
  return <PagePlaceholder title={t('documents:title')} icon={FileText} />
}
