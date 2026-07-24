/**
 * Fixed, configurable sources for the Tesseract assets (Etapa 4B). Only STATIC
 * assets are ever fetched from here — the worker script, the WASM core and the
 * per-language traineddata. The photo, its hash, the OCR text and any extracted
 * value are NEVER put in a request. Versions are pinned (match the lockfile) and
 * every path is overridable via env for self-hosting.
 */

const env = import.meta.env as unknown as Record<string, string | undefined>

export interface TesseractAssetConfig {
  /** Directory of `<lang>.traineddata.gz` files (only the needed pack is loaded). */
  langPath: string
  /** Directory of the WASM core. */
  corePath: string
  /** URL of the worker script. */
  workerPath: string
}

/** Pinned defaults; a `fast` traineddata set keeps downloads small. */
export const defaultTesseractConfig: TesseractAssetConfig = {
  langPath: env.VITE_TESSERACT_LANG_PATH || 'https://tessdata.projectnaptha.com/4.0.0_fast',
  corePath: env.VITE_TESSERACT_CORE_PATH || 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0',
  workerPath: env.VITE_TESSERACT_WORKER_PATH || 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js',
}
