/**
 * Track C, CI-C1 — pure matching of categorization rules.
 *
 * A rule matches when its pattern appears, case- and diacritic-insensitively,
 * in the chosen field (merchant, description, or either). The lowest
 * `priority` number wins; ties go to the longer (more specific) pattern, then
 * to the earliest rule. The result is only ever a suggestion the user sees
 * and can change — nothing is applied behind their back.
 */

export type RuleMatchField = 'merchant' | 'description' | 'any'

export interface CategorizationRule {
  id: string
  pattern: string
  match_field: RuleMatchField
  category_id: string
  priority: number
  enabled: boolean
  created_at: string
}

export interface RuleSubject {
  merchant: string | null
  description: string | null
}

export function normalizeForMatch(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function fieldsFor(rule: CategorizationRule, subject: RuleSubject): string[] {
  if (rule.match_field === 'merchant') return [normalizeForMatch(subject.merchant)]
  if (rule.match_field === 'description') return [normalizeForMatch(subject.description)]
  return [normalizeForMatch(subject.merchant), normalizeForMatch(subject.description)]
}

export function ruleMatches(rule: CategorizationRule, subject: RuleSubject): boolean {
  const needle = normalizeForMatch(rule.pattern)
  if (!rule.enabled || needle === '') return false
  return fieldsFor(rule, subject).some((field) => field !== '' && field.includes(needle))
}

/** The winning rule for a subject, or null. */
export function matchRule(
  rules: readonly CategorizationRule[],
  subject: RuleSubject,
): CategorizationRule | null {
  let best: CategorizationRule | null = null
  for (const rule of rules) {
    if (!ruleMatches(rule, subject)) continue
    if (
      best === null ||
      rule.priority < best.priority ||
      (rule.priority === best.priority &&
        (normalizeForMatch(rule.pattern).length > normalizeForMatch(best.pattern).length ||
          (normalizeForMatch(rule.pattern).length === normalizeForMatch(best.pattern).length &&
            rule.created_at < best.created_at)))
    ) {
      best = rule
    }
  }
  return best
}

/** A sensible default pattern to offer after a manual correction. */
export function suggestPattern(subject: RuleSubject): string {
  const source = (subject.merchant ?? subject.description ?? '').trim()
  // Drop trailing reference numbers ("NETFLIX.COM 4431" → "NETFLIX.COM").
  return source.replace(/[\s#*-]*\d[\d\s#*-]*$/u, '').trim().slice(0, 120)
}
