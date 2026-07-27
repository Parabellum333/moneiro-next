import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const authServiceMock = vi.hoisted(() => ({
  updatePassword: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const guardNewPasswordMock = vi.hoisted(() => vi.fn())

vi.mock('../authService', () => ({ authService: authServiceMock }))
vi.mock('../pwnedPasswords', () => ({ guardNewPassword: guardNewPasswordMock }))
// A restored recovery session is a precondition to reach the form at all
// (see ResetPasswordPage's `status === 'unauthenticated'` guard) — orthogonal
// to the HIBP gate under test here, so it's stubbed directly.
vi.mock('../AuthProvider', () => ({ useAuth: () => ({ status: 'authenticated' }) }))

import { ResetPasswordPage } from './ResetPasswordPage'

async function fillAndSubmit(container: HTMLElement, password: string) {
  const passwords = container.querySelectorAll('input[type="password"]')
  await userEvent.type(passwords[0] as HTMLInputElement, password)
  await userEvent.type(passwords[1] as HTMLInputElement, password)
  await userEvent.click(screen.getByRole('button', { name: /Salvează parola|Save password/i }))
}

beforeEach(() => {
  authServiceMock.updatePassword.mockClear()
  guardNewPasswordMock.mockReset()
})

describe('ResetPasswordPage — HIBP gate', () => {
  it('a compromised password blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordPwned' })
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)

    await fillAndSubmit(container, 'CompromisedPassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })

  it('a safe password proceeds: Auth is called exactly once', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(authServiceMock.updatePassword).toHaveBeenCalledTimes(1))
    expect(authServiceMock.updatePassword).toHaveBeenCalledWith('SafeUnbreachedPassword1!')
  })

  it('an HIBP check failure blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: 'auth:errors.passwordCheckUnavailable' })
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)

    await fillAndSubmit(container, 'SomePassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })
})

// Security Gate 5S.4b.1 — same policy as SignUpPage, same single schema
// (src/features/auth/validation.ts's `newPassword`).
const PASSWORD_HINT_PATTERN =
  /Use 8–72 characters with at least one lowercase letter, one uppercase letter, one number, and one symbol\.|Folosește 8–72 de caractere, cu cel puțin o literă mică, o literă mare, o cifră și un simbol\./

describe('ResetPasswordPage — new-password complexity policy (5S.4b.1)', () => {
  it('shows the password requirements before submit, in the active language', () => {
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
    expect(container.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('associates the requirements hint with the new-password field via aria-describedby', () => {
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
    const passwordInput = container.querySelectorAll('input[type="password"]')[0] as HTMLInputElement
    const describedBy = passwordInput.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    // Not `#${describedBy}` — React's useId() ids contain colons, which are
    // not valid unescaped in a CSS ID selector.
    const hintEl = container.querySelector(`[id="${describedBy}"]`)
    expect(hintEl?.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('rejects an old-style password (no uppercase, no symbol) client-side — HIBP and Auth are never called', async () => {
    const { container } = render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
    await fillAndSubmit(container, 'alllowercaseonly1')

    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0))
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })
})
