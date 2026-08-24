import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { legalConfig } from '@/features/public/legalConfig'
import { HelpPage } from './HelpPage'

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('Gate 31 Help and support facts', () => {
  it('uses the canonical verified support address without inventing a second channel', () => {
    render(<HelpPage />)
    const support = screen.getByRole('link', { name: legalConfig.contactEmail })
    expect(support).toHaveAttribute('href', `mailto:${legalConfig.contactEmail}`)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('contains factual accessibility guidance in both languages', async () => {
    const { unmount } = render(<HelpPage />)
    expect(
      screen.getByRole('heading', { name: 'Accessibility' }),
    ).toBeInTheDocument()
    unmount()
    await i18n.changeLanguage('ro')
    render(<HelpPage />)
    expect(
      screen.getByRole('heading', { name: 'Accesibilitate' }),
    ).toBeInTheDocument()
  })
})
