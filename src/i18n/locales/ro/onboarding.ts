// Etapa 5A.1b — physical i18n namespace 'onboarding'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  stepIndicator: 'Pasul {{current}} din {{total}}',
  finish: 'Finalizează',
  saveError: 'Nu am putut salva profilul. Încearcă din nou.',
  profile: {
    title: 'Profilul tău',
    subtitle: 'Poți adăuga un nume afișat sau poți sări peste acest pas.',
    displayName: 'Nume afișat',
    displayNameHint: 'Opțional. Îl poți schimba oricând din Setări.',
  },
  region: {
    title: 'Regiune',
    subtitle: 'Alege setările pentru țară, limbă și monedă.',
    country: 'Țara',
    fiscalResidence: 'Rezidența fiscală',
    language: 'Limba datelor',
    currency: 'Moneda de bază',
    timezone: 'Fusul orar',
  },
  preferences: {
    title: 'Preferințe',
    subtitle: 'Ultimii pași înainte de a începe.',
    simpleMode: 'Mod simplu',
    simpleModeHint: 'Afișează o interfață mai restrânsă, cu opțiuni esențiale.',
    // Gate 12-b — pasul 3 oferă acum o alegere reală între două opțiuni egale,
    // cu un preview concret al diferenței.
    modeTitle: 'Cât vrei să vezi?',
    modeHint: 'Poți schimba oricând din Setări.',
    previewTitle: 'Ce înseamnă asta',
    previewSimple1: 'Soldul tău, cât poți cheltui în siguranță și activitatea recentă',
    previewSimple2: 'Adaugi venituri, cheltuieli și transferuri; bugete, facturi și obiective',
    previewSimple3: 'Instrumentele detaliate stau deoparte până le ceri',
    previewAdvanced1: 'Tot ce este în Simplu, plus fiecare instrument detaliat',
    previewAdvanced2: 'Import de extrase bancare și reconciliere',
    previewAdvanced3: 'Strategia de achitare a datoriilor, termenii contractuali și simulatorul de economii',
    summaryTitle: 'Rezumatul alegerilor',
  },
  validation: {
    displayNameMax: 'Numele poate avea cel mult 80 de caractere.',
    countryRequired: 'Selectează o țară.',
    currencyRequired: 'Selectează o monedă.',
    localeRequired: 'Selectează o limbă.',
    timezoneRequired: 'Selectează un fus orar.',
  },
} as const
