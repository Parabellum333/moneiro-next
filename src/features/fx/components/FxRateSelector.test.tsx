import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test/render'

// t returns its key so assertions are language-independent.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}))

const fxState = vi.hoisted(() => ({
  status: 'ready',
  conversion: {
    rate: '4.9700',
    origin: 'NBM',
    fxRateId: 'rate-1',
    provider: 'BNM',
    effectiveDate: '2026-08-18',
  },
}))

vi.mock('../useFxConversion', () => ({
  useFxConversion: () => ({
    state: { status: fxState.status, conversion: fxState.conversion },
    convert: vi.fn(),
  }),
}))

import { FxRateSelector } from './FxRateSelector'

function renderSelector(lockReference?: boolean) {
  const onChange = vi.fn()
  renderWithProviders(
    <FxRateSelector base="EUR" quote="RON" date="2026-08-18" onChange={onChange} lockReference={lockReference} />,
  )
  return { onChange }
}

describe('FxRateSelector — Gate 35 reference lock', () => {
  it('hides the source choice and emits the reference rate when locked', async () => {
    const { onChange } = renderSelector(true)

    expect(screen.queryByTestId('fx-rate-mode')).toBeNull()
    expect(screen.queryByTestId('fx-manual-rate')).toBeNull()

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ rate: '4.9700', origin: 'NBM' }),
      ),
    )
  })

  it('keeps the full source choice unlocked by default', async () => {
    const { onChange } = renderSelector()

    expect(screen.getByTestId('fx-rate-mode')).toBeInTheDocument()

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ rate: '4.9700', origin: 'NBM' }),
      ),
    )
  })

  it('emits a manual origin after switching to manual when unlocked', async () => {
    const { onChange } = renderSelector()

    fireEvent.change(screen.getByTestId('fx-rate-mode'), {
      target: { value: 'manual' },
    })
    fireEvent.change(screen.getByTestId('fx-manual-rate'), {
      target: { value: '4.95' },
    })

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ rate: '4.95', origin: 'MANUAL' }),
      ),
    )
  })
})
