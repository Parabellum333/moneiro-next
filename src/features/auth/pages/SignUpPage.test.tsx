import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const authServiceMock = vi.hoisted(() => ({
  signUp: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const guardNewPasswordMock = vi.hoisted(() => vi.fn())

vi.mock('../authService', () => ({ authService: authServiceMock }))
vi.mock('../pwnedPasswords', () => ({ guardNewPassword: guardNewPasswordMock }))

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
})

describe('SignUpPage — HIBP gate', () => {
  it('a compromised password blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordPwned' })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'CompromisedPassword1')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
  })

  it('a safe password proceeds: Auth is called exactly once', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SafeUnbreachedPassword1')

    await waitFor(() => expect(authServiceMock.signUp).toHaveBeenCalledTimes(1))
    expect(authServiceMock.signUp).toHaveBeenCalledWith({
      email: 'newuser@example.test',
      password: 'SafeUnbreachedPassword1',
    })
  })

  it('an HIBP check failure blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordCheckUnavailable' })
    const { container } = render(<MemoryRouter><SignUpPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SomePassword1')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.signUp).not.toHaveBeenCalled()
  })
})
