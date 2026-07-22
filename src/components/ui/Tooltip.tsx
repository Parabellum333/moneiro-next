import { useId, useState } from 'react'
import type { ReactElement } from 'react'
import { cn } from '@/lib/cn'

interface TooltipProps {
  label: string
  children: ReactElement
  side?: 'top' | 'bottom'
}

/**
 * Lightweight tooltip. Shows on hover and keyboard focus, hides on Escape.
 * The label is exposed to assistive tech via `aria-describedby`.
 */
export function Tooltip({ label, children, side = 'top' }: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const id = useId()

  return (
    <span className="relative inline-flex">
      <span
        aria-describedby={id}
        onMouseEnter={() => setVisible(true)}
        onMouseLeave={() => setVisible(false)}
        onFocus={() => setVisible(true)}
        onBlur={() => setVisible(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setVisible(false)
        }}
        className="inline-flex"
      >
        {children}
      </span>
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none absolute start-1/2 z-50 -translate-x-1/2 whitespace-nowrap ' +
            'rounded-md bg-ink px-2.5 py-1.5 text-sm text-surface shadow-pop transition-opacity rtl:translate-x-1/2',
          side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          visible ? 'opacity-100' : 'opacity-0',
        )}
      >
        {label}
      </span>
    </span>
  )
}
