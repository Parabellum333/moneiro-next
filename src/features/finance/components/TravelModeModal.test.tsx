import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'
import { expectNoA11yViolations } from '@/test/a11y'
import type { AccountView } from '../model'
import { TravelModeModal } from './TravelModeModal'
import { TravelBanner } from '@/features/today/components/TravelBanner'

/** Track C, CI-C7 — starting and stopping travel mode. */

const account = (id: string, currency: string, name: string): AccountView =>
  ({
    id,
    name,
    type: 'checking',
    currency,
    initial_balance: '0',
    institution: null,
    include_in_net_worth: true,
    is_liability: false,
    available_for_spending: true,
    is_archived: false,
    overdraft_limit: null,
    balance: '0',
  }) as AccountView

const accounts = [account('mdl', 'MDL', 'Card MDL'), account('eur', 'EUR', 'Revolut EUR')]

function renderModal(travel: Parameters<typeof TravelModeModal>[0]['travel'] = null) {
  const onStart = vi.fn()
  const onStop = vi.fn()
  const onClose = vi.fn()
  const view = renderWithProviders(
    <TravelModeModal open onClose={onClose} today="2026-10-10" accounts={accounts} travel={travel} onStart={onStart} onStop={onStop} />,
  )
  return { ...view, onStart, onStop, onClose }
}

describe('TravelModeModal', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('starts a trip with a normalized tag, currency, account and return date', () => {
    const { onStart, onClose } = renderModal()
    fireEvent.change(screen.getByLabelText('Trip tag'), { target: { value: 'Roma 2026' } })
    fireEvent.change(screen.getByLabelText('Currency you will spend'), { target: { value: 'EUR' } })
    fireEvent.change(screen.getByLabelText('Account to use'), { target: { value: 'eur' } })
    fireEvent.change(screen.getByLabelText('Back on'), { target: { value: '2026-10-20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start travel mode' }))
    expect(onStart).toHaveBeenCalledWith({ tag: 'roma-2026', currency: 'EUR', accountId: 'eur', until: '2026-10-20' })
    expect(onClose).toHaveBeenCalled()
  })

  it('refuses an empty tag and offers only accounts in the chosen currency', () => {
    const { onStart } = renderModal()
    fireEvent.change(screen.getByLabelText('Currency you will spend'), { target: { value: 'EUR' } })
    const options = Array.from((screen.getByLabelText('Account to use') as HTMLSelectElement).options).map((o) => o.value)
    expect(options).toEqual(['', 'eur'])
    fireEvent.click(screen.getByRole('button', { name: 'Start travel mode' }))
    expect(onStart).not.toHaveBeenCalled()
    expect(screen.getByText(/Enter a tag, choose the currency/)).toBeInTheDocument()
  })

  it('shows the active trip and stops it', () => {
    const { onStop } = renderModal({ tag: 'roma', currency: 'EUR', accountId: null, until: '2026-10-20' })
    expect(screen.getByText(/On: #roma in EUR, until Oct 20, 2026/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Stop travel mode' }))
    expect(onStop).toHaveBeenCalled()
  })

  it('has no blocking accessibility findings', async () => {
    await i18n.changeLanguage('ro')
    const { container } = renderModal()
    await expectNoA11yViolations(container, 'money:travel-mode')
  })
})

describe('TravelBanner', () => {
  it('reminds that new entries carry the trip tag, with a way to stop', async () => {
    await i18n.changeLanguage('en')
    const onStop = vi.fn()
    renderWithProviders(
      <TravelBanner travel={{ tag: 'roma', currency: 'EUR', accountId: null, until: '2026-10-20' }} language="en" onStop={onStop} />,
    )
    expect(screen.getByText('Travel mode: #roma')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Stop travel mode' }))
    expect(onStop).toHaveBeenCalled()
  })
})
