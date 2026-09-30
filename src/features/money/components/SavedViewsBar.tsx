import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bookmark, X } from 'lucide-react'
import { Alert, Button, IconButton, Input } from '@/components/ui'
import { hasActiveFilters } from '../transactionFilters'
import type { TransactionFilterState } from '../transactionFilters'
import { addView, MAX_SAVED_VIEWS, MAX_VIEW_NAME, removeView, sameFilters } from '../savedViews'
import type { SavedView } from '../savedViews'

/**
 * Track C, CI-C9 — saved Transactions views. Tapping a view applies its
 * filters; the current filters can be saved under a name. Hidden when there
 * is nothing saved and nothing to save.
 */
export function SavedViewsBar({
  filters,
  onApply,
  views,
  onSave,
  newId = () => crypto.randomUUID(),
}: {
  filters: TransactionFilterState
  onApply: (filters: TransactionFilterState) => void
  views: SavedView[]
  onSave: (views: SavedView[]) => void
  newId?: () => string
}) {
  const { t } = useTranslation(['common', 'money'])
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState(false)

  const alreadySaved = views.some((v) => sameFilters(v.filters, filters))
  const canSave = hasActiveFilters(filters) && !alreadySaved && views.length < MAX_SAVED_VIEWS
  if (views.length === 0 && !canSave && !naming) return null

  const save = () => {
    const next = addView(views, name, filters, newId())
    if (!next) {
      setError(true)
      return
    }
    onSave(next)
    setNaming(false)
    setName('')
    setError(false)
  }

  return (
    <div className="flex flex-col gap-2" data-money-section="saved-views">
      <div className="flex flex-wrap items-center gap-2">
        {views.length > 0 && (
          <span className="text-sm text-ink-muted">{t('money:savedViews.label')}</span>
        )}
        {views.map((view) => {
          const active = sameFilters(view.filters, filters)
          return (
            <span key={view.id} className="inline-flex items-center gap-1">
              <Button
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() => onApply({ ...view.filters })}
              >
                {view.name}
              </Button>
              <IconButton
                label={t('money:savedViews.remove', { name: view.name })}
                icon={<X className="h-4 w-4" />}
                onClick={() => onSave(removeView(views, view.id))}
              />
            </span>
          )
        })}
        {canSave && !naming && (
          <Button
            variant="ghost"
            leadingIcon={<Bookmark className="h-5 w-5" aria-hidden="true" />}
            onClick={() => setNaming(true)}
          >
            {t('money:savedViews.save')}
          </Button>
        )}
      </div>
      {naming && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="sm:flex-1">
            <Input
              label={t('money:savedViews.name')}
              value={name}
              maxLength={MAX_VIEW_NAME}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save()
              }}
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={save}>{t('money:savedViews.confirm')}</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setNaming(false)
                setName('')
                setError(false)
              }}
            >
              {t('common:cancel')}
            </Button>
          </div>
        </div>
      )}
      {error && <Alert tone="warning">{t('money:savedViews.invalid')}</Alert>}
    </div>
  )
}
