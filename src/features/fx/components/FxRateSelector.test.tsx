import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { FxRateSelector } from './FxRateSelector'
import type { FxEdgeResponse, FxRateProvider } from '../fxService'

const provider: FxRateProvider = {
  async lookup(input): Promise<FxEdgeResponse> {
    return { status: 'ok', rate: '1.1392', base: input.base, quote: input.quote, source: 'ECB', rateKind: 'official_reference', requestedDate: input.date, effectiveDate: input.date, staleDays: 0, isReference: true, fxRateId: 'fx-1', provider: 'frankfurter:ECB', warnings: [] }
  },
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('FxRateSelector', () => {
  it('emits the reference rate + provenance, and shows the disclaimer', async () => {
    const onChange = vi.fn()
    render(<FxRateSelector base="EUR" quote="USD" date="2026-07-24" provider={provider} onChange={onChange} />)
    await waitFor(() => expect(screen.getByTestId('fx-selector-rate')).toHaveTextContent('1 EUR = 1.1392 USD'))
    expect(screen.getByText(/Reference rate\./)).toBeInTheDocument()
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ rate: '1.1392', origin: 'ECB', fxRateId: 'fx-1' })),
    )
  })

  it('emits a BANK_ACTUAL rate with no snapshot when the bank rate is entered', async () => {
    const onChange = vi.fn()
    render(<FxRateSelector base="EUR" quote="USD" date="2026-07-24" provider={provider} onChange={onChange} />)
    await userEvent.selectOptions(screen.getByTestId('fx-rate-mode'), 'bank')
    await userEvent.type(screen.getByTestId('fx-manual-rate'), '1.15')
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ rate: '1.15', origin: 'BANK_ACTUAL' }),
    )
  })

  it('emits a MANUAL rate', async () => {
    const onChange = vi.fn()
    render(<FxRateSelector base="EUR" quote="USD" date="2026-07-24" provider={provider} onChange={onChange} />)
    await userEvent.selectOptions(screen.getByTestId('fx-rate-mode'), 'manual')
    await userEvent.type(screen.getByTestId('fx-manual-rate'), '1.20')
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ rate: '1.20', origin: 'MANUAL' }))
  })
})
