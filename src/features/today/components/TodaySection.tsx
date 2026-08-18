import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface TodaySectionProps {
  /** Id for the section's own `<h2>`, referenced by `aria-labelledby`. */
  id: string
  title: ReactNode
  /** An optional real destination link rendered beside the heading. */
  action?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * Premium 1.0 Gate 8a — one titled Today section: a real `<section>` labelled
 * by its own `<h2>` (never a styled `<div>` with a bold span). Every Today
 * section uses exactly one heading level below the page's `<h1>`, so the
 * heading outline stays h1 → h2 with no gaps, and DOM order always equals
 * reading order (no CSS `order`, anywhere on this page).
 */
export function TodaySection({ id, title, action, children, className }: TodaySectionProps) {
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-lg font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}
