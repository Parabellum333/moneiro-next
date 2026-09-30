import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The fourteen pure modules shipped by Phases 3–6 (Tax, provider-neutral
 * AI, Voice, Reminders, Automations, locale contract). The Gate 70–75
 * closure audits all scan this one list, so adding a module means
 * updating it here once.
 */
export const CLOSURE_TRACK_MODULES = [
  'src/features/tax/taxFramework.ts',
  'src/features/tax/taxSafety.ts',
  'src/features/ai/providerAdapter.ts',
  'src/features/ai/aiConsent.ts',
  'src/features/ai/groundedExplanation.ts',
  'src/features/ai/unusualSpend.ts',
  'src/features/ai/planNarrative.ts',
  'src/features/ai/aiOrchestration.ts',
  'src/features/ai/aiGoldenEvals.ts',
  'src/features/voice/voiceCapture.ts',
  'src/features/voice/voiceConfirmation.ts',
  'src/features/reminders/reminders.ts',
  'src/features/automation/automationRules.ts',
  'src/i18n/localeContract.ts',
] as const

/**
 * Module sources with comments and string literals stripped. Comments
 * document absence ("no secret", "owner gate"); strings carry copy. Neither
 * executes, so strip both like the feature boundaries do.
 */
export function closureTrackSources(): { file: string; text: string }[] {
  const strip = (s: string): string =>
    s
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''")
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
  return CLOSURE_TRACK_MODULES.map((file) => ({
    file,
    text: strip(readFileSync(join(process.cwd(), file), 'utf8')),
  }))
}
