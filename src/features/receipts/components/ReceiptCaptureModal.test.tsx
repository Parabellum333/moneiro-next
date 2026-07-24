import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { ReceiptCaptureModal } from './ReceiptCaptureModal'
import type { ReceiptCaptureState } from '../useReceiptImage'
import type { ProcessedReceiptImage } from '../types'

/**
 * Component behaviour with the hook mocked: file/camera pickers, error display,
 * rotate/crop wiring into the process options, cancel, and the produced result.
 */

const load = vi.fn()
const process = vi.fn()
const cancelProcessing = vi.fn()
const reset = vi.fn()
let mockState: ReceiptCaptureState = { status: 'idle' }

vi.mock('../useReceiptImage', () => ({
  useReceiptImage: () => ({ state: mockState, load, process, cancelProcessing, reset }),
}))

const source = {
  buffer: new ArrayBuffer(24),
  previewUrl: 'blob:preview',
  format: 'png' as const,
  width: 300,
  height: 200,
  fileName: 'receipt.png',
}

const result: ProcessedReceiptImage = {
  processedBlob: { size: 4321 } as unknown as Blob,
  objectUrl: 'blob:result',
  sha256: 'b'.repeat(64),
  mimeType: 'image/webp',
  width: 300,
  height: 200,
  byteSize: 4321,
}

const noop = () => {}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})
beforeEach(() => {
  vi.clearAllMocks()
  mockState = { status: 'idle' }
})

describe('ReceiptCaptureModal', () => {
  it('shows the on-device privacy notice and capture options', () => {
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    expect(screen.getByText('Processed on this device. The photo is not uploaded.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose image' })).toBeInTheDocument()
  })

  it('loads a chosen gallery image through the hook', async () => {
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    const input = screen.getByTestId('receipt-gallery-input')
    const file = new File([new Uint8Array([1, 2, 3])], 'receipt.png', { type: 'image/png' })
    await userEvent.upload(input, file)
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0]![0]).toMatchObject({ fileName: 'receipt.png', source: 'gallery' })
  })

  it('shows a localized error for an unsupported format', () => {
    mockState = { status: 'error', code: 'unsupported_format' }
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    expect(screen.getByText('Only JPEG, PNG or WebP photos are supported.')).toBeInTheDocument()
  })

  it('passes the current rotation into the process options', async () => {
    mockState = { status: 'loaded', source }
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    await userEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    await userEvent.click(screen.getByRole('button', { name: 'Use photo' }))
    expect(process).toHaveBeenCalledTimes(1)
    expect(process.mock.calls[0]![0].transform.rotationQuarterTurns).toBe(1)
  })

  it('passes a crop rectangle once crop mode is applied', async () => {
    mockState = { status: 'loaded', source }
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    await userEvent.click(screen.getByRole('button', { name: 'Crop' }))
    // The crop overlay appears.
    expect(screen.getByRole('group', { name: /Crop region/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apply crop' }))
    await userEvent.click(screen.getByRole('button', { name: 'Use photo' }))
    expect(process.mock.calls[0]![0].transform.crop).toBeDefined()
  })

  it('cancels an in-progress run', async () => {
    mockState = { status: 'processing', source, progress: 0.5 }
    render(<ReceiptCaptureModal open onClose={noop} onUse={noop} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(cancelProcessing).toHaveBeenCalledTimes(1)
  })

  it('hands the typed result to onUse when ready', () => {
    const onUse = vi.fn()
    mockState = { status: 'ready', source, result }
    render(<ReceiptCaptureModal open onClose={noop} onUse={onUse} />)
    expect(onUse).toHaveBeenCalledWith(result)
    expect(screen.getByText('Ready to use')).toBeInTheDocument()
  })
})
