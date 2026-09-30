import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import type { ReceiptDetail, ReceiptView } from './receiptTransactionService'

const state = vi.hoisted(() => ({
  role: 'viewer',
  receipt: {} as Record<string, unknown>,
  items: {} as Record<string, unknown>,
  audit: {} as Record<string, unknown>,
  pages: {} as Record<string, unknown>,
}))

vi.mock('./useReceiptTransactions', () => ({
  useReceipt: () => state.receipt,
  useReceiptItems: () => state.items,
  useReceiptAudit: () => state.audit,
  useReceipts: () => state.pages,
  useUpdateReceiptExpense: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
  useArchiveReceipt: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
  useRestoreReceipt: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false, isError: false }),
}))
vi.mock('@/features/finance/useFinance', () => ({
  useHouseholdRole: () => ({ data: state.role }),
  useCategories: () => ({ data: [], isError: false }),
}))

import { ReceiptDetailModal } from './ReceiptDetailModal'
import { ReceiptsListPage } from './ReceiptsListPage'

const receipt = (txn: ReceiptDetail['txn'] = { status: 'cleared', category_id: null, description: null }): ReceiptDetail => ({
  id: 'r1', household_id: 'hh', transaction_id: 't1', image_sha256: 'a'.repeat(64),
  content_fingerprint: 'fingerprint-r1', merchant: 'Shop', description: null,
  receipt_date: '2026-08-24', receipt_currency: 'RON', receipt_total: '10.0000',
  subtotal: null, tax: null, discount: null, tip: null, account_currency: 'RON',
  account_charge_amount: '10.0000', receipt_exchange_rate: null,
  receipt_exchange_rate_origin: null, receipt_fx_rate_id: null,
  receipt_exchange_rate_date: null, receipt_exchange_rate_provider: null,
  ocr_locale: null, possible_duplicate_confirmed: false, is_archived: false,
  created_by: 'u', created_at: '2026-08-24T12:00:00Z', txn,
})

const pageReceipt = (): ReceiptView => receipt()
const idleItems = () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() })
const idleAudit = () => ({ rows: [], loadedCount: 0, hasNextPage: false, endReached: true, isLoading: false, isError: false, isNextPageError: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), retry: vi.fn() })
const idlePages = () => ({ rows: [], loadedCount: 0, hasNextPage: false, endReached: true, isLoading: false, isError: false, isNextPageError: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), retry: vi.fn() })

function renderDetail() {
  return render(<MemoryRouter><ReceiptDetailModal receiptId="r1" onClose={vi.fn()} /></MemoryRouter>)
}

describe('Gate 25 receipt access and truthful states', () => {
  beforeAll(async () => { await i18n.changeLanguage('en') })
  beforeEach(() => {
    state.role = 'viewer'
    state.receipt = { data: receipt(), isLoading: false, isError: false, refetch: vi.fn() }
    state.items = idleItems()
    state.audit = idleAudit()
    state.pages = idlePages()
  })

  it('keeps viewer detail read-only even though the receipt is visible', () => {
    renderDetail()
    expect(screen.getByText('Shop')).toBeInTheDocument()
    expect(screen.queryByTestId('receipt-edit')).not.toBeInTheDocument()
    expect(screen.queryByTestId('receipt-archive')).not.toBeInTheDocument()
    expect(screen.queryByTestId('receipt-restore')).not.toBeInTheDocument()
  })

  it('offers writer actions only when the linked transaction and items are available', () => {
    state.role = 'member'
    const view = renderDetail()
    expect(screen.getByTestId('receipt-edit')).toBeInTheDocument()
    expect(screen.getByTestId('receipt-archive')).toBeInTheDocument()
    view.unmount()

    state.receipt = { data: receipt(null), isLoading: false, isError: false, refetch: vi.fn() }
    renderDetail()
    expect(screen.getByText(i18n.t('receipts:detail.transactionUnavailable'))).toBeInTheDocument()
    expect(screen.queryByTestId('receipt-edit')).not.toBeInTheDocument()
    expect(screen.queryByTestId('receipt-archive')).not.toBeInTheDocument()
  })

  it('distinguishes loading, failed and not-found receipt reads', () => {
    state.receipt = { data: undefined, isLoading: true, isError: false, refetch: vi.fn() }
    const loading = renderDetail()
    expect(screen.getByLabelText(i18n.t('common:loading'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('receipts:detail.notFound'))).not.toBeInTheDocument()
    loading.unmount()

    state.receipt = { data: undefined, isLoading: false, isError: true, refetch: vi.fn() }
    const failed = renderDetail()
    expect(screen.getByText(i18n.t('receipts:detail.loadError'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('receipts:detail.notFound'))).not.toBeInTheDocument()
    failed.unmount()

    state.receipt = { data: null, isLoading: false, isError: false, refetch: vi.fn() }
    renderDetail()
    expect(screen.getByText(i18n.t('receipts:detail.notFound'))).toBeInTheDocument()
  })

  it('reports item and history failures instead of presenting partial detail as complete', () => {
    state.items = { data: undefined, isLoading: false, isError: true, refetch: vi.fn() }
    state.audit = { ...idleAudit(), isError: true }
    renderDetail()
    expect(screen.getByText(i18n.t('receipts:detail.itemsError'))).toBeInTheDocument()
    expect(screen.getByText(i18n.t('receipts:detail.auditError'))).toBeInTheDocument()
  })

  it('keeps loaded list rows visible when only the next page fails', () => {
    state.pages = { ...idlePages(), rows: [pageReceipt()], loadedCount: 1, hasNextPage: true, isNextPageError: true }
    render(<MemoryRouter><ReceiptsListPage /></MemoryRouter>)
    expect(screen.getByText('Shop')).toBeInTheDocument()
    expect(screen.getByText(i18n.t('receipts:list.loadMoreError'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('receipts:list.empty'))).not.toBeInTheDocument()
  })

  it('does not render a failed first page as an empty receipt household', () => {
    state.pages = { ...idlePages(), isError: true }
    render(<MemoryRouter><ReceiptsListPage /></MemoryRouter>)
    expect(screen.getByText(i18n.t('common:loadError'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('receipts:list.empty'))).not.toBeInTheDocument()
  })
})
