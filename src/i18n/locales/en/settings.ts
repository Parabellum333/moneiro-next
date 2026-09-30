// Etapa 5A.1b — physical i18n namespace 'settings'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Settings',
  description: 'Manage your account, product preferences and trusted resources.',
  account: 'Account',
  email: 'Email',
  profile: 'Profile',
  region: 'Region',
  profileDetails: 'Account details',
  regionDetails: 'Regional preferences',
  saveProfileRegion: 'Save profile and region',
  saved: 'Your changes have been saved.',
  language: 'App language',
  languageHint: 'Choose the interface language.',
  groups: {
    profile: {
      title: 'Profile',
      description: 'Your account email and the name shown inside Moneiro.',
    },
    regionLanguage: {
      title: 'Region & language',
      description:
        'Country, tax residence, interface language, base currency and timezone.',
    },
    displayMode: {
      title: 'Simple/Advanced Mode',
      description:
        'Choose how much detail Moneiro shows. Changing mode never deletes data.',
    },
    planBilling: {
      title: 'Plan & billing',
      description: 'Your current plan, real limits and available billing actions.',
    },
    privacySecurity: {
      title: 'Privacy & security',
      description: 'Session controls, data export and account deletion.',
    },
    helpSupport: {
      title: 'Help & support',
      description: 'Product guidance and the verified Moneiro support channel.',
    },
    legalAbout: {
      title: 'Legal & about',
      description: 'The current legal pages and available app options.',
    },
  },
  session: {
    title: 'Session',
    description: 'Sign out of Moneiro on this device.',
  },
  resources: {
    helpTitle: 'Get help with Moneiro',
    helpDescription: 'Open the in-app guide or email the verified support address.',
    openHelp: 'Open Help',
    legalTitle: 'Moneiro legal pages',
    legalDescription:
      'Open the current Terms, Privacy and Refund pages. Their publication status remains visible on each page.',
    legalNavLabel: 'Moneiro legal pages',
    terms: 'Terms',
    privacy: 'Privacy',
    refund: 'Refund',
  },
  // Premium 1.0 Gate 12-b — the display mode. Simple and Advanced are peers,
  // so both are named: the group is "Display mode", never "Simple mode, off".
  displayMode: {
    title: 'Display mode',
    simple: 'Simple',
    simpleDescription: 'Just what you use every day.',
    advanced: 'Advanced',
    advancedDescription: 'Every tool, including the detailed ones.',
    reassurance:
      'Changing the mode never deletes or stops anything. Your data stays exactly as it is.',
    changedToSimple: 'Display mode changed to Simple.',
    changedToAdvanced: 'Display mode changed to Advanced.',
    saveError: 'We could not change the display mode. Please try again.',
    advancedFeature: 'This is an Advanced feature.',
    switchToAdvanced: 'Switch to Advanced',
    readOnlyInSimple:
      'You are in Simple mode, so this is shown read-only. Switch to Advanced to make changes.',
  },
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
  // AN-1 — local-only, opt-in usage counts (never transmitted, deletable).
  diagnostics: {
    title: 'Local usage counts',
    description:
      'If you turn this on, Moneiro counts which sections you visit — on this device only. Counts never leave your device, contain no financial data, and you can delete them anytime.',
    enable: 'Count my visits on this device',
    onNote: 'On. Counts stay on this device and are never sent anywhere.',
    visitsTitle: 'Visits by section',
    reset: 'Delete everything and turn off',
  },
  // Etapa 7C.2a/7C.2c — the Settings "Delete account" section, plus the
  // real destructive confirmation dialog (7C.2c).
  deleteAccount: {
    title: 'Delete account',
    description:
      'Deleting your account permanently removes your personal and financial data. This cannot be undone.',
    exportFirst: 'Download a copy of your data before deleting your account.',
    exportLink: 'Export your data',
    loadError: 'We could not check whether your account is eligible for deletion. Please try again.',
    eligibleMessage: 'Your account is currently eligible for deletion.',
    eligibleAction: 'Delete account',
    activeSubscriptionMessage: 'You have an active Pro subscription. Please cancel it before deleting your account.',
    manageSubscription: 'Manage subscription',
    supportFallback: 'If you cannot access the subscription portal, please contact support for help.',
    gracePeriodMessage: 'Your Pro access continues until {{date}}. Account deletion remains blocked until then.',
    multipleMembersMessage:
      'Your household has more than one member. Ownership must be transferred before the household can be deleted. This is not yet available.',
    notOwnerMessage: 'Only the household owner can delete the household.',
    inconsistentBillingMessage: 'We could not verify your billing status. Please contact support for help.',
    entitlementUnavailableMessage:
      'We could not check your account status right now. Please try again later, or contact support.',
    dialog: {
      title: 'Delete your account',
      warning:
        'This will permanently delete your household and all its data — accounts, transactions, receipts, everything. This cannot be undone.',
      confirmLabel: 'Type DELETE to confirm',
      confirmHint: 'Type the word DELETE, exactly as shown, in capital letters.',
      submit: 'Permanently delete my account',
      submitting: 'Deleting…',
      successMessage: 'Your account has been permanently deleted.',
      errorInvalidConfirmation: 'Type DELETE exactly as shown to confirm.',
      errorSessionInvalid: 'We could not verify your session. Please close this dialog and try again.',
      errorGracePeriod: 'Your Pro access is still active. Account deletion remains blocked until it ends.',
      errorInconsistentState: 'We could not verify your account state. Please contact support for help.',
      errorGeneric: 'Something went wrong. Please try again, or contact support if the problem continues.',
    },
  },
} as const
