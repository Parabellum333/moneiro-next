import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20260824150716_receipt_bounded_data_access.sql'),
  'utf8',
).toLowerCase()

describe('Gate 25 receipt bounded-read migration', () => {
  it.each(['list_receipts_page', 'list_receipt_audit_events_page'])('%s is SECURITY INVOKER', (name) => {
    expect(sql).toMatch(new RegExp(`function public\\.${name}\\([\\s\\S]*?security invoker`))
  })

  it('uses limit + 1 sentinels and complete keyset tie-breakers', () => {
    expect(sql.match(/limit p_limit \+ 1/g)).toHaveLength(3)
    expect(sql).toContain('(r.receipt_date, r.created_at, r.id) <')
    expect(sql).toContain('(e.created_at, e.id) <')
  })

  it('has separate exact page indexes for active, all and audit reads', () => {
    expect(sql).toContain('receipts_household_page_idx')
    expect(sql).toContain('receipts_household_active_page_idx')
    expect(sql).toContain('receipt_audit_events_page_idx')
  })

  it('does not add photo or raw OCR persistence', () => {
    expect(sql).not.toMatch(/add column[^;]*(photo|image_blob|raw_ocr|raw_text)/)
    expect(sql).not.toContain('storage.objects')
  })

  it('keeps public and anon denied while granting authenticated only', () => {
    expect(sql).toContain('from public, anon')
    expect(sql.match(/to authenticated/g)).toHaveLength(2)
  })
})
