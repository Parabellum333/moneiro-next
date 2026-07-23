import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useStatementFile } from './useStatementFile'
import { sha256Hex } from './parsers/fileHash'

/**
 * Regression guard for the worker-fallback buffer-transfer bug (F1): the buffer
 * handed to the worker via postMessage is TRANSFERRED (detached) on this thread,
 * so the inline fallback must read from an independent copy taken BEFORE the
 * transfer — otherwise it would parse zero bytes. Here a fake Worker faithfully
 * detaches the transferred buffer (as a real browser does) and then fires
 * onerror; we assert the inline parse still produced the correct result.
 */

const CSV = 'Date,Description,Amount\n2026-07-23,Coffee,-12.50\n2026-07-24,Salary,1500'

/** A minimal File whose arrayBuffer() works under jsdom (which does not
 *  implement Blob.arrayBuffer). Each call yields a fresh, independent buffer. */
function csvFile(name = 'statement.csv'): File {
  const bytes = new TextEncoder().encode(CSV)
  return {
    name,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(0),
  } as unknown as File
}

let lastWorker: FakeWorker | null = null
function registerWorker(w: FakeWorker) {
  lastWorker = w
}

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  terminated = false
  postMessageTransferred = false

  constructor(_url: unknown, _opts?: unknown) {
    registerWorker(this)
  }

  postMessage(msg: unknown, transfer?: Transferable[]) {
    if (transfer && transfer.length > 0) {
      // Detach the transferred ArrayBuffer exactly like the structured-clone
      // transfer a real Worker performs. After this the caller's `buffer` is
      // detached (byteLength 0); only an independent copy survives.
      structuredClone(msg, { transfer })
      this.postMessageTransferred = true
    }
    // The worker fails to start / parse *after* the transfer already happened.
    queueMicrotask(() => this.onerror?.(new Event('error')))
  }

  terminate() {
    this.terminated = true
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  lastWorker = null
})

describe('useStatementFile — worker fallback (F1)', () => {
  it('parses inline with intact bytes when the worker errors after the buffer transfer', async () => {
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
    const file = csvFile()
    const expectedHash = await sha256Hex(new TextEncoder().encode(CSV))

    const { result } = renderHook(() => useStatementFile())

    await result.current.process(file)

    await waitFor(() => expect(result.current.state.status).toBe('ready'))

    const state = result.current.state
    if (state.status !== 'ready') throw new Error('expected ready state')

    // The transfer really happened, and the fallback still saw the full bytes.
    expect(lastWorker?.postMessageTransferred).toBe(true)
    expect(state.format).toBe('csv')
    expect(state.text).toBe(CSV)
    expect(state.hash).toBe(expectedHash)
    expect(state.hash).toHaveLength(64)
  })

  it('terminates the worker and clears its handlers after finalizing', async () => {
    vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
    const file = csvFile()

    const { result } = renderHook(() => useStatementFile())
    await result.current.process(file)
    await waitFor(() => expect(result.current.state.status).toBe('ready'))

    // Guard against a double finalize: the handlers are dropped and the worker
    // is terminated, so a stray late event can never re-apply or re-parse.
    expect(lastWorker?.terminated).toBe(true)
    expect(lastWorker?.onmessage).toBeNull()
    expect(lastWorker?.onerror).toBeNull()
  })
})
