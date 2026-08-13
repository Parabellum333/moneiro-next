import { OnboardingPage } from '@/features/onboarding/OnboardingPage'

/**
 * Dev/e2e-only harness for Onboarding (Premium 1.0 Gate 4b) — not shipped in
 * real production builds (routed only under import.meta.env.DEV or
 * VITE_E2E). `/onboarding` itself sits behind `OnboardingGuard`, which
 * requires a real authenticated session — this harness renders the same
 * `OnboardingPage` component directly, unguarded, so its 3 steps can be
 * a11y-scanned in a real browser without real auth, matching the existing
 * MoneyPageHarness/PlansPageHarness pattern exactly.
 */
export function OnboardingHarness() {
  return <OnboardingPage />
}
