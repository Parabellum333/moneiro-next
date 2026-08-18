/**
 * Premium 1.0 Gate 9a — the constants Money's contract depends on, in one
 * place so a test can assert them rather than restating a magic number.
 */

/**
 * The cap `listTransactions()` applies (`.limit(100)`, unchanged by this
 * gate). Money's Transactions tab searches and filters exactly this set and
 * says so; Gate 9a deliberately adds no server-side pagination.
 */
export const TRANSACTIONS_QUERY_LIMIT = 100

/**
 * The Money tabs, in display order. `accounts` is the default so every
 * pre-existing link to `/app/money` (Today's "View accounts", the plan-limit
 * dialog's "manage existing accounts", AccountDetailPage's back link) keeps
 * landing exactly where it used to.
 */
export const MONEY_TABS = ['accounts', 'transactions'] as const
export type MoneyTab = (typeof MONEY_TABS)[number]

export function isMoneyTab(value: string | null): value is MoneyTab {
  return (MONEY_TABS as readonly string[]).includes(value ?? '')
}

/**
 * Gate 9a.1 — the one breakpoint Money's master-detail is defined at.
 *
 * `xl` (1280px), not `lg`: from `lg` up, `main` reserves a 104px right gutter
 * for the desktop FAB (see `--fab-gutter`), which leaves ~632px of content at
 * 1024 — enough for one readable column, not for two. Above this width both
 * columns are genuinely usable.
 *
 * BELOW this width Money is a linear flow: an account row is a single link to
 * `/app/money/:accountId`, with no selection state at all, because there is no
 * panel for a selection to fill. The same constant drives both the CSS grid
 * and the row's behaviour, so the two can never disagree.
 */
export const MONEY_MASTER_DETAIL_QUERY = '(min-width: 1280px)'

/**
 * Gate 9a.1 — from `lg` up the desktop FAB renders (`AppShell`), so a
 * page-level Add button is a second, contextual affordance beside it. Below
 * `lg` the FAB is absent and the bottom bar's centre button is THE Add action,
 * so a page-level Add button would be a duplicate of it. Page-level Add
 * controls are therefore desktop-only; a contextual onboarding CTA inside an
 * empty state is not an Add control in this sense and stays visible.
 */
export const DESKTOP_ADD_BUTTON_CLASS = 'hidden lg:block'
