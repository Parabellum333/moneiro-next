import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

/**
 * Gate 7a.1 — §5: direct-route behavior for `/app/documents` in both
 * `receiptScanEnabled` states, without changing the flag's own behavior.
 * `receiptScanEnabled` is a plain module-level constant read once by
 * `env.ts` in the real app; mocked here (via a getter, so each test can set
 * a different value) purely to make both branches of `DocumentsPage.tsx`'s
 * own existing logic directly testable.
 */
const state = vi.hoisted(() => ({ receiptScanEnabled: false }))
vi.mock('@/lib/env', () => ({
  get receiptScanEnabled() {
    return state.receiptScanEnabled
  },
}))
vi.mock('@/features/receipts/txn/ReceiptsListPage', () => ({
  ReceiptsListPage: () => <div data-testid="receipts-list-page-stub" />,
}))

// Import after the mocks are registered.
import { DocumentsPage } from './DocumentsPage'

describe('DocumentsPage direct-route behavior — receiptScanEnabled=false', () => {
  it('renders the PagePlaceholder, not the real receipts list', () => {
    state.receiptScanEnabled = false
    render(<DocumentsPage />)
    expect(screen.queryByTestId('receipts-list-page-stub')).not.toBeInTheDocument()
  })
})

describe('DocumentsPage direct-route behavior — receiptScanEnabled=true', () => {
  it('renders the real receipts list, not a placeholder', () => {
    state.receiptScanEnabled = true
    render(<DocumentsPage />)
    expect(screen.getByTestId('receipts-list-page-stub')).toBeInTheDocument()
  })
})
