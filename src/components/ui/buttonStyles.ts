/**
 * Premium 1.0 Gate 5 — the shared button visual language, extracted so
 * `Button` (renders `<button>`, real actions) and `LinkButton` (renders
 * `<Link>`, real navigation) render byte-identical classes for the same
 * variant/size instead of two copies that could silently drift apart.
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'positive' | 'danger'
export type ButtonSize = 'md' | 'lg'

export const buttonBase =
  'inline-flex min-h-touch items-center justify-center gap-2 whitespace-nowrap rounded-md ' +
  'font-medium select-none transition-[background-color,transform,box-shadow] duration-150 ' +
  'active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-focus'

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-contrast hover:bg-primary-hover active:bg-primary-hover',
  secondary: 'bg-surface text-ink border border-border hover:bg-surface-muted',
  ghost: 'bg-transparent text-primary hover:bg-primary-soft',
  positive: 'bg-positive text-positive-contrast hover:brightness-95 active:brightness-90',
  danger: 'bg-danger text-danger-contrast hover:brightness-95 active:brightness-90',
}

export const buttonSizes: Record<ButtonSize, string> = {
  md: 'px-4 text-sm',
  lg: 'px-6 text-base',
}
