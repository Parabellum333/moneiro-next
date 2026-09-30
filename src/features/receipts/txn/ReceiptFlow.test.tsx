import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReceiptOcrResult } from '@/features/receipts/types'
import { OCR_LANGUAGES } from '@/features/receipts/ocr/languages'
import { ReceiptFlow } from './ReceiptFlow'

const draft: ReceiptOcrResult = {
  engine: 'tesseract-local',
  selectedLanguage: 'en',
  effectiveLanguages: ['eng'],
  direction: 'ltr',
  rawText: 'not persisted',
  overallConfidence: 0.9,
  taxes: [],
  items: [],
  warnings: [],
}

vi.mock('@/features/receipts/ocr/components/ReceiptScanModal', () => ({
  ReceiptScanModal: ({
    onDraft,
    onClose,
  }: {
    onDraft: (result: ReceiptOcrResult, sha256: string) => void
    onClose: () => void
  }) => (
    <div data-testid="scan-step">
      <button onClick={() => onDraft(draft, 'hash-1')}>draft</button>
      <button onClick={onClose}>close scan</button>
    </div>
  ),
}))

vi.mock('./ReceiptReviewModal', () => ({
  ReceiptReviewModal: ({
    imageSha256,
    onSaved,
    onClose,
  }: {
    imageSha256: string
    onSaved: (receiptId: string) => void
    onClose: () => void
  }) => (
    <div data-testid="review-step">
      <span>{imageSha256}</span>
      <button onClick={() => onSaved('receipt-1')}>save</button>
      <button onClick={onClose}>close review</button>
    </div>
  ),
}))

const props = {
  open: true,
  onClose: vi.fn(),
  householdId: 'hh-1',
  accounts: [],
  categories: [],
  profileCurrency: 'RON',
  defaultLanguage: OCR_LANGUAGES.find((language) => language.code === 'en')!,
}

describe('ReceiptFlow', () => {
  it('hands the in-memory OCR draft to the review step', async () => {
    render(<ReceiptFlow {...props} />)
    expect(screen.getByTestId('scan-step')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'draft' }))
    expect(screen.getByTestId('review-step')).toHaveTextContent('hash-1')
    expect(screen.queryByTestId('scan-step')).not.toBeInTheDocument()
  })

  it('closes the flow and reports the saved receipt id', async () => {
    const onClose = vi.fn()
    const onSaved = vi.fn()
    render(<ReceiptFlow {...props} onClose={onClose} onSaved={onSaved} />)
    await userEvent.click(screen.getByRole('button', { name: 'draft' }))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(onSaved).toHaveBeenCalledWith('receipt-1')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes without producing a draft when capture is cancelled', async () => {
    const onClose = vi.fn()
    render(<ReceiptFlow {...props} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'close scan' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('review-step')).not.toBeInTheDocument()
  })
})
