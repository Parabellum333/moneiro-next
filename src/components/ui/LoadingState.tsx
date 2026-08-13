import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface LoadingStateProps {
  /** Visible-to-screen-readers-only label (e.g. `t('common:loading')`) —
   *  required, never hardcoded copy baked into this component. */
  label: ReactNode
  className?: string
}

/**
 * Premium 1.0 Gate 5 — the `role="status"` + spinner + sr-only label
 * pattern already hand-written in `RouteFallback.tsx` and
 * `HouseholdGate.tsx`'s pending branch, consolidated into one primitive for
 * new call sites (migrating those two is Gate 6's job, not this gate's).
 * `role="status"`/`aria-live="polite"` announce once when the label first
 * appears — never repeatedly. The spinner icon is `aria-hidden`; a page's
 * real content stays absent while this renders, so there's nothing else
 * competing for attention. Respects `prefers-reduced-motion` for free via
 * the existing global rule (`src/styles/global.css`), which already
 * neutralizes every `animate-*` duration site-wide — no per-component
 * motion logic needed here.
 */
export function LoadingState({ label, className }: LoadingStateProps) {
  return (
    <div role="status" aria-live="polite" className={cn('flex items-center justify-center gap-3 py-16', className)}>
      <Loader2 className="h-6 w-6 animate-spin text-ink-subtle" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  )
}
