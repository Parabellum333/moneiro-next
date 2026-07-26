import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { forwardRef, useImperativeHandle } from 'react'

const authServiceMock = vi.hoisted(() => ({
  requestPasswordReset: vi.fn().mockResolvedValue({ errorKey: null }),
}))
const envHolder = vi.hoisted(() => ({ captchaEnabled: false }))
const captchaHolder = vi.hoisted(() => ({ resetSpy: vi.fn() }))

vi.mock('../authService', () => ({ authService: authServiceMock }))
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

import { ForgotPasswordPage } from './ForgotPasswordPage'

async function fillAndSubmit(container: HTMLElement) {
  const email = container.querySelector('input[type="email"]') as HTMLInputElement
  await userEvent.type(email, 'someone@example.test')
  await userEvent.click(screen.getByRole('button', { name: /Trimite linkul|Send the link/i }))
}

beforeEach(() => {
  authServiceMock.requestPasswordReset.mockClear()
  captchaHolder.resetSpy.mockClear()
  envHolder.captchaEnabled = false
})

describe('ForgotPasswordPage — neutral messaging (anti-enumeration)', () => {
  it('always shows the same neutral confirmation regardless of whether the address exists', async () => {
    const { container } = render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)
    await fillAndSubmit(container)
    await waitFor(() => expect(authServiceMock.requestPasswordReset).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: /Trimite linkul|Send the link/i })).not.toBeInTheDocument()
  })
})

describe('ForgotPasswordPage — CAPTCHA gate', () => {
  it('disabled: no widget rendered, behavior unchanged', async () => {
    envHolder.captchaEnabled = false
    const { container } = render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)
    expect(screen.queryByText('solve-captcha')).not.toBeInTheDocument()

    await fillAndSubmit(container)
    await waitFor(() => expect(authServiceMock.requestPasswordReset).toHaveBeenCalledTimes(1))
    expect(authServiceMock.requestPasswordReset).toHaveBeenCalledWith('someone@example.test', undefined)
  })

  it('enabled, no token solved: the reset email is never requested', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)

    await fillAndSubmit(container)

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(authServiceMock.requestPasswordReset).not.toHaveBeenCalled()
  })

  it('enabled, valid token: the exact token is transmitted, then the widget is reset', async () => {
    envHolder.captchaEnabled = true
    const { container } = render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)

    await userEvent.click(screen.getByText('solve-captcha'))
    await fillAndSubmit(container)

    await waitFor(() => expect(authServiceMock.requestPasswordReset).toHaveBeenCalledTimes(1))
    expect(authServiceMock.requestPasswordReset).toHaveBeenCalledWith(
      'someone@example.test',
      'mock-captcha-token',
    )
    expect(captchaHolder.resetSpy).toHaveBeenCalledTimes(1)
  })
})
