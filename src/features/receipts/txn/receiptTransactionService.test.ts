import { beforeEach, describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({ calls: [] as { fn: string; args: Record<string, unknown> }[] }))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.calls.push({ fn, args })
      return Promise.resolve({ data: { receipt_id: 'r1', transaction_id: 't1', duplicate: 'none' }, error: null })
    },
  }),
}))

import { recordReceiptExpense } from './receiptTransactionService'
import type { RecordReceiptInput } from './receiptTransactionService'

function base(): RecordReceiptInput {
  return {
    clientRequestId: 'req-1', accountId: 'acc', categoryId: 'cat', status: 'cleared', note: null,
    merchant: 'Shop', description: null, receiptDate: '2026-07-20', receiptCurrency: 'MDL', receiptTotal: '100.00',
    subtotal: null, tax: null, discount: null, tip: null,
    charge: { chargeAmount: '100.00', rate: '1', origin: 'IDENTITY' }, accountDecimals: 2,
    imageSha256: 'a'.repeat(64), contentFingerprint: 'shop|2026-07-20|MDL|100.00', ocrLocale: 'ro',
    possibleDuplicateConfirmed: false, items: [{ description: 'x', quantity: '', unitPrice: '', lineTotal: '100' }],
  }
}

describe('recordReceiptExpense — RPC param mapping', () => {
  beforeEach(() => { captured.calls = [] })

  it('identity: sends null rate/origin and no fx snapshot', async () => {
    await recordReceiptExpense(base())
    const a = captured.calls[0]!.args
    expect(a.p_receipt_rate).toBeNull()
    expect(a.p_receipt_rate_origin).toBeNull()
    expect(a.p_receipt_fx_rate_id).toBeNull()
    expect(a.p_account_charge_amount).toBe('100.00')
    expect((a.p_items as unknown[]).length).toBe(1)
  })

  it('provider (ECB): links the fx snapshot + effective date + provider', async () => {
    await recordReceiptExpense({ ...base(), receiptCurrency: 'EUR', charge: { chargeAmount: '1997.00', rate: '19.97', origin: 'ECB', fxRateId: 'fx-9', provider: 'frankfurter:ECB', effectiveDate: '2026-07-20' } })
    const a = captured.calls[0]!.args
    expect(a.p_receipt_rate).toBe('19.97')
    expect(a.p_receipt_rate_origin).toBe('ECB')
    expect(a.p_receipt_fx_rate_id).toBe('fx-9')
    expect(a.p_receipt_rate_date).toBe('2026-07-20')
    expect(a.p_receipt_provider).toBe('frankfurter:ECB')
  })

  it('bank/manual: sends the rate but never an fx snapshot', async () => {
    await recordReceiptExpense({ ...base(), receiptCurrency: 'EUR', charge: { chargeAmount: '2010.00', rate: '20.1', origin: 'BANK_ACTUAL', fxRateId: 'should-be-dropped' } })
    let a = captured.calls[0]!.args
    expect(a.p_receipt_rate_origin).toBe('BANK_ACTUAL')
    expect(a.p_receipt_fx_rate_id).toBeNull()
    expect(a.p_receipt_provider).toBeNull()

    await recordReceiptExpense({ ...base(), receiptCurrency: 'EUR', charge: { chargeAmount: '2000.00', rate: '20', origin: 'MANUAL' } })
    a = captured.calls[1]!.args
    expect(a.p_receipt_rate_origin).toBe('MANUAL')
    expect(a.p_receipt_fx_rate_id).toBeNull()
  })

  it('passes optional account→base provenance through to the transaction', async () => {
    await recordReceiptExpense({ ...base(), baseRate: '1.1', baseRateOrigin: 'ECB', baseFxRateId: 'fx-b', baseRateDate: '2026-07-20', baseProvider: 'frankfurter:ECB' })
    const a = captured.calls[0]!.args
    expect(a.p_base_rate).toBe('1.1')
    expect(a.p_base_rate_origin).toBe('ECB')
    expect(a.p_base_fx_rate_id).toBe('fx-b')
  })
})
