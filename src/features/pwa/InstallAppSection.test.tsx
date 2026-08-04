import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

function stubNavigator(ua: string, maxTouchPoints: number, standalone?: boolean) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
  Object.defineProperty(window.navigator, 'standalone', { value: standalone, configurable: true })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('InstallAppSection — Settings surface', () => {
  it('renders nothing at all (no empty Card) when installation is not currently an option', async () => {
    stubNavigator('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/121', 0, undefined)
    vi.resetModules()
    const { InstallAppSection } = await import('./InstallAppSection')
    const { container } = render(<InstallAppSection />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a Card with the install CTA on iOS', async () => {
    stubNavigator('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 5, undefined)
    vi.resetModules()
    const { InstallAppSection } = await import('./InstallAppSection')
    render(<InstallAppSection />)
    expect(screen.getByRole('heading', { name: 'Install app' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument()
  })
})
