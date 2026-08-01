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
  // Etapa 6A.3b — secțiunea „Plan” din Settings. Etapa 6B.3a adaugă acțiuni
  // reale de checkout/portal (generate exclusiv de server — vezi PlanSection.tsx).
  plan: {
    title: 'Plan',
    currentPlan: 'Planul curent',
    free: 'Free',
    pro: 'Pro',
    limitsTitle: 'Limitele planului Free',
    proLimitsTitle: 'Beneficiile planului Pro',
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
    upgradeTitle: 'Treci la Pro',
    upgradeMonthly: 'Lunar — {{price}}/lună',
    upgradeAnnual: 'Anual — {{price}}/an',
    manageSubscription: 'Gestionează abonamentul',
    checkoutErrorExistingSubscription: 'Gospodăria ta are deja un abonament Pro activ.',
    checkoutErrorInProgress:
      'O plată este deja în curs pentru gospodăria ta. Te rugăm să aștepți puțin și să încerci din nou.',
    checkoutErrorPeriodConflict:
      'Ai început deja o plată pentru o altă perioadă de facturare. Te rugăm să aștepți expirarea acesteia și să încerci din nou.',
    checkoutErrorGeneric: 'Nu am putut porni plata. Te rugăm să încerci din nou.',
    portalErrorNoSubscription: 'Gospodăria ta nu are încă un abonament de gestionat.',
    portalErrorGeneric: 'Nu am putut deschide portalul de facturare. Te rugăm să încerci din nou.',
    sessionExpired: 'Sesiunea ta a expirat. Te rugăm să te autentifici din nou.',
  },
  // Etapa 7C.1 — secțiunea „Exportă datele” din Settings (numai owner).
  export: {
    title: 'Exportă datele',
    description:
      'Descarcă o copie a datelor financiare ale gospodăriei tale ca arhivă ZIP (fișiere CSV plus un manifest). Aceasta nu șterge și nu modifică nimic.',
    action: 'Exportă datele',
    generating: 'Se pregătește exportul…',
    downloading: 'Se descarcă…',
    success: 'Exportul tău a fost descărcat.',
    errorNotOwner: 'Numai proprietarul gospodăriei poate exporta datele.',
    errorUnauthorized: 'Sesiunea ta a expirat. Te rugăm să te autentifici din nou.',
    errorTooLarge:
      'Datele gospodăriei tale sunt prea mari pentru a fi exportate acum. Te rugăm să contactezi suportul.',
    errorGeneric: 'Nu am putut genera exportul. Te rugăm să încerci din nou.',
  },
} as const
