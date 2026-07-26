import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkPasswordPwned, guardNewPassword } from './pwnedPasswords'

// A fixed test password with a precomputed SHA-1, so every test controls the
// mocked HIBP response deterministically — never a live call.
const PASSWORD = 'CorrectHorseBattery1'
const PREFIX = 'C9A5C'
const SUFFIX = '3CE31BA255033FE922C586B25F7F018CD10' // sha1(PASSWORD).slice(5), uppercase
const FULL_HASH = PREFIX + SUFFIX
const OTHER_SUFFIX = 'A'.repeat(35) // a distinct, valid-shaped suffix never matching PASSWORD

function fakeResponse(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: () => Promise.resolve(body),
  } as Response
}

function stubFetch(body: string, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(fakeResponse(body, status))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('checkPasswordPwned', () => {
  it('flags a compromised password (exact suffix match, count > 0)', async () => {
    stubFetch(`${SUFFIX}:5\r\n${OTHER_SUFFIX}:1\r\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('pwned')
  })

  it('reports a password absent from the range as safe', async () => {
    stubFetch(`${OTHER_SUFFIX}:5\r\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('safe')
  })

  it('ignores a matching suffix padded with count 0', async () => {
    stubFetch(`${SUFFIX}:0\r\n${OTHER_SUFFIX}:2\r\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('safe')
  })

  it('parses a CRLF-separated body', async () => {
    stubFetch(`${SUFFIX}:1\r\n${OTHER_SUFFIX}:1\r\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('pwned')
  })

  it('parses an LF-separated body', async () => {
    stubFetch(`${SUFFIX}:1\n${OTHER_SUFFIX}:1\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('pwned')
  })

  it('matches the suffix regardless of response case', async () => {
    stubFetch(`${SUFFIX.toLowerCase()}:3\r\n`)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('pwned')
  })

  it('treats an HTTP non-2xx response as unavailable', async () => {
    stubFetch('', 503)
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('unavailable')
  })

  it('treats a timeout as unavailable', async () => {
    // A real, short timeout — deterministic without fighting fake timers
    // against crypto.subtle.digest's own (real) internal timer usage.
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await checkPasswordPwned(PASSWORD, { timeoutMs: 20 })
    expect(result.status).toBe('unavailable')
  })

  it('treats an unparseable response body as unavailable, never as safe', async () => {
    stubFetch('<html>not the pwned passwords api</html>')
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('unavailable')
  })

  it('treats a network error as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect((await checkPasswordPwned(PASSWORD)).status).toBe('unavailable')
  })

  it('requests only the 5-character prefix, GET, with Add-Padding, no credentials, no referrer', async () => {
    const fetchMock = stubFetch(`${OTHER_SUFFIX}:1\r\n`)
    await checkPasswordPwned(PASSWORD)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }]
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${PREFIX}`)
    expect(init.method).toBe('GET')
    expect(init.headers['Add-Padding']).toBe('true')
    expect(init.credentials).toBe('omit')
    expect(init.referrerPolicy).toBe('no-referrer')
  })

  it('never sends the password, the full hash, or the suffix in the request URL', async () => {
    const fetchMock = stubFetch(`${OTHER_SUFFIX}:1\r\n`)
    await checkPasswordPwned(PASSWORD)

    const [url] = fetchMock.mock.calls[0] as [string]
    expect(url).not.toContain(PASSWORD)
    expect(url).not.toContain(FULL_HASH)
    expect(url).not.toContain(SUFFIX)
  })
})

describe('guardNewPassword', () => {
  it('maps a pwned result to the pwned error key', async () => {
    stubFetch(`${SUFFIX}:1\r\n`)
    expect((await guardNewPassword(PASSWORD)).errorKey).toBe('auth:errors.passwordPwned')
  })

  it('maps a safe result to a null error key', async () => {
    stubFetch(`${OTHER_SUFFIX}:1\r\n`)
    expect((await guardNewPassword(PASSWORD)).errorKey).toBe(null)
  })

  it('maps an unavailable result to the unavailable error key', async () => {
    stubFetch('', 500)
    expect((await guardNewPassword(PASSWORD)).errorKey).toBe('auth:errors.passwordCheckUnavailable')
  })
})
