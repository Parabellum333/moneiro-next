import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plane } from 'lucide-react'
import { Alert, Button, Input, Modal, Select } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import type { AccountView } from '../model'
import { validateTravel } from '../travelMode'
import type { TravelMode } from '../travelMode'

export interface TravelModeModalProps {
  open: boolean
  onClose: () => void
  today: string
  accounts: AccountView[]
  travel: TravelMode | null
  onStart: (mode: TravelMode) => void
  onStop: () => void
}

/**
 * Track C, CI-C7 — start or stop travel mode: a trip tag, the currency you
 * will spend in, an optional account in that currency, and the return date.
 */
export function TravelModeModal({
  open,
  onClose,
  today,
  accounts,
  travel,
  onStart,
  onStop,
}: TravelModeModalProps) {
  const { t, i18n } = useTranslation(['common', 'money'])
  const active = accounts.filter((a) => !a.is_archived && !a.is_liability)
  const currencies = [...new Set(active.map((a) => a.currency))].sort()
  const [tag, setTag] = useState('')
  const [currency, setCurrency] = useState(currencies[0] ?? '')
  const [accountId, setAccountId] = useState('')
  const [until, setUntil] = useState(today)
  const [error, setError] = useState(false)
  const accountsInCurrency = active.filter((a) => a.currency === currency)

  const start = () => {
    const mode = validateTravel(
      { tag, currency, accountId: accountId || null, until },
      today,
    )
    if (!mode) {
      setError(true)
      return
    }
    setError(false)
    onStart(mode)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('money:travel.title')}
      closeLabel={t('common:close')}
    >
      {travel ? (
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 text-base text-ink">
            <Plane className="h-5 w-5 text-primary" aria-hidden="true" />
            {t('money:travel.activeSummary', {
              tag: travel.tag,
              currency: travel.currency,
              date: formatIsoDate(travel.until, i18n.language),
            })}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              onStop()
              onClose()
            }}
          >
            {t('money:travel.stop')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">{t('money:travel.intro')}</p>
          <Input
            label={t('money:travel.tag')}
            hint={t('money:travel.tagHint')}
            value={tag}
            maxLength={30}
            onChange={(e) => setTag(e.target.value)}
          />
          <Select
            label={t('money:travel.currency')}
            options={currencies.map((c) => ({ value: c, label: c }))}
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value)
              setAccountId('')
            }}
          />
          <Select
            label={t('money:travel.account')}
            options={[
              { value: '', label: t('money:travel.anyAccount') },
              ...accountsInCurrency.map((a) => ({ value: a.id, label: a.name })),
            ]}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          />
          <Input
            label={t('money:travel.until')}
            type="date"
            min={today}
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
          <p className="text-xs text-ink-subtle">{t('money:travel.fxNote')}</p>
          {error && <Alert tone="danger">{t('money:travel.invalid')}</Alert>}
          <Button onClick={start}>{t('money:travel.start')}</Button>
        </div>
      )}
    </Modal>
  )
}
