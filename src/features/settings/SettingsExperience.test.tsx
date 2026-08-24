import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import { legalConfig } from '@/features/public/legalConfig'
import { SettingsExperience, SettingsProfileError } from './SettingsExperience'

const slot = (name: string) => <div>{name}</div>

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

describe('Gate 31 Settings experience contract', () => {
  it('renders exactly the seven owner-approved groups in their locked order', () => {
    const { container } = render(
      <MemoryRouter>
        <SettingsExperience
          profile={slot('profile slot')}
          regionLanguage={slot('region slot')}
          displayMode={slot('mode slot')}
          planBilling={slot('plan slot')}
          privacySecurity={slot('privacy slot')}
        />
      </MemoryRouter>,
    )

    expect(
      [...container.querySelectorAll('[data-settings-group]')].map((node) =>
        node.getAttribute('data-settings-group'),
      ),
    ).toEqual([
      'profile',
      'region-language',
      'display-mode',
      'plan-billing',
      'privacy-security',
      'help-support',
      'legal-about',
    ])
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(7)
  })

  it('closes Settings reachability with real Help, support and legal links', () => {
    render(
      <MemoryRouter>
        <SettingsExperience
          profile={slot('profile slot')}
          regionLanguage={slot('region slot')}
          displayMode={slot('mode slot')}
          planBilling={slot('plan slot')}
          privacySecurity={slot('privacy slot')}
        />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Open Help' })).toHaveAttribute(
      'href',
      '/app/help',
    )
    expect(
      screen.getByRole('link', { name: legalConfig.contactEmail }),
    ).toHaveAttribute('href', `mailto:${legalConfig.contactEmail}`)
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute(
      'href',
      '/terms',
    )
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute(
      'href',
      '/privacy',
    )
    expect(screen.getByRole('link', { name: 'Refund' })).toHaveAttribute(
      'href',
      '/refund',
    )
  })

  it('renders the same exact group structure in Romanian', async () => {
    await i18n.changeLanguage('ro')
    const { container } = render(
      <MemoryRouter>
        <SettingsExperience
          profile={slot('profil')}
          regionLanguage={slot('regiune')}
          displayMode={slot('mod')}
          planBilling={slot('plan')}
          privacySecurity={slot('confidențialitate')}
        />
      </MemoryRouter>,
    )
    expect(container.querySelectorAll('[data-settings-group]')).toHaveLength(7)
    expect(
      screen.getByRole('heading', { name: 'Ajutor și suport' }),
    ).toBeInTheDocument()
  })
})

describe('truthful profile failure', () => {
  it('shows a generic retryable error without exposing the underlying failure', async () => {
    const onRetry = vi.fn()
    render(<SettingsProfileError retrying={false} onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(/database exploded/i)).toBeNull()
    await userEvent.click(screen.getByRole('button'))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
