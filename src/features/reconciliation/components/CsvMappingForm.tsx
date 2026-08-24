import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, Check, Pencil, RotateCcw, Save } from 'lucide-react'
import { Alert, Button, Card, Checkbox, Input, Select } from '@/components/ui'
import { useHousehold } from '@/features/finance/useFinance'
import { parseCsvRows } from '../parsers/csv'
import type { CsvMapping, Delimiter, SignMode } from '../parsers/csv'
import { COMMON_DATE_FORMATS } from '../parsers/dates'
import { mappingToProfileConfig, profileToMapping } from '../profileMapping'
import { useArchiveProfile, useCreateProfile, useImportProfiles, useRestoreProfile, useUpdateProfile } from '../useProfiles'
import { SyncProfilesCard } from './SyncProfilesCard'

/**
 * Interactive CSV column mapping. The user confirms the delimiter, header,
 * date/number formats, sign convention and what each column means. The debit/
 * credit meaning is never assumed. Mappings can be saved as synced profiles
 * (stored in the account, available on all devices).
 */

interface Props {
  text: string
  delimiter: Delimiter
  mapping: CsvMapping
  onChange: (m: CsvMapping) => void
  accountId: string | null
  onProfileApplied: (name: string | null) => void
  onBack: () => void
  onNext: () => void
}

type ColKey = keyof CsvMapping['columns']

const COL_LABEL: Record<ColKey, string> = {
  bookingDate: 'reconciliation:csv.colDate',
  valueDate: 'reconciliation:csv.colValueDate',
  amount: 'reconciliation:csv.colAmount',
  debit: 'reconciliation:csv.colDebit',
  credit: 'reconciliation:csv.colCredit',
  description: 'reconciliation:csv.colDescription',
  merchant: 'reconciliation:csv.colMerchant',
  reference: 'reconciliation:csv.colReference',
  externalId: 'reconciliation:csv.colExternalId',
  balanceAfter: 'reconciliation:csv.colBalanceAfter',
  currency: 'reconciliation:csv.colCurrency',
}

export function CsvMappingForm({ text, delimiter, mapping, onChange, accountId, onProfileApplied, onBack, onNext }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'reconciliation'])
  const household = useHousehold()
  const profiles = useImportProfiles()
  const archivedProfiles = useImportProfiles(true)
  const createProfile = useCreateProfile()
  const updateProfile = useUpdateProfile()
  const archiveProfile = useArchiveProfile()
  const restoreProfile = useRestoreProfile()
  const [profileName, setProfileName] = useState('')
  const [institution, setInstitution] = useState('')
  const [forThisAccount, setForThisAccount] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [showArchivedProfiles, setShowArchivedProfiles] = useState(false)

  const activeDelim = mapping.delimiter ?? delimiter
  const rows = useMemo(() => parseCsvRows(text, activeDelim), [text, activeDelim])
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const sampleRows = mapping.hasHeader ? rows.slice(1, 4) : rows.slice(0, 3)
  const headerRow = mapping.hasHeader ? rows[0] ?? [] : []

  const applyProfile = (id: string) => {
    const p = (profiles.data ?? []).find((x) => x.id === id)
    if (!p) return
    onChange(profileToMapping(p.config, headerRow))
    onProfileApplied(p.name)
  }

  const saveProfile = async () => {
    if (profileName.trim() === '' || !household.data) return
    setProfileError(null)
    try {
      await createProfile.mutateAsync({
        householdId: household.data,
        name: profileName.trim(),
        institutionName: institution.trim() || null,
        accountId: forThisAccount ? accountId : null,
        config: mappingToProfileConfig(mapping, headerRow),
      })
      setProfileName('')
      setInstitution('')
      onProfileApplied(profileName.trim())
    } catch {
      setProfileError(t('reconciliation:errors.generic'))
    }
  }

  const colOptions = useMemo(() => {
    const header = mapping.hasHeader ? rows[0] ?? [] : []
    const opts: { value: string; label: string }[] = [{ value: '-1', label: t('reconciliation:csv.colNone') }]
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
        <h2 className="text-lg font-semibold text-ink">{t('reconciliation:csv.options')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('reconciliation:csv.delimiter')}
            value={activeDelim}
            onChange={(e) => set({ delimiter: e.target.value as Delimiter })}
            options={[
              { value: ',', label: t('reconciliation:csv.delimiterComma') },
              { value: ';', label: t('reconciliation:csv.delimiterSemicolon') },
              { value: '\t', label: t('reconciliation:csv.delimiterTab') },
            ]}
          />
          <Select
            label={t('reconciliation:csv.dateFormat')}
            value={mapping.dateFormat}
            onChange={(e) => set({ dateFormat: e.target.value })}
            options={COMMON_DATE_FORMATS.map((f) => ({ value: f, label: f }))}
          />
          <Select
            label={t('reconciliation:csv.decimalSeparator')}
            value={mapping.decimalSeparator ?? ''}
            onChange={(e) => set({ decimalSeparator: (e.target.value || undefined) as CsvMapping['decimalSeparator'] })}
            options={[
              { value: '', label: t('reconciliation:csv.sepAuto') },
              { value: '.', label: t('reconciliation:csv.sepDot') },
              { value: ',', label: t('reconciliation:csv.sepComma') },
            ]}
          />
          <Select
            label={t('reconciliation:csv.thousandsSeparator')}
            value={mapping.thousandsSeparator ?? ''}
            onChange={(e) => set({ thousandsSeparator: (e.target.value || undefined) as CsvMapping['thousandsSeparator'] })}
            options={[
              { value: '', label: t('reconciliation:csv.sepAuto') },
              { value: '.', label: t('reconciliation:csv.sepDot') },
              { value: ',', label: t('reconciliation:csv.sepComma') },
              { value: ' ', label: t('reconciliation:csv.sepSpace') },
            ]}
          />
          <Select
            label={t('reconciliation:csv.signMode')}
            value={mapping.signMode}
            onChange={(e) => set({ signMode: e.target.value as SignMode })}
            options={[
              { value: 'signed', label: t('reconciliation:csv.signSigned') },
              { value: 'debit_credit', label: t('reconciliation:csv.signDebitCredit') },
            ]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Checkbox
            label={t('reconciliation:csv.hasHeader')}
            checked={mapping.hasHeader}
            onChange={(e) => set({ hasHeader: e.target.checked })}
          />
          <Checkbox
            label={t('reconciliation:csv.invertSign')}
            checked={Boolean(mapping.invertSign)}
            onChange={(e) => set({ invertSign: e.target.checked })}
          />
          <p className="text-xs text-ink-subtle">{t('reconciliation:csv.invertHint')}</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-ink">{t('reconciliation:csv.columns')}</h2>
          <p className="text-xs text-ink-subtle">{t('reconciliation:csv.columnsHint')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {columnFields.map((key) => (
            <Select
              key={key}
              label={t(COL_LABEL[key] as 'reconciliation:csv.colDate')}
              value={colValue(key)}
              onChange={(e) => setCol(key, e.target.value)}
              options={colOptions}
            />
          ))}
        </div>
      </section>

      {/* Live sample — the FILE'S OWN CELLS, verbatim.
          Gate 9b-b: this is the one place a raw, unformatted value is correct,
          because choosing a column means reading exactly what the bank wrote.
          `data-raw-file-preview` marks it as such, so the preview audit can
          tell "the file says 2026-03-02" apart from "the UI leaked a stored
          date". The scroller is focusable for the same reason as the other
          wide tables (axe `scrollable-region-focusable`). */}
      <section className="flex flex-col gap-2">
        <div
          data-raw-file-preview="true"
          tabIndex={0}
          role="region"
          aria-label={t('reconciliation:csv.sample')}
          className="overflow-x-auto rounded-md border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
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

      {/* Profiles (synced to the account) */}
      <SyncProfilesCard />
      <section className="flex flex-col gap-3 rounded-md bg-surface-muted p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-ink">{t('reconciliation:csv.profile')}</span>
          <span className="text-xs text-ink-subtle">{t('reconciliation:csv.profileAllDevices')}</span>
        </div>

        {(profiles.data ?? []).length === 0 ? (
          <p className="text-xs text-ink-subtle">{t('reconciliation:csv.profileEmpty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(profiles.data ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface px-2 py-1.5">
                {renaming?.id === p.id ? (
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      className="min-h-touch flex-1 rounded-md border border-border bg-surface px-2 text-sm"
                      value={renaming.name}
                      aria-label={t('reconciliation:csv.profileRenamePrompt')}
                      onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                    />
                    <Button
                      variant="ghost"
                      leadingIcon={<Check className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => {
                        if (renaming.name.trim()) updateProfile.mutate({ id: p.id, name: renaming.name.trim() })
                        setRenaming(null)
                      }}
                    >
                      {t('common:save')}
                    </Button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="min-h-touch flex-1 text-start text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      onClick={() => applyProfile(p.id)}
                    >
                      {p.name}
                      {p.institutionName ? <span className="ms-1 text-xs font-normal text-ink-subtle">· {p.institutionName}</span> : null}
                    </button>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" onClick={() => applyProfile(p.id)}>{t('reconciliation:csv.profileUse')}</Button>
                      <Button variant="ghost" leadingIcon={<Pencil className="h-4 w-4" aria-hidden="true" />} aria-label={t('reconciliation:csv.profileRename')} onClick={() => setRenaming({ id: p.id, name: p.name })}>
                        {t('reconciliation:csv.profileRename')}
                      </Button>
                      <Button variant="ghost" leadingIcon={<Archive className="h-4 w-4" aria-hidden="true" />} aria-label={t('reconciliation:csv.profileArchive')} onClick={() => archiveProfile.mutate(p.id)}>
                        {t('reconciliation:csv.profileArchive')}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {(archivedProfiles.data ?? []).length > 0 && (
          <>
            <Button variant="ghost" onClick={() => setShowArchivedProfiles((value) => !value)}>
              {t(showArchivedProfiles ? 'reconciliation:csv.profileHideArchived' : 'reconciliation:csv.profileShowArchived')}
            </Button>
            {showArchivedProfiles && (
              <ul className="flex flex-col gap-2">
                {(archivedProfiles.data ?? []).map((profile) => (
                  <li key={profile.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface px-2 py-1.5">
                    <span className="text-sm font-medium text-ink-muted">{profile.name}</span>
                    <Button
                      variant="ghost"
                      leadingIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => restoreProfile.mutate(profile.id)}
                    >
                      {t('reconciliation:csv.profileRestore')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {(profileError || archiveProfile.isError || restoreProfile.isError) && (
          <Alert tone="danger">{profileError ?? t('reconciliation:errors.generic')}</Alert>
        )}
        <div className="flex flex-col gap-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input label={t('reconciliation:csv.profileName')} value={profileName} onChange={(e) => setProfileName(e.target.value)} />
            <Input label={t('reconciliation:csv.profileInstitution')} value={institution} onChange={(e) => setInstitution(e.target.value)} />
          </div>
          {accountId && (
            <Checkbox label={t('reconciliation:csv.profileForAccount')} checked={forThisAccount} onChange={(e) => setForThisAccount(e.target.checked)} />
          )}
          <div>
            <Button
              variant="secondary"
              leadingIcon={<Save className="h-4 w-4" aria-hidden="true" />}
              disabled={profileName.trim() === '' || createProfile.isPending}
              loading={createProfile.isPending}
              onClick={saveProfile}
            >
              {t('reconciliation:csv.profileSave')}
            </Button>
          </div>
        </div>
        <p className="text-xs text-ink-subtle">{t('reconciliation:csv.profileSyncedHint')}</p>
      </section>

      <div className="flex items-center justify-between">
        <Button variant="secondary" onClick={onBack}>{t('reconciliation:wizard.back')}</Button>
        <Button onClick={onNext}>{t('reconciliation:wizard.next')}</Button>
      </div>
    </Card>
  )
}
