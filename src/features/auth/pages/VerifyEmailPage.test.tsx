import { describe, expect, it, vi, beforeEach } from 'vitest'
import { forwardRef, useImperativeHandle } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'

const authServiceMock = vi.hoisted(() => ({
  resendVerification: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const authHolder = vi.hoisted(() => ({
  status: 'unauthenticated' as 'unauthenticated' | 'authenticated',
}))
const envHolder = vi.hoisted(() => ({ captchaEnabled: false }))
const captchaHolder = vi.hoisted(() => ({ resetSpy: vi.fn() }))

vi.mock('../authService', () => ({ authService: authServiceMock }))
vi.mock('../AuthProvider', () => ({ useAuth: () => authHolder }))
vi.mock('@/lib/env', () => ({
  get captchaEnabled() {
    return envHolder.captchaEnabled
  },
  turnstileSiteKey: 'test-site-key',
}))
// Security Gate 5S.7b — mirrors SignUpPage.test.tsx's own mock. Widget-internal
// guarantees (missing site key / script-or-network error / expiry all fail
// closed, token never persisted anywhere) are TurnstileWidget's own concern,
// exhaustively covered in TurnstileWidget.test.tsx and reused here UNCHANGED
// (no second widget implementation) — these tests only prove VerifyEmailPage
// wires the (real) widget correctly: no token, for ANY reason, blocks resend.
vi.mock('../components/TurnstileWidget', () => ({
  TurnstileWidget: forwardRef(function MockTurnstileWidget(
    props: { onToken: (token: string | null) => void },
    ref,
  ) {
    useImperativeHandle(ref, () => ({ reset: captchaHolder.resetSpy }))
    return (
      <div>
        <button type="button" onClick={() => props.onToken('mock-captcha-token')}>
          solve-captcha
        </button>
        {/* Simulates the widget's own expired-callback / error-callback — both
            clear the token from this page's perspective, exactly like never
            having solved it at all. */}
        <button type="button" onClick={() => props.onToken(null)}>
          clear-captcha
        </button>
      </div>
    )
  }),
}))

import { VerifyEmailPage } from './VerifyEmailPage'

function renderAt(email = 'user@example.test') {
  return render(
    <MemoryRouter
      initialEntries={[{ pathname: '/auth/verify-email', state: { email } }]}
    >
      <VerifyEmailPage />
    </MemoryRouter>,
  )
}

function resendButton() {
  return screen.getByRole('button', { name: /Resend email|Retrimite emailul/i })
}

beforeEach(async () => {
  authServiceMock.resendVerification.mockClear()
  authServiceMock.resendVerification.mockResolvedValue({ errorKey: null })
  authHolder.status = 'unauthenticated'
  envHolder.captchaEnabled = false
  captchaHolder.resetSpy.mockClear()
  await i18n.changeLanguage('en')
})

describe('VerifyEmailPage — CAPTCHA gate (5S.7b)', () => {
  it('required test 1: CAPTCHA disabled — no widget rendered, resend sends no captchaToken', async () => {
    renderAt()
    expect(screen.queryByText('solve-captcha')).not.toBeInTheDocument()

    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(authServiceMock.resendVerification).toHaveBeenCalledTimes(1),
    )
    expect(authServiceMock.resendVerification).toHaveBeenCalledWith(
      'user@example.test',
      undefined,
    )
  })

  it('required test 2 & 4: CAPTCHA enabled, valid token — transmitted exactly, exactly one call', async () => {
    envHolder.captchaEnabled = true
    renderAt()

    await userEvent.click(screen.getByText('solve-captcha'))
    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(authServiceMock.resendVerification).toHaveBeenCalledTimes(1),
    )
    expect(authServiceMock.resendVerification).toHaveBeenCalledWith(
      'user@example.test',
      'mock-captcha-token',
    )
  })

  it('required test 3: CAPTCHA enabled, no token solved — zero resend calls', async () => {
    envHolder.captchaEnabled = true
    renderAt()

    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText('Please complete the verification challenge.'),
      ).toBeInTheDocument(),
    )
    expect(authServiceMock.resendVerification).not.toHaveBeenCalled()
  })

  it('required test 5: the token never appears in the URL, storage, or console across a full solve → resend → reset lifecycle', async () => {
    envHolder.captchaEnabled = true
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    const consoleSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'warn').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
      vi.spyOn(console, 'info').mockImplementation(() => {}),
    ]

    renderAt()
    await userEvent.click(screen.getByText('solve-captcha'))
    await userEvent.click(resendButton())
    await waitFor(() =>
      expect(authServiceMock.resendVerification).toHaveBeenCalledTimes(1),
    )

    expect(window.location.href).not.toContain('mock-captcha-token')
    for (const call of setItemSpy.mock.calls) {
      expect(String(call[1])).not.toContain('mock-captcha-token')
    }
    for (const spy of consoleSpies) {
      for (const call of spy.mock.calls) {
        expect(call.join(' ')).not.toContain('mock-captcha-token')
      }
    }
    consoleSpies.forEach((s) => s.mockRestore())
  })

  it('required test 6: a successful resend resets the widget', async () => {
    envHolder.captchaEnabled = true
    authServiceMock.resendVerification.mockResolvedValue({ errorKey: null })
    renderAt()

    await userEvent.click(screen.getByText('solve-captcha'))
    await userEvent.click(resendButton())

    await waitFor(() => expect(captchaHolder.resetSpy).toHaveBeenCalledTimes(1))
  })

  it('required test 7: a Supabase error still resets the widget (not only on success)', async () => {
    envHolder.captchaEnabled = true
    authServiceMock.resendVerification.mockResolvedValue({
      errorKey: 'auth:errors.rateLimited',
    })
    renderAt()

    await userEvent.click(screen.getByText('solve-captcha'))
    await userEvent.click(resendButton())

    await waitFor(() => expect(captchaHolder.resetSpy).toHaveBeenCalledTimes(1))
  })

  it('required test 8: an expired token is invalidated — resend is blocked again until re-solved', async () => {
    envHolder.captchaEnabled = true
    renderAt()

    await userEvent.click(screen.getByText('solve-captcha'))
    await userEvent.click(screen.getByText('clear-captcha')) // simulates expiry

    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText('Please complete the verification challenge.'),
      ).toBeInTheDocument(),
    )
    expect(authServiceMock.resendVerification).not.toHaveBeenCalled()
  })

  it('required test 9: a widget error (never produces a token) fails closed', async () => {
    envHolder.captchaEnabled = true
    renderAt()

    // The widget's own error-callback clears the token — same observable
    // effect as never solving; TurnstileWidget.test.tsx proves the widget
    // itself reaches this state on a script/network failure.
    await userEvent.click(screen.getByText('clear-captcha'))
    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText('Please complete the verification challenge.'),
      ).toBeInTheDocument(),
    )
    expect(authServiceMock.resendVerification).not.toHaveBeenCalled()
  })

  it('required test 10: a missing site key (widget never issues a token) fails closed', async () => {
    envHolder.captchaEnabled = true
    renderAt()

    // TurnstileWidget itself renders a configuration-error Alert and never
    // calls onToken when the site key is missing (see TurnstileWidget.test.tsx,
    // "fails closed with a configuration-error message when the site key is
    // missing"); from this page's perspective that is indistinguishable from
    // "no token yet" — resend must still be blocked.
    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText('Please complete the verification challenge.'),
      ).toBeInTheDocument(),
    )
    expect(authServiceMock.resendVerification).not.toHaveBeenCalled()
  })

  it('required test 11: a double click while a resend is in flight only calls Auth once', async () => {
    let resolveResend: (() => void) | undefined
    authServiceMock.resendVerification.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveResend = () => resolve({ errorKey: null })
        }),
    )
    renderAt()

    const button = resendButton()
    await userEvent.click(button)
    await userEvent.click(button)
    await userEvent.click(button)

    expect(authServiceMock.resendVerification).toHaveBeenCalledTimes(1)
    resolveResend?.()
    await waitFor(() => expect(button).not.toBeDisabled())
  })

  it('required test 12: a captcha_failed response shows the safe, translated message — never raw JSON', async () => {
    authServiceMock.resendVerification.mockResolvedValue({
      errorKey: 'auth:errors.captchaFailed',
    })
    renderAt()

    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText(/verification failed|verificarea a eșuat/i),
      ).toBeInTheDocument(),
    )
    expect(document.body.textContent).not.toContain('{')
  })

  it('required test 13: a rate-limit response shows a neutral message — never raw JSON', async () => {
    authServiceMock.resendVerification.mockResolvedValue({
      errorKey: 'auth:errors.rateLimited',
    })
    renderAt()

    await userEvent.click(resendButton())

    await waitFor(() =>
      expect(
        screen.getByText(/too many attempts|prea multe încercări/i),
      ).toBeInTheDocument(),
    )
    expect(document.body.textContent).not.toContain('{')
  })

  it('required test 14: renders in Romanian when the active language is Romanian', async () => {
    envHolder.captchaEnabled = true
    await i18n.changeLanguage('ro')
    renderAt()

    expect(
      screen.getByRole('button', { name: 'Retrimite emailul' }),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retrimite emailul' }))
    await waitFor(() =>
      expect(
        screen.getByText('Te rugăm să completezi verificarea.'),
      ).toBeInTheDocument(),
    )
  })
})
