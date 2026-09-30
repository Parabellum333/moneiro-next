import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { SettingsPage } from './SettingsPage'

const state = vi.hoisted(() => ({
  refetch: vi.fn(),
  profile: {
    isError: true,
    isLoading: false,
    isPending: false,
    data: undefined,
    error: new Error('database exploded — private detail'),
  },
}))

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ ...state.profile, refetch: state.refetch }),
  useUpdateProfile: () => ({ mutate: vi.fn(), isPending: false }),
}))

beforeEach(async () => {
  state.refetch.mockReset().mockResolvedValue(undefined)
  state.profile.isError = true
  state.profile.isLoading = false
  state.profile.isPending = false
  state.profile.data = undefined
  await i18n.changeLanguage('en')
})

describe('SettingsPage profile query states', () => {
  it('renders a retryable error instead of a permanent loader', async () => {
    render(<SettingsPage />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(/database exploded/i)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(state.refetch).toHaveBeenCalledOnce()
  })

  it('keeps a genuine pending profile in the loading state', () => {
    state.profile.isError = false
    state.profile.isLoading = true
    state.profile.isPending = true
    render(<SettingsPage />)
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
