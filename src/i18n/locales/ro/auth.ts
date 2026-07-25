// Etapa 5A.1b — physical i18n namespace 'auth'. Generated from the legacy
// monolith (values unchanged). EN is the canonical key contract.
export default {
  showPassword: 'Arată parola',
  hidePassword: 'Ascunde parola',
  fields: {
    email: 'Email',
    password: 'Parolă',
    confirmPassword: 'Confirmă parola',
    newPassword: 'Parolă nouă',
  },
  signIn: {
    title: 'Autentificare',
    subtitle: 'Intră în contul tău Moneiro.',
    submit: 'Autentifică-te',
    forgotLink: 'Ai uitat parola?',
    noAccount: 'Nu ai cont?',
    signUpLink: 'Creează un cont',
  },
  signUp: {
    title: 'Creează un cont',
    subtitle: 'Începe să-ți organizezi banii cu Moneiro.',
    submit: 'Creează contul',
    haveAccount: 'Ai deja cont?',
    signInLink: 'Autentifică-te',
  },
  verify: {
    title: 'Verifică-ți emailul',
    body: 'Dacă adresa este validă, ți-am trimis un link de confirmare. Deschide-l pentru a-ți activa contul.',
    resend: 'Retrimite emailul',
    resent: 'Dacă adresa este validă, am retrimis emailul.',
    backToSignIn: 'Înapoi la autentificare',
  },
  forgot: {
    title: 'Recuperează parola',
    subtitle: 'Îți trimitem un link pentru a-ți reseta parola.',
    submit: 'Trimite linkul',
    sentTitle: 'Verifică-ți emailul',
    sentBody:
      'Dacă adresa este asociată unui cont, ți-am trimis un link de resetare.',
  },
  reset: {
    title: 'Resetează parola',
    subtitle: 'Alege o parolă nouă pentru contul tău.',
    submit: 'Salvează parola',
    requestNew: 'Cere un link nou',
    expiredTitle: 'Link invalid sau expirat',
    expiredBody: 'Linkul de resetare nu mai este valid. Cere unul nou.',
  },
  validation: {
    emailRequired: 'Introdu adresa de email.',
    emailInvalid: 'Adresa de email nu este validă.',
    passwordRequired: 'Introdu parola.',
    passwordMin: 'Parola trebuie să aibă cel puțin 8 caractere.',
    passwordMax: 'Parola poate avea cel mult 72 de caractere.',
    confirmRequired: 'Confirmă parola.',
    passwordMismatch: 'Parolele nu coincid.',
  },
  errors: {
    generic: 'A apărut o eroare. Încearcă din nou.',
    invalidCredentials: 'Email sau parolă incorecte.',
    emailNotConfirmed: 'Confirmă-ți emailul înainte de a te autentifica.',
    weakPassword: 'Parola este prea slabă.',
    samePassword: 'Alege o parolă diferită de cea actuală.',
    rateLimited: 'Prea multe încercări. Încearcă din nou mai târziu.',
    linkExpired: 'Linkul nu mai este valid. Cere unul nou.',
  },
} as const
