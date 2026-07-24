import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { ReceiptScanModal } from './ReceiptScanModal'
import type { UseReceiptOcrDeps } from '../useReceiptOcr'
import type { ReceiptOcrResult } from '../ocrTypes'
import { resolveOcrLanguage } from '../languages'
import type { ProcessedReceiptImage } from '../../types'

/**
 * The whole 4B flow with the capture step mocked and a deterministic OCR
 * provider injected: capture → language → OCR → draft → continue.
 */

const fakeImage = { processedBlob: { size: 10 } as Blob } as ProcessedReceiptImage

vi.mock('../../components/ReceiptCaptureModal', () => ({
  ReceiptCaptureModal: ({ open, onUse }: { open: boolean; onUse: (i: ProcessedReceiptImage) => void }) =>
    open ? (
      <button type="button" onClick={() => onUse(fakeImage)}>
        give-photo
      </button>
    ) : null,
}))

function fakeResult(): ReceiptOcrResult {
  const ev = { line: 0, lineText: 'TOTAL 12,50 RON', rule: 'label:total' }
  return {
    engine: 'tesseract-local',
    selectedLanguage: 'ro',
    effectiveLanguages: ['ron'],
    direction: 'ltr',
    merchant: { value: 'MAGAZIN TEST', confidence: 0.6, evidence: [ev], reason: 'top line', source: 'printed' },
    total: { value: { amount: '12.50', rawText: '12,50', confidence: 0.9, evidence: ev }, confidence: 0.9, evidence: [ev], reason: 'last total label', source: 'printed' },
    currency: { value: 'RON', confidence: 0.9, evidence: [ev], reason: 'printed', source: 'printed' },
    taxes: [],
    items: [],
    rawText: 'MAGAZIN TEST\nTOTAL 12,50 RON',
    overallConfidence: 0.82,
    warnings: [],
  }
}

const ro = resolveOcrLanguage('ro')!
const noop = () => {}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock')
  URL.revokeObjectURL = vi.fn()
})

describe('ReceiptScanModal (4B flow)', () => {
  function deterministic(spy?: (opts: unknown) => void): UseReceiptOcrDeps {
    return {
      makeProvider: (opts) => {
        spy?.(opts)
        return {
          extract: async (_img, hooks) => {
            hooks?.onProgress?.(0.5)
            return fakeResult()
          },
          dispose: vi.fn(),
        }
      },
      enhance: async (b) => b,
    }
  }

  it('runs OCR and shows an explainable draft, then hands it to onDraft', async () => {
    const onDraft = vi.fn()
    render(
      <ReceiptScanModal open onClose={noop} onDraft={onDraft} defaultLanguage={ro} ocrDeps={deterministic()} />,
    )

    // Capture → produce a processed photo → scan phase.
    await userEvent.click(screen.getByRole('button', { name: 'give-photo' }))
    expect(screen.getByLabelText('Receipt language')).toBeInTheDocument()

    // Read the receipt.
    await userEvent.click(screen.getByRole('button', { name: 'Read receipt' }))
    await waitFor(() => expect(screen.getByText('MAGAZIN TEST')).toBeInTheDocument())
    // The chosen total (not the largest number) is shown.
    expect(screen.getByText('12.50')).toBeInTheDocument()

    // Continue produces the typed local draft (no save).
    await userEvent.click(screen.getByRole('button', { name: 'Continue to review' }))
    expect(onDraft).toHaveBeenCalledTimes(1)
    expect(onDraft.mock.calls[0]![0].total.value.amount).toBe('12.50')
  })

  it('re-analyzes with a different language', async () => {
    const langSpy = vi.fn()
    render(
      <ReceiptScanModal open onClose={noop} onDraft={noop} defaultLanguage={ro} ocrDeps={deterministic(langSpy)} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'give-photo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Read receipt' }))
    await waitFor(() => expect(screen.getByText('MAGAZIN TEST')).toBeInTheDocument())

    await userEvent.selectOptions(screen.getByLabelText('Receipt language'), 'en')
    await userEvent.click(screen.getByRole('button', { name: 'Read again' }))
    await waitFor(() =>
      expect(langSpy.mock.calls.some((c) => (c[0] as { language: { code: string } }).language.code === 'en')).toBe(true),
    )
  })

  it('goes back to the photo step', async () => {
    render(<ReceiptScanModal open onClose={noop} onDraft={noop} defaultLanguage={ro} ocrDeps={deterministic()} />)
    await userEvent.click(screen.getByRole('button', { name: 'give-photo' }))
    expect(screen.getByRole('button', { name: 'Read receipt' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Back to photo' }))
    expect(screen.getByRole('button', { name: 'give-photo' })).toBeInTheDocument()
  })
})
