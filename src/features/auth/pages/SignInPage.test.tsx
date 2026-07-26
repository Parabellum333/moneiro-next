import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const authServiceMock = vi.hoisted(() => ({
  signIn: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const checkPasswordPwnedMock = vi.hoisted(() => vi.fn())
const guardNewPasswordMock = vi.hoisted(() => vi.fn())

vi.mock('../authService', () => ({ authService: authServiceMock }))
// SignInPage does not import pwnedPasswords at all — mocked here only so the
// test can assert, from the outside, that authenticating with an existing
// password never touches the HIBP check.
vi.mock('../pwnedPasswords', () => ({
  checkPasswordPwned: checkPasswordPwnedMock,
  guardNewPassword: guardNewPasswordMock,
}))

import { SignInPage } from './SignInPage'

beforeEach(() => {
  authServiceMock.signIn.mockClear()
  checkPasswordPwnedMock.mockClear()
  guardNewPasswordMock.mockClear()
})

describe('SignInPage — no HIBP check on existing-password sign-in', () => {
  it('authenticates without ever calling the Pwned Passwords check', async () => {
    const { container } = render(<MemoryRouter><SignInPage /></MemoryRouter>)

    const email = container.querySelector('input[type="email"]') as HTMLInputElement
    const password = container.querySelector('input[type="password"]') as HTMLInputElement
    await userEvent.type(email, 'user@example.test')
    await userEvent.type(password, 'WhateverExistingPassword1')
    await userEvent.click(screen.getByRole('button', { name: /Autentifică-te|Sign in/i }))

    await waitFor(() => expect(authServiceMock.signIn).toHaveBeenCalledTimes(1))
    expect(checkPasswordPwnedMock).not.toHaveBeenCalled()
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
  })
})
