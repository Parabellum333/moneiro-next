import { describe, expect, it, beforeAll } from 'vitest'
import { screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { TodayPage } from './TodayPage'

describe('TodayPage', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('ro')
  })

  it('shows the onboarding title and step indicator', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { name: i18n.t('today.onboardingTitle') }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(i18n.t('today.stepIndicator', { current: 1, total: 3 })),
    ).toBeInTheDocument()
  })

  it('offers only the add-account CTA (no manual transaction, no receipt scan)', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('button', { name: i18n.t('today.ctaAddAccount') }),
    ).toBeInTheDocument()
    // A transaction cannot exist before an account, and scanning is not wired.
    expect(
      screen.queryByText(/introdu o tranzacție|enter a transaction/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/scanează|scan a receipt/i)).not.toBeInTheDocument()
  })

  it('lists the three onboarding steps and four benefits', () => {
    renderWithProviders(<TodayPage />)
    for (const key of [
      'today.stepAccount',
      'today.stepTransactions',
      'today.stepSafeToSpend',
      'today.benefitBalance',
      'today.benefitAvailable',
      'today.benefitBills',
      'today.benefitGoals',
    ] as const) {
      // getAllByText: some labels (e.g. "Add an account") also appear as a CTA.
      expect(screen.getAllByText(i18n.t(key)).length).toBeGreaterThanOrEqual(1)
    }
  })

  it('invents no financial figures (no currency or percentage values)', () => {
    const { container } = renderWithProviders(<TodayPage />)
    const text = container.textContent ?? ''
    // Step numbers are allowed; fabricated money/percentages are not.
    expect(text).not.toMatch(/%|RON|EUR|USD|\$|€/)
  })
})
