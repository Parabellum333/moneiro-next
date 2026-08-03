import type { ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/cn'

export type CtaLinkVariant = 'primary' | 'secondary'

interface CtaLinkProps extends ComponentProps<typeof Link> {
  variant?: CtaLinkVariant
  fullWidth?: boolean
}

/**
 * Etapa 8B — a real `<Link>` (full-page/client-side navigation, right-click
 * "open in new tab" works, no nested-interactive-element a11y violation)
 * styled to match `Button`'s own visual language. `Button` itself
 * (`src/components/ui/Button.tsx`) renders a native `<button>` with no
 * "render as" escape hatch, so every public-page marketing CTA — which is
 * always real navigation to `/auth/sign-in`/`/auth/sign-up`, never an
 * in-page action — uses this instead of nesting a `<button>` inside an
 * `<a>`.
 */
const base =
  'inline-flex min-h-touch items-center justify-center gap-2 whitespace-nowrap rounded-md ' +
  'px-4 text-sm font-medium select-none transition-[background-color,transform,box-shadow] duration-150 ' +
  'active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-focus'

const variants: Record<CtaLinkVariant, string> = {
  primary: 'bg-primary text-primary-contrast hover:bg-primary-hover active:bg-primary-hover',
  secondary: 'bg-surface text-ink border border-border hover:bg-surface-muted',
}

export function CtaLink({ variant = 'primary', fullWidth = false, className, ...props }: CtaLinkProps) {
  return (
    <Link
      className={cn(base, variants[variant], fullWidth && 'w-full', className)}
      {...props}
    />
  )
}
