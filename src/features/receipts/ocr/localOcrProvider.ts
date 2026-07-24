import type { ProcessedReceiptImage, ReceiptOcrProvider, ReceiptProcessHooks } from '../types'
import type { ReceiptOcrResult } from './ocrTypes'
import type { OcrLanguage } from './languages'
import { decimalHintFor, tesseractLangsFor } from './languages'
import { extractReceipt, linesFromText } from './extract'
import type { OcrLine } from './extract'
import { defaultTesseractConfig } from './ocrConfig'
import type { TesseractAssetConfig } from './ocrConfig'

/**
 * The on-device OCR provider (Etapa 4B). It runs Tesseract.js in a Web Worker,
 * fetching ONLY static assets (worker/core/traineddata) from the configured
 * source, and passing the photo to the worker in-process (never over the
 * network). Tesseract.js is lazy-imported so it stays out of the initial bundle.
 * The worker is reused while the language set is unchanged and terminated on
 * dispose. Cancellation is handled by the caller terminating the provider.
 */

/** Minimal engine seam so tests can inject a deterministic fake (no real WASM). */
export interface OcrEngineWorker {
  /** The joined language key this worker was created for (e.g. 'ron+eng'). */
  readonly langs: string
  recognize(image: Blob, onProgress?: (p: number) => void): Promise<{ text: string; lines: OcrLine[] }>
  terminate(): Promise<void> | void
}

export interface OcrEngine {
  createWorker(
    langs: string[],
    config: TesseractAssetConfig,
    onProgress?: (p: number) => void,
  ): Promise<OcrEngineWorker>
}

/** Lazily loads Tesseract.js and adapts it to the OcrEngine seam. */
export async function loadTesseractEngine(): Promise<OcrEngine> {
  const Tesseract = await import('tesseract.js')
  return {
    async createWorker(langs, config, onProgress) {
      const worker = await Tesseract.createWorker(langs, 1, {
        langPath: config.langPath,
        corePath: config.corePath,
        workerPath: config.workerPath,
        logger: (m: { status: string; progress: number }) => {
          if (onProgress && m.status === 'recognizing text') onProgress(m.progress)
        },
      })
      return {
        langs: langs.join('+'),
        async recognize(image) {
          const result = await worker.recognize(image)
          const data = result.data as unknown as {
            text?: string
            lines?: { text?: string; confidence?: number }[]
          }
          const rawLines = data.lines ?? []
          const lines: OcrLine[] = rawLines.map((l) => ({
            text: l.text ?? '',
            confidence: typeof l.confidence === 'number' ? Math.max(0, Math.min(1, l.confidence / 100)) : 0.5,
          }))
          return { text: data.text ?? '', lines }
        },
        async terminate() {
          await worker.terminate()
        },
      }
    },
  }
}

export interface LocalOcrOptions {
  language: OcrLanguage
  /** Add English as a secondary language for Latin scripts. */
  combineEnglish?: boolean
  /** Base/profile currency — passed to extraction as a suggestion only. */
  profileCurrency?: string
  config?: TesseractAssetConfig
  /** Injectable engine loader (defaults to the lazy Tesseract loader). */
  engineLoader?: () => Promise<OcrEngine>
}

export class LocalOcrProvider implements ReceiptOcrProvider {
  readonly id = 'local-tesseract'
  readonly label = 'On-device OCR'

  private engine: OcrEngine | null = null
  private worker: OcrEngineWorker | null = null
  private readonly opts: LocalOcrOptions

  constructor(opts: LocalOcrOptions) {
    this.opts = opts
  }

  isAvailable(): boolean {
    return typeof Worker !== 'undefined'
  }

  private async getEngine(): Promise<OcrEngine> {
    if (!this.engine) this.engine = await (this.opts.engineLoader ?? loadTesseractEngine)()
    return this.engine
  }

  async extract(image: ProcessedReceiptImage, hooks?: ReceiptProcessHooks): Promise<ReceiptOcrResult> {
    const langs = tesseractLangsFor(this.opts.language, Boolean(this.opts.combineEnglish))
    const key = langs.join('+')
    const engine = await this.getEngine()

    // Reuse the worker while the language set is unchanged.
    if (!this.worker || this.worker.langs !== key) {
      await this.worker?.terminate()
      this.worker = await engine.createWorker(langs, this.opts.config ?? defaultTesseractConfig, hooks?.onProgress)
    }
    if (hooks?.signal?.aborted) throw new DOMException('aborted', 'AbortError')

    const { text, lines } = await this.worker.recognize(image.processedBlob, hooks?.onProgress)
    const ocrLines: OcrLine[] = lines.length > 0 ? lines : linesFromText(text)

    return extractReceipt(text, ocrLines, {
      selectedLanguage: this.opts.language.code,
      effectiveLanguages: langs,
      direction: this.opts.language.rtl ? 'rtl' : 'ltr',
      decimalHint: decimalHintFor(this.opts.language),
      profileCurrency: this.opts.profileCurrency,
    })
  }

  /** Terminates the worker and frees its memory. */
  async dispose(): Promise<void> {
    await this.worker?.terminate()
    this.worker = null
  }
}
