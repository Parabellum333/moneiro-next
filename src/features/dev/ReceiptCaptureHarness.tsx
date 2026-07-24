import { useState } from 'react'
import { ReceiptCaptureModal } from '@/features/receipts/components/ReceiptCaptureModal'
import type { ProcessedReceiptImage } from '@/features/receipts/types'

/**
 * DEV / e2e ONLY harness (never in production builds). It mounts the real
 * ReceiptCaptureModal and surfaces the typed local result so the companion
 * Playwright spec can drive the full on-device pipeline (validate → decode →
 * rotate/crop → downscale → re-encode → hash) and assert that NOTHING (bytes,
 * hash, base64, filename) ever appears in a network request.
 */
export function ReceiptCaptureHarness() {
  const [result, setResult] = useState<ProcessedReceiptImage | null>(null)

  return (
    <div style={{ padding: 16, fontFamily: 'system-ui', maxWidth: '100%', overflowWrap: 'anywhere' }}>
      <h1>Receipt capture harness</h1>
      <dl style={{ marginBottom: 16, wordBreak: 'break-all' }}>
        <dt>Result SHA-256</dt>
        <dd data-testid="result-sha">{result?.sha256 ?? ''}</dd>
        <dt>Dimensions</dt>
        <dd data-testid="result-dims">{result ? `${result.width}x${result.height}` : ''}</dd>
        <dt>MIME type</dt>
        <dd data-testid="result-mime">{result?.mimeType ?? ''}</dd>
        <dt>Byte size</dt>
        <dd data-testid="result-size">{result ? String(result.byteSize) : ''}</dd>
      </dl>
      <ReceiptCaptureModal open onClose={() => setResult(null)} onUse={setResult} />
    </div>
  )
}
