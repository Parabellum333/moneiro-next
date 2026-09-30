import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { Alert, Badge, Button, Card, CardHeader, useToast } from '@/components/ui'
import { tk } from '@/i18n/tk'
import { CATEGORY_PRESETS, missingFromPreset, PRESET_IDS } from '@/features/finance/categoryPresets'
import type { PresetId } from '@/features/finance/categoryPresets'
import type { CategoryView } from '@/features/finance/model'
import { useCreateCategory } from '@/features/finance/useFinance'
import { errorKeyFor } from '@/features/finance/writeErrors'

/**
 * Track C, CI-C9 — add a ready-made set of categories in one tap. Only the
 * categories the household does not have yet are created.
 */
export function CategoryPresetsSection({ categories }: { categories: CategoryView[] }) {
  const { t } = useTranslation(['common', 'money'])
  const { toast } = useToast()
  const create = useCreateCategory()
  const [busy, setBusy] = useState<PresetId | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const nameOf = (key: string) => tk(t, `money:presets.names.${key}`)

  const add = async (id: PresetId) => {
    const missing = missingFromPreset(CATEGORY_PRESETS[id], categories, nameOf)
    if (missing.length === 0) return
    setBusy(id)
    setErrorKey(null)
    let added = 0
    try {
      for (const item of missing) {
        await create.mutateAsync({ name: item.name, kind: item.kind })
        added += 1
      }
      toast({ message: t('money:presets.added', { count: added }), tone: 'positive' })
    } catch (e) {
      setErrorKey(errorKeyFor(e, 'money:categoryManager.duplicate'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="flex flex-col gap-4" data-money-section="category-presets">
      <CardHeader title={t('money:presets.title')} />
      <p className="text-sm text-ink-muted">{t('money:presets.intro')}</p>
      {errorKey && <Alert tone="danger">{tk(t, errorKey)}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        {PRESET_IDS.map((id) => {
          const missing = missingFromPreset(CATEGORY_PRESETS[id], categories, nameOf)
          const title = tk(t, `money:presets.sets.${id}`)
          const action =
            missing.length === 0
              ? t('money:presets.allThere')
              : t('money:presets.add', { count: missing.length })
          return (
            <div key={id} className="flex flex-col gap-3 rounded-lg border border-border p-3" data-preset={id}>
              <h3 className="text-base font-semibold text-ink">{title}</h3>
              <ul className="flex flex-wrap gap-1" aria-label={title}>
                {CATEGORY_PRESETS[id].map((item) => (
                  <li key={item.nameKey}>
                    <Badge tone={item.kind === 'income' ? 'positive' : 'neutral'}>{nameOf(item.nameKey)}</Badge>
                  </li>
                ))}
              </ul>
              <Button
                variant="secondary"
                leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
                disabled={missing.length === 0 || busy !== null}
                loading={busy === id}
                onClick={() => void add(id)}
                aria-label={`${action} — ${title}`}
              >
                {action}
              </Button>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
