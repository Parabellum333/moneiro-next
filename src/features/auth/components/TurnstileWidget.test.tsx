import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { resetTurnstileLoaderForTests, TURNSTILE_SCRIPT_ORIGIN } from './turnstileLoader'
import type { TurnstileGlobal, TurnstileRenderOptions } from './turnstileLoader'

const envHolder = vi.hoisted(() => ({ turnstileSiteKey: 'test-site-key' as string | null }))
vi.mock('@/lib/env', () => ({
  get turnstileSiteKey() {
    return envHolder.turnstileSiteKey
  },
  captchaEnabled: true,
}))

import { TurnstileWidget } from './TurnstileWidget'
import type { TurnstileWidgetHandle } from './TurnstileWidget'

function scriptTags(): HTMLScriptElement[] {
  return Array.from(document.head.querySelectorAll(`script[src^="${TURNSTILE_SCRIPT_ORIGIN}"]`))
}

/** Simulates the real Cloudflare script executing: defines window.turnstile, then fires `load`. */
function completeScriptLoad(mock: TurnstileGlobal) {
  window.turnstile = mock
  for (const script of scriptTags()) script.dispatchEvent(new Event('load'))
}

function makeMockTurnstile() {
  const renderCalls: Array<{ container: HTMLElement; options: TurnstileRenderOptions }> = []
  const reset = vi.fn()
  const remove = vi.fn()
  let nextId = 0
  const mock: TurnstileGlobal = {
    render: (container, options) => {
      renderCalls.push({ container, options })
      nextId += 1
      return `widget-${nextId}`
    },
    reset,
    remove,
  }
  return { mock, renderCalls, reset, remove }
}

beforeEach(() => {
  envHolder.turnstileSiteKey = 'test-site-key'
  resetTurnstileLoaderForTests()
  for (const s of scriptTags()) s.remove()
})

afterEach(() => {
  resetTurnstileLoaderForTests()
  for (const s of scriptTags()) s.remove()
})

describe('TurnstileWidget', () => {
  it('loads the official script exactly once, even across multiple mounted widgets', async () => {
    const { mock } = makeMockTurnstile()
    const onToken1 = vi.fn()
    const { unmount } = render(<TurnstileWidget onToken={onToken1} />)
    expect(scriptTags().length).toBe(1)
    completeScriptLoad(mock)
    await waitFor(() => expect(screen.getByTestId('turnstile-container')).toBeInTheDocument())
    unmount()

    const onToken2 = vi.fn()
    render(<TurnstileWidget onToken={onToken2} />)
    await waitFor(() => expect(screen.getByTestId('turnstile-container')).toBeInTheDocument())
    // window.turnstile is already set from the first mount — no second script tag.
    expect(scriptTags().length).toBe(1)
  })

  it('renders explicitly via turnstile.render() with the configured site key', async () => {
    const { mock, renderCalls } = makeMockTurnstile()
    render(<TurnstileWidget onToken={vi.fn()} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))
    expect(renderCalls[0]?.options.sitekey).toBe('test-site-key')
    expect(typeof renderCalls[0]?.options.callback).toBe('function')
  })

  it('forwards the token from the callback to onToken', async () => {
    const { mock, renderCalls } = makeMockTurnstile()
    const onToken = vi.fn()
    render(<TurnstileWidget onToken={onToken} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    act(() => renderCalls[0]!.options.callback('a-turnstile-token'))
    expect(onToken).toHaveBeenCalledWith('a-turnstile-token')
  })

  it('clears the token and shows an expired notice on expired-callback', async () => {
    const { mock, renderCalls, reset } = makeMockTurnstile()
    const onToken = vi.fn()
    render(<TurnstileWidget onToken={onToken} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    act(() => renderCalls[0]!.options.callback('token-1'))
    onToken.mockClear()
    act(() => renderCalls[0]!.options['expired-callback']())

    expect(onToken).toHaveBeenCalledWith(null)
    expect(reset).toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument())
  })

  it('clears the token and shows an error notice on error-callback', async () => {
    const { mock, renderCalls } = makeMockTurnstile()
    const onToken = vi.fn()
    render(<TurnstileWidget onToken={onToken} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    act(() => renderCalls[0]!.options.callback('token-1'))
    onToken.mockClear()
    act(() => renderCalls[0]!.options['error-callback']())

    expect(onToken).toHaveBeenCalledWith(null)
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
  })

  it('reset() (imperative handle) clears the token and calls turnstile.reset — for use after every Auth attempt', async () => {
    const { mock, renderCalls, reset } = makeMockTurnstile()
    const onToken = vi.fn()
    const ref = createRef<TurnstileWidgetHandle>()
    render(<TurnstileWidget ref={ref} onToken={onToken} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    act(() => renderCalls[0]!.options.callback('token-1'))
    onToken.mockClear()

    act(() => ref.current?.reset())

    expect(reset).toHaveBeenCalledWith('widget-1')
    expect(onToken).toHaveBeenCalledWith(null)
  })

  it('removes the widget instance on unmount (cleanup)', async () => {
    const { mock, renderCalls, remove } = makeMockTurnstile()
    const { unmount } = render(<TurnstileWidget onToken={vi.fn()} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    unmount()
    expect(remove).toHaveBeenCalledWith('widget-1')
  })

  it('fails closed with a configuration-error message when the site key is missing, and never loads the script', async () => {
    envHolder.turnstileSiteKey = null
    render(<TurnstileWidget onToken={vi.fn()} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(scriptTags().length).toBe(0)
  })
})

describe('TurnstileWidget — token is never persisted, put in the URL, or logged', () => {
  it('never writes to localStorage/sessionStorage across the full lifecycle', async () => {
    const localSetItem = vi.spyOn(Storage.prototype, 'setItem')
    const consoleSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'warn').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
      vi.spyOn(console, 'info').mockImplementation(() => {}),
    ]

    const { mock, renderCalls, reset } = makeMockTurnstile()
    const onToken = vi.fn()
    const ref = createRef<TurnstileWidgetHandle>()
    const { unmount } = render(<TurnstileWidget ref={ref} onToken={onToken} />)
    completeScriptLoad(mock)
    await waitFor(() => expect(renderCalls.length).toBe(1))

    act(() => renderCalls[0]!.options.callback('super-secret-turnstile-token'))
    act(() => renderCalls[0]!.options['expired-callback']())
    act(() => ref.current?.reset())
    unmount()

    expect(localSetItem).not.toHaveBeenCalled()
    expect(window.location.href).not.toContain('super-secret-turnstile-token')
    for (const spy of consoleSpies) {
      for (const call of spy.mock.calls) {
        expect(call.join(' ')).not.toContain('super-secret-turnstile-token')
      }
    }

    localSetItem.mockRestore()
    for (const spy of consoleSpies) spy.mockRestore()
    expect(reset).toHaveBeenCalled() // sanity: the lifecycle above actually ran
  })
})
