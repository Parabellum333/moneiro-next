import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProcessedReceiptImage, ReceiptProcessHooks } from '../types'
import type { ReceiptValidationErrorCode } from '../validation'
import type { ReceiptOcrResult } from './ocrTypes'
import type { OcrLanguage } from './languages'
import { LocalOcrProvider } from './localOcrProvider'
import type { LocalOcrOptions } from './localOcrProvider'
import { enhanceForOcr } from './preprocess'

/**
 * Orchestrates a single on-device OCR run (Etapa 4B): optional enhanced
 * preprocessing, real progress, cancellation, at most one active run per flow,
 * worker reuse while the language is unchanged, and a controlled fallback if the
 * worker fails. Nothing is uploaded or persisted; the provider (and its worker)
 * is disposed on cancel/reset/unmount.
 */

export interface OcrProviderLike {
  extract(image: ProcessedReceiptImage, hooks?: ReceiptProcessHooks): Promise<ReceiptOcrResult>
  dispose?: () => void | Promise<void>
}

export interface OcrRunOptions {
  language: OcrLanguage
  combineEnglish?: boolean
  /** Run against the enhanced (grayscale/contrast/threshold) variant. */
  enhanced?: boolean
  profileCurrency?: string
}

export type ReceiptOcrState =
  | { status: 'idle' }
  | { status: 'running'; progress: number; language: string }
  | { status: 'ready'; result: ReceiptOcrResult }
  | { status: 'error'; code: ReceiptValidationErrorCode }

export interface UseReceiptOcrDeps {
  makeProvider?: (opts: LocalOcrOptions) => OcrProviderLike
  /** Controlled fallback provider used if the primary run fails. */
  makeFallback?: (opts: LocalOcrOptions) => OcrProviderLike
  enhance?: (blob: Blob) => Promise<Blob>
}

export function useReceiptOcr(deps?: UseReceiptOcrDeps) {
  const [state, setState] = useState<ReceiptOcrState>({ status: 'idle' })
  const providerRef = useRef<{ langKey: string; provider: OcrProviderLike } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reqId = useRef(0)

  const disposeProvider = useCallback(() => {
    void providerRef.current?.provider.dispose?.()
    providerRef.current = null
  }, [])

  const teardown = useCallback(() => {
    reqId.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    disposeProvider()
  }, [disposeProvider])

  useEffect(() => () => teardown(), [teardown])

  const reset = useCallback(() => {
    teardown()
    setState({ status: 'idle' })
  }, [teardown])

  const cancel = useCallback(() => {
    if (state.status !== 'running') return
    teardown()
    setState({ status: 'idle' })
  }, [state.status, teardown])

  const run = useCallback(
    async (image: ProcessedReceiptImage, opts: OcrRunOptions) => {
      reqId.current += 1
      const myReq = reqId.current
      setState({ status: 'running', progress: 0, language: opts.language.code })

      // Enhanced preprocessing is derived, never persisted; failure falls back
      // to the normal variant.
      const enhance = deps?.enhance ?? enhanceForOcr
      const makeProvider = deps?.makeProvider ?? ((o: LocalOcrOptions) => new LocalOcrProvider(o))

      let target = image
      if (opts.enhanced) {
        try {
          const enhanced = await enhance(image.processedBlob)
          target = { ...image, processedBlob: enhanced }
        } catch {
          target = image
        }
      }
      if (reqId.current !== myReq) return

      // Reuse the provider (and its worker) while the language is unchanged.
      const langKey = `${opts.language.code}|${opts.combineEnglish ? 'e' : ''}`
      if (!providerRef.current || providerRef.current.langKey !== langKey) {
        disposeProvider()
        providerRef.current = {
          langKey,
          provider: makeProvider({
            language: opts.language,
            combineEnglish: opts.combineEnglish,
            profileCurrency: opts.profileCurrency,
          }),
        }
      }

      const controller = new AbortController()
      abortRef.current = controller
      const onProgress = (p: number) => {
        if (reqId.current === myReq) setState({ status: 'running', progress: Math.max(0, Math.min(1, p)), language: opts.language.code })
      }

      try {
        const result = await providerRef.current.provider.extract(target, { signal: controller.signal, onProgress })
        if (reqId.current !== myReq) return
        setState({ status: 'ready', result })
      } catch (err) {
        if (reqId.current !== myReq) return
        if (err instanceof Error && err.name === 'AbortError') {
          setState({ status: 'idle' })
          return
        }
        // Controlled fallback: try a fallback provider once if configured.
        if (deps?.makeFallback) {
          try {
            const fb = deps.makeFallback({
              language: opts.language,
              combineEnglish: opts.combineEnglish,
              profileCurrency: opts.profileCurrency,
            })
            const result = await fb.extract(target, { onProgress })
            void fb.dispose?.()
            if (reqId.current !== myReq) return
            setState({ status: 'ready', result })
            return
          } catch {
            // fall through to the controlled error
          }
        }
        disposeProvider()
        setState({ status: 'error', code: 'processing_failed' })
      }
    },
    [deps, disposeProvider],
  )

  return { state, run, cancel, reset }
}
