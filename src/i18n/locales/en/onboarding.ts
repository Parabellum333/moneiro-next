// Etapa 5A.1b — physical i18n namespace 'onboarding'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  stepIndicator: 'Step {{current}} of {{total}}',
  finish: 'Finish',
  saveError: 'We could not save your profile. Please try again.',
  profile: {
    title: 'Your profile',
    subtitle: 'You can add a display name or skip this step.',
    displayName: 'Display name',
    displayNameHint: 'Optional. You can change it anytime in Settings.',
  },
  region: {
    title: 'Region',
    subtitle: 'Choose your country, language and currency settings.',
    country: 'Country',
    fiscalResidence: 'Fiscal residence',
    language: 'Data language',
    currency: 'Base currency',
    timezone: 'Time zone',
  },
  preferences: {
    title: 'Preferences',
    subtitle: 'The last steps before you begin.',
    simpleMode: 'Simple mode',
    simpleModeHint: 'Shows a leaner interface with the essential options.',
    // Gate 12-b — step 3 now offers a real choice between two named peers,
    // with a concrete preview of the difference rather than an adjective.
    modeTitle: 'How much do you want to see?',
    modeHint: 'You can change this at any time in Settings.',
    previewTitle: 'What this means',
    previewSimple1: 'Your balance, what you can safely spend, and recent activity',
    previewSimple2: 'Add income, expenses and transfers; budgets, bills and goals',
    previewSimple3: 'Detailed tools stay out of the way until you ask for them',
    previewAdvanced1: 'Everything in Simple, plus every detailed tool',
    previewAdvanced2: 'Bank statement import and reconciliation',
    previewAdvanced3: 'Debt payoff strategy, contract terms and the savings simulator',
    summaryTitle: 'Summary of your choices',
  },
  validation: {
    displayNameMax: 'The name can be at most 80 characters.',
    countryRequired: 'Select a country.',
    currencyRequired: 'Select a currency.',
    localeRequired: 'Select a language.',
    timezoneRequired: 'Select a time zone.',
  },
} as const
