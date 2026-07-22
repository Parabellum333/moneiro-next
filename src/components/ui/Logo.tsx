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
 * Moneiro brand mark. Two connected, rounded bands that rise and lean forward —
 * an original symbol suggesting momentum and clarity, not a literal "M".
 * Monochrome cobalt in the interface (no gradient); the `mono` variant inherits
 * `currentColor` for print, dark surfaces or disabled states.
 */
function Mark({ standalone, label }: { standalone: boolean; label: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className="h-full w-auto shrink-0"
      role={standalone ? 'img' : undefined}
      aria-label={standalone ? label : undefined}
      aria-hidden={standalone ? undefined : true}
      focusable="false"
    >
      {/* Two connected bands: lower-left rises to centre, upper band advances
          further right — a subtle forward motion. Rounded caps throughout. */}
      <path
        d="M8 28 C 8 18 14.5 14 21 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <path
        d="M16 28 C 16 18 22.5 14 29 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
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
      className={cn('inline-flex h-8 items-center gap-2', colorClass, className)}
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
