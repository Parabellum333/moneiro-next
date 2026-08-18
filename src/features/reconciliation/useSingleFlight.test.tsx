import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useSingleFlight } from './useSingleFlight'

/**
 * Premium 1.0 Gate 9b-c-a — the client half of double-submit protection.
 *
 * WHAT THESE PROVE: a second call is dropped while one is in flight, the flag
 * clears on failure as well as success, and the in-flight context is exposed so
 * a surface can lock exactly the controls that belong to it.
 *
 * WHAT THEY DO NOT PROVE: anything about two tabs, two devices, or real
 * PostgreSQL concurrency. That is handled in the database
 * (`select … for update` plus early-return when the row is already in the
 * target state, and a UNIQUE `client_request_id`) and cannot be demonstrated
 * without an executable database. See `reconcileIdempotency.test.ts` for the
 * static half of that contract.
 */

/** A promise whose resolution this test controls. */
function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useSingleFlight', () => {
  it('starts idle', () => {
    const { result } = renderHook(() => useSingleFlight())
    expect(result.current.pending).toBe(false)
    expect(result.current.context).toBeNull()
  })

  it('drops a second call made while the first is still in flight', async () => {
    const { result } = renderHook(() => useSingleFlight())
    const first = deferred()
    const task = vi.fn(() => first.promise)

    let secondAccepted: boolean | undefined
    await act(async () => {
      void result.current.run(task)
      // Same tick as the first call — this is exactly the double-click case a
      // state-based `isPending` check cannot catch.
      secondAccepted = await result.current.run(task)
    })

    expect(task).toHaveBeenCalledTimes(1)
    expect(secondAccepted).toBe(false)

    await act(async () => {
      first.resolve()
      await first.promise
    })
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('reports pending while the call is in flight, and idle after', async () => {
    const { result } = renderHook(() => useSingleFlight())
    const gate = deferred()

    act(() => {
      void result.current.run(() => gate.promise)
    })
    await waitFor(() => expect(result.current.pending).toBe(true))

    await act(async () => {
      gate.resolve()
      await gate.promise
    })
    await waitFor(() => expect(result.current.pending).toBe(false))
  })

  it('exposes what is in flight so only those controls lock', async () => {
    const { result } = renderHook(() => useSingleFlight<{ lineId: string; action: string }>())
    const gate = deferred()

    act(() => {
      void result.current.run(() => gate.promise, { lineId: 'l1', action: 'confirm' })
    })
    await waitFor(() => expect(result.current.context).toEqual({ lineId: 'l1', action: 'confirm' }))

    await act(async () => {
      gate.resolve()
      await gate.promise
    })
    await waitFor(() => expect(result.current.context).toBeNull())
  })

  it('clears the flag after a FAILED call, so a retry is possible', async () => {
    const { result } = renderHook(() => useSingleFlight())
    const failing = vi.fn(async () => {
      throw new Error('boom')
    })

    await act(async () => {
      await expect(result.current.run(failing)).rejects.toThrow('boom')
    })
    await waitFor(() => expect(result.current.pending).toBe(false))

    const second = vi.fn(async () => undefined)
    await act(async () => {
      await result.current.run(second)
    })
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('retries with the SAME arguments — the hook never rewrites them', async () => {
    const { result } = renderHook(() => useSingleFlight())
    const seen: string[] = []
    const attempt = (payload: string) => async () => {
      seen.push(payload)
      throw new Error('transient')
    }

    await act(async () => {
      await expect(result.current.run(attempt('match-1'))).rejects.toThrow()
    })
    await act(async () => {
      await expect(result.current.run(attempt('match-1'))).rejects.toThrow()
    })
    expect(seen).toEqual(['match-1', 'match-1'])
  })

  it('allows a genuine second call once the first has settled', async () => {
    const { result } = renderHook(() => useSingleFlight())
    const task = vi.fn(async () => undefined)

    await act(async () => {
      await result.current.run(task)
    })
    await act(async () => {
      await result.current.run(task)
    })
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('never lets a rejected call wedge the surface', async () => {
    const { result } = renderHook(() => useSingleFlight())
    await act(async () => {
      await expect(
        result.current.run(async () => {
          throw new Error('nope')
        }),
      ).rejects.toThrow()
    })
    expect(result.current.pending).toBe(false)
    expect(result.current.context).toBeNull()
  })
})
