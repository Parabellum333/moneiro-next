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
  // Etapa 6A.3b — the Settings "Plan" section. Free/Pro status only; no
  // pricing, no checkout, no Lemon Squeezy link (6B.2's scope).
  plan: {
    title: 'Plan',
    currentPlan: 'Current plan',
    free: 'Free',
    pro: 'Pro',
    limitsTitle: 'Free plan limits',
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
  },
} as const
