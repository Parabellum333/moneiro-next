import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  // supabase/functions is Deno (Deno.serve, npm: imports) — linted/typechecked by Deno, not this config.
  // supabase/.temp is a gitignored runtime artifact directory written by `supabase start` (bundled/minified
  // Edge Runtime code) — not source this repo owns. Only that leaf is ignored; supabase/migrations,
  // supabase/functions and supabase/tests (pgTAP) stay linted normally.
  {
    ignores: [
      'dist',
      'playwright-report',
      'playwright-report-captcha',
      'playwright-report-captcha-local',
      'test-results',
      'coverage',
      'supabase/functions',
      'supabase/.temp/**',
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: [
      'e2e/**/*.ts',
      'e2e-captcha/**/*.ts',
      'e2e-captcha-local/**/*.ts',
      'playwright.config.ts',
      'playwright.captcha.config.ts',
      'playwright.captcha-local.config.ts',
      'vite.config.ts',
      'security-tests/**/*.ts',
      'security-tests-fx/**/*.ts',
      'vitest.security.config.ts',
      'vitest.security.fx.config.ts',
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
)
