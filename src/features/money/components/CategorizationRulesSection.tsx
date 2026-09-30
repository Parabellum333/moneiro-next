import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Trash2, Wand2 } from 'lucide-react'
import {
  Alert,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Select,
  Skeleton,
  Switch,
} from '@/components/ui'
import { tk } from '@/i18n/tk'
import { categoryLabel } from '@/features/finance/model'
import type { CategoryView } from '@/features/finance/model'
import type {
  CategorizationRule,
  RuleMatchField,
} from '@/features/finance/categorizationRules'
import type { CategorizationRuleInput } from '@/features/finance/categorizationRulesService'
import { useHouseholdRole } from '@/features/finance/useFinance'
import {
  useCategorizationRules,
  useCreateCategorizationRule,
  useDeleteCategorizationRule,
  useUpdateCategorizationRule,
} from '@/features/finance/useCategorizationRules'

export interface CategorizationRulesViewProps {
  rules: CategorizationRule[]
  categories: CategoryView[]
  canWrite: boolean
  isLoading: boolean
  isError: boolean
  isSaving: boolean
  saveError: boolean
  onRetry: () => void
  onCreate: (input: CategorizationRuleInput) => void
  onToggle: (rule: CategorizationRule, enabled: boolean) => void
  onDelete: (rule: CategorizationRule) => void
}

const FIELDS: RuleMatchField[] = ['any', 'merchant', 'description']

/**
 * Track C, CI-C1 — "when the merchant or description contains X, suggest
 * category Y". Rules only prefill a suggestion the user can change; they
 * never recategorize existing transactions.
 */
export function CategorizationRulesView({
  rules,
  categories,
  canWrite,
  isLoading,
  isError,
  isSaving,
  saveError,
  onRetry,
  onCreate,
  onToggle,
  onDelete,
}: CategorizationRulesViewProps) {
  const { t } = useTranslation(['common', 'money'])
  const active = categories.filter((c) => !c.is_archived)
  const [pattern, setPattern] = useState('')
  const [field, setField] = useState<RuleMatchField>('any')
  const [categoryId, setCategoryId] = useState('')
  const [error, setError] = useState<string | null>(null)

  const label = (id: string) => {
    const category = categories.find((c) => c.id === id)
    return category ? categoryLabel(category, (k) => tk(t, k)) : ''
  }

  const submit = () => {
    if (pattern.trim() === '' || categoryId === '') {
      setError(t('money:rules.required'))
      return
    }
    setError(null)
    onCreate({ pattern: pattern.trim(), matchField: field, categoryId })
    setPattern('')
  }

  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby="categorization-rules-title"
    >
      <h2
        id="categorization-rules-title"
        className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink"
      >
        <Wand2 className="h-5 w-5 text-primary" aria-hidden="true" />
        {t('money:rules.title')}
      </h2>
      <p className="text-sm text-ink-muted">{t('money:rules.intro')}</p>

      {isError ? (
        <ErrorState
          tone="warning"
          title={t('common:errorTitle')}
          onRetry={onRetry}
          retryLabel={t('common:retry')}
        >
          {t('common:loadError')}
        </ErrorState>
      ) : isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : (
        <>
          {canWrite && (
            <Card className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label={t('money:rules.pattern')}
                  hint={t('money:rules.patternHint')}
                  value={pattern}
                  maxLength={120}
                  onChange={(e) => setPattern(e.target.value)}
                />
                <Select
                  label={t('money:rules.field')}
                  options={FIELDS.map((f) => ({
                    value: f,
                    label: t(`money:rules.field_${f}`),
                  }))}
                  value={field}
                  onChange={(e) => setField(e.target.value as RuleMatchField)}
                />
                <Select
                  label={t('common:category')}
                  placeholder={t('money:rules.chooseCategory')}
                  options={active.map((c) => ({ value: c.id, label: label(c.id) }))}
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                />
              </div>
              {(error || saveError) && (
                <Alert tone="danger">{error ?? t('common:saveError')}</Alert>
              )}
              <div>
                <Button onClick={submit} loading={isSaving}>
                  {t('money:rules.add')}
                </Button>
              </div>
            </Card>
          )}

          {rules.length === 0 ? (
            <EmptyState
              icon={Wand2}
              title={t('money:rules.emptyTitle')}
              description={t('money:rules.emptyBody')}
            />
          ) : (
            <Card>
              <ul className="flex flex-col divide-y divide-border">
                {rules.map((rule) => (
                  <li
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 text-sm text-ink">
                      {t('money:rules.summary', {
                        pattern: rule.pattern,
                        field: t(`money:rules.fieldIn_${rule.match_field}`),
                        category: label(rule.category_id),
                      })}
                    </span>
                    {canWrite && (
                      <span className="flex items-center gap-2">
                        <Switch
                          label={t('money:rules.enabled', {
                            pattern: rule.pattern,
                          })}
                          hideLabel
                          checked={rule.enabled}
                          onChange={(e) => onToggle(rule, e.target.checked)}
                        />
                        <IconButton
                          label={t('money:rules.delete', { pattern: rule.pattern })}
                          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => onDelete(rule)}
                        />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </section>
  )
}

/** Container: live rules, categories and the household role. */
export function CategorizationRulesSection({
  categories,
}: {
  categories: CategoryView[]
}) {
  const rules = useCategorizationRules()
  const role = useHouseholdRole()
  const create = useCreateCategorizationRule()
  const update = useUpdateCategorizationRule()
  const remove = useDeleteCategorizationRule()
  const canWrite = role.data != null && role.data !== 'viewer'
  return (
    <CategorizationRulesView
      rules={rules.data ?? []}
      categories={categories}
      canWrite={canWrite}
      isLoading={rules.isLoading}
      isError={rules.isError}
      isSaving={create.isPending}
      saveError={create.isError || update.isError || remove.isError}
      onRetry={() => void rules.refetch()}
      onCreate={(input) => create.mutate(input)}
      onToggle={(rule, enabled) =>
        update.mutate({ id: rule.id, patch: { enabled } })
      }
      onDelete={(rule) => remove.mutate(rule.id)}
    />
  )
}
