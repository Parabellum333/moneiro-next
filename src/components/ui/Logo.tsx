import { cn } from '@/lib/cn'

type LogoVariant = 'full' | 'symbol' | 'mono'

interface LogoProps {
  /** `full` = symbol + wordmark, `symbol` = mark only, `mono` = inherits color. */
  variant?: LogoVariant
  className?: string
  /** Accessible label. Falls back to the brand name. */
  title?: string
}

/**
 * Moneiro monogram — a single continuous stroke that forms a lowercase "m":
 * one stem and two clear, balanced arches. Uniform cobalt stroke, fully rounded
 * caps and joins, no gradient, optically centred in a 24×24 viewBox so it stays
 * legible at 20/24/32 px. The `mono` variant inherits `currentColor`.
 */
function Mark({ standalone, label }: { standalone: boolean; label: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-full w-auto shrink-0"
      role={standalone ? 'img' : undefined}
      aria-label={standalone ? label : undefined}
      aria-hidden={standalone ? undefined : true}
      focusable="false"
    >
      {/* Stem up from the baseline, then two equal arches. One continuous path. */}
      <path
        d="M5 17V10.5C5 8.567 6.567 7 8.5 7C10.433 7 12 8.567 12 10.5V17V10.5C12 8.567 13.567 7 15.5 7C17.433 7 19 8.567 19 10.5V17"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Logo({ variant = 'full', className, title }: LogoProps) {
  const label = title ?? 'moneiro'
  const colorClass = variant === 'mono' ? '' : 'text-primary'

  if (variant === 'symbol') {
    return (
      <span className={cn('inline-flex h-8', colorClass, className)}>
        <Mark standalone label={label} />
      </span>
    )
  }

  return (
    <span
      className={cn('inline-flex h-8 items-center gap-2.5', colorClass, className)}
      role="img"
      aria-label={label}
    >
      <Mark standalone={false} label={label} />
      <span
        className={cn(
          'text-[1.375rem] font-semibold lowercase leading-none tracking-[-0.01em]',
          variant === 'mono' ? '' : 'text-ink',
        )}
      >
        moneiro
      </span>
    </span>
  )
}
