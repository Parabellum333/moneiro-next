import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import i18n from '@/i18n'

const cfg = vi.hoisted(() => ({ configured: false }))

vi.mock('@/lib/env', () => ({
  get isSupabaseConfigured() {
    return cfg.configured
  },
  isProduction: true,
}))

import { ConfigGate } from './ConfigGate'

beforeEach(async () => {
  await i18n.changeLanguage('ro')
})

describe('ConfigGate', () => {
  it('fails safe with a controlled message when config is missing', () => {
    cfg.configured = false
    render(
      <ConfigGate>
        <div>APP</div>
      </ConfigGate>,
    )
    expect(screen.getByText(i18n.t('common:config.title'))).toBeInTheDocument()
    expect(screen.queryByText('APP')).not.toBeInTheDocument()
  })

  it('renders the app when config is present', () => {
    cfg.configured = true
    render(
      <ConfigGate>
        <div>APP</div>
      </ConfigGate>,
    )
    expect(screen.getByText('APP')).toBeInTheDocument()
  })
})
