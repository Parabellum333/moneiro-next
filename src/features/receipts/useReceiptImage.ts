import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProcessedReceiptImage, ReceiptImageFormat, ReceiptImageInput, ReceiptProcessOptions } from './types'
import { MAX_RECEIPT_BYTES, validateReceiptBytes } from './validation'
import type { ReceiptValidationErrorCode } from './validation'
import { processReceiptBuffer } from './imageProcessing'
import type { ProcessedReceiptData } from './imageProcessing'
import type { ReceiptWorkerRequest, ReceiptWorkerResponse } from './receiptImage.worker'

/**
 * Loads, validates and processes a receipt image ENTIRELY on-device. The raw
 * bytes never leave the hook: validation and the heavy pixel work (decode →
 * orient → rotate → crop → downscale → re-encode → hash) run in a Web Worker
 * with a main-thread fallback, and the result is a typed, in-memory
 * ProcessedReceiptImage. Nothing is uploaded, and nothing is written to any
 * storage. Object URLs and the worker are released on reset/unmount.
 */

export interface LoadedSource {
  /** Validated original bytes, kept intact for (re)processing. */
  buffer: ArrayBuffer
  /** Object URL of the original blob, for the live preview. */
  previewUrl: string
  format: ReceiptImageFormat
  /** Intrinsic dimensions read from the header. */
  width: number
  height: number
  fileName?: string
}

export type ReceiptCaptureState =
  | { status: 'idle' }
  | { status: 'error'; code: ReceiptValidationErrorCode }
  | { status: 'loaded'; source: LoadedSource }
  | { status: 'processing'; source: LoadedSource; progress: number }
  | { status: 'ready'; source: LoadedSource; result: ProcessedReceiptImage }

type ProcessBufferFn = typeof processReceiptBuffer

export function useReceiptImage(deps?: { processBuffer?: ProcessBufferFn }) {
  const processBuffer = deps?.processBuffer ?? processReceiptBuffer
  const [state, setState] = useState<ReceiptCaptureState>({ status: 'idle' })

  const workerRef = useRef<Worker | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reqId = useRef(0)
  const urlsRef = useRef<Set<string>>(new Set())

  const trackUrl = useCallback((url: string) => {
    urlsRef.current.add(url)
    return url
  }, [])

  const revokeAllUrls = useCallback(() => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url)
    urlsRef.current.clear()
  }, [])

  const teardownWorker = useCallback(() => {
    const w = workerRef.current
    if (w) {
      w.onmessage = null
      w.onerror = null
      w.terminate()
    }
    workerRef.current = null
  }, [])

  const abortWork = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    teardownWorker()
  }, [teardownWorker])

  const reset = useCallback(() => {
    reqId.current += 1
    abortWork()
    revokeAllUrls()
    setState({ status: 'idle' })
  }, [abortWork, revokeAllUrls])

  // Release everything on unmount.
  useEffect(
    () => () => {
      reqId.current += 1
      abortWork()
      revokeAllUrls()
    },
    [abortWork, revokeAllUrls],
  )

  const load = useCallback(
    async (input: ReceiptImageInput) => {
      reqId.current += 1
      const myReq = reqId.current
      abortWork()
      revokeAllUrls()

      // Cheap guards before reading the whole blob into memory.
      if (input.blob.size === 0) {
        setState({ status: 'error', code: 'empty_file' })
        return
      }
      if (input.blob.size > MAX_RECEIPT_BYTES) {
        setState({ status: 'error', code: 'file_too_large' })
        return
      }

      let buffer: ArrayBuffer
      try {
        buffer = await input.blob.arrayBuffer()
      } catch {
        if (reqId.current === myReq) setState({ status: 'error', code: 'decode_failed' })
        return
      }
      if (reqId.current !== myReq) return

      const validation = validateReceiptBytes(new Uint8Array(buffer), input.blob.size)
      if (!validation.ok || !validation.format || !validation.dimensions) {
        setState({ status: 'error', code: validation.error ?? 'unsupported_format' })
        return
      }

      const previewUrl = trackUrl(URL.createObjectURL(input.blob))
      setState({
        status: 'loaded',
        source: {
          buffer,
          previewUrl,
          format: validation.format,
          width: validation.dimensions.width,
          height: validation.dimensions.height,
          fileName: input.fileName,
        },
      })
    },
    [abortWork, revokeAllUrls, trackUrl],
  )

  const process = useCallback(
    async (options: ReceiptProcessOptions) => {
      const source = state.status === 'loaded' || state.status === 'ready' || state.status === 'processing'
        ? state.source
        : null
      if (!source) return

      reqId.current += 1
      const myReq = reqId.current
      abortWork()
      setState({ status: 'processing', source, progress: 0 })

      let settled = false
      const finalizeSuccess = (data: ProcessedReceiptData) => {
        if (settled) return
        settled = true
        teardownWorker()
        if (reqId.current !== myReq) return
        const objectUrl = trackUrl(URL.createObjectURL(data.processedBlob))
        setState({
          status: 'ready',
          source,
          result: {
            processedBlob: data.processedBlob,
            objectUrl,
            sha256: data.sha256,
            mimeType: data.mimeType,
            width: data.width,
            height: data.height,
            byteSize: data.byteSize,
          },
        })
      }
      const finalizeError = (code: ReceiptValidationErrorCode) => {
        if (settled) return
        settled = true
        teardownWorker()
        if (reqId.current !== myReq) return
        setState({ status: 'error', code })
      }
      const setProgress = (fraction: number) => {
        if (settled || reqId.current !== myReq) return
        setState({ status: 'processing', source, progress: Math.max(0, Math.min(1, fraction)) })
      }

      const controller = new AbortController()
      abortRef.current = controller

      const runFallback = () => {
        processBuffer(source.buffer, options, { signal: controller.signal, onProgress: setProgress })
          .then(finalizeSuccess)
          .catch((err: unknown) => {
            if (err instanceof Error && err.name === 'AbortError') return
            finalizeError('processing_failed')
          })
      }

      // Prefer a worker; fall back to the main thread if it is unavailable.
      try {
        // Transferring detaches the copy, not the canonical source buffer, so a
        // fallback (or a re-run) still has the intact bytes.
        const transfer = source.buffer.slice(0)
        const worker = new Worker(new URL('./receiptImage.worker.ts', import.meta.url), { type: 'module' })
        workerRef.current = worker
        worker.onmessage = (e: MessageEvent<ReceiptWorkerResponse>) => {
          const msg = e.data
          if (msg.id !== myReq) return
          if (msg.kind === 'progress') {
            setProgress(msg.progress)
          } else if (msg.kind === 'done') {
            finalizeSuccess({
              processedBlob: msg.blob,
              sha256: msg.sha256,
              mimeType: msg.mimeType,
              width: msg.width,
              height: msg.height,
              byteSize: msg.byteSize,
            })
          } else {
            finalizeError('processing_failed')
          }
        }
        worker.onerror = () => {
          // Worker infrastructure failed (e.g. could not start): fall back.
          if (settled) return
          runFallback()
        }
        const req: ReceiptWorkerRequest = { id: myReq, buffer: transfer, options }
        worker.postMessage(req, [transfer])
      } catch {
        runFallback()
      }
    },
    [state, abortWork, teardownWorker, trackUrl, processBuffer],
  )

  const cancelProcessing = useCallback(() => {
    if (state.status !== 'processing') return
    reqId.current += 1
    abortWork()
    setState({ status: 'loaded', source: state.source })
  }, [state, abortWork])

  return { state, load, process, cancelProcessing, reset }
}
