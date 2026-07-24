/// <reference lib="webworker" />
import { processReceiptBuffer } from './imageProcessing'
import type { ReceiptOutputMimeType, ReceiptProcessOptions } from './types'

/**
 * Off-main-thread receipt processing. The worker only ever touches the bytes
 * handed to it: it decodes, transforms, re-encodes and hashes entirely in
 * memory. It has NO network access by construction and never persists anything;
 * the companion Playwright spec asserts nothing (bytes, hash, base64, filename)
 * ever appears in a network request.
 */

export interface ReceiptWorkerRequest {
  id: number
  buffer: ArrayBuffer
  options: ReceiptProcessOptions
}

export type ReceiptWorkerResponse =
  | { id: number; kind: 'progress'; progress: number }
  | {
      id: number
      kind: 'done'
      blob: Blob
      sha256: string
      mimeType: ReceiptOutputMimeType
      width: number
      height: number
      byteSize: number
    }
  | { id: number; kind: 'error'; error: string }

self.onmessage = async (e: MessageEvent<ReceiptWorkerRequest>) => {
  const { id, buffer, options } = e.data
  try {
    const result = await processReceiptBuffer(buffer, options, {
      onProgress: (progress) => post({ id, kind: 'progress', progress }),
    })
    post({
      id,
      kind: 'done',
      blob: result.processedBlob,
      sha256: result.sha256,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      byteSize: result.byteSize,
    })
  } catch (err) {
    post({ id, kind: 'error', error: err instanceof Error ? err.message : 'processing_failed' })
  }
}

function post(msg: ReceiptWorkerResponse) {
  ;(self as unknown as Worker).postMessage(msg)
}
