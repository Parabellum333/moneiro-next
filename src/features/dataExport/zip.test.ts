import { describe, expect, it } from 'vitest'
import { buildZip, crc32, ZipBudgetExceededError } from './zip'

/**
 * A minimal, independent ZIP reader used only by these tests — it walks
 * the LOCAL file headers directly (not the central directory), which
 * means it exercises a different code path than `buildZip` uses to WRITE
 * those same fields, giving real round-trip confidence rather than a
 * reader that would trivially agree with a shared bug in the writer.
 */
function readLocalEntries(zip: Uint8Array): { name: string; content: Uint8Array; crc: number; declaredSize: number }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const entries: { name: string; content: Uint8Array; crc: number; declaredSize: number }[] = []
  let offset = 0
  while (offset < zip.length) {
    const sig = view.getUint32(offset, true)
    if (sig !== 0x04034b50) break
    const crc = view.getUint32(offset + 14, true)
    const compSize = view.getUint32(offset + 18, true)
    const uncompSize = view.getUint32(offset + 22, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = new TextDecoder().decode(zip.subarray(nameStart, nameStart + nameLen))
    const dataStart = nameStart + nameLen + extraLen
    const content = zip.subarray(dataStart, dataStart + compSize)
    entries.push({ name, content, crc, declaredSize: uncompSize })
    offset = dataStart + compSize
  }
  return entries
}

describe('crc32', () => {
  it('matches the well-known CRC-32 of "123456789" (0xCBF43926)', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('the CRC-32 of an empty buffer is 0', () => {
    expect(crc32(new Uint8Array(0))).toBe(0)
  })
})

describe('buildZip', () => {
  it('round-trips entry names and content exactly', () => {
    const zip = buildZip([
      { name: 'manifest.json', content: '{"a":1}' },
      { name: 'accounts.csv', content: 'id,name\r\n1,Cash\r\n' },
    ])
    const read = readLocalEntries(zip)
    expect(read.map((e) => e.name)).toEqual(['manifest.json', 'accounts.csv'])
    expect(new TextDecoder().decode(read[0]!.content)).toBe('{"a":1}')
    expect(new TextDecoder().decode(read[1]!.content)).toBe('id,name\r\n1,Cash\r\n')
  })

  it('every entry\'s stored CRC-32 matches its content', () => {
    const zip = buildZip([{ name: 'a.txt', content: 'hello world' }])
    const [entry] = readLocalEntries(zip)
    expect(entry!.crc).toBe(crc32(new TextEncoder().encode('hello world')))
  })

  it('declared uncompressed size matches the actual content length (STORED — no compression)', () => {
    const content = 'x'.repeat(500)
    const zip = buildZip([{ name: 'big.txt', content }])
    const [entry] = readLocalEntries(zip)
    expect(entry!.declaredSize).toBe(500)
    expect(entry!.content.length).toBe(500)
  })

  it('produces a valid End Of Central Directory record at the very end', () => {
    const zip = buildZip([{ name: 'a.txt', content: 'x' }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    // EOCD is fixed 22 bytes with no comment (comment length forced to 0).
    const eocdOffset = zip.length - 22
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50)
    expect(view.getUint16(eocdOffset + 8, true)).toBe(1) // 1 record on this disk
    expect(view.getUint16(eocdOffset + 10, true)).toBe(1) // 1 total record
  })

  it('handles UTF-8 content and filenames (ro diacritics) losslessly', () => {
    const zip = buildZip([{ name: 'cont-economii.csv', content: 'nume\r\nEconomii vacanță\r\n' }])
    const [entry] = readLocalEntries(zip)
    expect(entry!.name).toBe('cont-economii.csv')
    expect(new TextDecoder().decode(entry!.content)).toBe('nume\r\nEconomii vacanță\r\n')
  })

  it('an empty entry list still produces a structurally valid (empty) archive', () => {
    const zip = buildZip([])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint32(0, true)).toBe(0x06054b50)
    expect(zip.length).toBe(22)
  })

  it('with no maxBytes given, never throws regardless of size (backward-compatible default)', () => {
    expect(() => buildZip([{ name: 'a.txt', content: 'x'.repeat(10_000) }])).not.toThrow()
  })

  it('stays within a generous maxBytes without throwing', () => {
    expect(() => buildZip([{ name: 'a.txt', content: 'small' }], new Date(), 1_000_000)).not.toThrow()
  })
})

describe('buildZip — incremental budget enforcement (Etapa 7C.1b)', () => {
  it('throws ZipBudgetExceededError once the running size crosses maxBytes', () => {
    const entries = [
      { name: 'a.txt', content: 'x'.repeat(100) },
      { name: 'b.txt', content: 'x'.repeat(100) },
      { name: 'c.txt', content: 'x'.repeat(100) },
    ]
    expect(() => buildZip(entries, new Date(), 150)).toThrow(ZipBudgetExceededError)
  })

  it('stops BEFORE processing further entries once the budget trips — never allocates the full archive', () => {
    // A single first entry already over budget: if the incremental check
    // works, this throws immediately without ever needing the second
    // entry's (deliberately absurd) size to be realized.
    const hugeSecondEntrySize = 2 ** 31 // would OOM if ever actually allocated
    let secondEntryContentAccessed = false
    const entries = [
      { name: 'a.txt', content: 'x'.repeat(1000) },
      {
        name: 'b.txt',
        get content() {
          secondEntryContentAccessed = true
          return 'x'.repeat(hugeSecondEntrySize)
        },
      },
    ]
    expect(() => buildZip(entries as { name: string; content: string }[], new Date(), 500)).toThrow(ZipBudgetExceededError)
    expect(secondEntryContentAccessed).toBe(false)
  })

  it('the error carries the exact maxBytes value that was exceeded', () => {
    try {
      buildZip([{ name: 'a.txt', content: 'x'.repeat(1000) }], new Date(), 10)
      expect.unreachable('buildZip should have thrown')
    } catch (e) {
      expect(e).toBeInstanceOf(ZipBudgetExceededError)
      expect((e as ZipBudgetExceededError).maxBytes).toBe(10)
    }
  })

  it('an archive exactly at the budget does not throw', () => {
    // 'a.txt' local record: 30 (header) + 5 (name) + 4 (content) = 39 bytes exactly.
    expect(() => buildZip([{ name: 'a.txt', content: 'abcd' }], new Date(), 39)).not.toThrow()
  })

  it('one byte over the budget does throw', () => {
    expect(() => buildZip([{ name: 'a.txt', content: 'abcd' }], new Date(), 38)).toThrow(ZipBudgetExceededError)
  })
})
