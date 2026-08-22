import { useId, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Shown under the label — the concrete difference this option makes. */
  description?: string
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  /** Names the GROUP, not the chosen option. Required. */
  label: string
  /** Reassurance or explanation, wired through `aria-describedby`. */
  description?: ReactNode
  disabled?: boolean
  className?: string
  /** Marks the group for capture/e2e without reaching for rendered text. */
  'data-segmented'?: string
}

/**
 * Premium 1.0 Gate 12-b — a two-or-more-option choice, as a real radio group.
 *
 * Why this exists rather than reusing `Switch`: a switch is on/off, so a
 * two-level choice modelled as one reads to a screen reader as "Simple mode,
 * off" — naming one option and describing the other only by its absence. A
 * radio group names both, which is the whole point when the two are peers
 * rather than a feature and its negation.
 *
 * Keyboard behaviour follows the WAI-ARIA radio-group pattern: exactly one
 * stop in the tab order (the selected option), arrows move AND select,
 * Home/End jump to the ends. That is deliberately the same interaction
 * `Tabs.tsx` already implements, so the two feel like one app.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  description,
  disabled = false,
  className,
  ...rest
}: SegmentedControlProps<T>) {
  const baseId = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const descriptionId = description ? `${baseId}-description` : undefined

  const move = (event: KeyboardEvent, index: number) => {
    const last = options.length - 1
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index === last ? 0 : index + 1
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index === 0 ? last : index - 1
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    else return
    event.preventDefault()
    const target = options[next]
    if (!target || disabled) return
    onChange(target.value)
    refs.current[next]?.focus()
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div
        role="radiogroup"
        aria-label={label}
        aria-describedby={descriptionId}
        className="flex flex-col gap-2 sm:flex-row"
        {...rest}
      >
        {options.map((option, index) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              ref={(el) => {
                refs.current[index] = el
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              // One tab stop for the whole group — arrows move within it.
              tabIndex={selected ? 0 : -1}
              disabled={disabled}
              onClick={() => !disabled && onChange(option.value)}
              onKeyDown={(e) => move(e, index)}
              data-segmented-option={option.value}
              data-selected={selected ? '' : undefined}
              className={cn(
                'flex min-h-touch flex-1 flex-col items-start gap-1 rounded-lg border p-3 text-start ' +
                  'transition-colors focus-visible:outline focus-visible:outline-2 ' +
                  'focus-visible:outline-offset-2 focus-visible:outline-focus',
                selected
                  ? 'border-primary bg-primary-soft text-ink'
                  : 'border-border bg-surface text-ink hover:border-ink-subtle',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <span className="text-base font-medium">{option.label}</span>
              {option.description && (
                // `text-ink-muted`, never a faded copy of the label: state
                // carried by opacity is the first thing a low-vision reader
                // loses (Gate 11-b's own contrast regression).
                <span className="text-sm text-ink-muted">{option.description}</span>
              )}
            </button>
          )
        })}
      </div>
      {description && (
        <p id={descriptionId} className="text-sm text-ink-muted">
          {description}
        </p>
      )}
    </div>
  )
}
