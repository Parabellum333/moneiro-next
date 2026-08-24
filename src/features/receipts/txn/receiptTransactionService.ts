import { getSupabaseClient } from '@/lib/supabase/client'
import { bounded } from '@/features/reconciliation/queryScope'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import type { ReceiptChargeChoice, ReceiptItemDraft } from './receiptModel'

/**
 * Etapa 4C — data access for verified receipts. Writes go ONLY through the
 * atomic, idempotent RPCs (record/update/archive/restore); reads select money as
 * text (lossless decimal strings). The photo and raw OCR are never sent — only
 * the confirmed structured fields, the line items, the image hash and the
 * fingerprint.
 */

const RECEIPT_SELECT =
  'id, household_id, transaction_id, image_sha256, content_fingerprint, merchant, description, ' +
  'receipt_date, receipt_currency, receipt_total::text, subtotal::text, tax::text, discount::text, tip::text, ' +
  'account_currency, account_charge_amount::text, receipt_exchange_rate::text, receipt_exchange_rate_origin, ' +
  'receipt_fx_rate_id, receipt_exchange_rate_date, receipt_exchange_rate_provider, ocr_locale, ' +
  'possible_duplicate_confirmed, is_archived, created_by, created_at'

export interface ReceiptView {
  id: string
  household_id: string
  transaction_id: string
  image_sha256: string
  content_fingerprint: string
  merchant: string | null
  description: string | null
  receipt_date: string
  receipt_currency: string
  receipt_total: string
  subtotal: string | null
  tax: string | null
  discount: string | null
  tip: string | null
  account_currency: string
  account_charge_amount: string
  receipt_exchange_rate: string | null
  receipt_exchange_rate_origin: string | null
  receipt_fx_rate_id: string | null
  receipt_exchange_rate_date: string | null
  receipt_exchange_rate_provider: string | null
  ocr_locale: string | null
  possible_duplicate_confirmed: boolean
  is_archived: boolean
  created_by: string
  created_at: string
}

export interface ReceiptItemView {
  id: string
  position: number
  description: string
  quantity: string | null
  unit_price: string | null
  line_total: string | null
}

export interface ReceiptAuditView {
  id: string
  event_type: string
  actor: string
  detail: unknown
  created_at: string
}

export const RECEIPTS_PAGE_LIMIT = 100
export const RECEIPT_AUDIT_PAGE_LIMIT = 50
export const RECEIPT_ITEM_LIMIT = 200

export interface ReceiptCursor {
  receiptDate: string
  createdAt: string
  id: string
}

export interface ReceiptAuditCursor {
  createdAt: string
  id: string
}

/** Everything needed to record a verified receipt as an expense. */
export interface RecordReceiptInput {
  clientRequestId: string
  accountId: string
  categoryId: string | null
  status: 'pending' | 'cleared'
  note: string | null
  merchant: string | null
  description: string | null
  receiptDate: string
  receiptCurrency: string
  receiptTotal: string
  subtotal: string | null
  tax: string | null
  discount: string | null
  tip: string | null
  /** The account charge (transaction amount) + receipt→account provenance. */
  charge: ReceiptChargeChoice
  accountDecimals: number
  /** Optional account→base provenance (3C.6) when the account ≠ household base. */
  baseRate?: string | null
  baseRateOrigin?: string | null
  baseFxRateId?: string | null
  baseRateDate?: string | null
  baseProvider?: string | null
  imageSha256: string
  contentFingerprint: string
  ocrLocale: string | null
  possibleDuplicateConfirmed: boolean
  items: ReceiptItemDraft[]
}

export interface RecordReceiptResult {
  receiptId: string
  transactionId: string
  duplicate: 'none' | 'exact' | 'idempotent'
}

function itemsJson(items: ReceiptItemDraft[]): { description: string; quantity: string; unit_price: string; line_total: string }[] {
  return items
    .filter((i) => i.description.trim().length > 0)
    .slice(0, 200)
    .map((i) => ({ description: i.description.trim().slice(0, 200), quantity: i.quantity, unit_price: i.unitPrice, line_total: i.lineTotal }))
}

const isProviderOrigin = (o: string) => o === 'NBM' || o === 'ECB' || o === 'FRANKFURTER_BLEND'

export async function recordReceiptExpense(input: RecordReceiptInput): Promise<RecordReceiptResult> {
  const c = input.charge
  const provider = isProviderOrigin(c.origin)
  const { data, error } = await getSupabaseClient().rpc('record_receipt_expense', {
    p_client_request_id: input.clientRequestId,
    p_account_id: input.accountId,
    p_category_id: input.categoryId,
    p_status: input.status,
    p_note: input.note,
    p_merchant: input.merchant,
    p_description: input.description,
    p_receipt_date: input.receiptDate,
    p_receipt_currency: input.receiptCurrency,
    p_receipt_total: input.receiptTotal,
    p_subtotal: input.subtotal,
    p_tax: input.tax,
    p_discount: input.discount,
    p_tip: input.tip,
    p_account_charge_amount: c.chargeAmount,
    p_account_decimals: input.accountDecimals,
    p_receipt_rate: c.origin === 'IDENTITY' ? null : c.rate,
    p_receipt_rate_origin: c.origin === 'IDENTITY' ? null : c.origin,
    p_receipt_fx_rate_id: provider ? (c.fxRateId ?? null) : null,
    p_receipt_rate_date: provider ? (c.effectiveDate ?? null) : null,
    p_receipt_provider: provider ? (c.provider ?? null) : null,
    p_base_rate: input.baseRate ?? null,
    p_base_rate_origin: input.baseRateOrigin ?? null,
    p_base_fx_rate_id: input.baseFxRateId ?? null,
    p_base_rate_date: input.baseRateDate ?? null,
    p_base_provider: input.baseProvider ?? null,
    p_image_sha256: input.imageSha256,
    p_content_fingerprint: input.contentFingerprint,
    p_ocr_locale: input.ocrLocale,
    p_possible_duplicate_confirmed: input.possibleDuplicateConfirmed,
    p_items: itemsJson(input.items),
  })
  if (error) throw error
  const r = data as { receipt_id: string; transaction_id: string; duplicate: RecordReceiptResult['duplicate'] }
  return { receiptId: r.receipt_id, transactionId: r.transaction_id, duplicate: r.duplicate }
}

export interface UpdateReceiptInput {
  receiptId: string
  categoryId: string | null
  status: 'pending' | 'cleared'
  note: string | null
  merchant: string | null
  description: string | null
  receiptDate: string
  subtotal: string | null
  tax: string | null
  discount: string | null
  tip: string | null
  items: ReceiptItemDraft[]
}

export async function updateReceiptExpense(input: UpdateReceiptInput): Promise<void> {
  const { error } = await getSupabaseClient().rpc('update_receipt_expense', {
    p_receipt_id: input.receiptId,
    p_category_id: input.categoryId,
    p_status: input.status,
    p_note: input.note,
    p_merchant: input.merchant,
    p_description: input.description,
    p_receipt_date: input.receiptDate,
    p_subtotal: input.subtotal,
    p_tax: input.tax,
    p_discount: input.discount,
    p_tip: input.tip,
    p_items: itemsJson(input.items),
  })
  if (error) throw error
}

export async function archiveReceipt(receiptId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_receipt', { p_receipt_id: receiptId })
  if (error) throw error
}

export async function restoreReceipt(receiptId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_receipt', { p_receipt_id: receiptId })
  if (error) throw error
}

export async function listReceiptsPage(
  householdId: string,
  includeArchived = false,
  cursor: ReceiptCursor | null = null,
  limit = RECEIPTS_PAGE_LIMIT,
): Promise<BoundedList<ReceiptView>> {
  const { data, error } = await getSupabaseClient().rpc('list_receipts_page', {
    p_household_id: householdId,
    p_include_archived: includeArchived,
    p_limit: limit,
    p_cursor_receipt_date: cursor?.receiptDate ?? null,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('receipt page contained an unexpected shape')
  return bounded(data as ReceiptView[], limit)
}

export function receiptCursorAfter(rows: ReceiptView[]): ReceiptCursor | null {
  const last = rows.at(-1)
  return last ? { receiptDate: last.receipt_date, createdAt: last.created_at, id: last.id } : null
}

export interface ReceiptDetail extends ReceiptView {
  /** The linked transaction's current editable fields (for the edit form). */
  txn: { status: 'pending' | 'cleared'; category_id: string | null; description: string | null } | null
}

export async function getReceipt(receiptId: string): Promise<ReceiptDetail | null> {
  const { data, error } = await getSupabaseClient()
    .from('receipts')
    .select(`${RECEIPT_SELECT}, txn:transactions!receipts_transaction_id_fkey(status, category_id, description)`)
    .eq('id', receiptId)
    .maybeSingle()
    .returns<ReceiptDetail>()
  if (error) throw error
  return data ?? null
}

export async function listReceiptItems(receiptId: string): Promise<ReceiptItemView[]> {
  const { data, error } = await getSupabaseClient()
    .from('receipt_items')
    .select('id, position, description, quantity::text, unit_price::text, line_total::text')
    .eq('receipt_id', receiptId)
    .order('position', { ascending: true })
    .limit(RECEIPT_ITEM_LIMIT + 1)
    .returns<ReceiptItemView[]>()
  if (error) throw error
  if ((data?.length ?? 0) > RECEIPT_ITEM_LIMIT) {
    throw new Error('receipt items exceeded the persisted 200-item contract')
  }
  return data ?? []
}

export async function listReceiptAuditPage(
  householdId: string,
  receiptId: string,
  cursor: ReceiptAuditCursor | null = null,
  limit = RECEIPT_AUDIT_PAGE_LIMIT,
): Promise<BoundedList<ReceiptAuditView>> {
  const { data, error } = await getSupabaseClient().rpc('list_receipt_audit_events_page', {
    p_household_id: householdId,
    p_receipt_id: receiptId,
    p_limit: limit,
    p_cursor_created_at: cursor?.createdAt ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('receipt audit page contained an unexpected shape')
  return bounded(data as ReceiptAuditView[], limit)
}

export function receiptAuditCursorAfter(rows: ReceiptAuditView[]): ReceiptAuditCursor | null {
  const last = rows.at(-1)
  return last ? { createdAt: last.created_at, id: last.id } : null
}

/** Active receipts sharing a content fingerprint — the possible-duplicate warning. */
export async function findFingerprintDuplicates(householdId: string, fingerprint: string): Promise<ReceiptView[]> {
  const { data, error } = await getSupabaseClient()
    .from('receipts')
    .select(RECEIPT_SELECT)
    .eq('household_id', householdId)
    .eq('content_fingerprint', fingerprint)
    .eq('is_archived', false)
    .returns<ReceiptView[]>()
  if (error) throw error
  return data ?? []
}

/** An active receipt with the same image — the exact-duplicate pre-check. */
export async function findImageDuplicate(householdId: string, imageSha256: string): Promise<ReceiptView | null> {
  const { data, error } = await getSupabaseClient()
    .from('receipts')
    .select(RECEIPT_SELECT)
    .eq('household_id', householdId)
    .eq('image_sha256', imageSha256)
    .eq('is_archived', false)
    .maybeSingle()
    .returns<ReceiptView>()
  if (error) throw error
  return data ?? null
}
