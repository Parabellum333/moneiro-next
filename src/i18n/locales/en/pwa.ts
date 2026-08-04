// Etapa 9C — physical i18n namespace 'pwa'. Install/update/offline UX text.
// Core namespace (see src/i18n/index.ts): this UI can appear on first load
// (offline banner) or on any route, so it is bundled, never lazy-fetched.
export default {
  install: {
    cta: 'Install app',
    body: 'Install Moneiro on this device for quick, full-screen access.',
    iosTitle: 'Install Moneiro on iOS',
    iosStep1: 'Tap the Share icon in Safari’s toolbar.',
    iosStep2: 'Scroll down and tap “Add to Home Screen”.',
    iosStep3: 'Tap “Add” in the top-right corner.',
    close: 'Close',
  },
  update: {
    available: 'A new version of Moneiro is available.',
    updateNow: 'Update now',
    later: 'Later',
    updating: 'Updating…',
    error: 'Couldn’t update right now. Please try again.',
  },
  offline: {
    message: 'You’re offline. Financial data and account actions need a connection.',
    backOnline: 'You’re back online.',
  },
} as const
