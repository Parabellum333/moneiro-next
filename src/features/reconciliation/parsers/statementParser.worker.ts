/// <reference lib="webworker" />
import { detectFormat } from './index'
import { parseByFormat } from './index'
import { decodeStatementText, sha256Hex } from './fileHash'
import { detectDelimiter } from './csv'
import { MAX_FILE_BYTES } from './types'
import type { ParsedStatement, StatementFormat } from './types'

/**
 * Off-main-thread statement processing. The worker decodes the bytes, computes
 * the SHA-256 hash, detects the format and (for non-CSV) parses fully. It has NO
 * network access by construction — it only ever touches the bytes handed to it,
 * and the raw bytes never leave the device. CSV is returned as decoded text +
 * detected delimiter so the wizard can re-map interactively.
 */

export interface WorkerRequest {
  id: number
  buffer: ArrayBuffer
  filename: string
  dateFormat?: string
}

export interface WorkerResponse {
  id: number
  ok: boolean
  error?: string
  hash?: string
  format?: StatementFormat | null
  /** Decoded text (CSV only — needed for interactive re-mapping). */
  text?: string
  /** Detected delimiter (CSV only). */
  delimiter?: ',' | ';' | '\t'
  /** Fully parsed statement (non-CSV). */
  parsed?: ParsedStatement
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, buffer, filename, dateFormat } = e.data
  try {
    if (buffer.byteLength > MAX_FILE_BYTES) {
      post({ id, ok: false, error: 'file_too_large' })
      return
    }
    const bytes = new Uint8Array(buffer)
    const hash = await sha256Hex(bytes)
    const text = decodeStatementText(bytes)
    const format = detectFormat(filename, text)
    if (format === 'csv') {
      post({ id, ok: true, hash, format, text, delimiter: detectDelimiter(text) })
      return
    }
    if (format == null) {
      post({ id, ok: false, error: 'unknown_format', hash })
      return
    }
    const parsed = parseByFormat(format, text, dateFormat ?? 'DD/MM/YYYY')
    post({ id, ok: true, hash, format, parsed })
  } catch (err) {
    post({ id, ok: false, error: err instanceof Error ? err.message : 'parse_failed' })
  }
}

function post(msg: WorkerResponse) {
  ;(self as unknown as Worker).postMessage(msg)
}
