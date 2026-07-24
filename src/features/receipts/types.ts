/**
 * Etapa 4A — types for the private, on-device receipt capture pipeline. The raw
 * photo is processed ENTIRELY in the browser and is never uploaded, transmitted
 * or persisted (no Supabase, no Storage, no localStorage/IndexedDB). OCR and
 * field extraction arrive in 4B; the interfaces here are shaped so a future
 * on-device provider (e.g. a LocalOcrProvider) can be added without reshaping
 * the pipeline — deliberately with no cloud/Azure provider.
 */

/** A supported, sniffed raster format (never trusted from extension/MIME). */
export type ReceiptImageFormat = 'jpeg' | 'png' | 'webp'

/** The output encoding chosen for the processed receipt. */
export type ReceiptOutputMimeType = 'image/webp' | 'image/jpeg'

/** Where the image came from (informational only). */
export type ReceiptImageSource = 'camera' | 'gallery' | 'file'

/** Raw, user-provided image handed to the processor. The bytes never leave the
 *  device; only a processed, EXIF-stripped copy is produced for later stages. */
export interface ReceiptImageInput {
  /** The original file/blob bytes (camera, gallery or file picker). */
  blob: Blob
  /** Original file name, if any. Used only for display, never rendered as HTML. */
  fileName?: string
  /** Browser-declared MIME type — advisory only; magic bytes are authoritative. */
  declaredMimeType?: string
  /** Origin of the image. */
  source?: ReceiptImageSource
}

/** A rectangle in normalized [0,1] coordinates of the orientation-corrected image. */
export interface NormalizedRect {
  x: number
  y: number
  width: number
  height: number
}

/** Manual, in-UI transforms applied before the final encode. */
export interface ReceiptTransform {
  /** Extra clockwise quarter turns applied ON TOP of EXIF orientation. */
  rotationQuarterTurns: 0 | 1 | 2 | 3
  /** Optional crop rectangle (normalized). Omitted means the full image. */
  crop?: NormalizedRect
}

export interface ReceiptProcessOptions {
  transform: ReceiptTransform
  /** Longest output side in pixels; the image is only ever downscaled. */
  maxSide: number
  /** Preferred output encoding. */
  output: ReceiptOutputMimeType
  /** Encoder quality in [0,1] — tuned to keep receipt text legible. */
  quality: number
}

/** Optional progress/cancellation hooks for a processing run. */
export interface ReceiptProcessHooks {
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}

/**
 * The typed local result handed to stage 4B. Nothing here is persisted in 4A —
 * the caller owns the object URL (and must revoke it) and the blob lives only in
 * memory.
 */
export interface ProcessedReceiptImage {
  processedBlob: Blob
  /** In-memory object URL for preview; the caller owns revoking it. */
  objectUrl: string
  /** Lowercase hex SHA-256 of the processed bytes — for future dedup only. */
  sha256: string
  mimeType: ReceiptOutputMimeType
  width: number
  height: number
  byteSize: number
}

/**
 * The local image processor. Implementations run entirely on-device (a Web
 * Worker where safe, with a main-thread fallback) and never upload or persist
 * the image.
 */
export interface ReceiptImageProcessor {
  process(
    input: ReceiptImageInput,
    options: ReceiptProcessOptions,
    hooks?: ReceiptProcessHooks,
  ): Promise<ProcessedReceiptImage>
}

/**
 * OCR contract for stage 4B — declared now so a future on-device engine (e.g. a
 * LocalOcrProvider) can be plugged in without reshaping the pipeline. No OCR is
 * implemented in 4A, and there is intentionally no cloud/Azure provider.
 */
export interface ReceiptOcrProvider {
  /** Stable identifier, e.g. 'local'. */
  readonly id: string
  /** Human-facing name (localized by the caller if surfaced). */
  readonly label: string
  /** Whether this provider can run in the current environment. */
  isAvailable(): boolean | Promise<boolean>
  /** Extract text/fields from an already-processed, on-device image. */
  extract(image: ProcessedReceiptImage, hooks?: ReceiptProcessHooks): Promise<ReceiptOcrResult>
}

/**
 * Placeholder OCR result shape. The concrete field extractor (merchant, amount,
 * date, …) is defined in 4B; `fields` is intentionally left open so amounts can
 * be modelled as decimal strings there — never as Number/float.
 */
export interface ReceiptOcrResult {
  /** Raw recognized text, line-preserving. */
  rawText: string
  /** Structured fields — populated in 4B. */
  fields: Record<string, unknown>
}
