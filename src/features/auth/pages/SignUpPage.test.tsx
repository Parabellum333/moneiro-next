import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { forwardRef, useImperativeHandle } from 'react'

const authServiceMock = vi.hoisted(() => ({
  signUp: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const guardNewPasswordMock = vi.hoisted(() => vi.fn())
const envHolder = vi.hoisted(() => ({ captchaEnabled: false }))
const captchaHolder = vi.hoisted(() => ({ resetSpy: vi.fn() }))

vi.mock('../authService', () => ({ authService: authServiceMock }))
vi.mock('../pwnedPasswords', () => ({ guardNewPassword: guardNewPasswordMock }))
vi.mock('@/lib/env', () => ({
  get captchaEnabled() {
    return envHolder.captchaEnabled
  },
  turnstileSiteKey: 'test-site-key',
}))
vi.mock('../components/TurnstileWidget', () => ({
  TurnstileWidget: forwardRef(function MockTurnstileWidget(
    props: { onToken: (token: string | null) => void },
    ref,
  ) {
    useImperativeHandle(ref, () => ({ reset: captchaHolder.resetSpy }))
    return (
      <button type="button" onClick={() => props.onToken('mock-captcha-token')}>
        solve-captcha
      </button>
    )
  }),
}))

import { SignUpPage } from './SignUpPage'

// Locale-agnostic: the test environment's default i18n language isn't pinned
// here, so fields are targeted by type/order, matching the codebase's own
// `/Autentifică|Sign in/`-style bilingual assertions.
async function fillAndSubmit(container: HTMLElement, password: string) {
  const email = container.querySelector('input[type="email"]') as HTMLInputElement
  const passwords = container.querySelectorAll('input[type="password"]')
  await userEvent.type(email, 'newuser@example.test')
  await userEvent.type(passwords[0] as HTMLInputElement, password)
  await userEvent.type(passwords[1] as HTMLInputElement, password)
  await userEvent.click(screen.getByRole('button', { name: /Creează contul|Create account/i }))
}

beforeEach(() => {
  authServiceMock.signUp.mockClear()
  guardNewPasswordMock.mockReset()
  guardNewPasswordMock.mockResolvedValue({ errorKey: null })
  captchaHolder.resetSpy.mockClear()
  envHolder.captchaEnabled = false
})

describe('SignUpPage — HIBP gate', () => {
  it('a compromised password blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordPwned' })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'CompromisedPassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
  })

  it('a safe password proceeds: Auth is called exactly once', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(authServiceMock.signUp).toHaveBeenCalledTimes(1))
    // Second arg is the captcha token — undefined here since CAPTCHA is
    // disabled by default (VITE_CAPTCHA_ENABLED unset in this test env).
    expect(authServiceMock.signUp).toHaveBeenCalledWith(
      { email: 'newuser@example.test', password: 'SafeUnbreachedPassword1!' },
      undefined,
    )
  })

  it('an HIBP check failure blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordCheckUnavailable' })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SomePassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
  })
})

describe('SignUpPage — CAPTCHA gate', () => {
  it('disabled: no widget rendered, behavior unchanged', async () => {
    envHolder.captchaEnabled = false
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)
    expect(screen.queryByText('solve-captcha')).not.toBeInTheDocument()

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')
    await waitFor(() => expect(authServiceMock.signUp).toHaveBeenCalledTimes(1))
  })

  it('enabled, no token solved: Auth is never called (HIBP is not reached either)', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
  })

  it('enabled, valid token: the exact token is transmitted, then the widget is reset', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await userEvent.click(screen.getByText('solve-captcha'))
    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(authServiceMock.signUp).toHaveBeenCalledTimes(1))
    expect(authServiceMock.signUp).toHaveBeenCalledWith(
      { email: 'newuser@example.test', password: 'SafeUnbreachedPassword1!' },
      'mock-captcha-token',
    )
    expect(captchaHolder.resetSpy).toHaveBeenCalledTimes(1)
  })
})

// Security Gate 5S.4b.1 — the new-password complexity policy (min 8, max 72,
// lowercase + uppercase + digit + symbol), enforced client-side ahead of the
// remote Supabase policy (still minimum 6, no complexity, until 5S.4b.2).
const PASSWORD_HINT_PATTERN =
  /Use 8–72 characters with at least one lowercase letter, one uppercase letter, one number, and one symbol\.|Folosește 8–72 de caractere, cu cel puțin o literă mică, o literă mare, o cifră și un simbol\./

describe('SignUpPage — new-password complexity policy (5S.4b.1)', () => {
  it('shows the password requirements before submit, in the active language', () => {
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)
    expect(container.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('associates the requirements hint with the password field via aria-describedby', () => {
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)
    const passwordInput = container.querySelectorAll('input[type="password"]')[0] as HTMLInputElement
    const describedBy = passwordInput.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    // Not `#${describedBy}` — React's useId() ids contain colons, which are
    // not valid unescaped in a CSS ID selector.
    const hintEl = container.querySelector(`[id="${describedBy}"]`)
    expect(hintEl?.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('rejects an old-style password (no uppercase, no symbol) client-side — HIBP and Auth are never called', async () => {
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)
    const email = container.querySelector('input[type="email"]') as HTMLInputElement
    const passwords = container.querySelectorAll('input[type="password"]')
    await userEvent.type(email, 'newuser@example.test')
    await userEvent.type(passwords[0] as HTMLInputElement, 'alllowercaseonly1')
    await userEvent.type(passwords[1] as HTMLInputElement, 'alllowercaseonly1')
    await userEvent.click(screen.getByRole('button', { name: /Creează contul|Create account/i }))

    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
  })
})
