// Etapa 5A.1b — physical i18n namespace 'settings'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Setări',
  description:
    'Gestionează contul, preferințele produsului și resursele de încredere.',
  account: 'Cont',
  email: 'Email',
  profile: 'Profil',
  region: 'Regiune',
  profileDetails: 'Detaliile contului',
  regionDetails: 'Preferințe regionale',
  saveProfileRegion: 'Salvează profilul și regiunea',
  saved: 'Modificările au fost salvate.',
  language: 'Limba aplicației',
  languageHint: 'Alege limba interfeței.',
  groups: {
    profile: {
      title: 'Profil',
      description: 'Emailul contului și numele afișat în Moneiro.',
    },
    regionLanguage: {
      title: 'Regiune și limbă',
      description:
        'Țara, rezidența fiscală, limba interfeței, moneda de bază și fusul orar.',
    },
    displayMode: {
      title: 'Mod Simplu/Avansat',
      description:
        'Alege cât de multe detalii afișează Moneiro. Schimbarea modului nu șterge date.',
    },
    planBilling: {
      title: 'Plan și facturare',
      description:
        'Planul curent, limitele reale și acțiunile de facturare disponibile.',
    },
    privacySecurity: {
      title: 'Confidențialitate și securitate',
      description: 'Controale de sesiune, exportul datelor și ștergerea contului.',
    },
    helpSupport: {
      title: 'Ajutor și suport',
      description: 'Ghidarea produsului și canalul de suport Moneiro verificat.',
    },
    legalAbout: {
      title: 'Legal și despre aplicație',
      description:
        'Paginile juridice curente și opțiunile disponibile ale aplicației.',
    },
  },
  session: {
    title: 'Sesiune',
    description: 'Deconectează-te din Moneiro pe acest dispozitiv.',
  },
  resources: {
    helpTitle: 'Primește ajutor pentru Moneiro',
    helpDescription:
      'Deschide ghidul din aplicație sau scrie la adresa de suport verificată.',
    openHelp: 'Deschide Ajutor',
    legalTitle: 'Paginile juridice Moneiro',
    legalDescription:
      'Deschide paginile curente Termeni, Confidențialitate și Rambursare. Starea publicării rămâne vizibilă pe fiecare pagină.',
    legalNavLabel: 'Paginile juridice Moneiro',
    terms: 'Termeni',
    privacy: 'Confidențialitate',
    refund: 'Rambursare',
  },
  // Premium 1.0 Gate 12-b — modul de afișare. Simplu și Avansat sunt egale,
  // deci amândouă sunt numite: grupul este „Mod de afișare”.
  displayMode: {
    title: 'Mod de afișare',
    simple: 'Simplu',
    simpleDescription: 'Doar ce folosești zilnic.',
    advanced: 'Avansat',
    advancedDescription: 'Toate instrumentele, inclusiv cele detaliate.',
    reassurance:
      'Schimbarea modului nu șterge și nu oprește nimic. Datele tale rămân exact cum sunt.',
    changedToSimple: 'Modul de afișare a fost schimbat în Simplu.',
    changedToAdvanced: 'Modul de afișare a fost schimbat în Avansat.',
    saveError: 'Nu am putut schimba modul de afișare. Încearcă din nou.',
    advancedFeature: 'Aceasta este o funcție avansată.',
    switchToAdvanced: 'Comută pe Avansat',
    readOnlyInSimple:
      'Ești în modul Simplu, așa că aceasta este afișată doar pentru citire. Comută pe Avansat ca să faci modificări.',
  },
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
  // AN-1 — contoare locale de utilizare, opt-in (niciodată transmise, ștergibile).
  diagnostics: {
    title: 'Contoare locale de utilizare',
    description:
      'Dacă activezi, Moneiro numără secțiunile pe care le vizitezi — doar pe acest dispozitiv. Contoarele nu părăsesc niciodată dispozitivul, nu conțin date financiare și pot fi șterse oricând.',
    enable: 'Numără vizitele mele pe acest dispozitiv',
    onNote: 'Activat. Contoarele rămân pe acest dispozitiv și nu sunt trimise nicăieri.',
    visitsTitle: 'Vizite pe secțiuni',
    reset: 'Șterge tot și dezactivează',
  },
  // Etapa 7C.2a/7C.2c — secțiunea „Ștergerea contului” din Settings, plus
  // dialogul real de confirmare distructivă (7C.2c).
  deleteAccount: {
    title: 'Ștergerea contului',
    description:
      'Ștergerea contului elimină definitiv datele tale personale și financiare. Această acțiune nu poate fi anulată.',
    exportFirst: 'Descarcă o copie a datelor tale înainte de a-ți șterge contul.',
    exportLink: 'Exportă datele',
    loadError: 'Nu am putut verifica dacă contul tău este eligibil pentru ștergere. Te rugăm să încerci din nou.',
    eligibleMessage: 'Contul tău este în prezent eligibil pentru ștergere.',
    eligibleAction: 'Șterge contul',
    activeSubscriptionMessage:
      'Ai un abonament Pro activ. Te rugăm să îl anulezi înainte de a-ți șterge contul.',
    manageSubscription: 'Gestionează abonamentul',
    supportFallback: 'Dacă nu poți accesa portalul de abonament, te rugăm să contactezi suportul.',
    gracePeriodMessage:
      'Accesul tău Pro continuă până la {{date}}. Ștergerea contului rămâne blocată până atunci.',
    multipleMembersMessage:
      'Gospodăria ta are mai mult de un membru. Proprietatea trebuie transferată înainte ca gospodăria să poată fi ștearsă. Aceasta nu este încă disponibilă.',
    notOwnerMessage: 'Numai proprietarul gospodăriei poate șterge gospodăria.',
    inconsistentBillingMessage:
      'Nu am putut verifica statusul de facturare. Te rugăm să contactezi suportul.',
    entitlementUnavailableMessage:
      'Nu am putut verifica statusul contului tău acum. Te rugăm să încerci din nou mai târziu, sau contactează suportul.',
    dialog: {
      title: 'Șterge-ți contul',
      warning:
        'Această acțiune îți va șterge definitiv gospodăria și toate datele ei — conturi, tranzacții, chitanțe, tot. Nu poate fi anulată.',
      confirmLabel: 'Scrie DELETE pentru a confirma',
      confirmHint: 'Scrie cuvântul DELETE, exact cum apare, cu majuscule.',
      submit: 'Șterge definitiv contul meu',
      submitting: 'Se șterge…',
      successMessage: 'Contul tău a fost șters definitiv.',
      errorInvalidConfirmation: 'Scrie DELETE exact cum apare pentru a confirma.',
      errorSessionInvalid: 'Nu am putut verifica sesiunea ta. Închide acest dialog și încearcă din nou.',
      errorGracePeriod: 'Accesul tău Pro este încă activ. Ștergerea contului rămâne blocată până se încheie.',
      errorInconsistentState: 'Nu am putut verifica starea contului tău. Te rugăm să contactezi suportul.',
      errorGeneric: 'A apărut o eroare. Te rugăm să încerci din nou, sau contactează suportul dacă problema persistă.',
    },
  },
} as const
