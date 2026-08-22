import { useTranslation } from 'react-i18next'
import { Card, LinkButton } from '@/components/ui'
import { TodaySection } from './TodaySection'

/**
 * Premium 1.0 Gate 8a — Today's secondary actions.
 *
 * Every entry is a real, already-existing route (`src/app/routes.tsx`); there
 * is no placeholder and no destination invented for this gate.
 *
 * Deliberately NOT an "add" menu: the approved product contract
 * (`docs/premium-product-contract.md` § Today) makes the global Add flow —
 * the `+` FAB / bottom-bar centre button mounted once in `AppShell` (Gate 7)
 * — the primary action on every `/app/*` page, Today included. Duplicating
 * "add transaction / transfer / scan receipt" here would give the same action
 * two competing entry points on the same screen, which Gate 8a explicitly
 * forbids. The note below points at the real one instead.
 */
export function ShortcutsCard({
  showDocuments,
  showAdvancedTools,
}: {
  showDocuments: boolean
  /** Gate 12-b — § 6 Advanced-only Money tools (statements, converter). */
  showAdvancedTools: boolean
}) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'money'])

  const shortcuts: { to: string; label: string }[] = [
    { to: '/app/money', label: t('money:today.viewAccounts') },
    { to: '/app/plans?tab=recurring', label: t('money:today.shortcutRecurring') },
    { to: '/app/plans?tab=goals', label: t('money:today.shortcutGoals') },
    // Gate 12-b — the same two § 6 Advanced-only tools as Money's own link
    // row. A shortcut to a screen that would immediately redirect is worse
    // than no shortcut.
    ...(showAdvancedTools
      ? [
          { to: '/app/money/statements', label: t('money:today.shortcutStatements') },
          { to: '/app/money/converter', label: t('money:today.shortcutConverter') },
        ]
      : []),
    ...(showDocuments
      ? [{ to: '/app/documents', label: t('money:today.shortcutDocuments') }]
      : []),
  ]

  return (
    <TodaySection id="today-shortcuts" title={t('money:today.shortcutsTitle')}>
      <Card className="flex flex-col gap-4">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {shortcuts.map((s) => (
            <li key={s.to} className="min-w-0">
              <LinkButton to={s.to} variant="secondary" fullWidth className="justify-start">
                <span className="truncate">{s.label}</span>
              </LinkButton>
            </li>
          ))}
        </ul>
        <p className="text-sm text-ink-subtle">{t('money:today.shortcutsAddNote')}</p>
      </Card>
    </TodaySection>
  )
}
