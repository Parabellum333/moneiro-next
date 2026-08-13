import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/cn'
import { buttonBase, buttonSizes, buttonVariants } from './buttonStyles'
import type { ButtonSize, ButtonVariant } from './buttonStyles'

interface LinkButtonProps extends ComponentProps<typeof Link> {
  variant?: ButtonVariant
  size?: ButtonSize
  fullWidth?: boolean
}

/**
 * For real navigation only (a destination the URL actually changes to) —
 * always renders a real `<Link>` (react-router-dom), styled to match
 * `Button`'s visual language via the shared `buttonStyles` module, never a
 * `<button>` with an `onClick` that navigates. Right-click/"open in new
 * tab"/`Ctrl`+click keep working, and no interactive element ends up nested
 * inside another one. For a real action (not navigation), use `Button`
 * instead — `onClick` alone is never a substitute for a real destination
 * here (`to` is required, inherited from `Link`'s own props).
 *
 * Same underlying pattern already proven at `src/features/public/CtaLink.tsx`
 * (kept as-is — migrating it to this primitive is Gate 6's job, not this
 * gate's).
 */
export function LinkButton({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
  ...props
}: LinkButtonProps) {
  return (
    <Link
      className={cn(buttonBase, buttonVariants[variant], buttonSizes[size], fullWidth && 'w-full', className)}
      {...props}
    />
  )
}
