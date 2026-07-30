// Etapa 5A.1b — physical i18n namespace 'settings'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Setări',
  account: 'Cont',
  email: 'Email',
  profile: 'Profil',
  region: 'Regiune',
  saved: 'Modificările au fost salvate.',
  language: 'Limba aplicației',
  languageHint: 'Alege limba interfeței.',
  // Etapa 6A.3b — secțiunea „Plan” din Settings. Doar statusul Free/Pro; fără
  // prețuri, fără checkout, fără link Lemon Squeezy (domeniul etapei 6B.2).
  plan: {
    title: 'Plan',
    currentPlan: 'Planul curent',
    free: 'Free',
    pro: 'Pro',
    limitsTitle: 'Limitele planului Free',
    unlimited: 'Nelimitat',
    accounts: 'Conturi',
    budgets: 'Bugete',
    recurringRules: 'Reguli recurente',
    goals: 'Obiective',
    statementImports: 'Importuri extrase',
    statementImportsHint: 'pe lună calendaristică',
    receiptOcr: 'Scanări de bonuri',
    receiptOcrHint: 'pe lună calendaristică',
    householdBenefit: 'Toți membrii gospodăriei tale beneficiază de Pro.',
    ownerOnlyBilling: 'Numai proprietarul gospodăriei poate gestiona facturarea.',
    cancelledUntil: 'Accesul tău Pro continuă până la {{date}}.',
    pastDue:
      'Am întâmpinat o problemă la procesarea ultimei plăți — funcțiile Pro rămân active cât timp reîncercăm.',
  },
} as const
