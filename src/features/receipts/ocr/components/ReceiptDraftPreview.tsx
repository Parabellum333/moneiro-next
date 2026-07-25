import { useTranslation } from 'react-i18next'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { Alert, Badge } from '@/components/ui'
import type { BadgeTone } from '@/components/ui'
import type {
  ReceiptMoneyCandidate,
  ReceiptOcrField,
  ReceiptOcrResult,
} from '../ocrTypes'

/**
 * Explainable draft preview: every field shows its value, a confidence chip, the
 * reason it was chosen and its source (printed / derived / profile suggestion),
 * with ambiguity warnings surfaced. The recognized text is available in an
 * expandable section (RTL-aware). Nothing here is saved.
 */

interface Props {
  result: ReceiptOcrResult
}

function confidenceTone(c: number): BadgeTone {
  if (c >= 0.7) return 'positive'
  if (c >= 0.45) return 'primary'
  return 'warning'
}

export function ReceiptDraftPreview({ result }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'receipts'])
  const pct = (c: number) => Math.round(c * 100)

  const Field = ({ label, field, value }: { label: string; field?: ReceiptOcrField<unknown>; value?: string }) => (
    <div className="flex flex-col gap-1 border-b border-border/60 py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-ink-muted">{label}</span>
        {field ? (
          <div className="flex items-center gap-2">
            <span className="text-right font-medium text-ink">{value}</span>
            <Badge tone={confidenceTone(field.confidence)}>{t('receipts:ocr.confidence', { percent: pct(field.confidence) })}</Badge>
          </div>
        ) : (
          <span className="text-sm text-ink-subtle">{t('receipts:ocr.notFound')}</span>
        )}
      </div>
      {field && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
          <Badge tone="neutral">
            {t(`receipts:ocr.source.${field.source}` as 'receipts:ocr.source.printed')}
          </Badge>
          <span>{field.reason}</span>
        </div>
      )}
    </div>
  )

  const money = (f?: ReceiptOcrField<ReceiptMoneyCandidate>) => (f ? f.value.amount : undefined)
  const dateText = result.date
    ? result.date.value.iso ?? result.date.value.rawText
    : undefined
  const dateFull = dateText ? `${dateText}${result.date?.value.time ? ` ${result.date.value.time}` : ''}` : undefined

  return (
    <div className="flex flex-col gap-3">
      <p className="inline-flex items-center gap-2 rounded-md bg-primary-soft px-3 py-2 text-sm text-primary">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('receipts:ocr.privacyNote')}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-ink-muted">{t('receipts:ocr.overallConfidence')}</span>
        <Badge tone={confidenceTone(result.overallConfidence)}>{pct(result.overallConfidence)}%</Badge>
      </div>
      <p className="text-xs text-ink-subtle">
        {t('receipts:ocr.effectiveLanguages')}: {result.effectiveLanguages.join(', ')}
      </p>

      {result.warnings.length > 0 && (
        <ul className="flex flex-col gap-2">
          {result.warnings.map((w) => (
            <li key={`${w.code}-${w.field ?? ''}`}>
              <Alert tone={w.severity === 'warn' ? 'warning' : 'info'}>
                <span className="inline-flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {t(`receipts:ocr.warnings.${w.code}` as 'receipts:ocr.warnings.low_confidence')}
                </span>
              </Alert>
            </li>
          ))}
        </ul>
      )}

      <dl className="rounded-md border border-border p-3">
        <Field label={t('receipts:ocr.fields.merchant')} field={result.merchant} value={result.merchant?.value} />
        <Field label={t('receipts:ocr.fields.date')} field={result.date} value={dateFull} />
        <Field label={t('receipts:ocr.fields.total')} field={result.total} value={money(result.total)} />
        <Field label={t('receipts:ocr.fields.subtotal')} field={result.subtotal} value={money(result.subtotal)} />
        {result.taxes.length > 0 ? (
          result.taxes.map((tax, i) => (
            <Field key={i} label={t('receipts:ocr.fields.tax')} field={tax} value={money(tax)} />
          ))
        ) : (
          <Field label={t('receipts:ocr.fields.tax')} />
        )}
        <Field label={t('receipts:ocr.fields.currency')} field={result.currency} value={result.currency?.value} />
        <Field label={t('receipts:ocr.fields.paymentMethod')} field={result.paymentMethod} value={result.paymentMethod?.value} />
      </dl>

      {result.items.length > 0 && (
        <div className="rounded-md border border-border p-3">
          <h3 className="mb-2 text-sm font-medium text-ink">{t('receipts:ocr.fields.items')}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {result.items.map((item, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-ink">
                  {item.quantity ? `${item.quantity.value}× ` : ''}
                  {item.description.value}
                </span>
                <span className="tabular-nums text-ink-muted">{item.total?.amount ?? ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium text-ink">{t('receipts:ocr.showText')}</summary>
        <pre
          dir={result.direction}
          className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-ink-muted"
        >
          {result.rawText}
        </pre>
      </details>
    </div>
  )
}
