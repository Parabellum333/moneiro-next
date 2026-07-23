import { useCallback, useEffect, useRef, useState } from 'react'
import { MAX_FILE_BYTES } from './parsers/types'
import { detectDelimiter } from './parsers/csv'
import { detectFormat, parseByFormat } from './parsers/index'
import { decodeStatementText, sha256Hex } from './parsers/fileHash'
import type { ParsedStatement, StatementFormat } from './parsers/types'
import type { WorkerRequest, WorkerResponse } from './parsers/statementParser.worker'

/**
 * Loads a statement file ENTIRELY on-device: hash + decode + parse happen in a
 * Web Worker (with a main-thread fallback), and the raw bytes are never uploaded
 * or stored — only the resulting lines and the SHA-256 hash leave this hook. The
 * work is cancelable; large files stay off the main thread.
 */

export type StatementFileState =
  | { status: 'idle' }
  | { status: 'processing'; fileName: string }
  | { status: 'error'; code: string; fileName: string }
  | {
      status: 'ready'
      fileName: string
      fileSize: number
      hash: string
      format: StatementFormat
      /** CSV: decoded text for interactive re-mapping. */
      text?: string
      delimiter?: ',' | ';' | '\t'
      /** Non-CSV: fully parsed statement. */
      parsed?: ParsedStatement
    }

export function useStatementFile(defaultDateFormat = 'DD/MM/YYYY') {
  const [state, setState] = useState<StatementFileState>({ status: 'idle' })
  const workerRef = useRef<Worker | null>(null)
  const reqId = useRef(0)

  const teardown = useCallback(() => {
    const w = workerRef.current
    if (w) {
      // Drop the handlers before terminating so a late event can never fire.
      w.onmessage = null
      w.onerror = null
      w.terminate()
    }
    workerRef.current = null
  }, [])

  useEffect(() => teardown, [teardown])

  const reset = useCallback(() => {
    reqId.current += 1
    teardown()
    setState({ status: 'idle' })
  }, [teardown])

  const cancel = useCallback(() => {
    reqId.current += 1
    teardown()
    setState({ status: 'idle' })
  }, [teardown])

  const process = useCallback(
    async (file: File, dateFormat = defaultDateFormat) => {
      reqId.current += 1
      const myReq = reqId.current
      setState({ status: 'processing', fileName: file.name })

      if (file.size > MAX_FILE_BYTES) {
        setState({ status: 'error', code: 'file_too_large', fileName: file.name })
        return
      }

      let buffer: ArrayBuffer
      try {
        buffer = await file.arrayBuffer()
      } catch {
        if (reqId.current === myReq) setState({ status: 'error', code: 'read_failed', fileName: file.name })
        return
      }
      if (reqId.current !== myReq) return

      const apply = (res: Omit<WorkerResponse, 'id'>) => {
        if (reqId.current !== myReq) return
        if (!res.ok || !res.hash || res.format == null) {
          setState({ status: 'error', code: res.error ?? 'parse_failed', fileName: file.name })
          return
        }
        setState({
          status: 'ready',
          fileName: file.name,
          fileSize: file.size,
          hash: res.hash,
          format: res.format,
          text: res.text,
          delimiter: res.delimiter,
          parsed: res.parsed,
        })
      }

      // Exactly one of {worker success, worker error → inline} may finalize a
      // given request; guard so a stray second event cannot re-apply or re-parse.
      let settled = false
      const finalize = (res: Omit<WorkerResponse, 'id'>) => {
        if (settled) return
        settled = true
        apply(res)
        teardown()
      }

      // Prefer a worker; fall back to main-thread processing if unavailable.
      try {
        teardown()
        // postMessage below transfers `buffer`, which DETACHES it on this thread
        // (its bytes move to the worker). Keep an independent copy so the inline
        // fallback still receives the intact bytes if the worker errors out.
        const fallbackBuffer = buffer.slice(0)
        const worker = new Worker(new URL('./parsers/statementParser.worker.ts', import.meta.url), { type: 'module' })
        workerRef.current = worker
        worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
          if (e.data.id !== myReq) return
          finalize(e.data)
        }
        worker.onerror = () => {
          void runInline(file.name, fallbackBuffer, dateFormat).then(finalize)
        }
        const msg: WorkerRequest = { id: myReq, buffer, filename: file.name, dateFormat }
        worker.postMessage(msg, [buffer])
      } catch {
        finalize(await runInline(file.name, buffer.slice(0), dateFormat))
      }
    },
    [defaultDateFormat, teardown],
  )

  return { state, process, cancel, reset }
}

/** Main-thread equivalent of the worker (used if Workers are unavailable). */
async function runInline(filename: string, buffer: ArrayBuffer, dateFormat: string): Promise<Omit<WorkerResponse, 'id'>> {
  try {
    const bytes = new Uint8Array(buffer)
    const hash = await sha256Hex(bytes)
    const text = decodeStatementText(bytes)
    const format = detectFormat(filename, text)
    if (format === 'csv') return { ok: true, hash, format, text, delimiter: detectDelimiter(text) }
    if (format == null) return { ok: false, error: 'unknown_format', hash }
    return { ok: true, hash, format, parsed: parseByFormat(format, text, dateFormat) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'parse_failed' }
  }
}
