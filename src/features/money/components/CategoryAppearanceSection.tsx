import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Palette } from 'lucide-react'
import { Alert, Button, Card, Modal } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { cn } from '@/lib/cn'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import { CategoryIcon } from '@/features/finance/components/CategoryIcon'
import {
  CATEGORY_COLOR_KEYS,
  CATEGORY_COLORS,
  CATEGORY_ICON_KEYS,
  CATEGORY_ICONS,
  categoryVisual,
} from '@/features/finance/categoryVisuals'
import {
  useHouseholdRole,
  useSetCategoryVisual,
} from '@/features/finance/useFinance'

export interface CategoryAppearanceViewProps {
  categories: CategoryView[]
  canWrite: boolean
  isSaving: boolean
  saveError: boolean
  onSave: (
    category: CategoryView,
    visual: { icon: string | null; color: string | null },
  ) => Promise<void> | void
}

/**
 * Track C, CI-C10 — choose an icon and a colour for each category. The
 * choice is purely visual; the category name always accompanies it.
 */
export function CategoryAppearanceView({
  categories,
  canWrite,
  isSaving,
  saveError,
  onSave,
}: CategoryAppearanceViewProps) {
  const { t } = useTranslation(['common', 'money'])
  const active = categories.filter((c) => !c.is_archived)
  const [editing, setEditing] = useState<CategoryView | null>(null)
  const [icon, setIcon] = useState<string>('')
  const [color, setColor] = useState<string>('')
  const label = (c: CategoryView) => categoryLabel(c, (k) => tk(t, k))

  const open = (c: CategoryView) => {
    const visual = categoryVisual(c)
    setIcon(visual.icon)
    setColor(visual.color)
    setEditing(c)
  }

  const save = async (visual: { icon: string | null; color: string | null }) => {
    if (!editing) return
    await onSave(editing, visual)
    setEditing(null)
  }

  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby="category-appearance-title"
    >
      <h2
        id="category-appearance-title"
        className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink"
      >
        <Palette className="h-5 w-5 text-primary" aria-hidden="true" />
        {t('money:appearance.title')}
      </h2>
      <p className="text-sm text-ink-muted">{t('money:appearance.intro')}</p>
      <Card elevation="plain" padded={false}>
        <ul className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
          {active.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <span className="flex min-w-0 items-center gap-3">
                <CategoryIcon category={c} />
                <span className="truncate text-base text-ink">{label(c)}</span>
              </span>
              {canWrite && (
                <Button variant="ghost" onClick={() => open(c)}>
                  {t('money:appearance.change')}
                  <span className="sr-only"> {label(c)}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing ? t('money:appearance.dialogTitle', { name: label(editing) }) : ''
        }
        closeLabel={t('common:close')}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => void save({ icon: null, color: null })}
              disabled={isSaving}
            >
              {t('money:appearance.reset')}
            </Button>
            <Button onClick={() => void save({ icon, color })} loading={isSaving}>
              {t('common:save')}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {editing && (
            <div className="flex items-center gap-3">
              <CategoryIcon category={{ ...editing, icon, color }} />
              <span className="text-base font-medium text-ink">
                {label(editing)}
              </span>
            </div>
          )}
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">
              {t('money:appearance.icon')}
            </legend>
            <div className="grid grid-cols-7 gap-1.5">
              {CATEGORY_ICON_KEYS.map((key) => {
                const Icon = CATEGORY_ICONS[key]!
                const selected = key === icon
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={tk(t, `money:appearance.icons.${key}`)}
                    onClick={() => setIcon(key)}
                    className={cn(
                      'flex h-11 items-center justify-center rounded-lg border',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                      selected
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border text-ink hover:bg-surface-muted',
                    )}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">
              {t('money:appearance.color')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_COLOR_KEYS.map((key) => {
                const selected = key === color
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={tk(t, `money:appearance.colors.${key}`)}
                    onClick={() => setColor(key)}
                    className={cn(
                      'flex h-11 w-11 items-center justify-center rounded-full border-2',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                      CATEGORY_COLORS[key],
                      selected ? 'border-ink' : 'border-transparent',
                    )}
                  >
                    {selected && <Check className="h-5 w-5" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </fieldset>
          {saveError && <Alert tone="danger">{t('common:saveError')}</Alert>}
        </div>
      </Modal>
    </section>
  )
}

/** Container: live role and the restyle mutation. */
export function CategoryAppearanceSection({
  categories,
}: {
  categories: CategoryView[]
}) {
  const role = useHouseholdRole()
  const setVisual = useSetCategoryVisual()
  const canWrite = role.data != null && role.data !== 'viewer'
  return (
    <CategoryAppearanceView
      categories={categories}
      canWrite={canWrite}
      isSaving={setVisual.isPending}
      saveError={setVisual.isError}
      onSave={(category, visual) =>
        setVisual.mutateAsync({ id: category.id, ...visual })
      }
    />
  )
}
