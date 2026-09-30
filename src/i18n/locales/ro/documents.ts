// Etapa 5A.1d — physical i18n namespace 'documents'. Migrated from the (now deleted)
// legacy monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Documente',
  eyebrow: 'Bonuri',
  description:
    'Fotografiază un bon, verifică fiecare câmp extras, apoi salvează cheltuiala confirmată împreună cu tranzacția sa.',
  scanAction: 'Scanează un bon',
  privacyTitle: 'Confidențialitate prin design',
  privacyBody:
    'Fotografia și textul OCR brut rămân pe acest dispozitiv și sunt eliminate când închizi fluxul. Se salvează numai câmpurile pe care le verifici și le confirmi.',
  flowLabel: 'Pașii capturării unui bon',
  steps: {
    captureTitle: '1. Capturează',
    captureBody: 'Alege sau fotografiază un bon și ajustează imaginea local.',
    reviewTitle: '2. Verifică',
    reviewBody: 'Controlează comerciantul, data, totalul, contul, categoria și produsele.',
    saveTitle: '3. Salvează',
    saveBody: 'Creează împreună cheltuiala confirmată și înregistrarea bonului.',
  },
  contextErrorTitle: 'Scanarea este temporar indisponibilă',
  contextErrorBody:
    'Detaliile gospodăriei necesare pentru o salvare sigură nu au putut fi încărcate. Bonurile salvate rămân disponibile mai jos.',
  readOnly:
    'Poți consulta bonurile gospodăriei. Scanarea și salvarea unei cheltuieli noi sunt disponibile membrilor cu drept de scriere.',
  needAccountTitle: 'Adaugă un cont înainte de scanare',
  needAccountBody:
    'Un bon confirmat trebuie asociat unui cont activ.',
  openMoney: 'Deschide Bani',
  receiptsSection: 'Bonuri salvate',
} as const
