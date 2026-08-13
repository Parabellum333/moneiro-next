import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { FxConverter } from './FxConverter'
import type { FxEdgeResponse, FxRateProvider } from '../fxService'

const mockUseProfile = vi.fn<() => { data: { timezone: string } | undefined; isLoading: boolean }>(() => ({ data: { timezone: 'UTC' }, isLoading: false }))
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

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

describe('FxConverter — Premium 1.0 Gate 1d (date defaults from profile timezone when no `today` override is given)', () => {
  beforeEach(() => {
    mockUseProfile.mockReset().mockReturnValue({ data: { timezone: 'UTC' }, isLoading: false })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('defaults the date to the household reporting day from profiles.timezone, not the raw UTC/browser day — this is the real FxConverterPage path (no `today` prop)', () => {
    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    render(<FxConverter provider={provider} />)

    // 11:00 UTC on 2026-06-15 is already 2026-06-16 in Pacific/Kiritimati (UTC+14).
    expect(screen.getByTestId('fx-date')).toHaveValue('2026-06-16')
  })

  it('the default date remains fully editable', () => {
    render(<FxConverter provider={provider} />)
    fireEvent.change(screen.getByTestId('fx-date'), { target: { value: '2020-03-15' } })
    expect(screen.getByTestId('fx-date')).toHaveValue('2020-03-15')
  })

  it('self-corrects the untouched default once the profile finishes loading', async () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    const { rerender } = render(<FxConverter provider={provider} />)
    expect(screen.getByTestId('fx-date')).toHaveValue('2026-06-15')

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<FxConverter provider={provider} />)
    await waitFor(() => expect(screen.getByTestId('fx-date')).toHaveValue('2026-06-16'))
  })

  it('never overwrites the date once the user has edited it, even if the profile resolves afterwards', () => {
    const { rerender } = render(<FxConverter provider={provider} />)
    fireEvent.change(screen.getByTestId('fx-date'), { target: { value: '2020-01-01' } })

    mockUseProfile.mockReturnValue({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false })
    rerender(<FxConverter provider={provider} />)
    expect(screen.getByTestId('fx-date')).toHaveValue('2020-01-01')
  })

  it('the conversion query uses the currently selected date, not a re-derived one', async () => {
    const user = userEvent.setup({ delay: null })
    const lookup = vi.fn(provider.lookup)
    render(<FxConverter provider={{ lookup }} />)

    fireEvent.change(screen.getByTestId('fx-date'), { target: { value: '2020-01-01' } })
    await user.click(screen.getByTestId('fx-convert'))

    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(1))
    expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ date: '2020-01-01' }))
  })
})
