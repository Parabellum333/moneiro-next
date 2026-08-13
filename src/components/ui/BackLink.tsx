import type { ComponentProps, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/cn'

interface BackLinkProps extends Omit<ComponentProps<typeof Link>, 'children'> {
  /** The visible, localized label (e.g. "Back to accounts") — required, so
   *  the link always has a real accessible name, never an icon alone. */
  children: ReactNode
}

/**
 * Real navigation (a react-router `<Link>`), never a `<button>` — a "back"
 * control is a destination, not an action. Matches the visual/behavioral
 * pattern already hand-written three times (GoalDetailPage, DebtContractPage,
 * AccountDetailPage's own local `BackLink` functions) — this primitive is
 * the consolidated version for new call sites; migrating the three existing
 * ones is Gate 6's job, not this gate's.
 */
export function BackLink({ children, className, ...props }: BackLinkProps) {
  return (
    <Link
      className={cn(
        'inline-flex min-h-touch items-center gap-2 self-start text-sm font-medium text-primary ' +
          'hover:underline focus-visible:outline focus-visible:outline-2 ' +
          'focus-visible:outline-offset-2 focus-visible:outline-focus',
        className,
      )}
      {...props}
    >
      <ArrowLeft className="h-4 w-4 rtl-flip" aria-hidden="true" />
      {children}
    </Link>
  )
}
