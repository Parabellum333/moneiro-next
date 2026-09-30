export default {
  title: 'Moneiro AI',
  description:
    'Explicații clare, cu surse, pentru calculele deja realizate de Moneiro.',
  boundary: {
    title: 'Sursa ta financiară de adevăr rămâne deterministă',
    description:
      'Această experiență nu folosește un furnizor AI extern, nu îi trimite date financiare și nu îți modifică datele. Explică doar rezultatele existente din Moneiro și se oprește când o sursă nu este disponibilă.',
    badge: 'Doar citire',
  },
  questions: {
    title: 'Alege o întrebare',
    description:
      'Întrebările prestabilite păstrează fiecare explicație limitată și auditabilă.',
    groupLabel: 'Întrebări prestabilite Moneiro AI',
    safeToSpend: 'Cât pot cheltui în siguranță?',
    overdueObligations: 'Ce este restant?',
    cashFlow: 'Ce arată fluxul meu de numerar?',
    budgetProgress: 'Cum evoluează bugetele mele?',
    debtInterest: 'Cum se compune dobânda datoriei?',
  },
  answer: {
    title: 'Explicație',
    localEngine: 'Motor local determinist',
    deterministicTitle: 'Copiat dintr-un calcul Moneiro autoritativ',
    deterministicDescription:
      'Cifrele de mai jos nu sunt recalculate aici. Moneiro AI adaugă doar structură ușor de înțeles, indicarea sursei și incertitudinile.',
  },
  source: {
    title: 'Sursă autoritativă',
    authority: 'rezultat determinist al produsului',
    open: 'Deschide sursa',
  },
  sources: {
    safeToSpend: 'Planuri — prezentarea Sumei sigure de cheltuit',
    todayObligations: 'Astăzi — obligații',
    reportsCashFlow: 'Rapoarte — flux de numerar',
    budgetProgress: 'Planuri — progresul bugetului',
    debtSchedule: 'Planuri — graficul datoriei',
    goalProgress: 'Planuri — progresul obiectivului',
  },
  unavailable: {
    loadingTitle: 'Se încarcă calculul-sursă',
    loadingDescription:
      'Moneiro AI va explica rezultatul numai după ce sursa este completă.',
    errorTitle: 'Sursa nu a putut fi încărcată',
    errorDescription:
      'Nu a fost creată nicio cifră de rezervă sau estimare. Deschide sursa și încearcă din nou acolo.',
    offlineTitle: 'Această explicație nu este disponibilă offline',
    offlineDescription:
      'Reconectează-te înainte ca Moneiro AI să citească ultimul rezultat-sursă. Nicio valoare din cache nu este prezentată drept actuală.',
    incompleteTitle: 'Sursa nu este încă completă',
    incompleteDescription:
      'Moneiro AI nu explică un orizont, un istoric sau un grafic parțial. Deschide sursa pentru a-l completa.',
    missingTitle: 'Nu există încă un calcul-sursă',
    missingDescription:
      'Configurează mai întâi funcția Moneiro corespunzătoare. Moneiro AI nu inventează fapte financiare lipsă.',
  },
  uncertainties: {
    title: 'Limite importante',
    foreignCurrencyExclusions:
      'Elementele în alte monede sunt excluse din rezultat și nu sunt convertite aici.',
    multiCurrencySeparate:
      'Fiecare monedă rămâne separată; aceste valori nu sunt adunate.',
    previousPeriodUnavailable:
      'Această explicație nu include o comparație cu perioada anterioară.',
    unconvertedRows:
      'Unele activități de buget nu au o conversie aprobată și rămân prezentate separat de sursă.',
    scheduleEstimate:
      'Graficul datoriei este o estimare bazată pe contractul stocat și soldul curent, nu o garanție.',
    sourceRowsTruncated:
      'Sursa conține mai multe rânduri decât afișează această explicație limitată.',
  },
  facts: {
    goal: {
      title: 'Progresul obiectivului',
      target: 'Țintă',
      reserved: 'Rezervat',
      remaining: 'Rămas',
      targetDate: 'Data țintă',
    },
    safeToSpend: {
      title: 'Detalierea Sumei sigure de cheltuit',
      horizon: 'Orizontul calculului până la {{date}}',
      safe: 'Sumă sigură de cheltuit',
      available: 'Sold disponibil',
      budget: 'Rezervat pentru buget',
      bills: 'Facturi neacoperite de buget',
      debt: 'Plăți de datorii scadente',
      goals: 'Rezerve pentru obiective',
      contributions: 'Contribuții planificate',
      deficit: 'Deficit',
      uncovered: 'Rezerve neacoperite',
    },
    overdue: {
      title: 'Obligații restante',
      count: 'Elemente restante: {{count}}',
      empty: 'Nu există obligații restante în orizontul pregătit al sursei.',
      listLabel: 'Detaliile obligațiilor restante',
      unnamed: 'Obligație fără nume',
    },
    cashFlow: {
      title: 'Flux de numerar pe monede',
      period: '{{from}} – {{to}}',
      empty:
        'Nu există activitate confirmată de flux de numerar în această perioadă.',
      transactions: '{{count}} tranzacții',
      income: 'Venituri',
      expense: 'Cheltuieli',
    },
    budget: {
      title: 'Bugetul activ curent',
      empty: 'Bugetul activ nu are încă alocări.',
      unknownCategory: 'Categorie',
      planned: 'Planificat',
      spentCleared: 'Cheltuit (confirmat)',
      spentPending: 'Cheltuit (în așteptare)',
      remaining: 'Rămas',
    },
    debt: {
      title: 'Detalierea dobânzii datoriei',
      select: 'Cont de datorie',
      rateAndMethod: 'Rată anuală {{rate}}% · {{method}}',
      methods: {
        nominal_periodic: 'dobândă nominală periodică',
        daily_actual: 'dobândă zilnică efectivă',
      },
      payment: 'Plată contractuală',
      principal: 'Principal rămas',
      interest: 'Dobândă estimată',
      fees: 'Comisioane estimate',
      repaid: 'Total estimat de rambursat',
      installments: 'Rate rămase',
      payoff: 'Data estimată a rambursării: {{date}}',
      noPayoff: 'Graficul curent nu produce o dată de rambursare.',
      paymentBelowInterest:
        'Plata stocată este mai mică decât dobânda datorată în cel puțin o rată.',
    },
  },
} as const
