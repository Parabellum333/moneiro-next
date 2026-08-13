import type { ComponentProps, ReactNode } from 'react'
import { Alert } from './Alert'
import { Button } from './Button'
import { LinkButton } from './LinkButton'
import { cn } from '@/lib/cn'

interface ErrorStateProps {
  /** `danger` (the default) for a real failure; `warning` for a softer,
   *  non-fatal situation — reuses `Alert`'s own role logic (`alert` for
   *  danger, `status` otherwise), so this never assumes every error is
   *  equally severe. */
  tone?: 'danger' | 'warning'
  title: ReactNode
  children?: ReactNode
  /** A real retry action — rendered as a `Button` (not navigation). */
  onRetry?: () => void
  retryLabel?: ReactNode
  retryLoading?: boolean
  /** A real navigation destination — rendered as a `LinkButton` (not an
   *  action). Both `onRetry` and `linkTo` may be present together. */
  linkTo?: ComponentProps<typeof LinkButton>['to']
  linkLabel?: ReactNode
  className?: string
}

/**
 * Premium 1.0 Gate 5 — consolidates the `Alert(tone="danger") + retry
 * Button` pattern already hand-written identically in `HouseholdGate.tsx`
 * and `ProfileGate.tsx`. No hardcoded copy (title/children/labels are all
 * caller-supplied), no business logic, no assumption that every error is
 * fatal (the `warning` tone, and the fact that retry/link are both
 * optional, let a caller represent a merely-degraded state too). Migrating
 * the two existing gates to this primitive is Gate 6's job, not this
 * gate's.
 */
export function ErrorState({
  tone = 'danger',
  title,
  children,
  onRetry,
  retryLabel,
  retryLoading = false,
  linkTo,
  linkLabel,
  className,
}: ErrorStateProps) {
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <Alert tone={tone} title={title}>
        {children}
      </Alert>
      {(onRetry || linkTo) && (
        <div className="flex flex-wrap gap-3">
          {onRetry && (
            <Button onClick={onRetry} loading={retryLoading}>
              {retryLabel}
            </Button>
          )}
          {linkTo && (
            <LinkButton to={linkTo} variant="secondary">
              {linkLabel}
            </LinkButton>
          )}
        </div>
      )}
    </div>
  )
}
