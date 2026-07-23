import { describe, expect, it } from 'vitest'
import { parseCamt } from './camt'

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
 <BkToCstmrStmt>
  <Stmt>
   <Acct><Ccy>RON</Ccy></Acct>
   <Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="RON">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>
   <Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="RON">1487.50</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>
   <Ntry>
    <Amt Ccy="RON">12.50</Amt>
    <CdtDbtInd>DBIT</CdtDbtInd>
    <BookgDt><Dt>2026-07-23</Dt></BookgDt>
    <ValDt><Dt>2026-07-23</Dt></ValDt>
    <AcctSvcrRef>REF-1</AcctSvcrRef>
    <NtryDtls><TxDtls>
     <RltdPties><Cdtr><Nm>Coffee Shop</Nm></Cdtr></RltdPties>
     <RmtInf><Ustrd>Card purchase</Ustrd></RmtInf>
    </TxDtls></NtryDtls>
   </Ntry>
   <Ntry>
    <Amt Ccy="RON">1500.00</Amt>
    <CdtDbtInd>CRDT</CdtDbtInd>
    <BookgDt><Dt>2026-07-24</Dt></BookgDt>
    <AcctSvcrRef>REF-2</AcctSvcrRef>
    <NtryDtls><TxDtls><RmtInf><Ustrd>Salary</Ustrd></RmtInf></TxDtls></NtryDtls>
   </Ntry>
  </Stmt>
 </BkToCstmrStmt>
</Document>`

describe('parseCamt', () => {
  it('parses entries with CdtDbtInd-driven signs', () => {
    const out = parseCamt(CAMT)
    expect(out.errors).toEqual([])
    expect(out.lines).toHaveLength(2)
    expect(out.lines[0]).toMatchObject({ amount: '-12.5', bookingDate: '2026-07-23', merchant: 'Coffee Shop', description: 'Card purchase', externalId: 'REF-1' })
    expect(out.lines[1]).toMatchObject({ amount: '1500', bookingDate: '2026-07-24', description: 'Salary' })
    expect(out.meta.currency).toBe('RON')
    expect(out.meta.openingBalance).toBe('1000')
    expect(out.meta.closingBalance).toBe('1487.5')
  })

  // --- Security: XXE / injection defenses ---
  it('rejects a DOCTYPE (XXE billion-laughs / external entity)', () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Document><BkToCstmrStmt/></Document>`
    const out = parseCamt(evil)
    expect(out.lines).toHaveLength(0)
    expect(out.errors[0]!.message).toMatch(/DOCTYPE|entit/i)
  })
  it('rejects a standalone ENTITY declaration', () => {
    const out = parseCamt(`<Document><!ENTITY x "y"><BkToCstmrStmt/></Document>`)
    expect(out.errors[0]!.message).toMatch(/DOCTYPE|entit/i)
  })
  it('rejects XInclude', () => {
    const out = parseCamt(`<Document xmlns:xi="http://www.w3.org/2001/XInclude"><xi:include href="/etc/passwd"/></Document>`)
    expect(out.errors[0]!.message).toMatch(/XInclude/i)
  })
  it('rejects a file that is not CAMT', () => {
    const out = parseCamt('<html><body>nope</body></html>')
    expect(out.errors[0]!.message).toMatch(/not a recognizable CAMT/)
  })
})
