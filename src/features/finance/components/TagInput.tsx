import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { addTag, MAX_TAGS_PER_TRANSACTION } from '../tags'

export interface TagInputProps {
  tags: string[]
  onChange: (tags: string[]) => void
  disabled?: boolean
}

/**
 * Track C, CI-C2 — type a tag and press Enter or comma to add it; each tag
 * shows as a chip with its own remove button.
 */
export function TagInput({ tags, onChange, disabled = false }: TagInputProps) {
  const { t } = useTranslation(['money'])
  const inputId = useId()
  const hintId = `${inputId}-hint`
  const [draft, setDraft] = useState('')

  const commit = () => {
    if (draft.trim() === '') return
    onChange(addTag(tags, draft))
    setDraft('')
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {t('money:tags.label')}
      </label>
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5 focus-within:outline focus-within:outline-2 focus-within:outline-primary">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-primary-soft py-0.5 ps-2.5 pe-1 text-sm text-primary"
          >
            #{tag}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(tags.filter((x) => x !== tag))}
              aria-label={t('money:tags.remove', { tag })}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          value={draft}
          disabled={disabled || tags.length >= MAX_TAGS_PER_TRANSACTION}
          aria-describedby={hintId}
          onChange={(e) => {
            const value = e.target.value
            if (value.endsWith(',')) {
              onChange(addTag(tags, value.slice(0, -1)))
              setDraft('')
            } else {
              setDraft(value)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
              onChange(tags.slice(0, -1))
            }
          }}
          onBlur={commit}
          className="min-w-[8rem] flex-1 bg-transparent py-1 text-base text-ink outline-none"
        />
      </div>
      <p id={hintId} className="text-xs text-ink-subtle">
        {t('money:tags.hint', { max: MAX_TAGS_PER_TRANSACTION })}
      </p>
    </div>
  )
}
