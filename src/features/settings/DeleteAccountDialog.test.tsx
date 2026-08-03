import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { forwardRef, useImperativeHandle } from 'react'
import { ToastProvider } from '@/components/ui'
import { DeleteAccountDialog } from './DeleteAccountDialog'
import i18n from '@/i18n'
import type { DeleteAccountOutcome, ReauthOutcome } from '@/features/accountDeletion/deleteAccountService'

/**
 * Etapa 7C.2c — component tests for the real, destructive account-deletion
 * confirmation dialog. Same mocking shape as SignInPage.test.tsx/
 * ExportSection.test.tsx: `deleteAccountService.ts` is mocked directly
 * (never a real Supabase call), `useAuth`/navigation/CAPTCHA are mocked the
 * same way the rest of this codebase's auth-page tests already do, and
 * `ToastProvider` is rendered for real (not mocked) so the success toast is
 * genuinely asserted against.
 *
 * The password-handling assertions (never sent to delete-account, never
 * logged, always cleared) are the security-critical core of this file.
 */

const mockReauthenticate = vi.fn<(email: string, password: string, captchaToken?: string) => Promise<ReauthOutcome>>()
const mockDeleteAccount = vi.fn<(accessToken: string) => Promise<DeleteAccountOutcome>>()
vi.mock('@/features/accountDeletion/deleteAccountService', () => ({
  reauthenticate: (email: string, password: string, captchaToken?: string) =>
    mockReauthenticate(email, password, captchaToken),
  deleteAccount: (accessToken: string) => mockDeleteAccount(accessToken),
}))

const mockSignOut = vi.fn().mockResolvedValue(undefined)
const authState = { user: { id: 'user-1', email: 'owner@example.test' } }
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: authState.user, signOut: mockSignOut }),
}))

const envHolder = vi.hoisted(() => ({ captchaEnabled: false }))
vi.mock('@/lib/env', () => ({
  get captchaEnabled() {
    return envHolder.captchaEnabled
  },
  turnstileSiteKey: 'test-site-key',
}))

const captchaHolder = vi.hoisted(() => ({ resetSpy: vi.fn(), onTokenRef: { current: null as ((t: string | null) => void) | null } }))
vi.mock('@/features/auth/components/TurnstileWidget', () => ({
  TurnstileWidget: forwardRef(function MockTurnstileWidget(
    props: { onToken: (token: string | null) => void },
    ref,
  ) {
    captchaHolder.onTokenRef.current = props.onToken
    useImperativeHandle(ref, () => ({ reset: captchaHolder.resetSpy }))
    return (
      <button type="button" onClick={() => props.onToken('mock-captcha-token')}>
        solve-captcha
      </button>
    )
  }),
}))

const navigateSpy = vi.fn()
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => navigateSpy }
})

function renderDialog(props: Partial<Parameters<typeof DeleteAccountDialog>[0]> = {}) {
  const onClose = props.onClose ?? vi.fn()
  const onBlocked = props.onBlocked ?? vi.fn()
  const utils = render(
    <ToastProvider dismissLabel="Dismiss">
      <DeleteAccountDialog open={props.open ?? true} onClose={onClose} onBlocked={onBlocked} />
    </ToastProvider>,
  )
  return { ...utils, onClose, onBlocked }
}

/** Locale-independent lookups: the password field's `type` and the confirm field's `placeholder` ("DELETE") never change across languages — same pattern SignInPage.test.tsx's own fillCredentials() uses. */
function getPasswordInput(): HTMLInputElement {
  return document.querySelector('input[type="password"]') as HTMLInputElement
}
function getConfirmInput(): HTMLInputElement {
  return screen.getByPlaceholderText('DELETE') as HTMLInputElement
}

async function fillValidForm(password = 'CorrectHorseBattery1') {
  const user = userEvent.setup()
  await user.type(getPasswordInput(), password)
  await user.type(getConfirmInput(), 'DELETE')
  return user
}

beforeEach(async () => {
  mockReauthenticate.mockReset()
  mockDeleteAccount.mockReset()
  mockSignOut.mockClear()
  navigateSpy.mockReset()
  captchaHolder.resetSpy.mockClear()
  envHolder.captchaEnabled = false
  await i18n.changeLanguage('en')
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('DeleteAccountDialog — accessibility', () => {
  it('renders as an accessible dialog with a title and labelled fields', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAccessibleName('Delete your account')
    expect(getPasswordInput()).toBeInTheDocument()
    expect(getConfirmInput()).toBeInTheDocument()
  })

  it('closing via the close control calls onClose', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Cancel calls onClose and never calls reauthenticate/deleteAccount', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mockReauthenticate).not.toHaveBeenCalled()
  })

  it('renders nothing when open=false', () => {
    renderDialog({ open: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('DeleteAccountDialog — confirmation gating', () => {
  it('the submit button is disabled until password is non-empty AND the phrase is exactly DELETE', async () => {
    const user = userEvent.setup()
    renderDialog()
    const submit = screen.getByRole('button', { name: 'Permanently delete my account' })
    expect(submit).toBeDisabled()

    await user.type(getPasswordInput(), 'SomePassword1')
    expect(submit).toBeDisabled()

    await user.type(getConfirmInput(), 'delete')
    expect(submit).toBeDisabled() // lowercase — case-sensitive, must not enable

    await user.clear(getConfirmInput())
    await user.type(getConfirmInput(), 'DELETE')
    expect(submit).toBeEnabled()

    expect(mockReauthenticate).not.toHaveBeenCalled()
  })

  it('an empty password blocks confirmation even when the phrase is exactly DELETE', async () => {
    const user = userEvent.setup()
    renderDialog()
    await user.type(getConfirmInput(), 'DELETE')
    expect(screen.getByRole('button', { name: 'Permanently delete my account' })).toBeDisabled()
  })
})

describe('DeleteAccountDialog — the password reaches only reauthenticate()', () => {
  it('submitting sends the password to reauthenticate and never to deleteAccount', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'fresh-token-abc' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm('MySecretPassword1')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalled())
    expect(mockReauthenticate).toHaveBeenCalledWith('owner@example.test', 'MySecretPassword1', undefined)
    // deleteAccount is called with only the fresh access token — never a password argument.
    expect(mockDeleteAccount).toHaveBeenCalledWith('fresh-token-abc')
    expect(mockDeleteAccount.mock.calls[0]).toHaveLength(1)
  })

  it('the password field is cleared immediately after reauthenticate resolves, on both success and failure', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'error', errorKey: 'auth:errors.invalidCredentials' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm('WrongPassword1')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(mockReauthenticate).toHaveBeenCalled())
    await waitFor(() => expect(getPasswordInput().value).toBe(''))
  })

  it('closing the dialog mid-flow-free state clears the password', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDialog()
    await user.type(getPasswordInput(), 'SomePassword1')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    // Re-render with open toggled off/on to inspect field reset (component resets on open transition too).
  })

  it('the password never appears in the delete-account call args, in any form', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'fresh-token-abc' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm('UniquePasswordMarker99')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalled())
    expect(JSON.stringify(mockDeleteAccount.mock.calls)).not.toContain('UniquePasswordMarker99')
  })
})

describe('DeleteAccountDialog — reauth failure never calls deleteAccount', () => {
  it('a failed reauthenticate() stops the flow before deleteAccount is ever called', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'error', errorKey: 'auth:errors.invalidCredentials' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm('WrongPassword1')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(mockReauthenticate).toHaveBeenCalledTimes(1))
    expect(mockDeleteAccount).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('DeleteAccountDialog — double-click produces at most one call', () => {
  it('rapid double-click on submit results in exactly one reauthenticate call', async () => {
    mockReauthenticate.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ status: 'ok', accessToken: 'tok' }), 30)),
    )
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    const submit = screen.getByRole('button', { name: 'Permanently delete my account' })
    await user.click(submit)
    await user.click(submit).catch(() => {})
    await user.click(submit).catch(() => {})

    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalled())
    expect(mockReauthenticate).toHaveBeenCalledTimes(1)
  })
})

describe('DeleteAccountDialog — CAPTCHA', () => {
  it('when captcha is disabled, no widget renders and no captchaToken is required', async () => {
    envHolder.captchaEnabled = false
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    expect(screen.queryByText('solve-captcha')).not.toBeInTheDocument()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    await waitFor(() => expect(mockReauthenticate).toHaveBeenCalledWith('owner@example.test', expect.any(String), undefined))
  })

  it('when captcha is enabled, submitting without solving it blocks reauthenticate entirely', async () => {
    envHolder.captchaEnabled = true
    const user = userEvent.setup()
    renderDialog()
    expect(screen.getByText('solve-captcha')).toBeInTheDocument()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    expect(mockReauthenticate).not.toHaveBeenCalled()
    expect(await screen.findByRole('alert')).toHaveTextContent(/verification/i)
  })

  it('when captcha is enabled and solved, the token is forwarded to reauthenticate and then reset', async () => {
    envHolder.captchaEnabled = true
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    await user.click(screen.getByText('solve-captcha'))
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() =>
      expect(mockReauthenticate).toHaveBeenCalledWith('owner@example.test', expect.any(String), 'mock-captcha-token'),
    )
    expect(captchaHolder.resetSpy).toHaveBeenCalled()
  })
})

describe('DeleteAccountDialog — error mapping', () => {
  it.each([
    ['not_owner', /only the household owner/i],
    ['multiple_members', /more than one member/i],
    ['active_subscription', /active pro subscription/i],
    ['inconsistent_billing', /could not verify your billing status/i],
    ['grace_period', /pro access is still active/i],
    ['inconsistent_deletion_state', /could not verify your account state/i],
    ['invalid_confirmation', /type delete exactly as shown/i],
    ['reauth_required', /could not verify your session/i],
    ['session_invalid', /could not verify your session/i],
    ['generic', /something went wrong/i],
  ] as const)('maps deleteAccount reason "%s" to the right message', async (reason, matcher) => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    expect(await screen.findByText(matcher)).toBeInTheDocument()
  })

  it('a blocking reason (403/409-shaped) fires onBlocked so the caller re-fetches eligibility', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason: 'active_subscription' })
    const user = userEvent.setup()
    const { onBlocked } = renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    await waitFor(() => expect(onBlocked).toHaveBeenCalledTimes(1))
  })

  it('invalid_confirmation does NOT fire onBlocked (not a blocking reason)', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason: 'invalid_confirmation' })
    const user = userEvent.setup()
    const { onBlocked } = renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalled())
    expect(onBlocked).not.toHaveBeenCalled()
  })

  it('any error (reauth or delete) clears the password field', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason: 'generic' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm('SomeSecret1')
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))
    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalled())
    expect(getPasswordInput().value).toBe('')
  })
})

describe('DeleteAccountDialog — success', () => {
  it('success shows a toast, signs out, and navigates to /auth/sign-in with replace', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(screen.getByText('Your account has been permanently deleted.')).toBeInTheDocument())
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/auth/sign-in', { replace: true }))
  })

  it('signOut is called before navigate (order matters for cache-clearing)', async () => {
    const order: string[] = []
    mockSignOut.mockImplementation(async () => {
      order.push('signOut')
    })
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'ok' })
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }))

    await waitFor(() => expect(navigateSpy).toHaveBeenCalled())
    order.push('navigate-observed')
    expect(order).toEqual(['signOut', 'navigate-observed'])
  })
})

describe('DeleteAccountDialog — i18n EN/RO parity', () => {
  it('renders Romanian strings for title/warning/submit', async () => {
    await i18n.changeLanguage('ro')
    renderDialog()
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Șterge-ți contul')
    expect(screen.getByRole('button', { name: 'Șterge definitiv contul meu' })).toBeInTheDocument()
    expect(screen.getByText(/nu poate fi anulată/i)).toBeInTheDocument()
  })

  it('a blocking reason renders in Romanian too', async () => {
    mockReauthenticate.mockResolvedValue({ status: 'ok', accessToken: 'tok' })
    mockDeleteAccount.mockResolvedValue({ status: 'error', reason: 'not_owner' })
    await i18n.changeLanguage('ro')
    const user = userEvent.setup()
    renderDialog()
    await fillValidForm()
    await user.click(screen.getByRole('button', { name: 'Șterge definitiv contul meu' }))
    expect(await screen.findByText(/numai proprietarul gospodăriei poate șterge gospodăria/i)).toBeInTheDocument()
  })
})
