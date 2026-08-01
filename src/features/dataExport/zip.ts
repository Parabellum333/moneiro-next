/**
 * Etapa 7C.1 — a minimal, dependency-free ZIP writer (STORED/uncompressed
 * entries only). Deliberately hand-written instead of pulling in a ZIP
 * library: this module is imported by both the Deno Edge Function
 * (`supabase/functions/export-household/index.ts`, resolved via Deno's own
 * `npm:` specifiers at runtime) AND by Vitest under Node (via
 * `exportHandler.ts`, exercised in `exportHandler.test.ts`) — an npm
 * dependency used from the Node/Vitest side would need to be added to
 * `package.json`, which this etapa's own instructions require stopping and
 * reporting before doing. The export payload is plain-text CSV/JSON with a
 * bounded row count (§ volume limit in `exportHandler.ts`), so STORED
 * (no DEFLATE) is a deliberate, adequate trade-off — this format is
 * mechanical and well-specified (PKZIP APPNOTE.TXT), not a place where a
 * hand-rolled implementation carries meaningful risk the way, say, crypto
 * would.
 */

const LOCAL_FILE_HEADER_SIG = 0x04034b50
const CENTRAL_DIR_HEADER_SIG = 0x02014b50
const END_OF_CENTRAL_DIR_SIG = 0x06054b50
/** General-purpose bit 11 ("EFS") — marks the filename as UTF-8, per APPNOTE.TXT. */
const UTF8_FLAG = 0x0800
const VERSION = 20

export interface ZipEntry {
  /** Forward-slash path, never derived from user input — see exportHandler.ts. */
  name: string
  content: string | Uint8Array
}

/**
 * Etapa 7C.1b — thrown by `buildZip` the moment its running size crosses
 * `maxBytes`, BEFORE the final `concat()` calls that would otherwise
 * allocate one large merged buffer for the whole (over-budget) archive.
 * On Supabase's hosted Edge Function runtime (256 MB memory, 2s CPU per
 * request), allocating-then-rejecting is not good enough — the allocation
 * itself is the risk this exists to avoid.
 */
export class ZipBudgetExceededError extends Error {
  readonly maxBytes: number
  constructor(maxBytes: number) {
    super(`ZIP archive exceeded the ${maxBytes}-byte budget before assembly completed`)
    this.maxBytes = maxBytes
    this.name = 'ZipBudgetExceededError'
  }
}

/** Bit-by-bit CRC-32 (IEEE 802.3 polynomial) — no precomputed table, simplicity over raw speed. */
export function crc32(data: Uint8Array): number {
  let crc = ~0
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i]!
    for (let bit = 0; bit < 8; bit++) {
      const mask = -(crc & 1)
      crc = (crc >>> 1) ^ (0xedb88320 & mask)
    }
  }
  return (~crc) >>> 0
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  return { time, date }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/**
 * Builds a valid, minimal ZIP archive (STORED entries, UTF-8 names) from
 * in-memory content only — never reads or writes any file on disk, which
 * is what keeps `exportHandler.ts` able to guarantee "never persisted
 * server-side" (docs/data-lifecycle.md § 3).
 *
 * `maxBytes`, when given, is enforced INCREMENTALLY (Etapa 7C.1b): checked
 * after every single entry is appended, so a `ZipBudgetExceededError`
 * aborts before the final `concat()` calls ever allocate one large merged
 * buffer for an archive already known to be over budget. The check is
 * against the running LOCAL-records size only (the dominant contributor —
 * real content, not the central directory's small per-entry bookkeeping),
 * which is a few dozen bytes/entry short of the true final size; the
 * caller (`exportHandler.ts`) still re-checks the exact final byte length
 * as the authoritative gate — this incremental check exists purely to
 * avoid the large allocation, not to be the last word on the exact bound.
 */
export function buildZip(entries: readonly ZipEntry[], now: Date = new Date(), maxBytes?: number): Uint8Array {
  const encoder = new TextEncoder()
  const { time, date } = dosDateTime(now)
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const contentBytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content
    const crc = crc32(contentBytes)
    const size = contentBytes.length

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, LOCAL_FILE_HEADER_SIG, true)
    local.setUint16(4, VERSION, true)
    local.setUint16(6, UTF8_FLAG, true)
    local.setUint16(8, 0, true) // compression method: stored
    local.setUint16(10, time, true)
    local.setUint16(12, date, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, size, true) // compressed size == uncompressed size (stored)
    local.setUint32(22, size, true)
    local.setUint16(26, nameBytes.length, true)
    local.setUint16(28, 0, true) // extra field length

    localParts.push(new Uint8Array(local.buffer), nameBytes, contentBytes)

    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, CENTRAL_DIR_HEADER_SIG, true)
    central.setUint16(4, VERSION, true) // version made by
    central.setUint16(6, VERSION, true) // version needed
    central.setUint16(8, UTF8_FLAG, true)
    central.setUint16(10, 0, true) // compression method
    central.setUint16(12, time, true)
    central.setUint16(14, date, true)
    central.setUint32(16, crc, true)
    central.setUint32(20, size, true)
    central.setUint32(24, size, true)
    central.setUint16(28, nameBytes.length, true)
    central.setUint16(30, 0, true) // extra field length
    central.setUint16(32, 0, true) // file comment length
    central.setUint16(34, 0, true) // disk number start
    central.setUint16(36, 0, true) // internal file attributes
    central.setUint32(38, 0, true) // external file attributes
    central.setUint32(42, offset, true) // relative offset of local header

    centralParts.push(new Uint8Array(central.buffer), nameBytes)

    offset += 30 + nameBytes.length + size

    // Incremental check (see the function doc comment) — aborts before any
    // further entry is processed and before the final concat() allocates a
    // full merged buffer for an archive already known to be over budget.
    if (maxBytes !== undefined && offset > maxBytes) {
      throw new ZipBudgetExceededError(maxBytes)
    }
  }

  const centralDirOffset = offset
  const centralDirBytes = concat(centralParts)

  const eocd = new DataView(new ArrayBuffer(22))
  eocd.setUint32(0, END_OF_CENTRAL_DIR_SIG, true)
  eocd.setUint16(4, 0, true) // disk number
  eocd.setUint16(6, 0, true) // disk with central dir start
  eocd.setUint16(8, entries.length, true) // records on this disk
  eocd.setUint16(10, entries.length, true) // total records
  eocd.setUint32(12, centralDirBytes.length, true) // central dir size
  eocd.setUint32(16, centralDirOffset, true) // central dir offset
  eocd.setUint16(20, 0, true) // comment length

  return concat([...localParts, centralDirBytes, new Uint8Array(eocd.buffer)])
}
