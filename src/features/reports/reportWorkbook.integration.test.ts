import { unzipSync, strFromU8 } from 'fflate'
import writeXlsxFile from 'write-excel-file/node'
import { describe, expect, it } from 'vitest'
import { buildReportWorkbook } from './reportWorkbook'
import { workbookInput } from './reportWorkbook.testFixture'

describe('Gate 28 XLSX fixture', () => {
  it('round-trips as an XLSX package with four sheets and exact decimal text', async () => {
    const buffer = await writeXlsxFile(buildReportWorkbook(workbookInput), {
      fontFamily: 'Calibri', fontSize: 11,
    }).toBuffer()
    const archive = unzipSync(new Uint8Array(buffer))
    const workbook = strFromU8(archive['xl/workbook.xml']!)
    const strings = strFromU8(archive['xl/sharedStrings.xml']!)
    expect(workbook.match(/<sheet /g)).toHaveLength(4)
    expect(strings).toContain('9007199254740993.1234')
    expect(strings).toContain('Money values are exact decimal text.')
  })
})
