import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Etapa 5A.1d lazy-boundary invariant. AddFlow is mounted once in the app shell
 * (always present, `open=false`), so any namespace it declares in `useTranslation`
 * loads immediately after sign-in. The Global Add menu must therefore pull ONLY
 * `money` (its own labels, incl. the relocated "Scan a receipt" action) — never the
 * heavy `receipts` namespace. Receipts must load only when the receipt flow opens
 * (ReceiptScanModal / ReceiptReviewModal), which declare it themselves.
 */
describe('Global Add does not load the receipts namespace until the flow opens', () => {
  const src = readFileSync(resolve(process.cwd(), 'src/features/finance/components/AddFlow.tsx'), 'utf8')

  it('AddFlow uses no `receipts:` translation key', () => {
    expect(src).not.toMatch(/['"`]receipts:/)
  })

  it('AddFlow never declares the receipts namespace in useTranslation', () => {
    const calls = src.match(/useTranslation\([^)]*\)/g) ?? []
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) expect(call).not.toContain("'receipts'")
    // it does declare money (its menu labels live there)
    expect(calls.some((c) => c.includes("'money'"))).toBe(true)
  })
})
