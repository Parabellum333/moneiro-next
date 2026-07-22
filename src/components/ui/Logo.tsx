import { useId } from 'react'
import { cn } from '@/lib/cn'

type LogoVariant = 'full' | 'symbol' | 'mono'

interface LogoProps {
  /** `full` = symbol + wordmark, `symbol` = mark only, `mono` = single-color. */
  variant?: LogoVariant
  className?: string
  /** Accessible label. Falls back to the brand name. */
  title?: string
}

/**
 * Moneiro brand mark. An original fluid "M" — one continuous stroke rising,
 * dipping and rising again — in cobalt with a discreet cyan accent on the
 * trailing edge. The `mono` variant paints with `currentColor` for print,
 * dark surfaces or disabled states.
 */
export function Logo({ variant = 'full', className, title }: LogoProps) {
  const gradientId = useId()
  const label = title ?? 'moneiro'
  const isMono = variant === 'mono'

  const symbol = (
    <svg
      viewBox="0 0 40 40"
      className="h-full w-auto shrink-0"
      role="img"
      aria-label={variant === 'full' ? undefined : label}
      aria-hidden={variant === 'full' ? true : undefined}
      focusable="false"
    >
      {!isMono && (
        <defs>
          <linearGradient
            id={gradientId}
            x1="8"
            y1="30"
            x2="32"
            y2="10"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#1E4FD6" />
            <stop offset="0.68" stopColor="#1E4FD6" />
            <stop offset="1" stopColor="#1BC7D6" />
          </linearGradient>
        </defs>
      )}
      <path
        d="M9 31 L9 15 Q9 10.5 12.6 12.4 L20 21.5 L27.4 12.4 Q31 10.5 31 15 L31 31"
        stroke={isMono ? 'currentColor' : `url(#${gradientId})`}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )

  if (variant === 'symbol') {
    return <span className={cn('inline-flex h-8', className)}>{symbol}</span>
  }

  if (isMono) {
    return (
      <span
        className={cn('inline-flex h-8 items-center gap-2', className)}
        aria-label={label}
        role="img"
      >
        {symbol}
        <span className="text-[1.35rem] font-semibold lowercase tracking-tight">
          moneiro
        </span>
      </span>
    )
  }

  return (
    <span
      className={cn('inline-flex h-8 items-center gap-2', className)}
      role="img"
      aria-label={label}
    >
      {symbol}
      <span className="text-[1.35rem] font-semibold lowercase tracking-tight text-ink">
        moneiro
      </span>
    </span>
  )
}
