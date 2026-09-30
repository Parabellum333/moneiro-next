export default {
  title: 'Organizator fiscal',
  draftBadge: 'Ciornă',
  banner: {
    title: 'Un organizator ciornă, nu consultanță',
    body: 'Etichetele de aici sunt notițele tale. Nimic din acest ecran nu este o instrucțiune de depunere, o concluzie juridică sau un rezultat calculat.',
    roleNote: 'Anunțat politicos cititoarelor de ecran, fără blocare.',
  },
  consent: {
    title: 'Înainte să deschizi organizatorul',
    body: 'Organizatorul păstrează doar etichetele tale de verificare. Nu clasifică nimic singur și nu trimite nimic nicăieri.',
    grant: 'Deschide organizatorul',
    decline: 'Nu acum',
  },
  explanation: {
    unknownTitle: 'Încă neverificat',
    unknownBody: 'Nimeni nu a înregistrat o etichetă pentru această tranzacție în acest pachet.',
    reviewedTitle: 'Notiță verificată',
    reviewedBody: 'O persoană a înregistrat această etichetă. Este o notiță, nu o clasă juridică.',
    overriddenTitle: 'Notiță corectată',
    overriddenBody: 'O persoană a înlocuit eticheta anterioară. Motiv înregistrat: {{reason}}.',
  },
  exportNote: {
    title: 'Instantaneele rămân pe acest dispozitiv',
    body: 'Un instantaneu conține etichetele tale stocate și sumele exacte, ca să le poată citi un contabil. Nimic nu este trimis nicăieri din acest ecran.',
  },
} as const
