import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, Trash2 } from 'lucide-react'
import { Button, Card, Checkbox, Input, Select } from '@/components/ui'
import { parseCsvRows } from '../parsers/csv'
import type { CsvMapping, Delimiter, SignMode } from '../parsers/csv'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import { deleteProfile, loadProfiles, saveProfile } from '../mappingProfiles'
import type { MappingProfile } from '../mappingProfiles'

/**
 * Interactive CSV column mapping. The user confirms the delimiter, header,
 * date/number formats, sign convention and what each column means. The debit/
 * credit meaning is never assumed. Mappings can be saved as local profiles.
 */

interface Props {
  text: string
  delimiter: Delimiter
  mapping: CsvMapping
  onChange: (m: CsvMapping) => void
  onBack: () => void
  onNext: () => void
}

type ColKey = keyof CsvMapping['columns']

const COL_LABEL: Record<ColKey, string> = {
  bookingDate: 'reconciliation.csv.colDate',
  valueDate: 'reconciliation.csv.colValueDate',
  amount: 'reconciliation.csv.colAmount',
  debit: 'reconciliation.csv.colDebit',
  credit: 'reconciliation.csv.colCredit',
  description: 'reconciliation.csv.colDescription',
  merchant: 'reconciliation.csv.colMerchant',
  reference: 'reconciliation.csv.colReference',
  externalId: 'reconciliation.csv.colExternalId',
  balanceAfter: 'reconciliation.csv.colBalanceAfter',
  currency: 'reconciliation.csv.colCurrency',
}

export function CsvMappingForm({ text, delimiter, mapping, onChange, onBack, onNext }: Props) {
  const { t } = useTranslation()
  const [profiles, setProfiles] = useState<MappingProfile[]>([])
  const [profileName, setProfileName] = useState('')

  useEffect(() => setProfiles(loadProfiles()), [])

  const activeDelim = mapping.delimiter ?? delimiter
  const rows = useMemo(() => parseCsvRows(text, activeDelim), [text, activeDelim])
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const sampleRows = mapping.hasHeader ? rows.slice(1, 4) : rows.slice(0, 3)

  const colOptions = useMemo(() => {
    const header = mapping.hasHeader ? rows[0] ?? [] : []
    const opts = [{ value: '-1', label: t('reconciliation.csv.colNone') }]
    for (let i = 0; i < colCount; i += 1) {
      opts.push({ value: String(i), label: mapping.hasHeader ? header[i] || `#${i + 1}` : `#${i + 1}` })
    }
    return opts
  }, [colCount, rows, mapping.hasHeader, t])

  const set = (patch: Partial<CsvMapping>) => onChange({ ...mapping, ...patch })
  const setCol = (key: ColKey, value: string) =>
    onChange({ ...mapping, columns: { ...mapping.columns, [key]: value === '-1' ? null : Number(value) } })
  const colValue = (key: ColKey) => {
    const v = mapping.columns[key]
    return v == null ? '-1' : String(v)
  }

  const columnFields: ColKey[] =
    mapping.signMode === 'debit_credit'
      ? ['bookingDate', 'valueDate', 'debit', 'credit', 'description', 'merchant', 'reference', 'externalId', 'balanceAfter', 'currency']
      : ['bookingDate', 'valueDate', 'amount', 'description', 'merchant', 'reference', 'externalId', 'balanceAfter', 'currency']

  return (
    <Card elevation="plain" className="flex flex-col gap-5 p-4">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">{t('reconciliation.csv.options')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('reconciliation.csv.delimiter')}
            value={activeDelim}
            onChange={(e) => set({ delimiter: e.target.value as Delimiter })}
            options={[
              { value: ',', label: t('reconciliation.csv.delimiterComma') },
              { value: ';', label: t('reconciliation.csv.delimiterSemicolon') },
              { value: '\t', label: t('reconciliation.csv.delimiterTab') },
            ]}
          />
          <Select
            label={t('reconciliation.csv.dateFormat')}
            value={mapping.dateFormat}
            onChange={(e) => set({ dateFormat: e.target.value })}
            options={COMMON_DATE_FORMATS.map((f) => ({ value: f, label: f }))}
          />
          <Select
            label={t('reconciliation.csv.decimalSeparator')}
            value={mapping.decimalSeparator ?? ''}
            onChange={(e) => set({ decimalSeparator: (e.target.value || undefined) as CsvMapping['decimalSeparator'] })}
            options={[
              { value: '', label: t('reconciliation.csv.sepAuto') },
              { value: '.', label: t('reconciliation.csv.sepDot') },
              { value: ',', label: t('reconciliation.csv.sepComma') },
            ]}
          />
          <Select
            label={t('reconciliation.csv.thousandsSeparator')}
            value={mapping.thousandsSeparator ?? ''}
            onChange={(e) => set({ thousandsSeparator: (e.target.value || undefined) as CsvMapping['thousandsSeparator'] })}
            options={[
              { value: '', label: t('reconciliation.csv.sepAuto') },
              { value: '.', label: t('reconciliation.csv.sepDot') },
              { value: ',', label: t('reconciliation.csv.sepComma') },
              { value: ' ', label: t('reconciliation.csv.sepSpace') },
            ]}
          />
          <Select
            label={t('reconciliation.csv.signMode')}
            value={mapping.signMode}
            onChange={(e) => set({ signMode: e.target.value as SignMode })}
            options={[
              { value: 'signed', label: t('reconciliation.csv.signSigned') },
              { value: 'debit_credit', label: t('reconciliation.csv.signDebitCredit') },
            ]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Checkbox
            label={t('reconciliation.csv.hasHeader')}
            checked={mapping.hasHeader}
            onChange={(e) => set({ hasHeader: e.target.checked })}
          />
          <Checkbox
            label={t('reconciliation.csv.invertSign')}
            checked={Boolean(mapping.invertSign)}
            onChange={(e) => set({ invertSign: e.target.checked })}
          />
          <p className="text-xs text-ink-subtle">{t('reconciliation.csv.invertHint')}</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-ink">{t('reconciliation.csv.columns')}</h2>
          <p className="text-xs text-ink-subtle">{t('reconciliation.csv.columnsHint')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {columnFields.map((key) => (
            <Select
              key={key}
              label={t(COL_LABEL[key] as 'reconciliation.csv.colDate')}
              value={colValue(key)}
              onChange={(e) => setCol(key, e.target.value)}
              options={colOptions}
            />
          ))}
        </div>
      </section>

      {/* Live sample */}
      <section className="flex flex-col gap-2">
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[32rem] text-xs">
            <tbody>
              {sampleRows.map((r, ri) => (
                <tr key={ri} className="border-b border-border/60 last:border-0">
                  {Array.from({ length: colCount }).map((_, ci) => (
                    <td key={ci} className="whitespace-nowrap px-2 py-1 text-ink-muted">{r[ci] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Profiles */}
      <section className="flex flex-col gap-2 rounded-md bg-surface-muted p-3">
        <span className="text-sm font-medium text-ink">{t('reconciliation.csv.profile')}</span>
        {profiles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {profiles.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-1 text-xs">
                <button
                  type="button"
                  className="min-h-touch font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  onClick={() => onChange({ ...p.mapping })}
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  aria-label={t('reconciliation.csv.profileDelete')}
                  className="text-ink-subtle hover:text-danger"
                  onClick={() => setProfiles(deleteProfile(p.id))}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[12rem] flex-1">
            <Input
              label={t('reconciliation.csv.profileName')}
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
            />
          </div>
          <Button
            variant="secondary"
            leadingIcon={<Save className="h-4 w-4" aria-hidden="true" />}
            disabled={profileName.trim() === ''}
            onClick={() => {
              setProfiles(saveProfile(profileName.trim(), mapping))
              setProfileName('')
            }}
          >
            {t('reconciliation.csv.profileSave')}
          </Button>
        </div>
        <p className="text-xs text-ink-subtle">{t('reconciliation.csv.profileHint')}</p>
      </section>

      <div className="flex items-center justify-between">
        <Button variant="secondary" onClick={onBack}>{t('reconciliation.wizard.back')}</Button>
        <Button onClick={onNext}>{t('reconciliation.wizard.next')}</Button>
      </div>
    </Card>
  )
}
