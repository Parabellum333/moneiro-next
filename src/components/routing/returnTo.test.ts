import { describe, expect, it } from 'vitest'
import { appReturnToFromState, safeAppReturnTo } from './returnTo'

describe('safeAppReturnTo', () => {
  it.each([
    '/app',
    '/app/today',
    '/app/money/account-1?tab=activity#transaction-2',
  ])('keeps the internal application destination %s', (destination) => {
    expect(safeAppReturnTo(destination)).toBe(destination)
  })

  it.each([
    undefined,
    null,
    42,
    '',
    '/',
    '/pricing',
    'https://example.com/app/today',
    '//example.com/app/today',
    '/app\\example.com',
    '/app/../privacy',
    '/app/today\nhttps://example.com',
  ])('rejects an unsafe or non-app destination %#', (destination) => {
    expect(safeAppReturnTo(destination)).toBeNull()
  })

  it('reads only a valid returnTo field from navigation state', () => {
    expect(appReturnToFromState({ returnTo: '/app/reports?range=year' })).toBe(
      '/app/reports?range=year',
    )
    expect(appReturnToFromState({ returnTo: 'https://example.com' })).toBeNull()
    expect(appReturnToFromState(null)).toBeNull()
  })
})
