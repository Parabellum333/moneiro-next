import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Convenience for a circular avatar-style skeleton. */
  circle?: boolean
}

/** Loading placeholder. Decorative — hidden from assistive tech. */
export function Skeleton({ circle = false, className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-surface-muted',
        circle ? 'rounded-full' : 'rounded-md',
        className,
      )}
      {...props}
    />
  )
}
