import { cn } from '@/lib/cn'

type LogoVariant = 'full' | 'symbol' | 'mono'

interface LogoProps {
  /** `full` = symbol + wordmark, `symbol` = mark only, `mono` = inherits color. */
  variant?: LogoVariant
  className?: string
  /** Accessible label. Falls back to the brand name. */
  title?: string
}

/** AVOREL angular A mark. Monochrome uses currentColor for accessibility. */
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
      {/* Angular A with an accompanying point. */}
      <path
        d="M3.5 18.2L11 5.8L18.5 18.2M6.8 13.2H15.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="21.2" cy="18.2" r="1.2" fill="currentColor" />
    </svg>
  )
}

export function Logo({ variant = 'full', className, title }: LogoProps) {
  const label = title ?? 'AVOREL'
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
        avorel
      </span>
    </span>
  )
}
