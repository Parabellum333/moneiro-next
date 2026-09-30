export default {
  title: 'Moneiro AI',
  description:
    'Clear, source-backed explanations of calculations already made by Moneiro.',
  boundary: {
    title: 'Your financial source of truth stays deterministic',
    description:
      'This experience does not use an external AI provider, send financial data to one, or change your data. It only explains existing Moneiro outputs and stops when a source is unavailable.',
    badge: 'Read-only',
  },
  questions: {
    title: 'Choose a question',
    description: 'Preset questions keep every explanation bounded and auditable.',
    groupLabel: 'Moneiro AI preset questions',
    safeToSpend: 'How much is safe to spend?',
    overdueObligations: 'What is overdue?',
    cashFlow: 'What does my cash flow show?',
    budgetProgress: 'How are my budgets progressing?',
    debtInterest: 'How does debt interest add up?',
  },
  answer: {
    title: 'Explanation',
    localEngine: 'Deterministic local engine',
    deterministicTitle: 'Copied from an authoritative Moneiro calculation',
    deterministicDescription:
      'The figures below are not recalculated here. Moneiro AI adds plain-language structure, source attribution and uncertainty only.',
  },
  source: {
    title: 'Authoritative source',
    authority: 'deterministic product output',
    open: 'Open source view',
  },
  sources: {
    safeToSpend: 'Plans — Safe-to-Spend overview',
    todayObligations: 'Today — obligations',
    reportsCashFlow: 'Reports — cash flow',
    budgetProgress: 'Plans — budget progress',
    debtSchedule: 'Plans — debt schedule',
    goalProgress: 'Plans — goal progress',
  },
  unavailable: {
    loadingTitle: 'Loading the source calculation',
    loadingDescription:
      'Moneiro AI will explain the result only after the source is complete.',
    errorTitle: 'The source could not be loaded',
    errorDescription:
      'No fallback figure or estimate was created. Open the source view and try again there.',
    offlineTitle: 'This explanation is unavailable offline',
    offlineDescription:
      'Reconnect before Moneiro AI reads the latest source output. No cached value is presented as current.',
    incompleteTitle: 'The source is not complete yet',
    incompleteDescription:
      'Moneiro AI will not explain a partial horizon, history or schedule. Open the source view to complete it.',
    missingTitle: 'There is no source calculation yet',
    missingDescription:
      'Set up the corresponding Moneiro feature first. Moneiro AI does not invent missing financial facts.',
  },
  uncertainties: {
    title: 'Important limits',
    foreignCurrencyExclusions:
      'Items in other currencies are excluded from this result and are not converted here.',
    multiCurrencySeparate:
      'Each currency remains separate; these values are not added together.',
    previousPeriodUnavailable:
      'No previous-period comparison is included in this explanation.',
    unconvertedRows:
      'Some budget activity has no approved conversion and remains disclosed separately by the source.',
    scheduleEstimate:
      'The debt schedule is an estimate based on the stored contract and current balance, not a guarantee.',
    sourceRowsTruncated:
      'The source has more rows than this bounded explanation displays.',
  },
  facts: {
    goal: {
      title: 'Goal progress',
      target: 'Target',
      reserved: 'Reserved',
      remaining: 'Remaining',
      targetDate: 'Target date',
    },
    safeToSpend: {
      title: 'Safe-to-Spend breakdown',
      horizon: 'Calculation horizon through {{date}}',
      safe: 'Safe to spend',
      available: 'Available balance',
      budget: 'Budget reserved',
      bills: 'Bills not covered by budget',
      debt: 'Debt payments due',
      goals: 'Goal reservations',
      contributions: 'Planned contributions',
      deficit: 'Deficit',
      uncovered: 'Uncovered reservations',
    },
    overdue: {
      title: 'Overdue obligations',
      count: 'Overdue items: {{count}}',
      empty: 'No overdue obligation is present in the prepared source horizon.',
      listLabel: 'Overdue obligation details',
      unnamed: 'Unnamed obligation',
    },
    cashFlow: {
      title: 'Cash flow by currency',
      period: '{{from}} – {{to}}',
      empty: 'No cleared cash-flow activity is present in this period.',
      transactions: '{{count}} transactions',
      income: 'Income',
      expense: 'Expenses',
    },
    budget: {
      title: 'Current active budget',
      empty: 'The active budget has no allocations yet.',
      unknownCategory: 'Category',
      planned: 'Planned',
      spentCleared: 'Spent (cleared)',
      spentPending: 'Spent (pending)',
      remaining: 'Remaining',
    },
    debt: {
      title: 'Debt interest breakdown',
      select: 'Debt account',
      rateAndMethod: '{{rate}}% annual rate · {{method}}',
      methods: {
        nominal_periodic: 'nominal periodic interest',
        daily_actual: 'daily actual interest',
      },
      payment: 'Contractual payment',
      principal: 'Principal remaining',
      interest: 'Estimated interest',
      fees: 'Estimated fees',
      repaid: 'Estimated total repaid',
      installments: 'Installments remaining',
      payoff: 'Estimated payoff date: {{date}}',
      noPayoff: 'No payoff date is produced by the current schedule.',
      paymentBelowInterest:
        'The stored payment is below the interest due in at least one installment.',
    },
  },
} as const
