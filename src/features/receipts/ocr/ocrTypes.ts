/**
 * Structured, explainable OCR draft model (Etapa 4B). Every extracted value is a
 * candidate carrying its confidence, the evidence it came from, why it was
 * chosen, whether it was printed / derived / a profile suggestion, and a warning
 * when it is ambiguous. Money is always a decimal STRING (never Number/float).
 * Nothing here is persisted — the raw text lives only in session memory.
 */

/** Where a candidate came from in the OCR output. */
export interface ReceiptOcrEvidence {
  /** Zero-based line index in the recognized text. */
  line: number
  /** The recognized line text (session memory only). */
  lineText: string
  /** Character offsets of the match within the line, if applicable. */
  matchStart?: number
  matchEnd?: number
  /** The rule/heuristic that produced the match (e.g. 'label:total'). */
  rule: string
}

export type ReceiptFieldSource = 'printed' | 'derived' | 'profile_suggestion'

/** A single extracted field with full provenance. */
export interface ReceiptOcrField<T> {
  value: T
  /** 0..1 confidence for this specific choice. */
  confidence: number
  evidence: ReceiptOcrEvidence[]
  /** Human-readable reason the value was selected. */
  reason: string
  source: ReceiptFieldSource
  /** Set when the value is ambiguous and needs confirmation. */
  warning?: string
  /** Close alternatives kept when the choice is not certain. */
  alternatives?: T[]
}

/** A monetary candidate — amount as a canonical decimal string. */
export interface ReceiptMoneyCandidate {
  /** Canonical decimal string, e.g. '12.50' (never a Number). */
  amount: string
  /** The exact token as recognized. */
  rawText: string
  /** ISO currency if determinable for this token. */
  currency?: string
  confidence: number
  evidence: ReceiptOcrEvidence
}

/** A date/time candidate. Ambiguous day/month order is flagged. */
export interface ReceiptDateCandidate {
  /** ISO 'YYYY-MM-DD' when confidently ordered, else undefined. */
  iso?: string
  year?: number
  month?: number
  day?: number
  /** 'HH:MM' (24h) when a time is printed. */
  time?: string
  /** True when dd/mm vs mm/dd cannot be resolved. */
  ambiguous: boolean
  rawText: string
  confidence: number
  evidence: ReceiptOcrEvidence
}

/** A line item candidate. Any part may be absent — nothing is invented. */
export interface ReceiptLineItemCandidate {
  description: ReceiptOcrField<string>
  quantity?: ReceiptOcrField<string>
  unitPrice?: ReceiptMoneyCandidate
  total?: ReceiptMoneyCandidate
}

export type ReceiptWarningSeverity = 'info' | 'warn'

export interface ReceiptOcrWarning {
  /** Stable code, e.g. 'ambiguous_date', 'ambiguous_currency', 'low_confidence'. */
  code: string
  /** Field the warning refers to, if any. */
  field?: string
  severity: ReceiptWarningSeverity
}

/**
 * The full local draft produced from an OCR run. Handed to stage 4C (verify +
 * save); NOTHING is saved or turned into a transaction in 4B.
 */
export interface ReceiptOcrResult {
  engine: 'tesseract-local'
  /** Language the user selected. */
  selectedLanguage: string
  /** Tesseract languages actually used (e.g. ['ron','eng']). */
  effectiveLanguages: string[]
  /** Text direction for display of the raw text. */
  direction: 'ltr' | 'rtl'

  merchant?: ReceiptOcrField<string>
  date?: ReceiptOcrField<ReceiptDateCandidate>
  total?: ReceiptOcrField<ReceiptMoneyCandidate>
  subtotal?: ReceiptOcrField<ReceiptMoneyCandidate>
  /** One or more tax/VAT lines. */
  taxes: ReceiptOcrField<ReceiptMoneyCandidate>[]
  currency?: ReceiptOcrField<string>
  paymentMethod?: ReceiptOcrField<string>
  items: ReceiptLineItemCandidate[]

  /** Raw recognized text — session memory only, never persisted. */
  rawText: string
  /** 0..1 overall confidence (engine + extraction). */
  overallConfidence: number
  warnings: ReceiptOcrWarning[]
}
