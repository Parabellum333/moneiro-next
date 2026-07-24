/**
 * Centralized, multilingual label dictionary (Etapa 4B). One place maps the
 * receipt concepts (total / subtotal / tax / payment) to their labels across the
 * supported languages — no scattered switches. Matching is case-insensitive and
 * accent-insensitive; CJK labels match without word boundaries.
 */

export type ReceiptConcept = 'total' | 'subtotal' | 'tax' | 'payment'

/** Lowercased, de-accented label variants per concept. */
const LABELS: Record<ReceiptConcept, string[]> = {
  total: [
    'total', 'totale', 'total a payer', 'total ttc', 'grand total', 'amount due', 'balance due',
    'suma', 'total de plata', 'de plata', 'gesamt', 'gesamtbetrag', 'summe', 'montant', 'importe',
    'totaal', 'toplam', 'genel toplam', 'razem', 'do zaplaty', 'celkem', 'k uhrade', 'summa',
    'yhteensa', 'sum', 'sunma', 'συνολο', 'الاجمالي', 'المجموع', 'סה"כ', 'סהכ', 'jumlah', 'total bayar',
    '合計', 'ごうけい', '总计', '合计', '總計', 'कुल', 'योग',
  ],
  subtotal: [
    'subtotal', 'sub total', 'subtotale', 'zwischensumme', 'sous-total', 'sous total', 'sub-total',
    'ara toplam', 'subtotaal', 'suma partiala', 'valoare', 'net', 'delsumma', 'valisumma',
    '小計', '小计', 'उप-योग',
  ],
  tax: [
    'tva', 'vat', 'tax', 'mwst', 'mw-st', 'mwst.', 'iva', 'btw', 'kdv', 'moms', 'alv', 'gst',
    'φπα', 'ضريبة', 'מע"מ', 'מעמ', 'ppn', 'dph', 'dan', 'podatek', 'impuesto', 'taxe', 'sales tax',
    '消費税', '税', '增值税', 'कर', 'जीएसटी',
  ],
  payment: [
    'cash', 'card', 'visa', 'mastercard', 'maestro', 'amex', 'numerar', 'contactless', 'debit',
    'credit', 'carte', 'carte bancaire', 'karte', 'kart', 'kredi karti', 'nakit', 'efectivo',
    'tarjeta', 'cartao', 'contant', 'pinnen', 'kontant', 'kateinen', 'gotowka', 'hotovost',
    'μετρητα', 'نقد', 'بطاقة', 'מזומן', 'tunai', 'kartu', '現金', 'カード', '现金', 'नकद',
  ],
}

/** Strips diacritics and lowercases for robust matching. */
export function foldLabel(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const HAS_LETTER = /[a-z]/

/** Returns the matched label for a concept in the line, or null. Latin labels
 *  require a token boundary; non-Latin labels match as substrings. */
export function matchLabel(line: string, concept: ReceiptConcept): string | null {
  const folded = foldLabel(line)
  for (const label of LABELS[concept]) {
    const idx = folded.indexOf(label)
    if (idx === -1) continue
    if (HAS_LETTER.test(label)) {
      const before = folded[idx - 1]
      const after = folded[idx + label.length]
      const boundary = (c: string | undefined) => c === undefined || !/[a-z0-9]/.test(c)
      if (!boundary(before) || !boundary(after)) continue
    }
    return label
  }
  return null
}

/** True when the line looks like a tax/VAT LABEL line (not a tax id). */
export function isConceptLine(line: string, concept: ReceiptConcept): boolean {
  return matchLabel(line, concept) !== null
}
