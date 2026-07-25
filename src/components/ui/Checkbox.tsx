import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/cn'

interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, className, id, ...props }, ref) => {
    const autoId = useId()
    const checkboxId = id ?? autoId

    return (
      <label
        htmlFor={checkboxId}
        className={cn(
          'inline-flex min-h-touch cursor-pointer items-center gap-3 text-base text-ink',
          props.disabled && 'cursor-not-allowed opacity-50',
          className,
        )}
      >
        <span className="relative inline-flex">
          <input
            ref={ref}
            id={checkboxId}
            type="checkbox"
            className="peer h-6 w-6 shrink-0 cursor-pointer appearance-none rounded-md border border-border bg-surface transition-colors checked:border-primary checked:bg-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed"
            {...props}
          />
          {/* `left-1/2 -translate-x-1/2` is the centring idiom, not a direction:
              the logical `start-1/2` would drift to the wrong side in RTL. */}
          <Check
            className="pointer-events-none absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 text-primary-contrast opacity-0 peer-checked:opacity-100"
            aria-hidden="true"
            strokeWidth={3}
          />
        </span>
        {label}
      </label>
    )
  },
)

Checkbox.displayName = 'Checkbox'
