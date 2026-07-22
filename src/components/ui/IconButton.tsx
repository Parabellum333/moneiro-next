import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type IconButtonVariant = 'ghost' | 'surface' | 'primary'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required accessible name — icon-only controls need a label. */
  label: string
  icon: ReactNode
  variant?: IconButtonVariant
}

const variants: Record<IconButtonVariant, string> = {
  ghost: 'text-ink-muted hover:bg-surface-muted',
  surface: 'bg-surface text-ink border border-border hover:bg-surface-muted',
  primary: 'bg-primary text-primary-contrast hover:bg-primary-hover',
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, icon, variant = 'ghost', className, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex min-h-touch min-w-touch items-center justify-center rounded-md ' +
          'transition-colors disabled:cursor-not-allowed disabled:opacity-50 ' +
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
          'focus-visible:outline-focus',
        variants[variant],
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
    </button>
  ),
)

IconButton.displayName = 'IconButton'
