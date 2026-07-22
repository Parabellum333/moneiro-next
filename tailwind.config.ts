import type { Config } from 'tailwindcss'

/**
 * Moneiro design system.
 * Colors are wired to CSS custom properties (see src/styles/tokens.css) so the
 * palette stays in one place and future theming / RTL work stays central.
 */
const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Neutral surfaces
        canvas: 'rgb(var(--color-canvas) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        'surface-muted': 'rgb(var(--color-surface-muted) / <alpha-value>)',
        border: 'rgb(var(--color-border) / <alpha-value>)',
        // Text (navy / bleumarin)
        ink: 'rgb(var(--color-ink) / <alpha-value>)',
        'ink-muted': 'rgb(var(--color-ink-muted) / <alpha-value>)',
        'ink-subtle': 'rgb(var(--color-ink-subtle) / <alpha-value>)',
        // Primary action (cobalt)
        primary: {
          DEFAULT: 'rgb(var(--color-primary) / <alpha-value>)',
          hover: 'rgb(var(--color-primary-hover) / <alpha-value>)',
          soft: 'rgb(var(--color-primary-soft) / <alpha-value>)',
          contrast: 'rgb(var(--color-primary-contrast) / <alpha-value>)',
        },
        // Progress / positive (turquoise)
        positive: {
          DEFAULT: 'rgb(var(--color-positive) / <alpha-value>)',
          soft: 'rgb(var(--color-positive-soft) / <alpha-value>)',
          contrast: 'rgb(var(--color-positive-contrast) / <alpha-value>)',
        },
        // Warning (yellow)
        warning: {
          DEFAULT: 'rgb(var(--color-warning) / <alpha-value>)',
          soft: 'rgb(var(--color-warning-soft) / <alpha-value>)',
          contrast: 'rgb(var(--color-warning-contrast) / <alpha-value>)',
        },
        // Danger (red)
        danger: {
          DEFAULT: 'rgb(var(--color-danger) / <alpha-value>)',
          soft: 'rgb(var(--color-danger-soft) / <alpha-value>)',
          contrast: 'rgb(var(--color-danger-contrast) / <alpha-value>)',
        },
        focus: 'rgb(var(--color-focus) / <alpha-value>)',
      },
      borderRadius: {
        md: '14px',
        lg: '16px',
        xl: '18px',
        '2xl': '22px',
      },
      boxShadow: {
        // Exactly two elevation levels across the whole system.
        // Level 1 — resting surfaces (cards, sidebar selection, switch knob).
        card: '0 1px 2px rgb(15 34 66 / 0.04), 0 2px 8px rgb(15 34 66 / 0.05)',
        // Level 2 — floating surfaces (dialogs, sheets, dropdowns, toasts, FAB).
        pop: '0 8px 28px rgb(15 34 66 / 0.12)',
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
      },
      fontSize: {
        // Floor at 14px — no smaller visible text.
        xs: ['0.875rem', { lineHeight: '1.25rem' }],
        sm: ['0.9375rem', { lineHeight: '1.375rem' }],
        base: ['1rem', { lineHeight: '1.5rem' }],
      },
      minHeight: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
    },
  },
  plugins: [],
}

export default config
