import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PREVIEW_CARDS_CLASS,
  PREVIEW_TABLE_CLASS,
  STATEMENTS_CARDS_CLASS,
  STATEMENTS_TABLE_CLASS,
  STATEMENTS_TABLE_QUERY,
} from './statementsContract'

/**
 * Premium 1.0 Gate 9b-b.1 — the responsive contract, asserted rather than
 * described.
 *
 * V1's tablet capture showed the six-column table squeezed into 768px: the
 * "Imported" column wrapped over several lines, the action column was too
 * narrow and the "Open …" link was clipped. V1's phone captures showed the
 * import preview with Date and Description on screen while Direction and Amount
 * were off it.
 *
 * Both failures were the same mistake — one layout asked to serve two widths —
 * and both are now prevented by construction: each surface declares the ONE
 * breakpoint at which its table is allowed, and the cards cover everything
 * below it. These tests hold that declaration, and hold the views to it.
 */

const ROOT = join(process.cwd(), 'src', 'features', 'reconciliation')
const read = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

describe('the statements table appears only where six columns fit', () => {
  it('switches at 1280px — the first width where the sidebar still leaves room', () => {
    // 1024 − 256 (sidebar) − 32 (padding) − 104 (FAB gutter) = 632px of
    // content, under the table's 704px minimum. The capture audit caught the
    // last column leaving the viewport at exactly that width.
    expect(STATEMENTS_TABLE_QUERY).toBe('(min-width: 1280px)')
    expect(STATEMENTS_TABLE_CLASS).toContain('xl:block')
    expect(STATEMENTS_TABLE_CLASS).not.toContain('sm:')
    expect(STATEMENTS_TABLE_CLASS).not.toContain('lg:')
  })

  it('shows the cards on everything below that width, tablet and 1024 included', () => {
    expect(STATEMENTS_CARDS_CLASS).toContain('xl:hidden')
    expect(STATEMENTS_CARDS_CLASS).not.toContain('sm:hidden')
  })

  it('is a single source of truth the view actually uses', () => {
    const source = read('components/StatementsListView.tsx')
    expect(source).toContain('STATEMENTS_TABLE_CLASS')
    expect(source).toContain('STATEMENTS_CARDS_CLASS')
    // No hand-written breakpoint may compete with the constant.
    expect(source).not.toContain('sm:block')
    expect(source).not.toContain('sm:hidden')
  })

  it('does not paper over the tablet with a smaller font, a hidden column or clipping', () => {
    const source = read('components/StatementsListView.tsx')
    expect(source).not.toContain('text-2xs')
    expect(source).not.toContain('overflow-hidden')
    // All six headers are still rendered unconditionally.
    for (const column of ['colAccount', 'colStatus', 'colDate', 'colFile', 'colLines', 'colActions']) {
      expect(source).toContain(column)
    }
  })
})

describe('the import preview keeps the financial fields together on a phone', () => {
  it('reserves the table for `sm` and up', () => {
    expect(PREVIEW_TABLE_CLASS).toContain('sm:block')
    expect(PREVIEW_TABLE_CLASS).toContain('hidden')
  })

  it('renders cards below it', () => {
    expect(PREVIEW_CARDS_CLASS).toContain('sm:hidden')
  })

  it('uses both shapes from the one contract', () => {
    const source = read('components/ImportWizardSteps.tsx')
    expect(source).toContain('PREVIEW_TABLE_CLASS')
    expect(source).toContain('PREVIEW_CARDS_CLASS')
  })

  it('keeps the amount from shrinking, so the description truncates instead', () => {
    const source = read('components/ImportWizardSteps.tsx')
    expect(source).toContain('shrink-0')
    expect(source).toContain('data-financial-field="amount"')
  })

  it('never reorders with CSS — the DOM order is the reading order', () => {
    for (const file of ['components/ImportWizardSteps.tsx', 'components/StatementsListView.tsx']) {
      const source = read(file)
      expect(source).not.toMatch(/\border-\d\b/)
      expect(source).not.toContain('flex-col-reverse')
      expect(source).not.toContain('flex-row-reverse')
    }
  })
})

describe('the figures the preview audit measures are marked in the DOM', () => {
  it('marks the amount, the date and the direction on a phone preview row', () => {
    const source = read('components/ImportWizardSteps.tsx')
    for (const field of ['amount', 'date', 'direction']) {
      expect(source).toContain(`data-financial-field="${field}"`)
    }
  })

  it('marks the row count on both statements-list shapes', () => {
    const source = read('components/StatementsListView.tsx')
    expect(source.match(/data-financial-field="rows"/g)).toHaveLength(2)
  })

  it('publishes the lifecycle and the truncation flags as data, not as prose', () => {
    const detail = read('components/StatementDetailView.tsx')
    expect(detail).toContain('data-statement-lifecycle={identity.status}')
    expect(detail).toContain('data-lines-truncated')
    expect(detail).toContain('data-candidates-truncated')
    expect(detail).toContain('data-statement-readonly')

    const list = read('components/StatementsListView.tsx')
    expect(list).toContain('data-imports-truncated')
    expect(list).toContain('data-counts-truncated')
    expect(list).toContain('data-loaded-count')
  })
})
