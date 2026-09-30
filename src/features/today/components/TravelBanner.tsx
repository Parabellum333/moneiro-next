import { useTranslation } from 'react-i18next'
import { Alert, Button } from '@/components/ui'
import { formatIsoDate } from '@/i18n/format'
import type { TravelMode } from '@/features/finance/travelMode'

/** Track C, CI-C7 — a calm reminder that new entries are being tagged for a trip. */
export function TravelBanner({
  travel,
  language,
  onStop,
}: {
  travel: TravelMode
  language: string
  onStop: () => void
}) {
  const { t } = useTranslation(['money'])
  return (
    <div data-today-section="travel">
      <Alert tone="info" title={t('money:travel.bannerTitle', { tag: travel.tag })}>
        <div className="flex flex-col items-start gap-2">
          <p>
            {t('money:travel.bannerBody', {
              currency: travel.currency,
              date: formatIsoDate(travel.until, language),
            })}
          </p>
          <Button variant="secondary" onClick={onStop}>
            {t('money:travel.stop')}
          </Button>
        </div>
      </Alert>
    </div>
  )
}
