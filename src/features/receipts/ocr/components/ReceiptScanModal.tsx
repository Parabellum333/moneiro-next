import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, RefreshCw, ScanText, Sparkles, X } from 'lucide-react'
import { Alert, Button, Modal } from '@/components/ui'
import { ReceiptCaptureModal } from '../../components/ReceiptCaptureModal'
import type { ProcessedReceiptImage } from '../../types'
import type { ReceiptOcrResult } from '../ocrTypes'
import type { OcrLanguage } from '../languages'
import { useReceiptOcr } from '../useReceiptOcr'
import type { UseReceiptOcrDeps } from '../useReceiptOcr'
import { OcrLanguageSelect } from './OcrLanguageSelect'
import { ReceiptDraftPreview } from './ReceiptDraftPreview'

/**
 * The full 4B flow (feature-gated): Capture → Edit image → Select language →
 * OCR → Draft preview. Everything runs on-device; nothing is uploaded or saved.
 * "Continue to review" hands a typed ReceiptOcrResult to stage 4C.
 */

interface Props {
  open: boolean
  onClose: () => void
  /** Produces the local draft + image hash for stage 4C — nothing is saved here. */
  onDraft: (result: ReceiptOcrResult, imageSha256: string) => void
  defaultLanguage: OcrLanguage
  profileCurrency?: string
  /** Injectable OCR provider/enhancer (deterministic in tests). */
  ocrDeps?: UseReceiptOcrDeps
}

export function ReceiptScanModal({ open, onClose, onDraft, defaultLanguage, profileCurrency, ocrDeps }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'receipts'])
  const ocr = useReceiptOcr(ocrDeps)

  const [phase, setPhase] = useState<'capture' | 'scan'>('capture')
  const [processed, setProcessed] = useState<ProcessedReceiptImage | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [language, setLanguage] = useState<OcrLanguage>(defaultLanguage)
  const [combineEnglish, setCombineEnglish] = useState(false)

  // Reset the whole flow whenever the modal closes.
  useEffect(() => {
    if (!open) {
      setPhase('capture')
      setProcessed(null)
      setLanguage(defaultLanguage)
      setCombineEnglish(false)
      ocr.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // A fresh preview URL for the scan phase (the capture modal owns its own).
  useEffect(() => {
    if (!processed) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(processed.processedBlob)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [processed])

  const handleProcessed = (image: ProcessedReceiptImage) => {
    setProcessed(image)
    setPhase('scan')
  }

  const startOcr = (enhanced: boolean) => {
    if (!processed) return
    void ocr.run(processed, { language, combineEnglish, enhanced, profileCurrency })
  }

  const backToPhoto = () => {
    ocr.reset()
    setProcessed(null)
    setPhase('capture')
  }

  if (phase === 'capture') {
    return <ReceiptCaptureModal open={open} onClose={onClose} onUse={handleProcessed} />
  }

  const status = ocr.state.status
  const readyResult = ocr.state.status === 'ready' ? ocr.state.result : null
  const footer = (
    <>
      <Button variant="secondary" onClick={backToPhoto} leadingIcon={<ArrowLeft className="h-5 w-5 rtl-flip" aria-hidden="true" />}>
        {t('receipts:ocr.backToPhoto')}
      </Button>
      {status === 'running' ? (
        <Button variant="secondary" onClick={ocr.cancel} leadingIcon={<X className="h-5 w-5" aria-hidden="true" />}>
          {t('receipts:ocr.cancel')}
        </Button>
      ) : readyResult && processed ? (
        <Button
          onClick={() => onDraft(readyResult, processed.sha256)}
          leadingIcon={<Check className="h-5 w-5" aria-hidden="true" />}
        >
          {t('receipts:ocr.continue')}
        </Button>
      ) : (
        <Button onClick={() => startOcr(false)} leadingIcon={<ScanText className="h-5 w-5" aria-hidden="true" />}>
          {status === 'error' ? t('receipts:ocr.reRead') : t('receipts:ocr.start')}
        </Button>
      )}
    </>
  )

  return (
    <Modal open={open} onClose={onClose} title={t('receipts:ocr.title')} closeLabel={t('common:close')} footer={footer}>
      <div className="flex flex-col gap-4">
        {previewUrl && (
          <img src={previewUrl} alt={t('receipts:a11y.preview')} className="mx-auto max-h-40 w-auto rounded-lg" />
        )}

        {status === 'idle' && (
          <OcrLanguageSelect
            language={language}
            onLanguageChange={setLanguage}
            combineEnglish={combineEnglish}
            onCombineChange={setCombineEnglish}
          />
        )}

        {status === 'running' && (
          <div>
            <div className="flex items-center justify-between text-sm text-ink-muted">
              <span>{t('receipts:ocr.running')}</span>
              <span className="tabular-nums">{Math.round((ocr.state.status === 'running' ? ocr.state.progress : 0) * 100)}%</span>
            </div>
            <div
              className="mt-1 h-2 overflow-hidden rounded-full bg-surface-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((ocr.state.status === 'running' ? ocr.state.progress : 0) * 100)}
            >
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${Math.round((ocr.state.status === 'running' ? ocr.state.progress : 0) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {status === 'error' && <Alert tone="danger">{t('receipts:ocr.error')}</Alert>}

        {status === 'ready' && (
          <>
            <OcrLanguageSelect
              language={language}
              onLanguageChange={setLanguage}
              combineEnglish={combineEnglish}
              onCombineChange={setCombineEnglish}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => startOcr(false)} leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
                {t('receipts:ocr.reRead')}
              </Button>
              <Button variant="secondary" onClick={() => startOcr(true)} leadingIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}>
                {t('receipts:ocr.retryEnhanced')}
              </Button>
            </div>
            <ReceiptDraftPreview result={ocr.state.result} />
          </>
        )}
      </div>
    </Modal>
  )
}
