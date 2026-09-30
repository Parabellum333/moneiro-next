import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const engine = readFileSync(join(ROOT, 'src/features/ai/insightEngine.ts'), 'utf8')
const model = readFileSync(join(ROOT, 'src/features/ai/insightModel.ts'), 'utf8')
const adapter = readFileSync(join(ROOT, 'src/features/ai/providerAdapter.ts'), 'utf8')
const consent = readFileSync(join(ROOT, 'src/features/ai/aiConsent.ts'), 'utf8')
const unusual = readFileSync(join(ROOT, 'src/features/ai/unusualSpend.ts'), 'utf8')
const orchestration = readFileSync(join(ROOT, 'src/features/ai/aiOrchestration.ts'), 'utf8')
const narrative = readFileSync(join(ROOT, 'src/features/ai/planNarrative.ts'), 'utf8')
const golden = readFileSync(join(ROOT, 'src/features/ai/aiGoldenEvals.ts'), 'utf8')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>
  devDependencies: Record<string, string>
}

describe('Gate 29 Moneiro AI boundary', () => {
  it('contains no network, provider, Supabase, environment, or mutation primitive', () => {
    // Gate 52 extends the scan to the provider-neutral adapter contract.
    // Gate 53 extends it to consent/redaction: no hidden telemetry either.
    // Gate 55 extends it to spend signals: still no alternate money math.
    // Gates 56–58 extend it to narratives, orchestration, and evals.
    const source = `${engine}\n${model}\n${adapter}\n${consent}\n${unusual}\n${orchestration}\n${narrative}\n${golden}`
    expect(source).not.toMatch(
      /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/,
    )
    expect(source).not.toMatch(/sendBeacon|navigator\.sendBeacon|Analytics|analytics\.track/i)
    expect(source).not.toMatch(
      /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/,
    )
    expect(source).not.toMatch(
      /(?:supabase|\.rpc\s*\(|useMutation|\.insert\s*\(|\.update\s*\(|\.delete\s*\(|\.upsert\s*\()/i,
    )
    expect(source).not.toMatch(/import\.meta\.env|process\.env/)
    expect(source).not.toMatch(/openai|anthropic|gemini|mistral|cohere/i)
  })

  it('contains no alternate money calculation primitive', () => {
    expect(engine).not.toMatch(
      /\b(?:BigInt|parseFloat|parseInt|toMinorUnits|fromMinorUnits|sumAmounts)\s*\(/,
    )
    expect(engine).not.toMatch(/[+\-*/]=?\s*(?:toMinorUnits|BigInt)/)
  })

  it('has no AI provider dependency in either dependency section', () => {
    const names = [
      ...Object.keys(pkg.dependencies),
      ...Object.keys(pkg.devDependencies),
    ]
    expect(
      names.filter((name) =>
        /openai|anthropic|gemini|mistral|cohere|langchain/i.test(name),
      ),
    ).toEqual([])
  })

  it('imports authoritative product outputs only as erased TypeScript types', () => {
    const productImports = [
      ...model.matchAll(
        /import\s+(type\s+)?[\s\S]*?\s+from\s+['"](@\/features\/[^'"]+)['"]/g,
      ),
    ].filter((match) => !match[2]!.startsWith('@/features/ai/'))
    expect(productImports.length).toBeGreaterThan(0)
    expect(productImports.every((match) => match[1] === 'type ')).toBe(true)
    expect(engine).not.toMatch(/from\s+['"]@\/features\//)
  })
})
