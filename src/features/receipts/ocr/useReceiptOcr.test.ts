import { describe, expect, it, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useReceiptOcr } from './useReceiptOcr'
import type { OcrProviderLike } from './useReceiptOcr'
import type { ReceiptOcrResult } from './ocrTypes'
import { resolveOcrLanguage } from './languages'
import type { ProcessedReceiptImage } from '../types'

const image = { processedBlob: { size: 10 } as Blob } as ProcessedReceiptImage
const ro = resolveOcrLanguage('ro')!

function fakeResult(total = '10.00'): ReceiptOcrResult {
  return {
    engine: 'tesseract-local',
    selectedLanguage: 'ro',
    effectiveLanguages: ['ron'],
    direction: 'ltr',
    taxes: [],
    items: [],
    rawText: 'TOTAL 10,00',
    overallConfidence: 0.8,
    warnings: [],
    total: { value: { amount: total, rawText: total, confidence: 0.8, evidence: { line: 0, lineText: '', rule: 'x' } }, confidence: 0.8, evidence: [], reason: 'x', source: 'printed' },
  }
}

describe('useReceiptOcr', () => {
  it('reports progress and produces a ready result', async () => {
    const provider: OcrProviderLike = {
      extract: vi.fn(async (_img, hooks) => {
        hooks?.onProgress?.(0.5)
        return fakeResult()
      }),
      dispose: vi.fn(),
    }
    const { result } = renderHook(() => useReceiptOcr({ makeProvider: () => provider }))
    await act(async () => {
      await result.current.run(image, { language: ro })
    })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status === 'ready') expect(result.current.state.result.total?.value.amount).toBe('10.00')
  })

  it('cancels an in-flight run and disposes the worker', async () => {
    const holder: { release: (() => void) | null } = { release: null }
    const provider: OcrProviderLike = {
      extract: vi.fn(
        () =>
          new Promise<ReceiptOcrResult>((resolve) => {
            holder.release = () => resolve(fakeResult())
          }),
      ),
      dispose: vi.fn(),
    }
    const { result } = renderHook(() => useReceiptOcr({ makeProvider: () => provider }))
    act(() => {
      void result.current.run(image, { language: ro })
    })
    await waitFor(() => expect(result.current.state.status).toBe('running'))
    act(() => result.current.cancel())
    expect(result.current.state.status).toBe('idle')
    expect(provider.dispose).toHaveBeenCalled()
    holder.release?.() // late resolution must be ignored
    await Promise.resolve()
    expect(result.current.state.status).toBe('idle')
  })

  it('surfaces a controlled error when the worker fails and no fallback exists', async () => {
    const provider: OcrProviderLike = {
      extract: vi.fn(async () => {
        throw new Error('worker crashed')
      }),
      dispose: vi.fn(),
    }
    const { result } = renderHook(() => useReceiptOcr({ makeProvider: () => provider }))
    await act(async () => {
      await result.current.run(image, { language: ro })
    })
    await waitFor(() => expect(result.current.state.status).toBe('error'))
    expect(provider.dispose).toHaveBeenCalled()
  })

  it('uses a controlled fallback provider when the primary worker fails', async () => {
    const primary: OcrProviderLike = { extract: vi.fn(async () => { throw new Error('boom') }), dispose: vi.fn() }
    const fallback: OcrProviderLike = { extract: vi.fn(async () => fakeResult('99.00')), dispose: vi.fn() }
    const { result } = renderHook(() =>
      useReceiptOcr({ makeProvider: () => primary, makeFallback: () => fallback }),
    )
    await act(async () => {
      await result.current.run(image, { language: ro })
    })
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    if (result.current.state.status === 'ready') expect(result.current.state.result.total?.value.amount).toBe('99.00')
    expect(fallback.extract).toHaveBeenCalledTimes(1)
  })

  it('reuses the provider for the same language and recreates it on change', async () => {
    const providers: OcrProviderLike[] = []
    const make = vi.fn(() => {
      const p: OcrProviderLike = { extract: vi.fn(async () => fakeResult()), dispose: vi.fn() }
      providers.push(p)
      return p
    })
    const { result } = renderHook(() => useReceiptOcr({ makeProvider: make }))
    await act(async () => {
      await result.current.run(image, { language: ro })
    })
    await act(async () => {
      await result.current.run(image, { language: ro }) // same language → reuse
    })
    expect(make).toHaveBeenCalledTimes(1)

    const en = resolveOcrLanguage('en')!
    await act(async () => {
      await result.current.run(image, { language: en }) // change → recreate, dispose old
    })
    expect(make).toHaveBeenCalledTimes(2)
    expect(providers[0]!.dispose).toHaveBeenCalled()
  })
})
