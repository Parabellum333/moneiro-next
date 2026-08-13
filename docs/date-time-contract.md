# Moneiro — Date & time contract (Premium 1.0 Gate 1d)

How Moneiro decides "what day is it" for a user, and when a value must stay a
plain UTC instant instead. Read this before adding any new date-producing
code — the two mistakes this document exists to prevent are: (1) deriving a
user-facing calendar day from the browser's local clock or from raw UTC
instead of the household's own timezone, and (2) accidentally converting a
genuinely UTC-intentional value (an export filename, a webhook timestamp, a
recovery-session expiry) into a timezone-aware one.

## Civil day vs. instant

Two different kinds of "when" appear throughout the codebase, and conflating
them is the root cause of every bug this gate fixed:

- **A civil day** — `YYYY-MM-DD`, no time component, no timezone attached to
  the value itself. "June 16th." The same instant in time can be two
  different civil days depending on which timezone you ask: 2026-06-15T23:30Z
  is still June 15 in UTC, but already June 16 in a household whose zone is
  UTC+1 or later.
- **An instant** — a specific point on the universal timeline, usually stored
  as `timestamptz` and always serialized/compared in UTC. `created_at`, a
  webhook delivery time, a cache expiry. Instants don't have this ambiguity —
  there's no "which timezone is this instant in," only "when did it display
  the ambiguous local wall-clock time to someone."

A **user-facing calendar day** — "what date is this transaction," "what
month's budget," "what day did I pay this bill" — is always the first kind:
a civil day, derived from *the household's own timezone*, never from the
server's clock, the browser's clock interpreted as UTC, or a raw
`new Date().toISOString().slice(0, 10)` (which is the UTC civil day, not the
household's).

## `date` vs `timestamptz` in the schema

- **`date` columns** (`transactions.occurred_at`, `budget_periods.month`,
  `recurring_rules.start_date`/`end_date`, `debt_payments.payment_date`, …)
  hold a **civil day**. These should follow `profiles.timezone` when a
  default is computed client-side; the stored value itself is just a date,
  with no timezone attached — Postgres does not reinterpret it.
- **`timestamptz` columns / instants** (`created_at`, `updated_at`, webhook
  delivery timestamps, cache/log timestamps, session expiry) are **always
  UTC** in, UTC out. Never derive these from `profiles.timezone` — they are
  not calendar days and were never meant to be.

## `profiles.timezone`

Every household has one stored IANA timezone (`profiles.timezone`, e.g.
`Europe/Chisinau`), set once during onboarding and editable in Settings. It
is the single source of truth for "what day is it for this household" —
deliberately the household's *chosen reporting day*, not necessarily
wherever a given device physically is right now (a household can review
finances on a phone in a different timezone than the one they report in).

### The fallback chain

Computing a household's civil day never guesses silently. In order:

1. **`profiles.timezone`** — the stored IANA zone, when the profile has
   loaded and it's set.
2. **The browser's own resolved zone** (`detectTimeZone()`,
   `src/lib/regions/timezones.ts` — the same helper onboarding's own
   timezone field defaults to) — used while the profile is still loading, or
   for the rare legacy row with no stored timezone. Still a real IANA zone,
   never a UTC guess.
3. **Raw UTC** (`new Date().toISOString().slice(0, 10)`) — the last-resort
   technical safety net, reached only if computing the calendar day in a
   zone genuinely fails (a corrupted/invalid stored IANA string, or a
   pathological environment with no resolvable zone at all). Not the
   everyday path.

Every step converts an instant to a civil day via
`Intl.DateTimeFormat(...).formatToParts()` — **never** locale-string parsing
(`new Date().toLocaleDateString()` and similar are not reliably parseable
back into `YYYY-MM-DD` across locales/environments).

## The pure helper vs. the hook — when to use which

### `todayISO(timeZone?, now?)` — `src/lib/regions/timezones.ts`

A pure function: instant → `YYYY-MM-DD` in a given IANA zone, with the same
fallback chain as above baked in. Takes an optional `now` (defaults to
`new Date()`) so it's injectable in tests — pass a fixed timestamp, never
depend on the host/CI machine's real clock or timezone.

Use it directly when you're **not** in a React component — a plain function,
a service module, a test. Also the right layer for `usePlanning.ts`'s
`useEnsureHorizon()`, which takes `today` as an explicit parameter rather
than computing its own, so the horizon used to generate occurrences and the
horizon used to evaluate them are always the same calendar day.

### `useProfileToday()` — `src/features/profile/useProfileToday.ts`

A hook: composes `useProfile()` with `todayISO()`. This is what almost every
component should reach for. Recomputed on every render, never memoized
across renders (see "known limitation" below).

### `useProfileTodayField(fixedValue?)` — same file

For a plain (non-`react-hook-form`) `useState`-backed date field that should
default to `useProfileToday()`: returns `[value, setValue]`. `setValue`
marks the field "touched" so the household day never overwrites what the
user typed; passing a non-null `fixedValue` (e.g. an already-persisted
entity's own date, or a deterministic test override) pins the value forever
and skips the profile-day self-correction entirely.

### Why the location matters

Both live outside every feature module (`lib/regions` and `profile` are
foundational, with no reverse dependency on `planning`/`finance`/etc.).
`planning` itself depends on `finance` (`usePlanning.ts` imports
`useHousehold`), so a `finance`, `reconciliation`, `fx`, or `receipts`
component importing a *planning* hook for "today" would invert that
layering. Reach for `@/lib/regions/timezones` or
`@/features/profile/useProfileToday` — never import a Planning hook into
another feature just to get the day.

## Cases that stay UTC — never converted to the household timezone

These are all instants, technical timestamps, or deliberately
timezone-independent by design. Do not "fix" them to use
`profiles.timezone`:

- `dataExport/exportHandler.ts` — the export filename's date.
- `fx/edgeHandler.ts` — server-side rate-date validation (a rate is
  published for a UTC calendar day; the server has no household context).
- `dataExport/zip.ts` — ZIP archive metadata timestamps.
- `auth/recoverySession.ts` — recovery-session duration/expiry.
- `ReceiptReviewModal.tsx`'s UUID-generation fallback (`Date.now()` used
  only to seed an id when `crypto.randomUUID` is unavailable — not a
  calendar day at all).
- `created_at` / `updated_at` and every other `timestamptz` audit column.
- Webhook delivery timestamps, cache ages, log timestamps, request timeouts.
- Test fixtures that are intentionally exercising UTC/instant behavior.
- The cosmetic copyright year in `PublicLayout.tsx`.

## The loading→loaded rule (for every date-defaulting form field)

`profiles.timezone` isn't always available on first render — the profile
query may still be loading. Every form field that defaults to the household
day follows the same rule:

1. **Untouched, profile resolves** → update the default to the now-correct
   day. The user hasn't expressed a preference yet, so the field should
   reflect the best information available.
2. **Touched** → never overwrite, regardless of what the profile does
   afterwards. A value the user explicitly chose (including clearing back to
   today's date) is never silently replaced.
3. **Editing an existing entity** → never touch that entity's own already-
   persisted date, ever — it's not a "default" in the first place.
4. **No visible flash when already cached** — if the profile is already in
   the query cache (the common case: most screens fetch it upstream), the
   correct day is already known on the very first render, so this is a
   same-value no-op, not a visible correction after the fact.
5. **Never blocks offline/loading usage** — the browser-zone fallback keeps
   the field usable (and editable) even before the profile resolves; nothing
   waits on the network before rendering a date field.

### Correct

```tsx
// react-hook-form (`values:` mode) — TransactionFormModal.tsx pattern.
// `values:` deep-compares its object every render and resets the WHOLE form
// when it changes, so a live `today` can't be fed straight into it — a
// stable snapshot seeds the initial value, and a small effect self-corrects
// just the one field via setValue, guarded by dirtyFields.
const today = useProfileToday()
const [initialToday] = useState(today)
const { setValue, formState: { dirtyFields } } = useForm({
  values: { occurredAt: txn?.occurred_at ?? initialToday, /* ... */ },
})
useEffect(() => {
  if (editing) return
  if (dirtyFields.occurredAt) return
  setValue('occurredAt', today, { shouldDirty: false })
}, [today, editing])
```

```tsx
// Plain useState field — CardChargeModal.tsx pattern.
const [chargeDate, setChargeDate] = useProfileTodayField()
```

### Incorrect

```tsx
// Wrong: raw UTC, ignores the household's timezone entirely.
const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
```

```tsx
// Wrong: importing a Planning hook from Finance/Reconciliation/FX/Receipts
// inverts the dependency direction (Planning already depends on Finance).
import { useProfileToday } from '@/features/planning/usePlanning'
```

```tsx
// Wrong: feeding a live, unmemoized `today` straight into react-hook-form's
// `values:` — resets dirtyFields and any other in-progress field the instant
// the profile resolves or the day rolls over.
useForm({ values: { occurredAt: useProfileToday() } })
```

## Known limitation (not something this gate fixes)

`useProfileToday()` is recomputed on every render, but nothing *forces* a
re-render purely because midnight passed in the household's zone. If a
screen is left open and completely idle across that boundary, a displayed
"today"-derived value won't self-correct until something else triggers a
re-render (navigation, a query refetch, window focus, etc.). Not silently
wrong forever — just not proactively refreshed. Adding a timer/poll for this
is a deliberate, separate decision.
