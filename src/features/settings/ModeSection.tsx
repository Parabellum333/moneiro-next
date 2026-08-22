import { useTranslation } from 'react-i18next'
import { Alert, Card, SegmentedControl } from '@/components/ui'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import type { DisplayMode } from '@/features/displayMode/displayMode'

/**
 * Premium 1.0 Gate 12-b — Settings group #3 (OWNER APPROVED, Gate 3a §17.6):
 * the mode selector, an explanation of what changes, and a visible confirmation
 * that no data is deleted.
 *
 * Three deliberate choices, each of which was a defect in the previous
 * implementation:
 *
 *  * a radio group, not the `Switch` this used to be — Simple and Advanced are
 *    peers, and a switch names only one of them;
 *  * it saves ITSELF, immediately. The old control was bundled into Settings'
 *    single Save, so toggling the mode rewrote display name, country, tax
 *    residence, base currency and timezone as a side effect (finding F-12-1);
 *  * no confirmation dialog (owner decision 7). The change is instant and
 *    reversible; the reassurance is permanent copy instead, so it is read by
 *    everyone rather than only by whoever hits a modal.
 */
export function ModeSection() {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'settings'])
  const { mode, setMode, error } = useDisplayMode()

  const options: { value: DisplayMode; label: string; description: string }[] = [
    {
      value: 'simple',
      label: t('settings:displayMode.simple'),
      description: t('settings:displayMode.simpleDescription'),
    },
    {
      value: 'advanced',
      label: t('settings:displayMode.advanced'),
      description: t('settings:displayMode.advancedDescription'),
    },
  ]

  return (
    <Card className="flex flex-col gap-4" data-settings-section="display-mode">
      {/* An <h2>, not `CardHeader`'s <h3>: this card sits directly under the
          page <h1>, and skipping a level is a real navigation defect for
          anyone moving through the page by headings. */}
      <h2 className="text-base font-semibold text-ink">
        {t('settings:displayMode.title')}
      </h2>

      <SegmentedControl
        options={options}
        value={mode}
        onChange={setMode}
        label={t('settings:displayMode.title')}
        description={t('settings:displayMode.reassurance')}
        data-segmented="display-mode"
      />

      {/* A failed save is announced, not swallowed — and `useDisplayMode` has
          already snapped the control back to what the account really says, so
          the message and the selection agree. */}
      {error != null && (
        <div data-display-mode-error="">
          <Alert tone="danger">{t('settings:displayMode.saveError')}</Alert>
        </div>
      )}

      {/* The change itself is announced politely rather than by moving focus:
          the reader stays exactly where they are. */}
      <p className="sr-only" role="status" aria-live="polite">
        {mode === 'simple'
          ? t('settings:displayMode.changedToSimple')
          : t('settings:displayMode.changedToAdvanced')}
      </p>
    </Card>
  )
}
