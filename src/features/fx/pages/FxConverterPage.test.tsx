import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import { FxConverterPage } from './FxConverterPage'

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ data: { timezone: 'Pacific/Kiritimati' }, isLoading: false }),
}))

describe('FxConverterPage — Premium 1.0 Gate 1d (real production path, no `today` override)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders FxConverter with the date defaulted from the household timezone, not the raw UTC/browser day', () => {
    render(
      <MemoryRouter>
        <FxConverterPage />
      </MemoryRouter>,
    )

    // 11:00 UTC on 2026-06-15 is already 2026-06-16 in Pacific/Kiritimati (UTC+14).
    expect(screen.getByTestId('fx-date')).toHaveValue('2026-06-16')
  })
})
