import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { forwardRef, useImperativeHandle } from 'react'

const authServiceMock = vi.hoisted(() => ({
  signIn: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const checkPasswordPwnedMock = vi.hoisted(() => vi.fn())
const guardNewPasswordMock = vi.hoisted(() => vi.fn())
const envHolder = vi.hoisted(() => ({ captchaEnabled: false }))
const captchaHolder = vi.hoisted(() => ({ resetSpy: vi.fn() }))

vi.mock('../authService', () => ({ authService: authServiceMock }))
// SignInPage does not import pwnedPasswords at all — mocked here only so the
// test can assert, from the outside, that authenticating with an existing
// password never touches the HIBP check.
vi.mock('../pwnedPasswords', () => ({
  checkPasswordPwned: checkPasswordPwnedMock,
  guardNewPassword: guardNewPasswordMock,
}))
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

import { SignInPage } from './SignInPage'

async function fillCredentials(container: HTMLElement) {
  const email = container.querySelector('input[type="email"]') as HTMLInputElement
  const password = container.querySelector('input[type="password"]') as HTMLInputElement
  await userEvent.type(email, 'user@example.test')
  await userEvent.type(password, 'WhateverExistingPassword1')
}

beforeEach(() => {
  authServiceMock.signIn.mockClear()
  checkPasswordPwnedMock.mockClear()
  guardNewPasswordMock.mockClear()
  captchaHolder.resetSpy.mockClear()
  envHolder.captchaEnabled = false
})

describe('SignInPage — no HIBP check on existing-password sign-in', () => {
  it('authenticates without ever calling the Pwned Passwords check', async () => {
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)

    await fillCredentials(container)
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(authServiceMock.signIn).toHaveBeenCalledTimes(1))
    expect(checkPasswordPwnedMock).not.toHaveBeenCalled()
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
  })
})

describe('SignInPage — the new-password complexity policy (5S.4b.1) never applies here', () => {
  it('accepts an existing, old-style password that would fail every new-password class check', async () => {
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)
    const email = container.querySelector('input[type="email"]') as HTMLInputElement
    const password = container.querySelector('input[type="password"]') as HTMLInputElement
    await userEvent.type(email, 'user@example.test')
    // No uppercase, no digit, no symbol — would be rejected outright by the
    // new-password schema (SignUpPage/ResetPasswordPage). Sign-in must never
    // apply that policy: an existing user's real password must always be
    // submittable, however it was chosen originally.
    await userEvent.type(password, 'alllowercaseandnothingelse')
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(authServiceMock.signIn).toHaveBeenCalledTimes(1))
    expect(authServiceMock.signIn).toHaveBeenCalledWith(
      { email: 'user@example.test', password: 'alllowercaseandnothingelse' },
      undefined,
    )
  })
})

describe('SignInPage — CAPTCHA gate', () => {
  it('disabled: behaves identically to the existing flow (no widget, Auth called with an undefined token)', async () => {
    envHolder.captchaEnabled = false
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)

    expect(screen.queryByText('solve-captcha')).not.toBeInTheDocument()
    await fillCredentials(container)
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(authServiceMock.signIn).toHaveBeenCalledTimes(1))
    expect(authServiceMock.signIn).toHaveBeenCalledWith(
      { email: 'user@example.test', password: 'WhateverExistingPassword1' },
      undefined,
    )
  })

  it('enabled, no token solved: Auth is never called', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)

    await fillCredentials(container)
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signIn).not.toHaveBeenCalled()
  })

  it('enabled, valid token: the exact token is transmitted, then the widget is reset', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)

    await userEvent.click(screen.getByText('solve-captcha'))
    await fillCredentials(container)
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(authServiceMock.signIn).toHaveBeenCalledTimes(1))
    expect(authServiceMock.signIn).toHaveBeenCalledWith(
      { email: 'user@example.test', password: 'WhateverExistingPassword1' },
      'mock-captcha-token',
    )
    expect(captchaHolder.resetSpy).toHaveBeenCalledTimes(1)
  })
})
