import { describe, expect, it } from 'vitest'
import { parseOfx } from './ofx'

const SGML = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>RON
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260723120000
<TRNAMT>-12.50
<FITID>2026072301
<NAME>Coffee Shop
<MEMO>Card purchase
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260724
<TRNAMT>1500.00
<FITID>2026072402
<NAME>Salary
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1487.50<DTASOF>20260724</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`

const XML = `<?xml version="1.0"?>
<OFX>
 <BANKTRANLIST>
  <STMTTRN>
   <TRNTYPE>DEBIT</TRNTYPE>
   <DTPOSTED>20260723</DTPOSTED>
   <TRNAMT>-9.99</TRNAMT>
   <FITID>X1</FITID>
   <NAME>Store</NAME>
  </STMTTRN>
 </BANKTRANLIST>
</OFX>`

describe('parseOfx', () => {
  it('parses SGML transactions with signed amounts', () => {
    const out = parseOfx(SGML)
    expect(out.errors).toEqual([])
    expect(out.lines).toHaveLength(2)
    expect(out.lines[0]).toMatchObject({ externalId: '2026072301', bookingDate: '2026-07-23', amount: '-12.5', merchant: 'Coffee Shop' })
    expect(out.lines[1]).toMatchObject({ externalId: '2026072402', bookingDate: '2026-07-24', amount: '1500' })
    expect(out.meta.currency).toBe('RON')
    expect(out.meta.closingBalance).toBe('1487.5')
    expect(out.meta.periodEnd).toBe('2026-07-24')
  })
  it('parses XML-style OFX with closing tags', () => {
    const out = parseOfx(XML)
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]).toMatchObject({ externalId: 'X1', amount: '-9.99', bookingDate: '2026-07-23' })
  })
  it('rejects a non-OFX file', () => {
    const out = parseOfx('hello world')
    expect(out.lines).toHaveLength(0)
    expect(out.errors[0]!.message).toMatch(/not a recognizable OFX/)
  })
})
