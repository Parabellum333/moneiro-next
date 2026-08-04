// Etapa 9C — physical i18n namespace 'pwa'. Install/update/offline UX text.
// Core namespace (see src/i18n/index.ts): this UI can appear on first load
// (offline banner) or on any route, so it is bundled, never lazy-fetched.
export default {
  install: {
    cta: 'Instalează aplicația',
    body: 'Instalează Moneiro pe acest dispozitiv pentru acces rapid, pe tot ecranul.',
    iosTitle: 'Instalează Moneiro pe iOS',
    iosStep1: 'Atinge iconița Share din bara Safari.',
    iosStep2: 'Derulează în jos și atinge „Add to Home Screen”.',
    iosStep3: 'Atinge „Add” în colțul din dreapta sus.',
    close: 'Închide',
  },
  update: {
    available: 'O versiune nouă a Moneiro este disponibilă.',
    updateNow: 'Actualizează acum',
    later: 'Mai târziu',
    updating: 'Se actualizează…',
    error: 'Actualizarea nu a reușit acum. Încearcă din nou.',
  },
  offline: {
    message: 'Ești offline. Datele financiare și acțiunile de cont necesită conexiune.',
    backOnline: 'Ești din nou online.',
  },
} as const
