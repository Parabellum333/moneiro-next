import { describe, expect, it, beforeAll } from 'vitest'
import { screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { TodayPage } from './TodayPage'

describe('TodayPage', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('ro')
  })

  it('shows the honest empty state with both primary actions', () => {
    renderWithProviders(<TodayPage />)
    expect(
      screen.getByRole('heading', { name: i18n.t('today.greeting') }),
    ).toBeInTheDocument()
    expect(screen.getByText(i18n.t('today.emptyTitle'))).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: i18n.t('today.addAccount') }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: i18n.t('today.scanReceipt') }),
    ).toBeInTheDocument()
  })

  it('presents no invented figures (no currency or percentage values)', () => {
    const { container } = renderWithProviders(<TodayPage />)
    const text = container.textContent ?? ''
    // Guard against demo data slipping in: no digits, no %, no currency codes.
    expect(text).not.toMatch(/\d/)
    expect(text).not.toMatch(/%|RON|EUR|USD|\$|€/)
  })
})
