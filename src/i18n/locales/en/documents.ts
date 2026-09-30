// Etapa 5A.1d — physical i18n namespace 'documents'. Migrated from the (now deleted)
// legacy monolith (values unchanged). EN is the canonical key contract.
export default {
  title: 'Documents',
  eyebrow: 'Receipts',
  description:
    'Capture a receipt, review every extracted field, then save the confirmed expense with its transaction.',
  scanAction: 'Scan a receipt',
  privacyTitle: 'Private by design',
  privacyBody:
    'The photo and raw OCR text stay on this device and are discarded when you close the flow. Only fields you review and confirm are saved.',
  flowLabel: 'Receipt capture steps',
  steps: {
    captureTitle: '1. Capture',
    captureBody: 'Choose or photograph a receipt and adjust the image locally.',
    reviewTitle: '2. Review',
    reviewBody: 'Check the merchant, date, total, account, category, and items.',
    saveTitle: '3. Save',
    saveBody: 'Create the confirmed expense and receipt record together.',
  },
  contextErrorTitle: 'Scanning is temporarily unavailable',
  contextErrorBody:
    'The household details needed for a safe save could not be loaded. Your saved receipts are still available below.',
  readOnly:
    'You can review household receipts. Scanning and saving a new expense is available to household members with write access.',
  needAccountTitle: 'Add an account before scanning',
  needAccountBody:
    'A confirmed receipt must be attached to an active account.',
  openMoney: 'Open Money',
  receiptsSection: 'Saved receipts',
} as const
