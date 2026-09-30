import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CategorizationRulesSection } from './components/CategorizationRulesSection'
import { CategoryAppearanceSection } from './components/CategoryAppearanceSection'
import { CategoryPresetsSection } from './components/CategoryPresetsSection'
import { Plus } from 'lucide-react'
import {
  Alert,
  BackLink,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { Archive, Tag, Undo2 } from 'lucide-react'
import { tk } from '@/i18n/tk'
import { useDisplayMode } from '@/features/displayMode/useDisplayMode'
import {
  useArchiveCategory,
  useCategories,
  useCreateCategory,
  useRestoreCategory,
} from '@/features/finance/useFinance'
import { categoryLabel, isSystemCategory } from '@/features/finance/model'
import type { CategoryKind, CategoryView } from '@/features/finance/model'
import { errorKeyFor } from '@/features/finance/writeErrors'

/**
 * Micro-etapa 5B.1 (F-02) — the category manager.
 *
 * Two clearly separated groups: the categories Moneiro seeds (translated from a
 * stable key, read-only — the database refuses renaming or archiving them) and
 * the household's own. A custom category can be added and soft-archived;
 * archiving only stops it being offered for new entries, and every transaction
 * that already uses it keeps both the link and a readable label.
 */
export function CategoriesPage() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'errors',
    'accessibility',
    'money',
  ])
  const { toast } = useToast()
  // Gate 35 — this page is the container for category management, so it reads
  // the mode here (§ 6 `category.archiveManagement`). Add/use stay in both
  // modes; the archived view, archiving and restoring are Advanced-only.
  // Archived data is never deleted — switching to Advanced reveals it as was.
  const displayMode = useDisplayMode()
  const archiveManagement = displayMode.isVisible('category.archiveManagement')
  const categories = useCategories()
  const create = useCreateCategory()
  const archive = useArchiveCategory()
  const restore = useRestoreCategory()

  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>('expense')
  // Track C, CI-C2 — optional parent (top-level category of the same kind).
  const [parentId, setParentId] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [archiving, setArchiving] = useState<CategoryView | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)

  const all = useMemo(() => categories.data ?? [], [categories.data])
  const system = all.filter((c) => isSystemCategory(c))
  const custom = all.filter((c) => !isSystemCategory(c))
  const visibleCustom = showArchived ? custom : custom.filter((c) => !c.is_archived)
  const hasArchived = custom.some((c) => c.is_archived)

  const submit = () => {
    const trimmed = name.trim()
    if (trimmed === '') {
      setFormError('money:categoryManager.nameRequired')
      return
    }
    // Same-name check against what is already loaded; the database's unique
    // index is the real authority and its 23505 is translated below.
    const clash = custom.some(
      (c) =>
        (c.name ?? '').trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
    )
    if (clash) {
      setFormError('money:categoryManager.duplicate')
      return
    }
    setFormError(null)
    create.mutate(
      parentId ? { name: trimmed, kind, parentId } : { name: trimmed, kind },
      {
        onSuccess: () => {
          setName('')
          setParentId('')
          toast({ message: t('money:categoryManager.created'), tone: 'positive' })
        },
        onError: (e) =>
          setFormError(errorKeyFor(e, 'money:categoryManager.duplicate')),
      },
    )
  }

  const confirmArchive = () => {
    if (!archiving) return
    setArchiveError(null)
    archive.mutate(archiving.id, {
      onSuccess: () => {
        toast({ message: t('money:categoryManager.archived'), tone: 'positive' })
        setArchiving(null)
      },
      onError: (e) => setArchiveError(errorKeyFor(e)),
    })
  }

  const restoreArchived = (category: CategoryView) => {
    setRestoreError(null)
    setRestoringId(category.id)
    restore.mutate(category.id, {
      onSuccess: () => {
        toast({ message: t('money:categoryManager.restored'), tone: 'positive' })
        setRestoringId(null)
      },
      onError: (error) => {
        setRestoreError(errorKeyFor(error))
        setRestoringId(null)
      },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink to="/app/money">{t('money:categoryManager.back')}</BackLink>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {t('money:categoryManager.title')}
        </h1>
        <p className="text-sm text-ink-muted">
          {t('money:categoryManager.subtitle')}
        </p>
      </header>

      <Card className="flex flex-col gap-4">
        <CardHeader title={t('money:categoryManager.add')} />
        {formError && <Alert tone="danger">{tk(t, formError)}</Alert>}
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <Input
            label={t('money:categoryManager.name')}
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            data-testid="category-name"
          />
          <Select
            label={t('money:categoryManager.kind')}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as CategoryKind)
              setParentId('')
            }}
            options={[
              { value: 'expense', label: t('money:txn.expense') },
              { value: 'income', label: t('money:txn.income') },
            ]}
            data-testid="category-kind"
          />
          <Select
            label={t('money:categoryManager.parent')}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            options={[
              { value: '', label: t('money:categoryManager.noParent') },
              ...all
                .filter((c) => c.kind === kind && !c.is_archived && !c.parent_id)
                .map((c) => ({ value: c.id, label: categoryLabel(c, (k) => tk(t, k)) })),
            ]}
            data-testid="category-parent"
          />
          <Button
            leadingIcon={<Plus className="h-5 w-5" aria-hidden="true" />}
            onClick={submit}
            loading={create.isPending}
            disabled={create.isPending}
            data-testid="category-create"
          >
            {t('money:categoryManager.create')}
          </Button>
        </div>
      </Card>

      {/* Track C, CI-C9 — ready-made sets; only missing categories are added. */}
      <CategoryPresetsSection categories={all} />

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-ink">
            {t('money:categoryManager.yours')}
          </h2>
          {hasArchived && archiveManagement && (
            <Button variant="ghost" onClick={() => setShowArchived((v) => !v)}>
              {showArchived
                ? t('money:categoryManager.hideArchived')
                : t('money:categoryManager.showArchived')}
            </Button>
          )}
        </div>

        {restoreError && <Alert tone="danger">{tk(t, restoreError)}</Alert>}

        {categories.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : visibleCustom.length === 0 ? (
          <EmptyState
            icon={Tag}
            title={t('money:categoryManager.empty')}
            description={t('money:categoryManager.emptyBody')}
          />
        ) : (
          <Card elevation="plain" padded={false}>
            <ul className="divide-y divide-border">
              {visibleCustom.map((c) => (
                <li
                  key={c.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-base text-ink">{c.name}</span>
                    <Badge tone="neutral">
                      {c.kind === 'income'
                        ? t('money:txn.income')
                        : t('money:txn.expense')}
                    </Badge>
                    {c.is_archived && (
                      <Badge tone="warning">
                        {t('money:categoryManager.archivedBadge')}
                      </Badge>
                    )}
                  </div>
                  {c.is_archived ? (
                    archiveManagement && (
                      <Button
                        variant="ghost"
                        leadingIcon={<Undo2 className="h-5 w-5" aria-hidden="true" />}
                        onClick={() => restoreArchived(c)}
                        loading={restore.isPending && restoringId === c.id}
                        disabled={restore.isPending}
                        data-testid={`category-restore-${c.id}`}
                      >
                        {t('money:categoryManager.restore')}
                      </Button>
                    )
                  ) : (
                    archiveManagement && (
                      <IconButton
                        label={t('money:categoryManager.archive')}
                        icon={<Archive className="h-5 w-5" />}
                        onClick={() => setArchiving(c)}
                        data-testid={`category-archive-${c.id}`}
                      />
                    )
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-ink">
          {t('money:categoryManager.system')}
        </h2>
        <p className="text-sm text-ink-subtle">
          {t('money:categoryManager.systemHint')}
        </p>
        <Card elevation="plain" padded={false}>
          <ul className="divide-y divide-border">
            {system.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="truncate text-base text-ink">
                  {categoryLabel(c, (k) => tk(t, k))}
                </span>
                <Badge tone="neutral">
                  {c.kind === 'income'
                    ? t('money:txn.income')
                    : t('money:txn.expense')}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <CategoryAppearanceSection categories={all} />

      <CategorizationRulesSection categories={all} />

      <ConfirmDialog
        open={archiving !== null}
        onClose={() => {
          setArchiving(null)
          setArchiveError(null)
        }}
        onConfirm={confirmArchive}
        title={t('money:categoryManager.archiveTitle')}
        body={t('money:categoryManager.archiveConfirm')}
        confirmLabel={t('money:categoryManager.archive')}
        cancelLabel={t('common:cancel')}
        closeLabel={t('common:close')}
        pending={archive.isPending}
        error={archiveError ? tk(t, archiveError) : null}
      />
    </div>
  )
}
