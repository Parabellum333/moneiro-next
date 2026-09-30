import { useState } from 'react'
import type { AccountView, CategoryView } from '@/features/finance/model'
import type { ReceiptOcrResult } from '@/features/receipts/types'
import type { OcrLanguage } from '@/features/receipts/ocr/languages'
import { ReceiptScanModal } from '@/features/receipts/ocr/components/ReceiptScanModal'
import { ReceiptReviewModal } from './ReceiptReviewModal'

interface ReceiptFlowProps {
  open: boolean
  onClose: () => void
  householdId: string
  accounts: AccountView[]
  categories: CategoryView[]
  profileCurrency: string
  defaultLanguage: OcrLanguage
  onSaved?: (receiptId: string) => void
}

/**
 * One reusable Capture → local OCR → review → save flow.
 *
 * Both Documents and the global Add menu mount this component lazily. The
 * processed photo and OCR result live only in this component's memory and are
 * discarded on close/unmount; ReceiptReviewModal persists confirmed structured
 * fields only.
 */
export function ReceiptFlow({
  open,
  onClose,
  householdId,
  accounts,
  categories,
  profileCurrency,
  defaultLanguage,
  onSaved,
}: ReceiptFlowProps) {
  const [draft, setDraft] = useState<{
    result: ReceiptOcrResult
    sha256: string
  } | null>(null)

  const close = () => {
    setDraft(null)
    onClose()
  }

  if (!draft) {
    return (
      <ReceiptScanModal
        open={open}
        onClose={close}
        onDraft={(result, sha256) => setDraft({ result, sha256 })}
        defaultLanguage={defaultLanguage}
        profileCurrency={profileCurrency}
      />
    )
  }

  return (
    <ReceiptReviewModal
      open={open}
      onClose={close}
      draft={draft.result}
      imageSha256={draft.sha256}
      householdId={householdId}
      accounts={accounts}
      categories={categories}
      baseCurrency={profileCurrency}
      profileCurrency={profileCurrency}
      onSaved={(receiptId) => {
        setDraft(null)
        onSaved?.(receiptId)
        onClose()
      }}
    />
  )
}
