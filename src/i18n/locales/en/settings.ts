// Etapa 5A.1b — physical i18n namespace 'settings'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Settings',
  account: 'Account',
  email: 'Email',
  profile: 'Profile',
  region: 'Region',
  saved: 'Your changes have been saved.',
  language: 'App language',
  languageHint: 'Choose the interface language.',
  // Etapa 6A.3b — the Settings "Plan" section. Etapa 6B.3a adds real
  // checkout/portal actions (server-generated only — see PlanSection.tsx).
  plan: {
    title: 'Plan',
    currentPlan: 'Current plan',
    free: 'Free',
    pro: 'Pro',
    limitsTitle: 'Free plan limits',
    proLimitsTitle: 'Pro plan benefits',
    unlimited: 'Unlimited',
    accounts: 'Accounts',
    budgets: 'Budgets',
    recurringRules: 'Recurring rules',
    goals: 'Goals',
    statementImports: 'Statement imports',
    statementImportsHint: 'per calendar month',
    receiptOcr: 'Receipt scans',
    receiptOcrHint: 'per calendar month',
    householdBenefit: 'Every member of your household benefits from Pro.',
    ownerOnlyBilling: 'Only the household owner can manage billing.',
    cancelledUntil: 'Your Pro access continues until {{date}}.',
    pastDue:
      'We had trouble processing your last payment — your Pro features remain active while we retry.',
    upgradeTitle: 'Upgrade to Pro',
    upgradeMonthly: 'Monthly — {{price}}/month',
    upgradeAnnual: 'Annual — {{price}}/year',
    manageSubscription: 'Manage subscription',
    checkoutErrorExistingSubscription: 'Your household already has an active Pro subscription.',
    checkoutErrorInProgress:
      'A checkout is already in progress for your household. Please wait a moment and try again.',
    checkoutErrorPeriodConflict:
      'You already started a checkout for a different billing period. Please wait for it to expire, then try again.',
    checkoutErrorGeneric: 'We could not start checkout. Please try again.',
    portalErrorNoSubscription: 'Your household does not have a subscription to manage yet.',
    portalErrorGeneric: 'We could not open the billing portal. Please try again.',
    sessionExpired: 'Your session has expired. Please sign in again.',
  },
  // Etapa 7C.1 — the Settings "Export your data" section (owner-only).
  export: {
    title: 'Export your data',
    description:
      'Download a copy of your household’s financial data as a ZIP file (CSV files plus a manifest). This does not delete or change anything.',
    action: 'Export your data',
    generating: 'Preparing your export…',
    downloading: 'Downloading…',
    success: 'Your export has been downloaded.',
    errorNotOwner: 'Only the household owner can export data.',
    errorUnauthorized: 'Your session has expired. Please sign in again.',
    errorTooLarge:
      'Your household’s data is too large to export right now. Please contact support.',
    errorGeneric: 'We could not generate your export. Please try again.',
  },
} as const
