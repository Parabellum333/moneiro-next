import { useTranslation } from 'react-i18next'
import { Checkbox, Select } from '@/components/ui'
import { OCR_LANGUAGES, resolveOcrLanguage } from '../languages'
import type { OcrLanguage } from '../languages'

/**
 * OCR language chooser. The default is suggested from the profile locale; the
 * user can change it before reading. English can be added for Latin scripts
 * (never duplicated, never for CJK/RTL scripts).
 */

interface Props {
  language: OcrLanguage
  onLanguageChange: (language: OcrLanguage) => void
  combineEnglish: boolean
  onCombineChange: (value: boolean) => void
  disabled?: boolean
}

export function OcrLanguageSelect({ language, onLanguageChange, combineEnglish, onCombineChange, disabled }: Props) {
  const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'receipts'])
  const canCombine = language.script === 'latin' && language.tesseract !== 'eng'

  return (
    <div className="flex flex-col gap-2">
      <Select
        label={t('receipts:ocr.selectLanguage')}
        value={language.code}
        disabled={disabled}
        onChange={(e) => {
          const next = resolveOcrLanguage(e.target.value)
          if (next) onLanguageChange(next)
        }}
        options={OCR_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
      />
      {canCombine && (
        <Checkbox
          label={t('receipts:ocr.combineEnglish')}
          checked={combineEnglish}
          disabled={disabled}
          onChange={(e) => onCombineChange(e.target.checked)}
        />
      )}
    </div>
  )
}
