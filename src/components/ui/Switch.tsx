import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

interface SwitchProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  /** Hide the visible label but keep it accessible. */
  hideLabel?: boolean
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({ label, hideLabel = false, className, id, ...props }, ref) => {
    const autoId = useId()
    const switchId = id ?? autoId

    return (
      <label
        htmlFor={switchId}
        className={cn(
          'inline-flex min-h-touch cursor-pointer items-center gap-3 text-base text-ink',
          props.disabled && 'cursor-not-allowed opacity-50',
          className,
        )}
      >
        <span className="relative inline-flex h-6 w-11 shrink-0 items-center">
          <input
            ref={ref}
            id={switchId}
            type="checkbox"
            role="switch"
            className="peer h-6 w-11 cursor-pointer appearance-none rounded-full border border-border bg-surface-muted transition-colors checked:border-primary checked:bg-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed"
            {...props}
          />
          <span
            className="pointer-events-none absolute start-0.5 h-5 w-5 rounded-full bg-surface shadow-card transition-transform duration-200 peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5"
            aria-hidden="true"
          />
        </span>
        <span className={hideLabel ? 'sr-only' : undefined}>{label}</span>
      </label>
    )
  },
)

Switch.displayName = 'Switch'
