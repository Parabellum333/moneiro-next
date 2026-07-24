import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { FxConverter } from './FxConverter'
import type { FxEdgeResponse, FxRateProvider } from '../fxService'

const provider: FxRateProvider = {
  async lookup(input) {
    if (input.base === 'EUR' && input.quote === 'USD') {
      return { status: 'ok', rate: '1.1392', base: 'EUR', quote: 'USD', source: 'ECB', rateKind: 'official_reference', requestedDate: input.date, effectiveDate: input.date, staleDays: 0, isReference: true, fxRateId: 'fx-1', provider: 'frankfurter:ECB', warnings: [] } as FxEdgeResponse
    }
    return { status: 'missing_rate', base: input.base, quote: input.quote, source: 'FRANKFURTER_BLEND', requestedDate: input.date }
  },
}

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

describe('FxConverter', () => {
  it('converts and shows the direct/inverse rate, source and disclaimer', async () => {
    render(<FxConverter provider={provider} today="2026-07-24" />)
    await userEvent.click(screen.getByTestId('fx-convert'))
    await waitFor(() => expect(screen.getByTestId('fx-result')).toHaveTextContent('113.92'))
    expect(screen.getByTestId('fx-rate')).toHaveTextContent('1 EUR = 1.1392 USD')
    expect(screen.getByTestId('fx-source')).toHaveTextContent('ECB')
    expect(screen.getByText(/Reference rate\. The bank may apply/)).toBeInTheDocument()
  })

  it('shows a missing state for an uncovered pair', async () => {
    render(<FxConverter provider={provider} today="2026-07-24" />)
    await userEvent.selectOptions(screen.getByTestId('fx-to'), 'MDL')
    await userEvent.click(screen.getByTestId('fx-convert'))
    await waitFor(() => expect(screen.getByText(/No rate found/)).toBeInTheDocument())
  })

  it('swaps the currencies', async () => {
    render(<FxConverter provider={provider} today="2026-07-24" />)
    await userEvent.click(screen.getByTestId('fx-swap'))
    expect(screen.getByTestId('fx-from')).toHaveValue('USD')
    expect(screen.getByTestId('fx-to')).toHaveValue('EUR')
  })
})
