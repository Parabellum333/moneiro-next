import { forwardRef, useId, useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'

interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  /** Visible, always-shown requirements text — shown instead of `error` when there's no error yet. */
  hint?: string
  error?: string
}

/** Password field with a show/hide toggle. Integrates with react-hook-form. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ label, hint, error, className, id, ...props }, ref) => {
    const { t } = useTranslation(['common', 'navigation', 'errors', 'accessibility', 'auth'])
    const autoId = useId()
    const inputId = id ?? autoId
    const hintId = `${inputId}-hint`
    const errorId = `${inputId}-error`
    // The hint is only rendered when there's no error (see below), so its id
    // must only appear here when it will actually resolve to an element —
    // otherwise aria-describedby dangles while an error is showing.
    const describedBy =
      [error ? errorId : null, !error && hint ? hintId : null].filter(Boolean).join(' ') ||
      undefined
    const [visible, setVisible] = useState(false)

    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
        </label>
        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            type={visible ? 'text' : 'password'}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={cn(
              'min-h-touch w-full rounded-md border bg-surface ps-3 pe-12 text-base text-ink ' +
                'placeholder:text-ink-subtle transition-colors focus-visible:outline ' +
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ' +
                'disabled:opacity-50',
              error ? 'border-danger' : 'border-border hover:border-ink-subtle',
              className,
            )}
            {...props}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? t('auth:hidePassword') : t('auth:showPassword')}
            aria-pressed={visible}
            className="absolute end-1 inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {visible ? (
              <EyeOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Eye className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
        {error ? (
          <p id={errorId} className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : (
          hint && (
            <p id={hintId} className="text-sm text-ink-subtle">
              {hint}
            </p>
          )
        )}
      </div>
    )
  },
)

PasswordInput.displayName = 'PasswordInput'
