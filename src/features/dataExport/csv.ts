/**
 * Etapa 7C.1 — deterministic, dependency-free CSV serialization for the
 * household export. RFC 4197-style quoting plus a formula-injection guard:
 * this app already stores fully user-controlled free text (merchant names,
 * transaction descriptions, notes) that could start with `=`/`+`/`-`/`@`,
 * the four characters spreadsheet software treats as a formula trigger —
 * this is a real risk for THIS data, not a theoretical one.
 */

const FORMULA_TRIGGER = /^[=+\-@]/
const NEEDS_QUOTING = /["\r\n,]/

/**
 * Neutralizes a leading formula-trigger character by prefixing a single
 * quote — the same mitigation Excel/Sheets/LibreOffice all honor, and the
 * one OWASP's CSV Injection guidance recommends. Applied BEFORE quoting
 * decisions, so a value like `=SUM(A1)` becomes `'=SUM(A1)` and is then
 * still correctly CSV-quoted if it also contains a comma/quote/newline.
 */
function neutralizeFormula(value: string): string {
  return FORMULA_TRIGGER.test(value) ? `'${value}` : value
}

/** One cell, fully CSV-safe: formula-neutralized, then quoted only if needed. */
export function csvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  const value = neutralizeFormula(typeof raw === 'string' ? raw : JSON.stringify(raw))
  if (!NEEDS_QUOTING.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

/**
 * Builds one CSV file's full text (header row + one row per record), using
 * `\r\n` line endings (the CSV spec's own convention) and exactly the
 * column order given — never `Object.keys()` order, so a column present in
 * one row but absent in another can never silently shift the header.
 */
export function rowsToCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const lines = [columns.map(csvCell).join(',')]
  for (const row of rows) {
    lines.push(columns.map((c) => csvCell(row[c])).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
