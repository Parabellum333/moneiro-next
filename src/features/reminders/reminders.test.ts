import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  canNotify,
  dismissReminder,
  dueReminders,
  scheduleReminder,
  snoozeReminder,
} from './reminders'

/** Gate 61 — deterministic schedules, dismiss/snooze, no provider. */
describe('local reminders', () => {
  it('schedules and fires past-due reminders', () => {
    const r = scheduleReminder('r1', 'Pay bill', '2026-09-01T08:00:00Z', 'Europe/Chisinau')
    expect(r.state).toBe('scheduled')
    expect(dueReminders([r], '2026-09-01T08:00:01Z')).toEqual([r])
    expect(dueReminders([r], '2026-09-01T07:59:59Z')).toEqual([])
  })

  it('dismiss is terminal, even past due', () => {
    const r = dismissReminder(
      scheduleReminder('r1', 'Pay bill', '2026-09-01T08:00:00Z', 'Europe/Chisinau'),
    )
    expect(r.state).toBe('dismissed')
    expect(dueReminders([r], '2026-10-01T00:00:00Z')).toEqual([])
    // Snoozing a dismissed reminder is ignored.
    expect(snoozeReminder(r, '2026-10-02T00:00:00Z').state).toBe('dismissed')
  })

  it('snooze re-arms at the explicit instant only', () => {
    const r = snoozeReminder(
      scheduleReminder('r1', 'Pay bill', '2026-09-01T08:00:00Z', 'Europe/Chisinau'),
      '2026-09-02T08:00:00Z',
    )
    expect(r.state).toBe('snoozed')
    expect(dueReminders([r], '2026-09-01T12:00:00Z')).toEqual([])
    expect(dueReminders([r], '2026-09-02T08:00:00Z')).toEqual([r])
    // A snooze at or before the original due time is ignored.
    const kept = snoozeReminder(
      scheduleReminder('r2', 'X', '2026-09-01T08:00:00Z', 'UTC'),
      '2026-09-01T08:00:00Z',
    )
    expect(kept.state).toBe('scheduled')
  })

  it('compares instants, not strings, across offsets and precision', () => {
    // 10:00 at +03:00 is 07:00Z: due at 07:00:00.500Z, not yet at 06:59:59Z.
    const r = scheduleReminder('r1', 'Pay bill', '2026-09-30T10:00:00+03:00', 'Europe/Chisinau')
    expect(dueReminders([r], '2026-09-30T07:00:00.500Z')).toEqual([r])
    expect(dueReminders([r], '2026-09-30T06:59:59Z')).toEqual([])

    // Millisecond precision must not make an earlier instant look later.
    const ms = scheduleReminder('r2', 'X', '2026-09-30T07:00:00.900Z', 'UTC')
    expect(dueReminders([ms], '2026-09-30T07:00:00Z')).toEqual([])

    // A snooze expressed in another offset still has to be after the due time.
    expect(snoozeReminder(r, '2026-09-30T09:00:00+02:00').state).toBe('scheduled')
    expect(snoozeReminder(r, '2026-09-30T07:30:00Z').state).toBe('snoozed')
  })

  it('a repeated snooze only moves forward and ignores invalid instants', () => {
    const base = scheduleReminder('r1', 'Pay bill', '2026-09-01T08:00:00Z', 'UTC')
    const later = snoozeReminder(base, '2026-09-03T08:00:00Z')
    expect(snoozeReminder(later, '2026-09-02T08:00:00Z').snoozeUntil).toBe('2026-09-03T08:00:00Z')
    expect(snoozeReminder(later, '2026-09-04T08:00:00Z').snoozeUntil).toBe('2026-09-04T08:00:00Z')
    expect(snoozeReminder(base, 'not a date')).toBe(base)
    expect(dueReminders([scheduleReminder('bad', 'X', 'nope', 'UTC')], '2026-09-01T08:00:00Z')).toEqual([])
  })

  it('delivery needs an explicit grant', () => {
    expect(canNotify('granted')).toBe(true)
    expect(canNotify('denied')).toBe(false)
    expect(canNotify('default')).toBe(false)
  })
})

describe('reminders boundary', () => {
  it('contains no push, email, SMS, provider, or notification primitive', () => {
    const source = readFileSync(join(process.cwd(), 'src/features/reminders/reminders.ts'), 'utf8')
    expect(source).not.toMatch(/\b(new Notification|Notification\.requestPermission|PushManager|showNotification)\b/)
    expect(source).not.toMatch(/onesignal|pusher|firebase|fcm|apns|twilio|sendgrid|smtp|nodemailer/i)
    expect(source).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket)\s*\(/)
  })
})
