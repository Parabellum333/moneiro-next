import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  data: [] as unknown,
  error: null as Error | null,
  calls: [] as Array<{ name: string; args: Record<string, unknown> }>,
  itemLimit: 0,
  itemRows: [] as unknown[],
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.calls.push({ name, args })
      return Promise.resolve({ data: state.data, error: state.error })
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: (limit: number) => {
              state.itemLimit = limit
              return { returns: () => Promise.resolve({ data: state.itemRows, error: state.error }) }
            },
          }),
        }),
      }),
    }),
  }),
}))

import {
  listReceiptAuditPage,
  listReceiptItems,
  listReceiptsPage,
  receiptAuditCursorAfter,
  receiptCursorAfter,
} from './receiptTransactionService'
import type { ReceiptAuditView, ReceiptView } from './receiptTransactionService'

const receipt = (id: string): ReceiptView => ({
  id, household_id: 'hh', transaction_id: `t-${id}`, image_sha256: 'a'.repeat(64),
  content_fingerprint: `fingerprint-${id}`, merchant: 'Shop', description: null,
  receipt_date: '2026-08-24', receipt_currency: 'RON', receipt_total: '10.0000',
  subtotal: null, tax: null, discount: null, tip: null, account_currency: 'RON',
  account_charge_amount: '10.0000', receipt_exchange_rate: null,
  receipt_exchange_rate_origin: null, receipt_fx_rate_id: null,
  receipt_exchange_rate_date: null, receipt_exchange_rate_provider: null,
  ocr_locale: null, possible_duplicate_confirmed: false, is_archived: false,
  created_by: 'u', created_at: '2026-08-24T12:00:00Z',
})

const audit = (id: string): ReceiptAuditView => ({
  id, event_type: 'edited', actor: 'u', detail: {}, created_at: '2026-08-24T12:00:00Z',
})

describe('Gate 25 receipt page service', () => {
  beforeEach(() => {
    state.data = []
    state.error = null
    state.calls = []
    state.itemLimit = 0
    state.itemRows = []
  })

  it('sends the complete receipt keyset cursor and drops the sentinel', async () => {
    state.data = [receipt('r1'), receipt('r2'), receipt('sentinel')]
    const page = await listReceiptsPage('hh', true, {
      receiptDate: '2026-08-20', createdAt: '2026-08-20T12:00:00Z', id: 'cursor',
    }, 2)
    expect(state.calls[0]).toEqual({ name: 'list_receipts_page', args: {
      p_household_id: 'hh', p_include_archived: true, p_limit: 2,
      p_cursor_receipt_date: '2026-08-20',
      p_cursor_created_at: '2026-08-20T12:00:00Z', p_cursor_id: 'cursor',
    } })
    expect(page).toMatchObject({ rows: [receipt('r1'), receipt('r2')], isTruncated: true, loadedCount: 2 })
  })

  it('uses a separate bounded audit RPC and preserves its cursor', async () => {
    state.data = [audit('a1'), audit('sentinel')]
    const page = await listReceiptAuditPage('hh', 'r1', { createdAt: '2026-08-20T10:00:00Z', id: 'a0' }, 1)
    expect(state.calls[0]).toEqual({ name: 'list_receipt_audit_events_page', args: {
      p_household_id: 'hh', p_receipt_id: 'r1', p_limit: 1,
      p_cursor_created_at: '2026-08-20T10:00:00Z', p_cursor_id: 'a0',
    } })
    expect(page.rows.map((row) => row.id)).toEqual(['a1'])
    expect(page.isTruncated).toBe(true)
  })

  it('derives stable cursors from the last visible row', () => {
    expect(receiptCursorAfter([receipt('r1')])).toEqual({
      receiptDate: '2026-08-24', createdAt: '2026-08-24T12:00:00Z', id: 'r1',
    })
    expect(receiptAuditCursorAfter([audit('a1')])).toEqual({ createdAt: '2026-08-24T12:00:00Z', id: 'a1' })
  })

  it('bounds receipt items at the persisted 200-item contract', async () => {
    state.itemRows = Array.from({ length: 200 }, (_, position) => ({ id: `${position}`, position }))
    await expect(listReceiptItems('r1')).resolves.toHaveLength(200)
    expect(state.itemLimit).toBe(201)
    state.itemRows = Array.from({ length: 201 }, (_, position) => ({ id: `${position}`, position }))
    await expect(listReceiptItems('r1')).rejects.toThrow(/200-item contract/)
  })

  it('does not turn an invalid RPC payload into an empty page', async () => {
    state.data = { rows: [] }
    await expect(listReceiptsPage('hh')).rejects.toThrow(/unexpected shape/)
    await expect(listReceiptAuditPage('hh', 'r1')).rejects.toThrow(/unexpected shape/)
  })
})
