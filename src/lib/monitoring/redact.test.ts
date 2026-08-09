import { describe, it, expect } from 'vitest'
import type { Breadcrumb, Event } from '@sentry/react'
import { redactText, sanitizeBreadcrumb, sanitizeEvent, stripQueryAndFragment } from './redact'

describe('stripQueryAndFragment (Etapa 11B.1)', () => {
  it('required test 12: removes the query string and fragment from an absolute URL, keeping only origin + path', () => {
    expect(stripQueryAndFragment('https://xyz.supabase.co/rest/v1/transactions?household_id=eq.abc-123&select=amount#top')).toBe(
      'https://xyz.supabase.co/rest/v1/transactions',
    )
  })

  it('strips everything after the first `?`/`#` for a relative or malformed URL too', () => {
    expect(stripQueryAndFragment('/app/accounts?id=1')).toBe('/app/accounts')
    expect(stripQueryAndFragment('/app/accounts#section')).toBe('/app/accounts')
    expect(stripQueryAndFragment('not a url at all ? still stripped')).toBe('not a url at all ')
  })

  it('a URL with neither a query string nor a fragment is returned unchanged in shape', () => {
    expect(stripQueryAndFragment('https://example.test/path')).toBe('https://example.test/path')
  })
})

describe('redactText (Etapa 11B.1)', () => {
  it('required test 11: redacts a JWT-shaped access/refresh/service-role token', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
    expect(redactText(`token=${jwt} end`)).toBe('token=[redacted-token] end')
  })

  it('required test 11: redacts a Bearer authorization value embedded in text', () => {
    expect(redactText('failed request: Bearer abc.def.ghi-123_ZZZ')).toBe('failed request: [redacted-token]')
  })

  it('required test 10: redacts an email address', () => {
    expect(redactText('contact user.name+test@example.co.uk for details')).toBe('contact [redacted-email] for details')
  })

  it('required test 10: redacts a Supabase-style UUID identifier (user id / household_id)', () => {
    expect(redactText('household 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d failed to sync')).toBe('household [redacted-id] failed to sync')
  })

  it('redacts multiple distinct sensitive values in the same string', () => {
    const input = 'user a@b.com (id 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d) sent Bearer sometoken123'
    const result = redactText(input)
    expect(result).not.toContain('a@b.com')
    expect(result).not.toContain('9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d')
    expect(result).not.toContain('sometoken123')
  })

  it('leaves ordinary diagnostic text untouched', () => {
    expect(redactText('TypeError: Cannot read properties of undefined (reading \'map\')')).toBe(
      "TypeError: Cannot read properties of undefined (reading 'map')",
    )
  })
})

describe('sanitizeBreadcrumb (Etapa 11B.1)', () => {
  it('required test 12: strips the query string/fragment from a fetch/xhr breadcrumb URL', () => {
    const breadcrumb: Breadcrumb = {
      category: 'fetch',
      data: { url: 'https://xyz.supabase.co/rest/v1/transactions?household_id=eq.abc&amount=gt.100', method: 'GET' },
    }
    const result = sanitizeBreadcrumb(breadcrumb)
    expect(result.data?.url).toBe('https://xyz.supabase.co/rest/v1/transactions')
    expect(result.data?.method).toBe('GET')
  })

  it('required test 11: drops headers, cookies, and body-shaped keys entirely rather than masking them', () => {
    const breadcrumb: Breadcrumb = {
      category: 'xhr',
      data: {
        url: 'https://xyz.supabase.co/functions/v1/fx-rates',
        headers: { Authorization: 'Bearer real-token' },
        cookies: { session: 'abc' },
        body: { amount: 500 },
        request_body: { note: 'rent payment' },
        response_body: { balance: 12345 },
      },
    }
    const result = sanitizeBreadcrumb(breadcrumb)
    expect(result.data).not.toHaveProperty('headers')
    expect(result.data).not.toHaveProperty('cookies')
    expect(result.data).not.toHaveProperty('body')
    expect(result.data).not.toHaveProperty('request_body')
    expect(result.data).not.toHaveProperty('response_body')
  })

  it('redacts a navigation breadcrumb\'s to/from URLs', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      data: { to: '/app/accounts/123?highlight=true', from: '/app/today?ref=abc' },
    }
    const result = sanitizeBreadcrumb(breadcrumb)
    expect(result.data?.to).toBe('/app/accounts/123')
    expect(result.data?.from).toBe('/app/today')
  })

  it('redacts sensitive text inside a breadcrumb message', () => {
    const breadcrumb: Breadcrumb = { category: 'console', message: 'user a@b.com failed validation' }
    expect(sanitizeBreadcrumb(breadcrumb).message).toBe('user [redacted-email] failed validation')
  })

  it('a breadcrumb with no data/message is returned unchanged in shape', () => {
    const breadcrumb: Breadcrumb = { category: 'ui.click' }
    expect(sanitizeBreadcrumb(breadcrumb)).toEqual({ category: 'ui.click' })
  })
})

describe('sanitizeEvent (Etapa 11B.1)', () => {
  it('required test 10: never lets a user object (id/email/household) through, even if one was attached', () => {
    const event: Event = { user: { id: 'user-123', email: 'a@b.com' } }
    expect(sanitizeEvent(event).user).toBeUndefined()
  })

  it('required test 11: strips cookies, headers, and the request body from event.request, and redacts its URL', () => {
    const event: Event = {
      request: {
        url: 'https://app.moneiro.example/app/accounts?token=secret',
        cookies: { session: 'abc' },
        headers: { Authorization: 'Bearer real-token' },
        data: { amount: 500, note: 'rent' },
      },
    }
    const result = sanitizeEvent(event)
    expect(result.request?.url).toBe('https://app.moneiro.example/app/accounts')
    expect(result.request).not.toHaveProperty('cookies')
    expect(result.request).not.toHaveProperty('headers')
    expect(result.request).not.toHaveProperty('data')
  })

  it('required test 10 & 11: redacts PII/tokens found inside an exception message', () => {
    const event: Event = {
      exception: {
        values: [{ type: 'Error', value: 'failed for a@b.com with token Bearer xyz-123-abc' }],
      },
    }
    const result = sanitizeEvent(event)
    expect(result.exception?.values?.[0]?.value).toBe('failed for [redacted-email] with token [redacted-token]')
  })

  it('drops event.extra entirely (defense-in-depth — this app never sets it, but never allows it through either)', () => {
    const event: Event = { extra: { accountBalance: 999999.99 } }
    expect(sanitizeEvent(event).extra).toBeUndefined()
  })

  it('applies the same breadcrumb sanitization to event.breadcrumbs', () => {
    const event: Event = {
      breadcrumbs: [{ category: 'fetch', data: { url: 'https://x.test/rest/v1/transactions?household_id=eq.1' } }],
    }
    const result = sanitizeEvent(event)
    expect(result.breadcrumbs?.[0]?.data?.url).toBe('https://x.test/rest/v1/transactions')
  })

  it('an event with none of these fields is returned unchanged in shape', () => {
    const event: Event = { message: 'plain diagnostic message', level: 'error' }
    expect(sanitizeEvent(event)).toEqual({ message: 'plain diagnostic message', level: 'error' })
  })
})
