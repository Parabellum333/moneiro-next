import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const authServiceMock = vi.hoisted(() => ({
  updatePassword: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const guardNewPasswordMock = vi.hoisted(() => vi.fn())
// A genuine password-recovery session is the precondition to reach the form at
// all (Security Gate 5S.4c.2 — ResetPasswordPage renders the form only when
// `isRecovery` is true). The HIBP / complexity suites below are orthogonal to
// that gate, so they run with a recovery session in place; the dedicated
// "recovery-session gate" suite drives this mock through the other states.
const authState = vi.hoisted(() => ({
  status: 'authenticated' as 'loading' | 'authenticated' | 'unauthenticated',
  isRecovery: true,
  completeRecovery: vi.fn(),
}))

vi.mock('../authService', () => ({ authService: authServiceMock }))
vi.mock('../pwnedPasswords', () => ({ guardNewPassword: guardNewPasswordMock }))
vi.mock('../AuthProvider', () => ({ useAuth: () => authState }))

import { ResetPasswordPage } from './ResetPasswordPage'

async function fillAndSubmit(container: HTMLElement, password: string) {
  const passwords = container.querySelectorAll('input[type="password"]')
  await userEvent.type(passwords[0] as HTMLInputElement, password)
  await userEvent.type(passwords[1] as HTMLInputElement, password)
  await userEvent.click(
    screen.getByRole('button', { name: /Salvează parola|Save password/i }),
  )
}

beforeEach(() => {
  authServiceMock.updatePassword.mockClear()
  guardNewPasswordMock.mockReset()
  authState.completeRecovery.mockClear()
  // Default to a genuine recovery session so the form-focused suites render it.
  authState.status = 'authenticated'
  authState.isRecovery = true
})

describe('ResetPasswordPage — HIBP gate', () => {
  it('a compromised password blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({
      errorKey: 'auth:errors.passwordPwned',
    })
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    await fillAndSubmit(container, 'CompromisedPassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })

  it('a safe password proceeds: Auth is called exactly once', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() =>
      expect(authServiceMock.updatePassword).toHaveBeenCalledTimes(1),
    )
    expect(authServiceMock.updatePassword).toHaveBeenCalledWith(
      'SafeUnbreachedPassword1!',
    )
  })

  // Security Gate 5S.4c.2a — required test 3 (success ends recovery, so the
  // route cannot be reused): the page itself doesn't know about markers or
  // sessionStorage — it just has to call `completeRecovery()` from AuthProvider
  // exactly once a password change actually succeeds, and never on failure.
  // AuthProvider.test.tsx separately proves what completeRecovery() does.
  it('a successful password update ends the recovery grant via completeRecovery()', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    authServiceMock.updatePassword.mockResolvedValue({ errorKey: null })
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(authState.completeRecovery).toHaveBeenCalledTimes(1))
  })

  it('a failed password update does NOT end the recovery grant', async () => {
    guardNewPasswordMock.mockResolvedValue({ errorKey: null })
    authServiceMock.updatePassword.mockResolvedValue({
      errorKey: 'auth:errors.unknown',
    })
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    await fillAndSubmit(container, 'SafeUnbreachedPassword1!')

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authState.completeRecovery).not.toHaveBeenCalled()
  })

  it('an HIBP check failure blocks the submission: Auth is never called', async () => {
    guardNewPasswordMock.mockResolvedValue({
      errorKey: 'auth:errors.passwordCheckUnavailable',
    })
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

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
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )
    expect(container.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('associates the requirements hint with the new-password field via aria-describedby', () => {
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )
    const passwordInput = container.querySelectorAll(
      'input[type="password"]',
    )[0] as HTMLInputElement
    const describedBy = passwordInput.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    // Not `#${describedBy}` — React's useId() ids contain colons, which are
    // not valid unescaped in a CSS ID selector.
    const hintEl = container.querySelector(`[id="${describedBy}"]`)
    expect(hintEl?.textContent).toMatch(PASSWORD_HINT_PATTERN)
  })

  it('rejects an old-style password (no uppercase, no symbol) client-side — HIBP and Auth are never called', async () => {
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )
    await fillAndSubmit(container, 'alllowercaseonly1')

    await waitFor(() =>
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(0),
    )
    expect(guardNewPasswordMock).not.toHaveBeenCalled()
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })
})

// Security Gate 5S.4c.2 — the new-password form must be reachable ONLY from a
// genuine password-recovery session (`isRecovery`), never from an ordinary
// authenticated session that merely navigated to /auth/reset-password, and
// never when signed out. `updateUser({ password })` acts on the active session,
// so exposing the form to a normal session would let any signed-in user rewrite
// their password with no recovery challenge.
const passwordInputs = (container: HTMLElement) =>
  container.querySelectorAll('input[type="password"]')
const requestNewLink = (container: HTMLElement) =>
  container.querySelector('a[href="/auth/forgot-password"]')
const saveButton = () =>
  screen.queryByRole('button', { name: /Salvează parola|Save password/i })

describe('ResetPasswordPage — recovery-session gate (5S.4c.2)', () => {
  it('renders the new-password form for a genuine recovery session', () => {
    authState.status = 'authenticated'
    authState.isRecovery = true
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    expect(passwordInputs(container)).toHaveLength(2)
    expect(saveButton()).toBeInTheDocument()
  })

  it('a normal authenticated session (not recovery) never sees the form and cannot reach Auth', async () => {
    authState.status = 'authenticated'
    authState.isRecovery = false
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    // The security-critical assertions: no form to submit, so
    // `updateUser({ password })` is unreachable — only the neutral panel shows.
    expect(passwordInputs(container)).toHaveLength(0)
    expect(saveButton()).not.toBeInTheDocument()
    expect(requestNewLink(container)).toBeInTheDocument()
    expect(authServiceMock.updatePassword).not.toHaveBeenCalled()
  })

  it('a signed-out visitor gets the neutral "request a new link" panel, not the form', () => {
    authState.status = 'unauthenticated'
    authState.isRecovery = false
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    expect(passwordInputs(container)).toHaveLength(0)
    expect(saveButton()).not.toBeInTheDocument()
    expect(requestNewLink(container)).toBeInTheDocument()
  })

  it('shows neither the form nor the panel while the session is still loading', () => {
    authState.status = 'loading'
    authState.isRecovery = false
    const { container } = render(
      <MemoryRouter>
        <ResetPasswordPage />
      </MemoryRouter>,
    )

    expect(passwordInputs(container)).toHaveLength(0)
    expect(requestNewLink(container)).not.toBeInTheDocument()
  })
})
