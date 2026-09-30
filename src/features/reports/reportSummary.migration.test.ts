import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20260824180700_report_summary_contracts.sql'),
  'utf8',
).toLowerCase()

describe('Gate 27 report summary migration', () => {
  it.each([
    'get_report_cash_flow_daily',
    'get_report_spending_by_category',
    'get_report_net_worth_daily',
  ])('%s is a SECURITY INVOKER read contract', (name) => {
    expect(sql).toMatch(new RegExp(`function public\\.${name}\\([\\s\\S]*?security invoker`))
  })

  it('bounds every report to an inclusive 366-day interval', () => {
    expect(sql.match(/p_date_to - p_date_from > 365/g)).toHaveLength(3)
    expect(sql.match(/report date range cannot exceed 366 days/g)).toHaveLength(3)
  })

  it('keeps income and expense in their original currency and status', () => {
    expect(sql).toContain("t.type in ('income', 'expense')")
    expect(sql).toContain('group by t.occurred_at, t.currency, t.status')
    expect(sql).not.toContain('base_amount')
    expect(sql).not.toContain('exchange_rate')
  })

  it('reuses the canonical account-balance effects for net worth', () => {
    expect(sql).toContain("when 'income' then t.amount")
    expect(sql).toContain("when 'expense' then -t.amount")
    expect(sql).toContain("when 'adjustment' then t.amount")
    expect(sql).toContain("when 'transfer' then -t.amount")
    expect(sql).toContain('join eligible_accounts a on a.id = t.to_account_id')
    expect(sql).toContain('select t.occurred_at, a.currency, t.to_amount')
    expect(sql).toContain('and not a.is_archived')
    expect(sql).toContain('and a.include_in_net_worth')
  })

  it('adds partial, covering report indexes without changing a table shape', () => {
    expect(sql).toContain('transactions_report_cash_flow_idx')
    expect(sql).toContain('transactions_report_net_worth_idx')
    expect(sql.match(/where not is_archived/g)).toHaveLength(2)
    expect(sql).not.toMatch(/alter table|add column|drop column/)
  })

  it('denies public and anon while granting authenticated only', () => {
    expect(sql.match(/from public, anon/g)).toHaveLength(3)
    expect(sql.match(/to authenticated/g)).toHaveLength(3)
  })
})
