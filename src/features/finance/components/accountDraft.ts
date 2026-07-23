import { normalizeAmountInput } from '../money'
import { SPENDABLE_DEFAULT_ON, SPENDABLE_TYPES } from '../model'
import type { AccountType, AccountView, SavingsDetailView } from '../model'
import type { DebtDetailView } from '@/features/planning/model'
import type { AccountInput } from '../accountsService'
import type { DebtAccountCore, DebtTermsInput } from '@/features/planning/debtService'
import type { SavingsAccountCore, SavingsTermsInput } from '../savingsService'

/**
 * The single source of truth for the adaptive account wizard: the flat draft the
 * form edits, plus the pure mapping that turns it into the right service call.
 * Keeping this out of the components makes the adaptivity unit-testable.
 */

export type ProductCategory = 'plain' | 'debt' | 'savings'

export interface AccountDraft {
  // Step 1 — type
  type: AccountType | ''
  otherKind: 'asset' | 'liability'
  // Step 2 — common
  name: string
  institution: string
  currency: string
  currentBalance: string // positive magnitude (owed, for liabilities)
  includeInNetWorth: boolean
  availableForSpending: boolean
  overdraftLimit: string
  // Step 3 — debt (card + loan)
  productKind: string
  creditor: string
  apr: string
  interestRateType: string
  initialPrincipal: string
  termYears: string
  termMonthsPart: string
  maturityDate: string
  scheduledPayment: string
  paymentFrequency: string
  nextPaymentDate: string
  minPayment: string
  minPaymentMode: string
  minPaymentPercent: string
  minPaymentFloor: string
  dueDay: string
  statementDay: string
  creditLimit: string
  annualFee: string
  gracePeriodDays: string
  promoApr: string
  promoEndDate: string
  rateResetDate: string
  allowsExtraPayment: boolean
  startDate: string
  strategy: string
  // Step 3 — savings
  savingsKind: string
  apy: string
  compounding: string
  goalAmount: string
  goalDate: string
  plannedContribution: string
  contributionFrequency: string
  noticePeriodDays: string
}

export function emptyDraft(defaultCurrency: string): AccountDraft {
  return {
    type: '',
    otherKind: 'asset',
    name: '',
    institution: '',
    currency: defaultCurrency,
    currentBalance: '0',
    includeInNetWorth: true,
    availableForSpending: false,
    overdraftLimit: '',
    productKind: '',
    creditor: '',
    apr: '0',
    interestRateType: '',
    initialPrincipal: '',
    termYears: '',
    termMonthsPart: '',
    maturityDate: '',
    scheduledPayment: '',
    paymentFrequency: 'monthly',
    nextPaymentDate: '',
    minPayment: '',
    minPaymentMode: '',
    minPaymentPercent: '',
    minPaymentFloor: '',
    dueDay: '',
    statementDay: '',
    creditLimit: '',
    annualFee: '',
    gracePeriodDays: '',
    promoApr: '',
    promoEndDate: '',
    rateResetDate: '',
    allowsExtraPayment: true,
    startDate: '',
    strategy: '',
    savingsKind: 'flexible',
    apy: '0',
    compounding: 'monthly',
    goalAmount: '',
    goalDate: '',
    plannedContribution: '',
    contributionFrequency: 'monthly',
    noticePeriodDays: '',
  }
}

/** Which product family a type belongs to (drives the adaptive step 3). */
export function categoryOf(type: AccountType | '', otherKind: 'asset' | 'liability'): ProductCategory {
  if (type === 'savings') return 'savings'
  if (type === 'card' || type === 'loan') return 'debt'
  if (type === 'other') return otherKind === 'liability' ? 'debt' : 'plain'
  return 'plain'
}

export function isLiabilityDraft(draft: AccountDraft): boolean {
  const c = categoryOf(draft.type, draft.otherKind)
  return c === 'debt'
}

export function spendableEligible(draft: AccountDraft): boolean {
  return (
    !isLiabilityDraft(draft) &&
    draft.type !== '' &&
    SPENDABLE_TYPES.includes(draft.type as AccountType)
  )
}

// --- helpers ---------------------------------------------------------------

const AMOUNT_RE = /^\d{1,15}(\.\d{1,4})?$/
const RATE_RE = /^\d{1,4}(\.\d{1,6})?$/

function amt(v: string): string | null {
  const n = normalizeAmountInput(v)
  return n === '' ? null : n
}
function num(v: string): number | null {
  const t = v.trim()
  return t === '' ? null : Number(t)
}
function orNull(v: string): string | null {
  return v.trim() === '' ? null : v.trim()
}

/** Total loan term in months from the years + months parts (null when empty). */
export function totalTermMonths(draft: AccountDraft): number | null {
  const y = draft.termYears.trim() === '' ? 0 : Math.trunc(Number(draft.termYears))
  const m = draft.termMonthsPart.trim() === '' ? 0 : Math.trunc(Number(draft.termMonthsPart))
  const total = y * 12 + m
  return total > 0 ? total : null
}

/** Lightweight, translat­able validation. DB constraints are the backstop. */
export function validateDraft(draft: AccountDraft): string | null {
  if (draft.type === '') return 'finance.wizard.err.typeRequired'
  if (draft.name.trim() === '') return 'finance.validation.nameRequired'
  if (!/^[A-Z]{3}$/.test(draft.currency)) return 'finance.validation.amountInvalid'
  const bal = normalizeAmountInput(draft.currentBalance)
  if (!AMOUNT_RE.test(bal)) return 'finance.validation.amountInvalid'

  const cat = categoryOf(draft.type, draft.otherKind)
  if (cat === 'debt') {
    if (draft.apr.trim() !== '' && !RATE_RE.test(draft.apr.trim().replace(',', '.')))
      return 'finance.validation.amountInvalid'
    if (draft.creditLimit.trim() !== '' && !AMOUNT_RE.test(normalizeAmountInput(draft.creditLimit)))
      return 'finance.validation.amountInvalid'
  }
  if (cat === 'savings') {
    if (draft.apy.trim() !== '' && !RATE_RE.test(draft.apy.trim().replace(',', '.')))
      return 'finance.validation.amountInvalid'
    if (draft.savingsKind === 'term_deposit' && draft.maturityDate.trim() === '')
      return 'finance.wizard.err.maturityRequired'
  }
  if (draft.type === 'checking' && draft.overdraftLimit.trim() !== '' &&
      !AMOUNT_RE.test(normalizeAmountInput(draft.overdraftLimit)))
    return 'finance.validation.amountInvalid'
  return null
}

// --- mapping to service payloads -------------------------------------------

export function toDebtCore(draft: AccountDraft): DebtAccountCore {
  return {
    name: draft.name.trim(),
    institution: orNull(draft.institution),
    includeInNetWorth: draft.includeInNetWorth,
  }
}

export function toDebtTerms(draft: AccountDraft): DebtTermsInput {
  const isCard = draft.type === 'card'
  return {
    productKind: isCard ? 'card' : orNull(draft.productKind),
    creditor: orNull(draft.creditor),
    apr: draft.apr.trim() === '' ? '0' : normalizeAmountInput(draft.apr),
    interestRateType: orNull(draft.interestRateType),
    initialPrincipal: isCard ? null : amt(draft.initialPrincipal),
    termMonths: isCard ? null : totalTermMonths(draft),
    maturityDate: isCard ? null : orNull(draft.maturityDate),
    scheduledPayment: isCard ? null : amt(draft.scheduledPayment),
    paymentFrequency: isCard ? null : orNull(draft.paymentFrequency),
    nextPaymentDate: isCard ? null : orNull(draft.nextPaymentDate),
    minPayment: amt(draft.minPayment),
    minPaymentMode: isCard ? orNull(draft.minPaymentMode) : null,
    minPaymentPercent: isCard ? amt(draft.minPaymentPercent) : null,
    minPaymentFloor: isCard ? amt(draft.minPaymentFloor) : null,
    dueDay: num(draft.dueDay),
    statementDay: isCard ? num(draft.statementDay) : null,
    creditLimit: isCard ? amt(draft.creditLimit) : null,
    annualFee: isCard ? amt(draft.annualFee) : null,
    gracePeriodDays: isCard ? num(draft.gracePeriodDays) : null,
    promoApr: isCard ? amt(draft.promoApr) : null,
    promoEndDate: isCard ? orNull(draft.promoEndDate) : null,
    rateResetDate: isCard ? null : orNull(draft.rateResetDate),
    allowsExtraPayment: draft.allowsExtraPayment,
    startDate: orNull(draft.startDate),
    strategy: (orNull(draft.strategy) as DebtTermsInput['strategy']) ?? null,
  }
}

export function debtCreateCore(draft: AccountDraft) {
  return {
    ...toDebtCore(draft),
    type: (draft.type === 'other' ? 'other' : draft.type) as 'card' | 'loan' | 'other',
    currency: draft.currency,
    currentBalance: normalizeAmountInput(draft.currentBalance),
  }
}

export function toSavingsCore(draft: AccountDraft): SavingsAccountCore {
  return {
    name: draft.name.trim(),
    institution: orNull(draft.institution),
    includeInNetWorth: draft.includeInNetWorth,
    availableForSpending: draft.availableForSpending,
  }
}

export function toSavingsTerms(draft: AccountDraft): SavingsTermsInput {
  return {
    savingsKind: draft.savingsKind,
    apy: draft.apy.trim() === '' ? '0' : normalizeAmountInput(draft.apy),
    compounding: draft.compounding,
    startDate: orNull(draft.startDate),
    maturityDate: draft.savingsKind === 'term_deposit' ? orNull(draft.maturityDate) : null,
    goalAmount: amt(draft.goalAmount),
    goalDate: orNull(draft.goalDate),
    plannedContribution: amt(draft.plannedContribution),
    contributionFrequency: orNull(draft.contributionFrequency),
    noticePeriodDays: num(draft.noticePeriodDays),
  }
}

export function savingsCreateCore(draft: AccountDraft) {
  return {
    ...toSavingsCore(draft),
    currency: draft.currency,
    currentBalance: normalizeAmountInput(draft.currentBalance),
  }
}

/** Plain (non-product) account insert for cash/checking/investment/ewallet/other-asset. */
export function toPlainAccountInput(draft: AccountDraft): AccountInput {
  const type = draft.type as AccountType
  const isLiability = type === 'other' ? draft.otherKind === 'liability' : false
  const spendable = spendableEligible(draft) ? draft.availableForSpending : false
  return {
    name: draft.name.trim(),
    type,
    currency: draft.currency,
    initial_balance: normalizeAmountInput(draft.currentBalance),
    institution: orNull(draft.institution),
    include_in_net_worth: draft.includeInNetWorth,
    is_liability: isLiability,
    available_for_spending: spendable,
    overdraft_limit: type === 'checking' ? amt(draft.overdraftLimit) : null,
  }
}

/** Default spendable toggle when a fresh type is chosen. */
export function defaultSpendable(type: AccountType): boolean {
  return SPENDABLE_DEFAULT_ON.includes(type)
}

// --- edit: hydrate a draft from an existing account + details --------------

export function draftFromAccount(
  account: AccountView,
  debt: DebtDetailView | null,
  savings: SavingsDetailView | null,
): AccountDraft {
  const base = emptyDraft(account.currency)
  const owedMagnitude = account.balance.startsWith('-')
    ? account.balance.slice(1)
    : account.balance
  const draft: AccountDraft = {
    ...base,
    type: account.type,
    otherKind: account.is_liability ? 'liability' : 'asset',
    name: account.name,
    institution: account.institution ?? '',
    currency: account.currency,
    currentBalance: account.is_liability ? owedMagnitude : account.balance,
    includeInNetWorth: account.include_in_net_worth,
    availableForSpending: account.available_for_spending,
    overdraftLimit: account.overdraft_limit ?? '',
  }
  if (debt) {
    Object.assign(draft, {
      productKind: debt.product_kind ?? '',
      creditor: debt.creditor ?? '',
      apr: debt.apr,
      interestRateType: debt.interest_rate_type ?? '',
      initialPrincipal: debt.initial_principal ?? '',
      termYears: debt.term_months ? String(Math.floor(debt.term_months / 12)) : '',
      termMonthsPart: debt.term_months ? String(debt.term_months % 12) : '',
      maturityDate: debt.maturity_date ?? '',
      scheduledPayment: debt.scheduled_payment ?? '',
      paymentFrequency: debt.payment_frequency ?? 'monthly',
      nextPaymentDate: debt.next_payment_date ?? '',
      minPayment: debt.min_payment ?? '',
      minPaymentMode: debt.min_payment_mode ?? '',
      minPaymentPercent: debt.min_payment_percent ?? '',
      minPaymentFloor: debt.min_payment_floor ?? '',
      dueDay: debt.due_day?.toString() ?? '',
      statementDay: debt.statement_day?.toString() ?? '',
      creditLimit: debt.credit_limit ?? '',
      annualFee: debt.annual_fee ?? '',
      gracePeriodDays: debt.grace_period_days?.toString() ?? '',
      promoApr: debt.promo_apr ?? '',
      promoEndDate: debt.promo_end_date ?? '',
      rateResetDate: debt.rate_reset_date ?? '',
      allowsExtraPayment: debt.allows_extra_payment,
      startDate: debt.start_date ?? '',
      strategy: debt.strategy ?? '',
    })
  }
  if (savings) {
    Object.assign(draft, {
      savingsKind: savings.savings_kind,
      apy: savings.apy,
      compounding: savings.compounding,
      startDate: savings.start_date ?? '',
      maturityDate: savings.maturity_date ?? '',
      goalAmount: savings.goal_amount ?? '',
      goalDate: savings.goal_date ?? '',
      plannedContribution: savings.planned_contribution ?? '',
      contributionFrequency: savings.contribution_frequency ?? 'monthly',
      noticePeriodDays: savings.notice_period_days?.toString() ?? '',
    })
  }
  return draft
}
