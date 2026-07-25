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
