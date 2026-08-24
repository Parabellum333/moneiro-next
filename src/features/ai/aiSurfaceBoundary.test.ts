import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const page = read('src/features/ai/AiPage.tsx')
const view = read('src/features/ai/AiView.tsx')
const harness = read('src/features/dev/AiPageHarness.tsx')
const routes = read('src/app/routes.tsx')
const navigation = read('src/app/navigation.ts')
const environment = read('src/lib/env.ts')

describe('Gate 30 Moneiro AI surface boundary', () => {
  it('has no provider, direct network, Supabase client, environment or secret primitive', () => {
    const source = `${page}\n${view}\n${harness}`
    expect(source).not.toMatch(
      /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/,
    )
    expect(source).not.toMatch(
      /getSupabaseClient|supabase\.|import\.meta\.env|process\.env/,
    )
    expect(source).not.toMatch(
      /openai|anthropic|gemini|mistral|cohere|api[_-]?key/i,
    )
    expect(source).not.toMatch(/VITE_.*SECRET|secret(Value|Key)|credential/i)
  })

  it('imports no mutation hook or write service and disables occurrence generation explicitly', () => {
    expect(page).not.toMatch(
      /\b(useMutation|useEnsureHorizon|useCreate|useUpdate|useArchive|useRestore|useRecord|useUpsert|useDelete)\b/,
    )
    expect(page).not.toMatch(/\.(insert|update|delete|upsert|rpc)\s*\(/)
    expect(
      page.match(/useSafeToSpend\(\{ generateOccurrences: false \}\)/g),
    ).toHaveLength(2)
  })

  it('contains only preset controls, with no free-form prompt or executable financial action', () => {
    expect(view).toContain('INSIGHT_QUESTIONS.map')
    expect(view).not.toMatch(/<textarea|contentEditable/i)
    expect(view).not.toMatch(/onSubmit|onPay|onTransfer|onCreate|onSave/i)
    expect(view).toContain('<LinkButton to={source.route}')
  })

  it('ships AI as an unconditional route and navigation destination with no stale flag', () => {
    expect(routes).toContain("{ path: 'ai', element: <AiPage /> }")
    expect(navigation).toContain("id: 'ai'")
    expect(`${routes}\n${navigation}\n${environment}`).not.toMatch(
      /showAiPlaceholderPage|placeholderRouteElement/,
    )
  })
})
