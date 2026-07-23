/**
 * Local file hashing + text decoding — everything runs in the browser; the raw
 * file bytes are NEVER uploaded. Only the SHA-256 hex digest is persisted, so a
 * re-imported file is recognized without the file ever leaving the device.
 */

/** SHA-256 hex digest via Web Crypto (async). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  // Copy into a fresh, plain ArrayBuffer-backed view (avoids SharedArrayBuffer typing).
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data.slice(0))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Decodes statement bytes to text, honoring a BOM: UTF-8, UTF-16LE, UTF-16BE.
 * Falls back to UTF-8. The BOM itself is stripped by the individual parsers.
 */
export function decodeStatementText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes)
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes)
  }
  // UTF-8 (with or without BOM); TextDecoder keeps the BOM, parsers strip it.
  return new TextDecoder('utf-8').decode(bytes)
}
