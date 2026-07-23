import { useMemo, useState } from 'react'
import { useStatementFile } from '@/features/reconciliation/useStatementFile'
import { mapCsvRows, parseCsvRows } from '@/features/reconciliation/parsers/csv'
import type { CsvMapping } from '@/features/reconciliation/parsers/csv'
import { enforceLineLimit } from '@/features/reconciliation/parsers/index'
import type { ParsedStatement } from '@/features/reconciliation/parsers/types'

/**
 * DEV / e2e ONLY harness (never in production builds). It runs the full local
 * statement pipeline (decode + SHA-256 + parse, in a Web Worker) for every
 * format, from an in-memory File. It performs NO network calls — the companion
 * Playwright spec asserts the raw file never appears in any network request.
 */

const FIXTURES: Record<string, { name: string; content: string }> = {
  csv: {
    name: 'statement.csv',
    content: 'Date,Description,Amount\n2026-07-23,Coffee Shop,-12.50\n2026-07-24,Salary,1500.00',
  },
  ofx: {
    name: 'statement.ofx',
    content:
      'OFXHEADER:100\n<OFX><BANKTRANLIST>' +
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260723<TRNAMT>-12.50<FITID>A1<NAME>Coffee Shop</STMTTRN>' +
      '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260724<TRNAMT>1500.00<FITID>A2<NAME>Salary</STMTTRN>' +
      '</BANKTRANLIST></OFX>',
  },
  qif: {
    name: 'statement.qif',
    content: '!Type:Bank\nD07/23/2026\nT-12.50\nPCoffee Shop\n^\nD07/24/2026\nT1500.00\nPSalary\n^',
  },
  camt: {
    name: 'statement.xml',
    content:
      '<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Acct><Ccy>RON</Ccy></Acct>' +
      '<Ntry><Amt Ccy="RON">12.50</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-07-23</Dt></BookgDt>' +
      '<NtryDtls><TxDtls><RmtInf><Ustrd>Coffee Shop</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>' +
      '<Ntry><Amt Ccy="RON">1500.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-07-24</Dt></BookgDt>' +
      '<NtryDtls><TxDtls><RmtInf><Ustrd>Salary</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>' +
      '</Stmt></BkToCstmrStmt></Document>',
  },
}

const CSV_MAPPING: CsvMapping = {
  hasHeader: true,
  dateFormat: 'YYYY-MM-DD',
  signMode: 'signed',
  decimalSeparator: '.',
  columns: { bookingDate: 0, description: 1, amount: 2 },
}

export function StatementImportHarness() {
  const file = useStatementFile('MM/DD/YYYY')
  const [picked, setPicked] = useState<string>('')

  const parsed: ParsedStatement | null = useMemo(() => {
    if (file.state.status !== 'ready') return null
    if (file.state.format === 'csv' && file.state.text != null) {
      return enforceLineLimit(mapCsvRows(parseCsvRows(file.state.text, file.state.delimiter ?? ','), CSV_MAPPING))
    }
    return file.state.parsed ?? null
  }, [file.state])

  const load = (key: string) => {
    setPicked(key)
    const fx = FIXTURES[key]!
    const type = key === 'camt' ? 'application/xml' : 'text/plain'
    file.process(new File([fx.content], fx.name, { type }))
  }

  return (
    <div style={{ padding: 24, fontFamily: 'system-ui', maxWidth: 640 }}>
      <h1>Statement import harness</h1>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {Object.keys(FIXTURES).map((key) => (
          <button key={key} type="button" data-testid={`parse-${key}`} onClick={() => load(key)}>
            {key.toUpperCase()}
          </button>
        ))}
      </div>

      <dl style={{ marginTop: 24 }}>
        <dt>Status</dt>
        <dd data-testid="status">{file.state.status}</dd>
        <dt>Picked</dt>
        <dd data-testid="picked">{picked}</dd>
        <dt>Format</dt>
        <dd data-testid="format">{file.state.status === 'ready' ? file.state.format : ''}</dd>
        <dt>Hash</dt>
        <dd data-testid="hash">{file.state.status === 'ready' ? file.state.hash : ''}</dd>
        <dt>Line count</dt>
        <dd data-testid="count">{parsed ? parsed.lines.length : ''}</dd>
        <dt>First amount</dt>
        <dd data-testid="first-amount">{parsed && parsed.lines[0] ? parsed.lines[0].amount : ''}</dd>
        <dt>First description</dt>
        <dd data-testid="first-desc">{parsed && parsed.lines[0] ? parsed.lines[0].description : ''}</dd>
      </dl>
    </div>
  )
}
