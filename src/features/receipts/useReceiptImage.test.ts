import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useReceiptImage } from './useReceiptImage'
import type { ProcessedReceiptData } from './imageProcessing'
import type { ReceiptImageInput } from './types'

/**
 * The hook must validate on-device, fall back to the main thread when the worker
 * fails (with intact bytes and no double-finalize), and release its object URLs.
 */

// A valid 300×200 PNG header — enough for validation to accept it.
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x01, 0x2c, 0x00, 0x00, 0x00, 0xc8,
])

function imageInput(data: Uint8Array): ReceiptImageInput {
  const buffer = data.buffer.slice(0)
  return {
    blob: {
      size: data.byteLength,
      type: 'image/png',
      arrayBuffer: async () => buffer.slice(0),
    } as unknown as Blob,
    fileName: 'receipt.png',
    source: 'file',
  }
}

let workers: FakeWorker[] = []
function register(w: FakeWorker) {
  workers.push(w)
}

/** Fires onerror after (faithfully) detaching the transferred buffer copy. */
class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  terminated = false
  constructor(_url: unknown, _opts?: unknown) {
    register(this)
  }
  postMessage(msg: unknown, transfer?: Transferable[]) {
    if (transfer && transfer.length > 0) structuredClone(msg, { transfer })
    queueMicrotask(() => this.onerror?.(new Event('error')))
  }
  terminate() {
    this.terminated = true
  }
}

const okData = (): ProcessedReceiptData => ({
  processedBlob: { size: 4321, type: 'image/webp' } as unknown as Blob,
  sha256: 'a'.repeat(64),
  mimeType: 'image/webp',
  width: 300,
  height: 200,
  byteSize: 4321,
})

beforeEach(() => {
  workers = []
  URL.createObjectURL = vi.fn(() => `blob:mock-${Math.random().toString(36).slice(2)}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useReceiptImage', () => {
  it('rejects an unsupported format on load', async () => {
    const { result } = renderHook(() => useReceiptImage())
    await act(async () => {
      await result.current.load(imageInput(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))) // <svg
    })
    expect(result.current.state.status).toBe('error')
    if (result.current.state.status === 'error') expect(result.current.state.code).toBe('unsupported_format')
  })

  it('loads a valid image and exposes its header dimensions', async () => {
    const { result } = renderHook(() => useReceiptImage())
    await act(async () => {
      await result.current.load(imageInput(PNG))
    })
    expect(result.current.state.status).toBe('loaded')
    if (result.current.state.status === 'loaded') {
      expect(result.current.state.source.width).toBe(300)
      expect(result.current.state.source.height).toBe(200)
    }
  })

  it('falls back to the main thread with intact bytes when the worker fails, exactly once', async () => {
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
    const processBuffer = vi.fn(async (buffer: ArrayBuffer) => {
      // The fallback must receive the intact, non-detached source bytes.
      expect(buffer.byteLength).toBe(PNG.byteLength)
      return okData()
    })

    const { result } = renderHook(() => useReceiptImage({ processBuffer }))
    await act(async () => {
      await result.current.load(imageInput(PNG))
    })
    await act(async () => {
      await result.current.process({
        transform: { rotationQuarterTurns: 0 },
        maxSide: 2400,
        output: 'image/webp',
        quality: 0.8,
      })
    })

    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(processBuffer).toHaveBeenCalledTimes(1) // no double-finalize
    expect(workers[0]?.terminated).toBe(true)
    if (result.current.state.status === 'ready') {
      expect(result.current.state.result.sha256).toBe('a'.repeat(64))
      expect(result.current.state.result.mimeType).toBe('image/webp')
    }
  })

  it('revokes every object URL on reset', async () => {
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
    const processBuffer = vi.fn(async () => okData())
    const { result } = renderHook(() => useReceiptImage({ processBuffer }))

    await act(async () => {
      await result.current.load(imageInput(PNG))
    })
    await act(async () => {
      await result.current.process({ transform: { rotationQuarterTurns: 0 }, maxSide: 2400, output: 'image/webp', quality: 0.8 })
    })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))

    const revoked = URL.revokeObjectURL as unknown as ReturnType<typeof vi.fn>
    revoked.mockClear()
    act(() => result.current.reset())
    // Both the preview URL and the processed-result URL are released.
    expect(revoked).toHaveBeenCalledTimes(2)
    expect(result.current.state.status).toBe('idle')
  })
})
