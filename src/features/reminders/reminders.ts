/**
 * Gate 61 — local reminders.
 *
 * Pure schedule model: comparison happens on ISO instants (UTC), so an
 * IANA timezone rides along for display only — no new timezone math here
 * (display converts through the existing format helpers). Delivery uses no
 * provider: permission is caller-supplied state, and `canNotify` gates on
 * granted only. Dismiss is terminal; snooze re-arms at an explicit instant.
 */

export type ReminderState = 'scheduled' | 'dismissed' | 'snoozed'

export interface LocalReminder {
  readonly id: string
  readonly title: string
  readonly dueAt: string
  readonly timezone: string
  readonly state: ReminderState
  readonly snoozeUntil: string | null
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default'

export function scheduleReminder(
  id: string,
  title: string,
  dueAt: string,
  timezone: string,
): LocalReminder {
  return { id, title, dueAt, timezone, state: 'scheduled', snoozeUntil: null }
}

export function dismissReminder(reminder: LocalReminder): LocalReminder {
  return { ...reminder, state: 'dismissed', snoozeUntil: null }
}

/**
 * Epoch milliseconds for an ISO instant, or NaN when unparseable. Instants
 * compare numerically: string order breaks across offsets (`+03:00` vs `Z`)
 * and fractional-second precision.
 */
function instant(iso: string): number {
  return Date.parse(iso)
}

/** Snooze only moves forward: past the due time and past any earlier snooze. */
export function snoozeReminder(reminder: LocalReminder, until: string): LocalReminder {
  if (reminder.state === 'dismissed') return reminder
  const target = instant(until)
  if (Number.isNaN(target) || !(target > instant(reminder.dueAt))) return reminder
  if (reminder.snoozeUntil !== null && !(target > instant(reminder.snoozeUntil))) return reminder
  return { ...reminder, state: 'snoozed', snoozeUntil: until }
}

/** Due now: scheduled past due, or snoozed past its re-arm instant. Invalid instants never fire. */
export function dueReminders(reminders: readonly LocalReminder[], now: string): LocalReminder[] {
  const at = instant(now)
  return reminders.filter((r) => {
    if (r.state === 'dismissed') return false
    if (r.state === 'snoozed') return r.snoozeUntil !== null && instant(r.snoozeUntil) <= at
    return instant(r.dueAt) <= at
  })
}

/** Delivery needs an explicit grant; anything else stays silent. */
export function canNotify(permission: NotificationPermissionState): boolean {
  return permission === 'granted'
}
