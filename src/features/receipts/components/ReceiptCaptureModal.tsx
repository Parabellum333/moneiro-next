import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Check, Crop, ImagePlus, RefreshCw, RotateCw, ShieldCheck, X } from 'lucide-react'
import { Alert, Button, Modal } from '@/components/ui'
import { useReceiptImage } from '../useReceiptImage'
import type { ProcessedReceiptImage, NormalizedRect } from '../types'
import type { CropCorner } from '../imageMath'
import { normalizeQuarterTurns } from '../imageMath'
import { ReceiptPreview } from './ReceiptPreview'

/**
 * Private, on-device receipt capture. The photo is decoded, transformed,
 * re-encoded (which strips EXIF) and hashed entirely in the browser — it is
 * never uploaded, transmitted or persisted. "Use photo" produces a typed
 * ProcessedReceiptImage for stage 4B; nothing is saved here.
 */

interface Props {
  open: boolean
  onClose: () => void
  /** Receives the typed local result. The caller owns the result's objectUrl. */
  onUse: (result: ProcessedReceiptImage) => void
}

const MAX_OUTPUT_SIDE = 2400
const OUTPUT_QUALITY = 0.82
const ACCEPT = 'image/jpeg,image/png,image/webp'
const DEFAULT_CROP: NormalizedRect = { x: 0.08, y: 0.08, width: 0.84, height: 0.84 }

export function ReceiptCaptureModal({ open, onClose, onUse }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'receipts'])
  const { state, load, process, cancelProcessing, reset } = useReceiptImage()

  const [rotation, setRotation] = useState(0)
  const [crop, setCrop] = useState<NormalizedRect | null>(null)
  const [cropMode, setCropMode] = useState(false)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const firedRef = useRef<string | null>(null)

  const resetTransforms = () => {
    setRotation(0)
    setCrop(null)
    setCropMode(false)
  }

  // Full reset whenever the modal is closed.
  useEffect(() => {
    if (!open) {
      firedRef.current = null
      resetTransforms()
      reset()
    }
  }, [open, reset])

  // Hand the typed result to the caller once, when processing completes.
  useEffect(() => {
    if (state.status === 'ready' && firedRef.current !== state.result.sha256) {
      firedRef.current = state.result.sha256
      onUse(state.result)
    }
  }, [state, onUse])

  const handleFile = (file: File, source: 'camera' | 'gallery' | 'file') => {
    resetTransforms()
    void load({ blob: file, fileName: file.name, declaredMimeType: file.type, source })
  }

  const onPick = (e: React.ChangeEvent<HTMLInputElement>, source: 'camera' | 'gallery') => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-selecting the same file
    if (file) handleFile(file, source)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file, 'file')
  }

  const rotate = () => {
    setRotation((r) => (r + 1) % 4)
    // A rotation changes the frame, so any crop is cleared.
    setCrop(null)
    setCropMode(false)
  }

  const toggleCrop = () => {
    if (cropMode) {
      setCropMode(false)
    } else {
      setCrop((c) => c ?? DEFAULT_CROP)
      setCropMode(true)
    }
  }

  const resetCrop = () => {
    setCrop(null)
    setCropMode(false)
  }

  const retake = () => {
    firedRef.current = null
    resetTransforms()
    reset()
  }

  const usePhoto = () => {
    void process({
      transform: { rotationQuarterTurns: normalizeQuarterTurns(rotation), crop: crop ?? undefined },
      maxSide: MAX_OUTPUT_SIDE,
      output: 'image/webp',
      quality: OUTPUT_QUALITY,
    })
  }

  const cornerLabel = (corner: CropCorner) =>
    `${t('receipts:a11y.cropRegion')} · ${corner.toUpperCase()}`

  const hasSource = state.status === 'loaded' || state.status === 'processing' || state.status === 'ready'
  const isProcessing = state.status === 'processing'
  const isReady = state.status === 'ready'

  const footer = hasSource ? (
    <>
      <Button variant="secondary" onClick={retake} leadingIcon={<RefreshCw className="h-5 w-5" aria-hidden="true" />}>
        {t('receipts:actions.retake')}
      </Button>
      {isProcessing ? (
        <Button variant="secondary" onClick={cancelProcessing} leadingIcon={<X className="h-5 w-5" aria-hidden="true" />}>
          {t('receipts:actions.cancel')}
        </Button>
      ) : (
        <Button
          onClick={usePhoto}
          loading={isProcessing}
          disabled={isReady}
          leadingIcon={<Check className="h-5 w-5" aria-hidden="true" />}
        >
          {t('receipts:actions.use')}
        </Button>
      )}
    </>
  ) : undefined

  return (
    <Modal open={open} onClose={onClose} title={t('receipts:title')} closeLabel={t('common:close')} footer={footer}>
      <div className="flex flex-col gap-4">
        <p className="inline-flex items-center gap-2 rounded-md bg-primary-soft px-3 py-2 text-sm text-primary">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t('receipts:privacyNotice')}
        </p>

        {/* Hidden inputs: the camera one uses capture="environment" (rear camera
            on phones); the gallery one is a plain picker. No permission is asked
            beyond the native file/camera dialog. */}
        <input
          ref={cameraInputRef}
          type="file"
          accept={ACCEPT}
          capture="environment"
          className="sr-only"
          data-testid="receipt-camera-input"
          onChange={(e) => onPick(e, 'camera')}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          data-testid="receipt-gallery-input"
          onChange={(e) => onPick(e, 'gallery')}
        />

        {state.status === 'error' && (
          <Alert tone="danger">{t(`receipts:errors.${state.code}` as 'receipts:errors.processing_failed')}</Alert>
        )}

        {!hasSource ? (
          <div
            className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border p-6 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          >
            <ImagePlus className="h-8 w-8 text-ink-subtle" aria-hidden="true" />
            <p className="text-sm text-ink-muted">{t('receipts:dropHint')}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                onClick={() => cameraInputRef.current?.click()}
                leadingIcon={<Camera className="h-5 w-5" aria-hidden="true" />}
              >
                {t('receipts:actions.capture')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => galleryInputRef.current?.click()}
                leadingIcon={<ImagePlus className="h-5 w-5" aria-hidden="true" />}
              >
                {t('receipts:actions.choose')}
              </Button>
            </div>
            <p className="text-xs text-ink-subtle">{t('receipts:formats')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <ReceiptPreview
              source={state.source}
              rotationQuarterTurns={rotation}
              crop={crop}
              cropMode={cropMode}
              onCropChange={setCrop}
              previewLabel={t('receipts:a11y.preview')}
              cropLabel={t('receipts:a11y.cropRegion')}
              cornerLabel={cornerLabel}
              processedUrl={isReady ? state.result.objectUrl : undefined}
            />

            {isProcessing && (
              <div>
                <div className="flex items-center justify-between text-sm text-ink-muted">
                  <span>{t('receipts:processing')}</span>
                  <span className="tabular-nums">{Math.round(state.progress * 100)}%</span>
                </div>
                <div
                  className="mt-1 h-2 overflow-hidden rounded-full bg-surface-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(state.progress * 100)}
                >
                  <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(state.progress * 100)}%` }} />
                </div>
              </div>
            )}

            {isReady && (
              <dl className="grid grid-cols-2 gap-2 rounded-md bg-surface-muted p-3 text-sm">
                <dt className="text-ink-muted">{t('receipts:result.dimensions')}</dt>
                <dd className="text-right tabular-nums text-ink">{state.result.width} × {state.result.height}</dd>
                <dt className="text-ink-muted">{t('receipts:result.fileSize')}</dt>
                <dd className="text-right tabular-nums text-ink">{formatBytes(state.result.byteSize)}</dd>
                <dt className="text-ink-muted">{t('receipts:result.format')}</dt>
                <dd className="text-right uppercase text-ink">{state.result.mimeType.replace('image/', '')}</dd>
              </dl>
            )}

            {state.status === 'loaded' && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={rotate} leadingIcon={<RotateCw className="h-4 w-4" aria-hidden="true" />}>
                  {t('receipts:actions.rotate')}
                </Button>
                <Button
                  variant={cropMode ? 'primary' : 'secondary'}
                  onClick={toggleCrop}
                  leadingIcon={<Crop className="h-4 w-4" aria-hidden="true" />}
                >
                  {cropMode ? t('receipts:actions.applyCrop') : t('receipts:actions.crop')}
                </Button>
                {crop && (
                  <Button variant="ghost" onClick={resetCrop}>
                    {t('receipts:actions.resetCrop')}
                  </Button>
                )}
              </div>
            )}

            {isReady && <p className="text-sm font-medium text-positive">{t('receipts:ready')}</p>}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** Human-readable byte size — display only (never a financial value). */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
