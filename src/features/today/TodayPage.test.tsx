import { describe, expect, it, beforeAll, beforeEach, vi } from 'vitest'
import { screen } from '@testing-library/react'
import type { ProfileRow } from '@/lib/supabase/database.types'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'

const holder = vi.hoisted(() => ({
  data: undefined as ProfileRow | undefined,
}))

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: holder.data }),
}))

// No accounts → Today renders the onboarding state.
vi.mock('@/features/finance/useFinance', () => ({
  useAccounts: () => ({ data: [], isLoading: false, isPending: false }),
  useTransactions: () => ({ data: [] }),
  useCategories: () => ({ data: [] }),
}))

import { TodayPage } from './TodayPage'

const profile = (name: string | null): ProfileRow => ({
  id: 'u1',
  display_name: name,
  country_code: 'RO',
  fiscal_residence_country_code: 'RO',
  locale: 'ro-RO',
  base_currency: 'RON',
  timezone: 'Europe/Bucharest',
  simple_mode: false,
  onboarding_completed: true,
  created_at: '',
  updated_at: '',
})

describe('TodayPage', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('ro')
  })
  beforeEach(() => {
    holder.data = undefined
  })

  it('shows the onboarding title and step indicator', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { name: i18n.t('money:today.onboardingTitle') }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('money:today.stepIndicator', { current: 1, total: 3 })),
    ).toBeInTheDocument()
  })

  it('offers only the add-account CTA (no manual transaction, no receipt scan)', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('button', { name: i18n.t('money:today.ctaAddAccount') }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/introdu o tranzacție|enter a transaction/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/scanează|scan a receipt/i)).not.toBeInTheDocument()
  })

  it('shows the neutral greeting when no display name is set', () => {
    holder.data = profile(null)
    renderWithProviders(<TodayPage />)
    expect(screen.getByText(i18n.t('money:today.greetingNeutral'))).toBeInTheDocument()
  })

  it('greets by name only when a display name exists', () => {
    holder.data = profile('Ana')
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByText(i18n.t('money:today.greetingNamed', { name: 'Ana' })),
    ).toBeInTheDocument()
  })

  it('invents no financial figures (no currency or percentage values)', () => {
    const { container } = renderWithProviders(<TodayPage />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/%|RON|EUR|USD|\$|€/)
  })
})
