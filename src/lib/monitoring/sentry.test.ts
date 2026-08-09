import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Etapa 11B.1 — @sentry/react is fully mocked in every test in this file:
 * no test in this suite ever constructs a real Sentry client, holds a real
 * DSN, or can make a real network request (required test 15). `init`/
 * `captureException` are plain vi.fn() spies we assert against.
 */
const sentryMock = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }))
vi.mock('@sentry/react', () => sentryMock)

async function loadSentryModule(env: { sentryEnabled: boolean; sentryDsn: string | null }) {
  vi.resetModules()
  vi.doMock('@/lib/env', () => env)
  return import('./sentry')
}

beforeEach(() => {
  sentryMock.init.mockReset()
  sentryMock.captureException.mockReset()
})

afterEach(() => {
  vi.doUnmock('@/lib/env')
  vi.unstubAllEnvs()
})

describe('shouldInitializeMonitoring (Etapa 11B.1) — pure gating decision', () => {
  it('required test 1: false without a DSN, regardless of the flag or mode', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: null })
    expect(shouldInitializeMonitoring('production', true, null)).toBe(false)
  })

  it('required test 2: false in test mode even with the flag on and a DSN present', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    expect(shouldInitializeMonitoring('test', true, 'https://key@o1.ingest.sentry.io/1')).toBe(false)
  })

  it('required test 3: false in development when the flag is off (the shipped default)', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: false, sentryDsn: null })
    expect(shouldInitializeMonitoring('development', false, 'https://key@o1.ingest.sentry.io/1')).toBe(false)
  })

  it('the flag alone, without a DSN, is not enough', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: null })
    expect(shouldInitializeMonitoring('production', true, null)).toBe(false)
  })

  it('a DSN alone, without the flag, is not enough — both are required explicitly', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: false, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    expect(shouldInitializeMonitoring('production', false, 'https://key@o1.ingest.sentry.io/1')).toBe(false)
  })

  it('required test 4: true only when mode is not test, the flag is on, and a DSN is present', async () => {
    const { shouldInitializeMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    expect(shouldInitializeMonitoring('production', true, 'https://key@o1.ingest.sentry.io/1')).toBe(true)
    expect(shouldInitializeMonitoring('development', true, 'https://key@o1.ingest.sentry.io/1')).toBe(true)
  })
})

describe('initMonitoring() (Etapa 11B.1)', () => {
  it('required test 1: does not call Sentry.init() when the DSN is absent', async () => {
    const { initMonitoring, isMonitoringInitialized } = await loadSentryModule({ sentryEnabled: true, sentryDsn: null })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    expect(sentryMock.init).not.toHaveBeenCalled()
    expect(isMonitoringInitialized()).toBe(false)
  })

  it('required test 3: does not call Sentry.init() in development when the flag is off', async () => {
    const { initMonitoring } = await loadSentryModule({ sentryEnabled: false, sentryDsn: null })
    vi.stubEnv('MODE', 'development')
    await initMonitoring()
    expect(sentryMock.init).not.toHaveBeenCalled()
  })

  it('required test 4: calls Sentry.init() exactly once when explicitly enabled with a DSN outside test mode', async () => {
    const { initMonitoring, isMonitoringInitialized } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    expect(sentryMock.init).toHaveBeenCalledTimes(1)
    expect(isMonitoringInitialized()).toBe(true)
  })

  it('required test 4: the DSN actually passed through is exactly the configured one', async () => {
    const dsn = 'https://key@o1.ingest.sentry.io/1'
    const { initMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: dsn })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    expect(sentryMock.init).toHaveBeenCalledWith(expect.objectContaining({ dsn }))
  })

  it('required test 14: tracing, replay, and profiling are never enabled', async () => {
    const { initMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    const config = sentryMock.init.mock.calls[0]?.[0]
    expect(config.tracesSampleRate).toBe(0)
    expect(config).not.toHaveProperty('replaysSessionSampleRate')
    expect(config).not.toHaveProperty('replaysOnErrorSampleRate')
    expect(config).not.toHaveProperty('profilesSampleRate')
    // No replay/tracing/feedback integration is ever added; the one default
    // integration this module actively removes is BrowserSession (page-load/
    // route-change reporting unrelated to error capture).
    const defaultIntegrations = [{ name: 'BrowserSession' }, { name: 'GlobalHandlers' }, { name: 'Breadcrumbs' }]
    const resolvedIntegrations = typeof config.integrations === 'function' ? config.integrations(defaultIntegrations) : config.integrations
    expect(resolvedIntegrations.map((i: { name: string }) => i.name)).toEqual(['GlobalHandlers', 'Breadcrumbs'])
  })

  it('required test 10/11: dataCollection has every category explicitly disabled — none left to the SDK\'s own more-permissive default', async () => {
    const { initMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    const config = sentryMock.init.mock.calls[0]?.[0]
    expect(config.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    })
  })

  it('wires beforeSend/beforeBreadcrumb as functions', async () => {
    const { initMonitoring } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    const config = sentryMock.init.mock.calls[0]?.[0]
    expect(typeof config.beforeSend).toBe('function')
    expect(typeof config.beforeBreadcrumb).toBe('function')
  })

  it('required test 5 & 6: a throwing Sentry.init() (an invalid DSN, for instance) never propagates and never blocks bootstrap', async () => {
    sentryMock.init.mockImplementation(() => {
      throw new Error('invalid dsn')
    })
    const { initMonitoring, isMonitoringInitialized } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'not-a-real-dsn' })
    vi.stubEnv('MODE', 'production')
    await expect(initMonitoring()).resolves.toBeUndefined()
    expect(isMonitoringInitialized()).toBe(false)
  })
})

describe('captureUnexpectedError() (Etapa 11B.1)', () => {
  it('required test 9: is a no-op when monitoring was never initialized', async () => {
    const { captureUnexpectedError } = await loadSentryModule({ sentryEnabled: false, sentryDsn: null })
    captureUnexpectedError(new Error('boom'))
    expect(sentryMock.captureException).not.toHaveBeenCalled()
  })

  it('calls Sentry.captureException exactly once when monitoring is initialized', async () => {
    const { initMonitoring, captureUnexpectedError } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    const error = new Error('boom')
    captureUnexpectedError(error)
    expect(sentryMock.captureException).toHaveBeenCalledTimes(1)
    expect(sentryMock.captureException).toHaveBeenCalledWith(error)
  })

  it('never throws even if Sentry.captureException itself throws', async () => {
    const { initMonitoring, captureUnexpectedError } = await loadSentryModule({ sentryEnabled: true, sentryDsn: 'https://key@o1.ingest.sentry.io/1' })
    vi.stubEnv('MODE', 'production')
    await initMonitoring()
    sentryMock.captureException.mockImplementation(() => {
      throw new Error('transport failure')
    })
    expect(() => captureUnexpectedError(new Error('boom'))).not.toThrow()
  })
})

describe('required test 15: no test in this file can reach the network', () => {
  it('the Sentry SDK is fully mocked — init/captureException never touch a real transport', () => {
    expect(vi.isMockFunction(sentryMock.init)).toBe(true)
    expect(vi.isMockFunction(sentryMock.captureException)).toBe(true)
  })
})
