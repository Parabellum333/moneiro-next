import { CircleEllipsis } from 'lucide-react'
import { cn } from '@/lib/cn'
import { CATEGORY_COLORS, CATEGORY_ICONS, categoryVisual } from '../categoryVisuals'
import type { CategoryVisualSource } from '../categoryVisuals'

/** Track C, CI-C10 — a category’s icon on its colour; decorative, the name is shown beside it. */
export function CategoryIcon({
  category,
  size = 'md',
  className,
}: {
  category: CategoryVisualSource
  size?: 'sm' | 'md'
  className?: string
}) {
  const visual = categoryVisual(category)
  const Icon = CATEGORY_ICONS[visual.icon] ?? CircleEllipsis
  return (
    <span
      aria-hidden="true"
      data-category-icon={visual.icon}
      data-category-color={visual.color}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full',
        size === 'sm' ? 'h-6 w-6' : 'h-8 w-8',
        CATEGORY_COLORS[visual.color],
        className,
      )}
    >
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
    </span>
  )
}
