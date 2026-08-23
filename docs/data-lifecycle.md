# Moneiro — data export & account/household deletion architecture

Etapa 7C.0 — **documentation and architecture only**, superseded for
**export** by Etapa 7C.1 (real implementation), Etapa 7C.1a (pre-deploy
hardening), Etapa 7C.1b (hosted-runtime pagination and budget
re-sizing), and Etapa 7C.1c (remote activation on `moneiro-dev`,
dev/test only, real owner call verified) — see § 7 for each. **Deletion
(contracts A/B/C, § 4)**: the eligibility gate (Etapa 7C.2a), the real
destructive backend (Etapa 7C.2b), a hardening pass on that backend's own
saga/tombstone ordering (Etapa 7C.2b.1), the real confirmation UI/E2E
(Etapa 7C.2c), and remote activation with a real verified deletion
(Etapa 7C.2d) are now all built, tested (local and, for 7C.2d, real
`moneiro-dev` HTTP), and **live on `moneiro-dev`** — dev/test only, no
production project exists. Produced by a
strictly read-only inventory of the current schema (all 36
`supabase/migrations/*.sql` files as of this audit), RLS policies, Edge
Functions, and existing test patterns. Every claim is backed by a
file:line citation gathered during this audit; nothing here asserts legal
compliance (GDPR/CCPA or otherwise) — retention and legal-sufficiency
decisions are explicitly left to a human (§ 8).

## 1. Baseline

Commit audited: `c180eaf24f11ccaa75faf3b16e8448a8263b1a2b` (post-Etapa
7B.1). Cross-referenced against `docs/launch-roadmap.md` §5 P0-2
(account/household deletion) and §6 Decision log item 3 (data export) —
this document is the architecture that Etapa 7C.1/7C.2a/7C.2b/7C.2c (§ 7)
will implement.

## 2. Resource inventory

Legend for **ON DELETE**: the *current, already-deployed* behavior of the
household-scoping FK unless noted otherwise. Legend for **Class**: `P`
personal/identity, `F`inancial, `B`illing, `S`ystem/internal.

### 2.1 Identity & household core

| Resource | Purpose | Ownership | Key relations (current `ON DELETE`) | Class | Export | Delete behavior | Risks |
|---|---|---|---|---|---|---|---|
| `auth.users` | Supabase-managed identity | self | — | P | Excluded (Supabase-internal; email/id only, not app data) | Deleted only via Auth Admin `deleteUser()`, service-role/server-side only | See § 4.B |
| `profiles` (`create_profiles.sql:8-41`) | Display name, locale, currency, onboarding state | 1:1 with `auth.users` | `id → auth.users(id) CASCADE` (`:9`) | P | Included | Cascades automatically when the user is deleted | None — clean 1:1 cascade, no RESTRICT anywhere |
| `households` (`finance_core.sql:9-16`) | The billing/data tenant | `created_by` (creator) **+** exactly one `household_members.role='owner'` row in practice (not DB-enforced) | `created_by → auth.users(id) CASCADE` (`:12`) | P | Included (name only) | Deleting the creator's `auth.users` row cascades the household (today); a direct `DELETE FROM households` also cascades everything under it | No `owner_id` column and no constraint capping owners at one — see § 4 |
| `household_members` (`finance_core.sql:18-26`) | Membership + role | per-row | `household_id → households CASCADE` (`:20`), `user_id → auth.users CASCADE` (`:21`) | P | Included (role only, own row) | Cascades with either parent | **No DELETE policy/grant exists at all** (only `select, insert` granted, `:235`) — "leave household"/"remove member" needs a brand-new RPC; RLS also restricts each member to seeing **only their own row** (`:292-294`) — no "list my co-members" capability exists today either |
| `ensure_personal_setup()` (`savings_goals_deposits_emergency.sql:78-149`) | Household bootstrap RPC | n/a | — | S | n/a | n/a | `SECURITY INVOKER`; the only place a household is created — no equivalent "tear down" counterpart exists |

### 2.2 Financial core

All of the following have `household_id → households(id) ON DELETE CASCADE`
(cited individually below) and are protected by a `..._forbid_household_change`
immutability trigger **except the three gaps noted**. All monetary columns are
`numeric(20,4)` unless noted.

| Table | Purpose | Other FKs (`ON DELETE`) | Money cols | Export | Notes |
|---|---|---|---|---|---|
| `accounts` (`finance_core.sql:33`) | Financial accounts | — (root entity) | `initial_balance`, `overdraft_limit` (`smart_account_products.sql:24`) | Included | — |
| `categories` (`:57`) | Income/expense categories | — | — | Included | — |
| `transactions` (`:89`) | Core financial events | `account_id`/`to_account_id → accounts` **RESTRICT** (`:94,106`); `category_id → categories` **SET NULL** (`:95`) | `amount`,`base_amount`,`to_amount`,`exchange_rate`,`transfer_exchange_rate` | Included | — |
| `transaction_splits` (`:146-157`) | Prepared/unused split lines | `transaction_id → transactions` **CASCADE** (`:148`); `category_id` **SET NULL** (`:149`) | `amount` | Included if populated | **No `household_id` column at all** — scoped only via `transaction_id`; write-blocked from the API today (`:324-326`) |
| `recurring_rules` (`planning_recurring_budget_debt.sql:21`) | Recurring templates | `account_id`/`to_account_id` **RESTRICT** (`:23,27`); `category_id` **SET NULL** (`:24`) | `amount`,`to_amount` | Included | — |
| `recurring_occurrences` (`:74`) | Generated bill instances | `rule_id → recurring_rules` **CASCADE** (`:75`) | — | Included | — |
| `budget_periods` (`:101`) | Monthly budget container | — | — | Included | — |
| `budget_allocations` (`:122`) | Per-category budget amount | `period_id → budget_periods` **CASCADE** (`:123`); `category_id` **RESTRICT** (`:124`) | `amount` | Included | — |
| `debt_details` (`:142`) | Loan/card contract terms | `account_id → accounts` **CASCADE** (`:143`) | `initial_principal`,`min_payment`,+more (`smart_account_products.sql:41-51`, `debt_contracts.sql:26-29`) | Included | — |
| `debt_payments` (`debt_payments_engine.sql:120`) | Composite payment ledger | `debt_detail_id`,`debt_account_id`,`source_account_id`,`principal/interest/fee_transaction_id` all **RESTRICT** | `total_source_amount`+4 more | Included | RPC-write-only (`:188-190`) |
| `debt_rate_periods` (`debt_contracts.sql:104`) | Variable-rate history | `debt_detail_id → debt_details` **CASCADE** (`:105`) | `annual_rate` (rate) | Included | — |
| `savings_details` (`smart_account_products.sql:144`) | Savings/term-deposit terms | `account_id → accounts` **CASCADE** (`:145`) | `goal_amount`,`planned_contribution`,+more | Included | — |
| `savings_goals` (`savings_goals_deposits_emergency.sql:168`) | Money target/reservation | `linked_account_id → accounts` **SET NULL** (`:178`) | `target_amount` | Included | — |
| `goal_reserve_events` (`:253`) | Virtual-reserve ledger | `goal_id`,`account_id` **RESTRICT** (`:254-255`) | `amount` | Included | RPC-write-only (`:358-360`) |
| `savings_rate_periods` (`:284`) | Savings variable-rate history | `savings_detail_id → savings_details` **CASCADE** (`:285`) | `annual_rate` (rate) | Included | **Missing the `forbid_household_change` trigger its siblings have** — pre-existing schema gap, unrelated to deletion safety but worth fixing alongside 7C work |
| `savings_interest_events` (`:305`) | Real interest-payment ledger | `savings_account_id` **RESTRICT** (`:307`); 3× `..._transaction_id` **RESTRICT** (`:314-316`) | `gross/withholding/fee/net_amount` | Included | RPC-write-only (`:361-363`) |
| `bank_statement_imports` (`reconciliation_engine.sql:39`) | Staged import metadata | `account_id` **RESTRICT** (`:40`); `imported_by → auth.users` **RESTRICT** (`:50`) | `statement_opening/closing_balance` | Included (metadata only) | **No raw file kept** (`:36`) — only `file_name`,`file_hash` |
| `bank_statement_lines` (`:71`) | Normalized statement lines | `import_id → bank_statement_imports` **CASCADE** (`:72`); `account_id` **RESTRICT** (`:73`) | `raw_amount`,`balance_delta`,`balance_after` | Included | — |
| `statement_transaction_matches` (`:137`) | Line↔transaction match | `statement_line_id`,`transaction_id`,`account_id` **RESTRICT**; `confirmed_by → auth.users` **SET NULL** (`:145`) | `allocated_amount` | Included | **Missing the immutability trigger** (only a confirm-guard exists, `:185-186`) |
| `account_reconciliations` (`:193`) | Reconciliation session | `account_id` **RESTRICT**; `import_id` **SET NULL** (`:203`); `completed_by`/`reopened_by → auth.users` **SET NULL** (`:205-206`) | 4 balance columns | Included | — |
| `reconciliation_items` (`:222`) | Reconciled-effect snapshot | `reconciliation_id → account_reconciliations` **CASCADE** (`:223`); `transaction_id`/`account_id` **RESTRICT** | `effect_amount` | Included | **Missing the immutability trigger** (RPC-only write guard instead, `:248-249`) |
| `reconciliation_audit_events` (`:256`) | Append-only audit trail | `reconciliation_id` **CASCADE** (`:257`); `actor_id → auth.users` **SET NULL** (`:260`) | — | Included | Effectively immutable by permission (no update grant) |
| `statement_import_profiles` (`statement_import_profiles_and_allocations.sql:20`) | Saved CSV mapping | `created_by → auth.users` **RESTRICT** (`:21`); `account_id` **SET NULL** (`:24`) | — | Included | Never stores credentials/account number/file content (`:6-7`) |
| `receipts` (`receipt_transactions.sql:15`) | Confirmed receipt data | `transaction_id → transactions` **RESTRICT** (`:16`); `receipt_fx_rate_id → fx_rates` **SET NULL** (`:42`); `created_by → auth.users` **RESTRICT** (`:50`) | `receipt_total`+5 more; `receipt_exchange_rate numeric(30,12)` | Included | RPC-write-only (`:136-137`); **never the photo** — see § 2.4 |
| `receipt_items` (`:79`) | Receipt line items | composite `(receipt_id,household_id) → receipts` **CASCADE** (`:87-88`) | `quantity`,`unit_price`,`line_total` | Included | RPC-write-only |
| `receipt_audit_events` (`:99`) | Append-only receipt audit | composite → `receipts` **CASCADE** (`:106-107`); `actor → auth.users` **RESTRICT** (`:102`) | — | Included | RPC-write-only, insert-only grant |

**Not independently re-verified in this audit** (present in
`database.types.ts` but not read in full this session — confirm exact
FK/`ON DELETE` shape before 7C.1 implementation, don't assume): `fx_rates`,
`fx_sync_state`. Known from their referencing FK: `fx_rates` is pointed at
by `receipts.receipt_fx_rate_id` with `ON DELETE SET NULL`, consistent with
it being **shared market-rate reference data, not household-owned data** —
tentatively **excluded from export** as system data, but this needs a
one-line confirmation in 7C.1, not an assumption carried from this doc.
`fx_provider_rate_limit.user_id → auth.users(id) ON DELETE CASCADE` (noted
in passing during this audit) is per-user rate-limit bookkeeping —
**excluded from export** (system data), cascades cleanly with the user.

### 2.3 Billing

| Table | Purpose | FK (`ON DELETE`) | LS-specific columns (export-excluded) | Notes |
|---|---|---|---|---|
| `billing_customers` (`billing_entitlements_foundation.sql:46`) | 1 row per household | `household_id → households` **CASCADE** | `ls_customer_id` | — |
| `subscriptions` (`:85`) | Subscription history (multiple rows/household over time) | `household_id → households` **CASCADE**; composite FK to `billing_customers` has **no `ON DELETE`** (moot, direct FK already cascades) | `ls_customer_id`,`ls_subscription_id`,`variant_id`,`last_effective_payment_invoice_id` | `household_id` is **not unique** — churn/resubscribe history is kept |
| `billing_checkout_intents` (`billing_checkout_intents.sql:46`) | In-flight checkout attempts | `household_id` **CASCADE**; `requested_by → auth.users` **CASCADE** (`:47`) | `ls_variant_id`,`ls_checkout_id`,`checkout_url` (documented as a "capability secret", `:78-79`) | — |
| `subscription_webhook_events` (`billing_entitlements_foundation.sql:179`) | Webhook idempotency ledger | **No FK to `households` at all** | `resource_type`,`resource_id` (may hold an LS id depending on event) | Never orphaned by a household delete (it never referenced one) — but also never cleaned up by one |

**Class**: all four are `B` (billing). **Export**: excluded entirely by
default recommendation (§ 3) except a minimal, LS-id-free summary if a
future decision wants one — see § 8 decision.

**Deletion risk (the load-bearing finding of this audit)**: today, deleting
a `households` row **silently cascades** through all four tables above with
zero blocking and zero warning. That destroys the household's entire
billing/payment history at the exact moment it matters most for support and
dispute resolution, and — critically — **none of the three billing Edge
Functions (`checkout-create`, `portal-link`, `lemon-squeezy-webhook`) ever
calls the Lemon Squeezy API to cancel or delete anything**. A household or
account delete that cascades away `subscriptions` while a Lemon Squeezy
subscription is still `active`/`past_due` leaves Moneiro with **no local
record that a real subscription is still being charged** — see § 4.B and
§ 5.

### 2.4 Receipts/OCR — no server-side file storage

Confirmed by two independent read-only passes over `src/` and
`supabase/`: **zero use of Supabase Storage anywhere in this codebase**
(no `storage.from(`, `.storage.`, bucket name, or `storage.objects` FK in
any `.ts`/`.tsx`/`.sql` file). Receipt capture is documented and coded as
strictly client-only:

- `src/features/receipts/useReceiptImage.ts:9-16` — "Nothing is uploaded,
  and nothing is written to any storage."
- `src/features/receipts/components/ReceiptCaptureModal.tsx:11-16` — "never
  uploaded, transmitted or persisted."
- `src/features/receipts/txn/receiptTransactionService.ts:112-151` — the
  actual DB write (`record_receipt_expense` RPC) sends only structured
  fields (`p_merchant`,`p_receipt_total`,`p_receipt_currency`,
  `p_image_sha256`,`p_content_fingerprint`,`p_items`) — no blob, base64, or
  URL.

**Consequence for export**: there is no receipt photo to export — nothing
was lost by this constraint; `receipts.image_sha256` is a dedup hash
(64-hex-char, `receipt_transactions.sql:19`), not a retrievable image
reference. `bank_statement_imports` follows the identical pattern
(`file_name`,`file_hash` only, "no raw file kept", `reconciliation_engine.sql:36`).

## 3. Export contract

> **Implemented in Etapa 7C.1** (§ 7) — `supabase/functions/export-household/index.ts`
> + `src/features/dataExport/*`. The contract below held with the
> refinements documented in § 7's Etapa 7C.1 entry (format resolved to CSV,
> volume limit set to 20,000 rows/table, column allowlist refined against
> the real generated schema).

**Who**: household **owner only** (matches the existing billing-management
convention — `role='owner'`/`'admin'` per `households_update`,
`finance_core.sql:272-289` — but export is more sensitive than settings, so
this document recommends **owner-only**, not owner+admin; a human should
confirm this narrower scope, see § 8).

**Never widens access beyond RLS.** The export mechanism must read through
the *same* RLS-scoped path every other authenticated read already uses —
it is not a new privileged data path.

**Recommended mechanism: a JWT-protected Edge Function, not a
`SECURITY DEFINER` RPC.** The three existing billing Edge Functions already
establish the pattern: forward the caller's own JWT, let PostgREST/RLS do
the household-scoping, never elevate privilege. An export Edge Function
would, per table, `select` with the caller's own session (RLS naturally
restricts to their household), assemble the results in memory, build the
manifest + files, zip, and stream the response — **never writing the
export to Supabase Storage or any disk path**, and never persisting a copy
server-side. This avoids inventing a new privilege boundary and reuses
`checkout-create`/`portal-link`'s already-reviewed CORS/auth pattern
(`docs/security.md` § 5S.9a).

**Format**:
- A ZIP archive, `Content-Type: application/zip`,
  `Content-Disposition: attachment; filename="moneiro-export-<household-name-slug>-<UTC-date>.zip"`.
- A top-level `manifest.json`: export format version, generation timestamp
  (UTC, ISO 8601), household id is **excluded** (internal id, not
  user-facing data — the household *name* is fine), row counts per table,
  and the app/schema version that produced it.
- One JSON (or CSV, TBD by 7C.1) file per table from § 2.2's "Included"
  list, UTF-8 encoded.
- All monetary values exported as **strings**, not floats/JSON numbers —
  `numeric(20,4)`/`numeric(30,12)` columns must round-trip losslessly;
  JSON's `number` type cannot guarantee that for arbitrary-precision
  decimals, so every amount is a decimal string (e.g. `"1234.5678"`), same
  principle the FX pipeline already applies losslessly to rate strings
  (`fx/provider.ts`'s own documented lexical-decimal handling).
- Dates/timestamps: ISO 8601 UTC throughout, consistent with `manifest.json`.

**Explicitly excluded from every export**, regardless of format decision:
- Every column listed in § 2.3 (`ls_customer_id`, `ls_subscription_id`,
  `variant_id`, `last_effective_payment_invoice_id`, `ls_variant_id`,
  `ls_checkout_id`, `checkout_url`, `resource_type`/`resource_id`).
- `subscription_webhook_events` entirely (system ledger, not user data).
- Any `service_role`-only table's internal bookkeeping (rate-limit
  counters, checkout leases, advisory-lock keys).
- Webhook signatures, raw webhook payloads (never stored anyway, per
  `docs/billing-architecture.md`'s "Deliberately excluded" note).
- Any signed/temporary URL (none exist server-side today, per § 2.4, but
  the rule stands for any future addition).
- `auth.users` internal columns (password hash, provider tokens, etc.) —
  only `profiles` (already app-owned data) is included.

**Volume limits**: not a legal requirement, a UX/reliability one — this
document recommends a practical row-count or byte-size cap per export
request (exact threshold is a 7C.1 implementation decision, not fixed
here) with a clear "your household's data is very large — contact support"
fallback rather than a function that times out or OOMs. No background-job/
email-delivery escape hatch is assumed to exist yet; if the cap is hit
often in practice, that becomes its own follow-up, not something to
pre-build speculatively now.

**CSV injection**: if any file in the ZIP is CSV, every cell must be
checked for a leading `=`, `+`, `-`, or `@` (the four characters spreadsheet
software treats as formula triggers) and prefixed with a `'` or otherwise
neutralized before being written — this app already stores free-text
fields (merchant names, transaction notes) that a user fully controls, so
this is a real, not theoretical, risk.

**Path traversal**: every ZIP entry name is a fixed, code-controlled
string (`transactions.json`, `receipts.csv`, etc.) — never built from
user-supplied text (household name, category name, etc.). The household
name may appear in the *outer* ZIP filename (already scoped/slugified
above) but never as an internal archive entry path.

**Not persisted server-side**: the Edge Function streams the response
directly; it must not write to Supabase Storage, a temp table, or any
other durable location. If generation fails partway, the client simply
retries — there is no partial artifact left behind to clean up.

**UI states**: idle → requesting → generating (with a progress affordance
if the response is streamed) → ready/downloaded, and a distinct error
state for: not the owner (`403`), household too large (the volume-limit
case above), and a generic transient-failure retry state. Rate-limited the
same way other sensitive owner actions already are in this codebase (the
existing FX/billing rate-limit pattern, `docs/security.md`), to prevent an
export-as-DoS or export-as-exfiltration-loop vector.

## 4. Delete contracts

All three below share these non-negotiable baseline rules, restated from
this etapa's own constraints:

- **Never claim that deleting local data cancels a Lemon Squeezy
  subscription.** No Edge Function in this codebase has ever called Lemon
  Squeezy to cancel/delete anything (§ 2.3) — this document does not
  propose changing that in 7C; if that's ever desired, it needs its own
  explicit, separately-authorized etapa (matching this project's standing
  Live Mode/remote-mutation rule).
- **`auth.admin.deleteUser()` is service-role only, callable exclusively
  from a server-side Edge Function** — never from the browser, matching
  the project's existing "no service_role in the client bundle" rule
  (`.env.example`, `src/lib/env.ts`).
- Every irreversible action requires **recent re-authentication** and a
  **typed confirmation phrase** (the household name, or the literal word
  "DELETE" — exact UX is a 7C.2c decision), not just a click-through
  modal — stricter than the existing archive-flow confirmations, because
  this is not reversible the way un-archiving is.

### A. Leave household

**Scope note**: today, every household has exactly one member (the owner)
— no invite/member-add flow exists anywhere in this codebase (confirmed:
zero `delete_household`/`leave_household`/`remove_member`/
`transfer_ownership` RPCs exist, § 2.1). "Leave household" is therefore a
**forward-looking contract** for whenever multi-member households ship, not
something exercisable today. It is scoped here so 7C.2a's primitives are
ready, not because it's urgent.

- **Non-owner member leaves**: removes their own `household_members` row.
  Needs a **new RPC** — today there is no DELETE grant/policy on
  `household_members` at all (§ 2.1). Straightforward once that RPC exists;
  no cascading financial-data concern (the household and its data are
  untouched).
- **Owner leaves, other members remain**: must require an explicit
  **ownership transfer** first (promote another member to `owner`) — a
  household must never end up with zero owners. This also needs a new RPC,
  and a **new RLS policy** letting a member see co-members
  (`household_members_select` today restricts each caller to their own row
  only, § 2.1) — without that, there is no way to even present a "transfer
  to whom?" picker.
- **Sole member (today's only real case) "leaves"**: equivalent to
  deleting the household entirely — falls into contract C, not A.

### B. Delete my user account

**Permissions**: any authenticated user, for their own account only (no
admin-initiated deletion exists or is proposed).

**Two structurally different cases** (only the first is reachable today):

1. **Sole owner of their own personal household** (universal case today):
   deleting the user should delete their household and all its data too —
   there is no one else who depends on it. This subsumes contract C for
   that household as one step of contract B.
2. **(Future) non-owner member of a household they don't own**: their
   `household_members` row is removed (same as contract A's non-owner
   case); the household and its other members' data must be completely
   untouched.
3. **(Future) owner of a household with other members**: must not be
   allowed to silently delete a shared household as a side effect of
   deleting their own account — block with a clear error directing them to
   transfer ownership (contract A) or remove other members first, exactly
   like leaving.

**The RESTRICT-FK risk this audit surfaced** (not reachable today, will be
the moment multi-member households exist): several FKs point at
`auth.users(id)` with `ON DELETE RESTRICT` —
`bank_statement_imports.imported_by`, `receipts.created_by`,
`receipt_audit_events.actor`, `statement_import_profiles.created_by`
(§ 2.2). Deleting a user's own household cascades those rows away cleanly
(they're deleted via the `household_id` cascade path before the
`auth.users` RESTRICT check ever runs, since Postgres evaluates the FK
after cascaded rows are already gone). But if that same user is
`created_by`/`imported_by`/`actor` on a row inside a **different**
household (a household they're a mere member of, not owner) — a case that
cannot exist yet, since no invite flow exists — that row survives the
cascade and **Postgres would refuse the entire `auth.users` DELETE**
outright (a hard FK-violation error, not a partial/silent failure). This
document recommends the delete-account Edge Function defensively check for
and handle this case now (reassign the actor reference or refuse with a
clear message) rather than retrofitting it under time pressure once
multi-household sharing ships.

**Billing must be resolved before or as part of deletion — not silently
cascaded away.** Recommended flow (§ 8 flags the exact policy as a human
decision, this is the shape):
1. Server-side check: does this household's current `subscriptions` row
   (per `docs/billing-architecture.md`'s status-mapping table) have plan
   `pro` with status `active`/`on_trial`/`past_due`/a `cancelled` grace
   period still running? If so, **block deletion** and direct the user to
   the Customer Portal (`portal-link`) to cancel first — OR require an
   explicit, separate "I understand my subscription will continue billing"
   acknowledgment before proceeding. Which of these two is the actual
   policy is a human product decision (§ 8), not something this
   architecture doc picks.
2. **Do not let `billing_customers`/`subscriptions`/
   `billing_checkout_intents` cascade-delete silently.** Recommend
   pseudonymizing and retaining them for a defined period (§ 5) instead of
   relying on the existing `ON DELETE CASCADE` — this is a deliberate
   departure from today's schema default and needs its own migration in
   7C.2b, not just an application-level check.
3. Preflight the RESTRICT-FK case above.
4. Call `auth.admin.deleteUser()` from the Edge Function — this single
   call, once preflight passes, triggers the entire remaining CASCADE
   chain atomically (it's one Postgres statement's cascade graph, so it's
   inherently transactional — no manual multi-step rollback logic is
   needed for the CASCADE portion itself).

**Idempotency**: re-invoking delete on an already-deleted user is a
no-op — the Auth Admin API returns 404 for an unknown user id; treat that
as success, not an error, at the Edge Function layer.

**Concurrency**: reuse the existing `pg_advisory_xact_lock` pattern already
established for billing (keyed by `household_id`) to prevent a concurrent
checkout/webhook from racing with an in-flight deletion — the deletion
transaction should acquire the same lock class before its preflight checks.

**No immediate-provider-processing path**: if the billing block (step 1)
can't be resolved instantly (e.g. portal is externally unavailable, per
the still-open 6B.3e/6C.2 external retest — `docs/billing-architecture.md`),
this document recommends **not** inventing a silent bypass. Two honest
options exist — hard-block until resolved, or a time-boxed
"marked-for-deletion" grace hold that a background process re-checks —
and the choice between them is a human decision (§ 8), not a default this
document sets.

### C. Delete household and all financial data

- Initiator: the sole owner (today's only real case) — or, once
  multi-member households exist, an owner who has confirmed there are no
  other members (or who has already had them leave/been removed via
  contract A).
- Same billing-block-or-acknowledge policy as B step 1.
- Same pseudonymize-don't-cascade recommendation for billing tables as B
  step 2 (this is a schema-level change, so it applies to contract C too,
  not just B).
- Does **not** touch `auth.users`/`profiles` — the user's account and
  login continue to exist; only this one household and its financial data
  are gone. A user with only one household who deletes it would then need
  a path to either create a new one or delete their account entirely —
  out of scope for this document to design further.
- Transactionally simpler than B: a single `DELETE FROM households WHERE
  id = ...` (after preflight) lets the existing `household_id` CASCADE
  chain do the rest atomically, with no `auth.users` RESTRICT-FK
  interaction at all.

## 5. Retention & pseudonymization

> **Superseded by Etapa 8C.1 — the pseudonymized-billing-retention
> recommendation below was never implemented, and the approved human
> decision is that it never will be.** This section is kept verbatim,
> struck through, as the historical reasoning that was actually
> considered and explicitly rejected — not deleted, so the "why" behind
> the final policy stays legible. See the box below the strikethrough for
> the real, current, approved policy.

~~**Recommendation, not a decision**: billing/subscription history
(`billing_customers`, `subscriptions`, `billing_checkout_intents`) should
**not** be blindly hard-deleted by the existing `ON DELETE CASCADE` the
moment a household is deleted. The reasoning is entirely evidenced by
§ 2.3/§ 4: local deletion never cancels the real Lemon Squeezy
subscription, so wiping the local record of it existing removes Moneiro's
only way to ever notice or reconcile a subscription that's still being
charged after the household is gone. This document recommends retaining a
**pseudonymized** record (household name/id replaced with a tombstone
value, no financial-account data attached, just enough to reconcile a
stray Lemon Squeezy webhook against) for a period a human must set — this
document does not propose a specific duration, since that's a genuine
legal/business retention-policy decision, not an engineering one.~~

> **RESOLVED (Etapa 8C.1) — the approved policy is the opposite of the
> recommendation above.** Billing rows are NOT pseudonymized or retained
> separately: `billing_customers`, `subscriptions`, and
> `billing_checkout_intents` are hard-deleted by the exact same
> `households` cascade as every other household-scoped table — confirmed
> directly against their own FKs (`household_id uuid ... references
> public.households (id) on delete cascade`, all three,
> `20260730082335_billing_entitlements_foundation.sql`/
> `20260730140000_billing_checkout_intents.sql`) and against
> `finalize_account_deletion()`'s own comment ("cascades through every
> household-scoped table (all 27 financial tables + the 3
> household-linked billing tables ... all ON DELETE CASCADE toward
> households, confirmed directly against every migration)",
> `20260802093606_add_account_deletion_backend.sql`). **Retention for
> personal billing rows is 0 days.**
>
> The concern this section originally raised — losing the ability to
> safely handle a stray Lemon Squeezy webhook that arrives after a
> household is gone — is real, but it is solved a different way: the
> **account-deletion tombstone** (`account_deletion_tombstones`, built in
> the SAME etapa, 7C.2b), a separate, deliberately minimal, PII-free
> record — an HMAC-SHA256 of the provider's own resource id only, no
> household id, no financial data, no billing history — kept for at most
> 90 days (`CHECK (expires_at <= created_at + interval '90 days')`,
> purged daily by `pg_cron`). It makes a late webhook a safe no-op
> (`ignored_deleted_subject`), which is all the original concern actually
> needed; it was never meant to, and does not, give Moneiro a
> support-reconciliation trail of a deleted household's billing history.
> Accepting that tradeoff — no local billing-history trail after
> deletion, in exchange for zero retained personal/financial data beyond
> a pseudonymous 90-day technical marker — is the approved decision, not
> an oversight. Lemon Squeezy separately retains its own transaction and
> invoicing records under its own, independent retention policy, as
> merchant of record — Moneiro's own choice not to retain a local copy
> does not affect that.
>
> **Never conflate the tombstone with billing-row retention** — they are
> two different tables with two different lifecycles: the tombstone
> exists specifically so nothing about a deleted subject needs to be
> retained elsewhere; it is not a pseudonymized copy of the billing rows
> that were deleted.

Everything else (accounts, transactions, receipts, reconciliation, etc.)
is recommended for **hard delete** via the existing CASCADE once a user has
completed the confirmation flow in § 4 — this is a deliberate erasure
request, not the same thing as this app's existing soft-archive pattern for
individual records (archiving preserves history for Free/Pro limit
purposes; a delete-my-data request is categorically different and this
document does not recommend blending the two).

`profiles` hard-deletes cleanly via its existing `CASCADE` from
`auth.users` — it contains only preference/identity data with no
downstream retention concern identified in this audit.

**This document makes no claim about GDPR/CCPA sufficiency.** "Hard
delete" and "a defined retention period" here are engineering
recommendations grounded in the schema evidence above, not a legal
conclusion — a human with the relevant legal context must confirm the
overall approach meets whatever obligations actually apply (§ 8); the
retention *duration itself* is no longer an open engineering question as
of Etapa 8C.1 above.

## 6. Threat model & required tests

| Threat | Test layer(s) | Notes |
|---|---|---|
| Cross-household export/deletion (IDOR) | pgTAP + RLS | Attempt export/delete as a user with no membership in the target household; must fail via RLS, not application-layer checks alone |
| Unauthorized member (non-owner) triggers export or account/household deletion | pgTAP + RLS + Edge HTTP local | Export/delete RPCs and Edge Functions must independently re-check `role='owner'` — never trust a client-supplied role |
| Export leaks billing/LS/system data | Unit (manifest/field-allowlist test) | Assert the export's field list is an explicit allowlist, not a "select *" minus a blocklist — an allowlist can't accidentally leak a newly-added column |
| CSV/ZIP injection | Unit | Feed a merchant/category name starting with `=`/`+`/`-`/`@`, or containing `../`, through the export path and assert it's neutralized |
| Export of an extremely large household | Unit + manual | Assert the volume-limit path returns the documented fallback, not a timeout/OOM |
| Replay / double-click of delete or export | Idempotency unit test + concurrency test | Second identical request must be a safe no-op or a clean "already in progress" response, never a duplicate side effect |
| Deletion racing a concurrent webhook/checkout write | Concurrency (pgTAP, advisory-lock pattern already used for billing) | Simulate a webhook delivery arriving mid-deletion; assert the advisory lock serializes them correctly rather than corrupting state |
| Owner deletion with other members still present | pgTAP | Must be blocked with a clear error, never silently reassign or silently proceed |
| Orphaned `auth.users`/`profiles`/`households`/billing rows after a partial failure | pgTAP (transaction-rollback assertions) | Force an error mid-flow (e.g. inject a failure after the billing check but before `deleteUser()`) and assert nothing was partially committed |
| Partial deletion / rollback correctness | pgTAP | Same as above, from the other direction — assert a full rollback leaves 100% of the original data intact, not "mostly" intact |
| PII in logs | Manual/code-review + the existing "no console.log with PII" pattern (`docs/security.md` § 5S.9a) | The export/delete Edge Functions must follow the same logging discipline already established for checkout/portal/webhook |
| Unit | domain logic (field allowlist, CSV sanitization, decimal-string formatting) | |
| pgTAP | RLS boundaries, cascade/RESTRICT behavior, idempotency, concurrency (advisory locks) | Follow the established pattern: seed `auth.users`, `set local role authenticated`, `set_config('request.jwt.claims', ...)`, wrap in `begin`/rollback (per `supabase/tests/receipt_transactions.test.sql:9-30`, already used project-wide) |
| RLS | Every new table/policy touched by export or deletion | |
| Edge HTTP local | New Edge Function(s), following the existing `security-tests-billing/checkoutPortalEdgeLocal.test.ts` pattern | |
| Concurrency | Advisory-lock races (deletion vs. webhook, deletion vs. checkout) | |
| UI | Confirmation flow, re-auth gate, error states | |
| E2E | Full export download and full account-deletion happy path, in a real browser, against local Supabase — matching this project's existing Playwright conventions | |
| Error injection | Forced mid-transaction failures, forced Lemon Squeezy portal-unavailable state | |

A parallel **static shape-guard** test (matching `src/lib/supabase/migration.test.ts`'s
existing pattern — reading raw migration SQL and regex-asserting RLS/grant
shape without a live DB) should also cover the new export/delete migrations,
for the same reason the codebase already does this for every other
sensitive table: it catches an accidental grant/policy regression at
review time, before a live pgTAP run is even needed.

## 7. Etapizare

### Etapa 7C.1 — Full household data export — **EXECUTED**
- **Scop**: implement the export contract from § 3 — new Edge Function,
  the field-allowlist manifest, ZIP assembly, CSV sanitization.
- **Rezultat real** (no migrations were needed — the RLS-with-caller's-JWT
  recommendation held exactly as anticipated):
  - `supabase/functions/export-household/index.ts` — the thin Deno
    entrypoint, `verify_jwt=true` (default, no `config.toml` entry).
    Deliberately runs **two** Supabase clients: `admin` (service_role) is
    used **only** for the owner-household lookup (an authorization check,
    the exact same class of privileged read `checkout-create`'s
    `getHouseholdRole` already does) — never to read exported data;
    `userClient` (anon key + the caller's forwarded JWT, the same pattern
    `fx-rates/index.ts` already established) is what every actual table
    read goes through, so RLS — not an application check — is what
    isolates households.
  - `src/features/dataExport/` (new feature module, all pure and
    unit-tested, matching `checkoutHandler.ts`'s DI architecture):
    `tables.ts` (the field allowlist — see refinement below),
    `csv.ts` (CSV serialization + formula-injection defense), `zip.ts`
    (a hand-written, dependency-free STORED-only ZIP writer — see note
    below), `manifest.ts`, `exportHandler.ts` (the pure orchestration
    function `handleExportHousehold`), plus a `exportService.ts` (browser
    client) consumed by a new Settings section, `ExportSection.tsx`.
  - **Format resolved to CSV** (§ 3 had left "JSON (or CSV, TBD by 7C.1)"
    open) — one CSV per table plus `manifest.json`, UTF-8, `\r\n` line
    endings.
  - **Volume limit set**: `MAX_ROWS_PER_TABLE = 20_000` (§ 8.5's open
    threshold) — fails the whole export closed (HTTP 413) on the first
    table that exceeds it, never a partial/truncated archive.
  - **No new ZIP dependency was added** (this etapa's own instructions
    required stopping before any `npm install`). `zip.ts` is a small,
    hand-written STORED-entries-only writer (PKZIP's well-specified,
    uncompressed format) — chosen specifically because it's imported by
    both the Deno Edge Function (via `npm:` specifiers Deno resolves
    itself, never touching `package.json`) **and** by Vitest under Node
    (`exportHandler.test.ts`), where an actual npm dependency would have
    needed adding to `package.json`. Validated two ways: a hand-written
    independent reader in `zip.test.ts`, and — stronger — a real archive
    was opened with Windows' own `System.IO.Compression.ZipFile` (.NET,
    entirely unrelated to this codebase) during implementation, which
    extracted all entries and content correctly, including UTF-8
    diacritics and exact decimal strings.
  - **Column allowlist refined** beyond § 3's general categories, using
    the real, verified column list from `database.types.ts` (all 27
    tables' `Row` shapes transcribed and checked): every table's own `id`
    and FKs to *other exported tables* are kept (needed to reconstruct
    relationships within the export); `household_id` is dropped
    (redundant — stated once in the manifest); `client_request_id` is
    dropped (an internal idempotency key); every column referencing
    `auth.users` for provenance (`created_by`, `imported_by`,
    `confirmed_by`, `completed_by`, `reopened_by`, `actor`, `actor_id`) is
    dropped — not reachable as a cross-user leak today (single-owner
    households), but a deliberate, forward-looking privacy choice given
    § 2.1's finding that multi-member households aren't blocked at the
    schema level; every bare `*_fx_rate_id` is dropped (the meaningful
    rate/date/origin/provider fields are already inline on the same row).
  - **Money columns confirmed cast to `::text`** in the PostgREST select
    for every genuinely `numeric`-typed column (per `database.types.ts`);
    `receipts`/`receipt_items`' money fields were already typed `string`
    by Supabase's own generator, so no cast was needed there.
  - **Content-Type gotcha, documented so it isn't reintroduced**: the
    success response is `application/octet-stream`, not `application/zip`
    — `@supabase/functions-js`'s `FunctionsClient.invoke()` only
    auto-parses a response as a `Blob` for `application/octet-stream` or
    `application/pdf`; any other `Content-Type` (including the technically
    "more correct" `application/zip`) falls through to `response.text()`,
    which would UTF-8-decode and corrupt the binary archive.
    `Content-Disposition: attachment; filename="...zip"` is what actually
    names the saved file — confirmed working end to end in
    `ExportSection.test.tsx`.
  - **Etapa 7C.1a hardening (pre-deploy audit, applied on top of the
    above)**: the original per-table-only limit was joined by three more
    — `MAX_TOTAL_ROWS = 200,000` (cumulative across all tables),
    `MAX_UNCOMPRESSED_BYTES` and `MAX_ZIP_BYTES` (both 200 MiB) — each
    checked incrementally so memory is bounded before it could grow past
    them, not just at the end; the manifest now records the exact limit
    values used. The owner-household lookup's `service_role` client was
    found unnecessary (the underlying RLS policies already scope it
    identically) and removed entirely — `export-household/index.ts`
    constructs exactly one Supabase client now, never a more-privileged
    one, verified structurally by a dedicated source-text test. Every
    table query gained a deterministic `.order('created_at').order('id')`.
    Full detail, including the exact RLS-policy reasoning behind removing
    `service_role`, is in `docs/security.md` § 5S.10b.
- **Teste**: 51 original unit tests (see below) plus, from 7C.1a: 19
  new/updated in `exportHandler.test.ts` (cumulative-rows, cumulative-bytes,
  the independent zip-bytes check, manifest limits, mid-export-error
  propagation), 12 new in `exportEdgeFunctionParity.test.ts` (structural
  proof of zero `service_role` usage), 2 new in `csv.test.ts` (multiline
  values, mixed null/undefined) — full detail in `docs/security.md`
  § 5S.10b. Original 51 unit tests across `csv.test.ts`/`zip.test.ts`/
  `tables.test.ts`/`exportHandler.test.ts` (mocked deps — auth, the owner
  gate, fail-closed volume limiting, allowlist enforcement, CSV-injection
  neutralization, lossless decimal round-trip, structural
  "no persistence method exists on the deps interface" guard), 15 component
  tests in `ExportSection.test.tsx` (owner-only visibility, all five UI
  states, duplicate-click prevention, ro/en parity), and — the one thing no
  mock can prove — a real pgTAP file,
  `supabase/tests/household_export_rls.test.sql` (25 assertions), run
  against a real local Postgres via `supabase test db`: two real
  households, two real owners, RLS proven to isolate every representative
  table (one from each of the three `ExportScope` kinds), in **both**
  directions (A blocked from B, and B blocked from A — not just one and
  assumed symmetric). All 457 pgTAP assertions repo-wide passed
  afterward, confirming zero regression to any existing RLS policy.
  Deliberately **not** attempted: the full `supabase functions serve`
  Edge-HTTP-local suite `checkoutPortalEdgeLocal.test.ts` established as a
  pattern — the pgTAP file already proves the one thing that layer would
  add (real RLS), and standing up the full Deno-served HTTP path for this
  etapa's scope was judged not worth the added time; a future etapa could
  add it for extra end-to-end confidence.
- **Criterii de acceptare**: met — an owner can download a ZIP containing
  every table from § 2.2's "Included" list, with a correct manifest, no
  LS/system data present (verified by an automated allowlist test, not
  manual review), and RLS-proven cross-household isolation.
- **Riscuri**: none newly introduced; the volume-limit threshold (20,000
  rows/table) is a concrete implementation choice a human can revisit.
- **Rezultat**: one commit, `feat(data): add secure household export`; no
  remote deploy, no Supabase remote/Lemon Squeezy contact at any point —
  RLS isolation was verified against a **local** Postgres instance only
  (Docker), stopped again immediately after.
- **Dependențe externe**: none.

### Etapa 7C.1b — Hosted-runtime pagination and budget re-sizing — **EXECUTED**
- **Scop**: 7C.1/7C.1a's limits (200,000 rows / 200 MiB) were sized without
  regard to the actual hosted Supabase Edge Function ceiling — **256 MB
  memory, 2 seconds CPU per request**. A single `select()` per table (no
  pagination) plus a 200 MiB budget checked only after full assembly could
  both exceed hosted memory and never actually return the documented 413
  before the runtime itself killed the request. This etapa closes that gap:
  real keyset pagination on every table, and budgets sized to plausibly fit
  the hosted ceiling rather than an arbitrary round number.
- **Rezultat real** (no migrations; no `service_role` re-introduced — the
  single `userClient` from 7C.1a is unchanged and re-verified):
  - **Real keyset pagination**, not OFFSET, on every table:
    `export-household/index.ts`'s `fetchPageViaUserClient` orders by
    `created_at, id` and advances via a compound `.or('created_at.gt.X,
    and(created_at.eq.X,id.gt.Y)')` filter — OFFSET was deliberately
    avoided because it re-scans skipped rows (CPU cost grows with page
    number) and can skip or duplicate rows under concurrent writes; a
    keyset cursor cannot. `PAGE_SIZE = 500` rows/page,
    `MAX_PAGES_PER_TABLE` derived from `MAX_ROWS_PER_TABLE / PAGE_SIZE`
    (a safety net, not the primary limit — the row/byte budgets below
    trip first in every realistic case).
  - **Budgets re-sized for the hosted ceiling** (`exportHandler.ts`, each
    constant carries its own numeric-justification comment):
    `MAX_ROWS_PER_TABLE = MAX_TOTAL_ROWS = 25,000`,
    `MAX_UNCOMPRESSED_BYTES = 24 MiB`, `MAX_ZIP_BYTES = 32 MiB` — replacing
    7C.1a's 200,000-row / 200 MiB figures, which had no relationship to the
    256 MB hosted memory limit. Row/byte totals are checked **immediately
    after each page**, not after the full export — an oversized table is
    caught and fails closed (413) before the remaining tables are ever
    touched, and before a second in-memory copy of an oversized dataset
    could be built.
  - **Incremental ZIP-budget enforcement inside the writer itself**:
    `zip.ts`'s `buildZip()` now takes an optional `maxBytes` and throws
    `ZipBudgetExceededError` the moment the running local-file-header +
    content offset crosses it, mid-loop — **before** the final `concat()`
    calls that would otherwise allocate one large merged buffer for an
    archive already known to be oversized. The 32 MiB `MAX_ZIP_BYTES`
    check therefore happens both incrementally (in the writer) and once
    more, exactly, after assembly (belt-and-suspenders, not redundant:
    the incremental check bounds peak memory, the final check catches any
    boundary case the incremental one couldn't see, e.g. STORED-format
    per-entry overhead accumulating across many small tables).
  - **Memory hygiene**: each table's page is read, converted to CSV rows,
    appended to that table's running CSV string, and then the page
    reference is dropped (no accumulation of all pages of all tables in
    memory at once) — the only large live objects at any moment are the
    per-table CSV-so-far string and the growing list of finished ZIP
    entries, both already bounded by the budgets above.
  - **ZIP compression**: STORED (uncompressed) entries, unchanged from
    7C.1 — this was already the CPU-conservative choice (no DEFLATE cost)
    and remains correct under the 2-second CPU budget; re-confirmed as
    still the right call rather than revisited.
  - **Fail-closed, no partial archive**: any page fetch error fails the
    whole export (never a partial CSV for that table); any budget breach
    (per-table rows, total rows, uncompressed bytes, ZIP bytes, or
    too-many-pages) returns HTTP 413 with `{ reason: 'export_too_large',
    limit, table? }` and no archive body at all — never a ZIP that looks
    complete but silently stops mid-table.
  - **`consistencyNote` added to the manifest**: since each table (and
    each page within a table) is read as an independent request rather
    than inside one global snapshot, the manifest now says so explicitly
    — *"Not a single transactional snapshot. Each table is read
    independently, possibly across multiple pages, while the export runs.
    Rows changed during generation may reflect their state before or
    after the change depending on timing."* No stronger guarantee (e.g.
    "point-in-time consistent") is claimed, because none is provided.
  - **Authorization unchanged and re-verified**: still exactly one
    `userClient` (anon key + caller's forwarded JWT), zero
    `service_role`/`SUPABASE_SERVICE_ROLE_KEY` references anywhere in the
    function, `verify_jwt=true` (default), RLS applies on every page of
    every table (not just the first) — proven by the new real
    Edge-HTTP-local suite below, not assumed from the first page alone.
- **Teste**:
  - `zip.test.ts`: 6 new tests for incremental budget enforcement —
    throws at the correct byte offset, stops before touching later
    entries (proven via a lazy getter that must never be invoked for a
    later entry once the budget trips), exact-boundary math (doesn't
    throw at the exact byte count, throws one byte below it).
  - `exportHandler.test.ts`: rewritten around the new `fetchPage`-based
    dependency shape; a `paginatedFetchPage` test double faithfully
    replicates real PostgREST keyset semantics. New coverage: a
    1,501-row/3-page scenario, an exact page-size multiple, single-page
    tables, cursor-advancement correctness, a second-page fetch error
    propagating as a whole-export failure, and the `too_many_pages`
    safety net.
  - `exportEdgeFunctionParity.test.ts`: extended with a keyset-vs-OFFSET
    structural check (source text never contains an OFFSET-based paging
    idiom) and confirms the new pagination constants aren't
    re-implemented divergently between the pure handler and the Deno
    entrypoint.
  - **Real, non-mocked proof** (`security-tests-data/exportHouseholdEdgeLocal.test.ts`,
    new — mirrors the established `checkoutPortalEdgeLocal.test.ts`
    pattern, run via `npm run test:security:export-edge-local` against a
    real local `supabase functions serve`, never Supabase remote): seeds
    one household with **1,501** real `transactions` rows (three full
    pages) and a second, isolated household with 2 differently-named
    rows; calls the real deployed function over real HTTP. Confirms (a)
    every one of the 1,501 rows round-trips exactly once, correctly
    ordered, with a manifest row count matching exactly — proving no
    duplicate/missing rows across real page boundaries; (b) the second
    household's export contains only its own 2 rows, never household A's
    — real cross-request RLS isolation, not inferred from a single page;
    (c) a missing token gets a real 401; (d) a real CORS preflight
    response. All 4 tests passed against the real local stack.
  - **Manual independent-reader confirmation**: beyond the automated
    suite, a real export was also fetched once more via a throwaway
    script and the resulting archive opened with Windows'
    `System.IO.Compression.ZipFile` (.NET, unrelated to this codebase) —
    `manifest.json` parsed correctly and reported the new limits
    (25,000/25,000 rows, 24 MiB/32 MiB, `pageSize: 500`) and the
    `consistencyNote` text above; `transactions.csv` contained exactly
    the expected seeded row. Fixture user deleted immediately afterward
    via `admin.auth.admin.deleteUser`.
- **Criterii de acceptare**: met — pagination is real (proven against a
  real multi-page dataset, not asserted from code shape alone); budgets
  are sized against the actual 256 MB/2s hosted ceiling instead of an
  arbitrary round number; the ZIP-bytes budget is enforced before, not
  only after, full-archive allocation; no code path can return a
  truncated-but-200 archive.
- **Riscuri**: the exact hosted ceiling numbers (256 MB / 2s) were supplied
  as a given, not independently re-measured against a live hosted
  deployment (which this etapa's restrictions correctly forbid touching);
  the chosen budgets are a conservative estimate, not a proven exact
  maximum — if hosted behavior later proves them too conservative or not
  conservative enough, they are a single, well-commented set of constants
  to revisit, not a structural change.
- **Rezultat**: one commit, `fix(data): align export with hosted runtime
  limits`; zero Supabase remote contact, zero deploy, zero Lemon Squeezy
  contact — all real-HTTP proof ran against local Docker only, stopped
  again immediately after.
- **Dependențe externe**: none.

### Etapa 7C.1c — Remote activation on moneiro-dev, real owner call verified — **EXECUTED, REMOTE VERIFIED**
- **Scop**: activate `export-household` (built and hardened entirely
  locally through 7C.1/7C.1a/7C.1b) on the linked Supabase project
  (`moneiro-dev`, dev/test tier — **not** production; no production
  project is linked to this repo), and obtain the one piece of evidence
  no local test can produce: a real request, over real HTTP, with a real
  JWT, against the real hosted Edge Function runtime.
- **Rezultat real**:
  - **Deployment scope was exactly one function**: `supabase functions
    deploy export-household`, nothing else. Verified before and after
    that `fx-rates`, `checkout-create`, `portal-link`, and
    `lemon-squeezy-webhook` kept an identical content hash and
    `updated_at` — zero accidental redeploy of any other function.
    `export-household` itself came up `ACTIVE`, `verify_jwt: true` (the
    project default — no config override), and stayed at version 1
    throughout (this etapa never redeployed it a second time). No new
    secret was needed: only the platform's built-in `SUPABASE_URL`/
    `SUPABASE_ANON_KEY` plus the already-existing `MONEIRO_ALLOWED_ORIGINS`
    secret are read; `MONEIRO_APP_VERSION` is absent remotely but the
    code has a literal fallback, so nothing broke.
  - **Unauthenticated probes, before any real credential touched the
    function**: an `OPTIONS` preflight from `localhost:5173` → `204`
    with the origin correctly echoed back (never `*`); a `POST` with no
    `Authorization` → `401`; a `POST` with an invalid JWT → `401`. Zero
    5xx anywhere.
  - **Real owner call**: the repo owner authenticated manually with
    their own real session (never a QA/service credential handled by
    this process) into the QA Monthly household, opened Settings, and
    clicked "Export your data" once; the browser downloaded a ZIP. This
    process never triggered that call, never read the response body or
    ZIP contents, and never opened the downloaded file. What it verified
    instead, read-only, from the project's own edge-function logs: one
    `OPTIONS 204` immediately followed by one `POST 200` (~1.2s
    execution time, consistent with a genuine multi-page export) — no
    duplicate, no retry, no other call in that window.
  - **Evidence boundary, stated explicitly**: this remote proof
    demonstrates the function is reachable, JWT-gated, CORS-correct, and
    returns `200` under real conditions. It does **not** re-verify
    archive contents, CRC integrity, or cross-household isolation under
    remote conditions — that remains proven only by 7C.1b's local
    evidence (real 1,501-row/3-page pagination test, real cross-household
    isolation test, an independent `.NET` ZIP-reader check of a
    synthetic archive), which this etapa does not re-run against
    production-shaped remote data and does not claim to have re-run.
  - **Database integrity, checked read-only three times** (before
    deploy, after deploy/before the owner call, after the owner call):
    total counts for `households`, `profiles`, `billing_customers`,
    `subscriptions`, `billing_checkout_intents`,
    `subscription_webhook_events`, plus a per-household row count/digest
    (never a raw `household_id`) for every one of the 27 exportable
    tables. All three captures were identical — zero rows inserted,
    updated, archived, or deleted anywhere, in either pre-existing
    household (QA Monthly, which exported, and QA Annual, which did
    not), or in any billing table. No temporary table, background job,
    Storage object, or persistent URL was created — confirmed both by
    the unchanged counts and by reading the deployed source, which never
    calls any Storage/persistence API.
- **Teste**: none new (no code, SQL, or test file changed in this
  etapa — activation and verification only). The full local validation
  suite (lint/typecheck/`npm test`/build) was re-run clean as part of
  this etapa's own gate before documenting it, confirming the working
  tree matches exactly what 7C.1b already proved.
- **Criterii de acceptare**: met — the function is live on `moneiro-dev`,
  JWT-protected, CORS-scoped to the dev origin, produced a real `200` for
  a real owner, and zero other function or database row was touched in
  the process.
- **Riscuri**: this activation is scoped to `moneiro-dev` only; nothing
  here authorizes or implies a production deploy, which would need its
  own separate, explicit authorization. Account/household deletion
  (7C.2a/7C.2b/7C.2c) remains architecture-only — export completeness
  does not substitute for a deletion capability, and 7C.2b in particular
  still needs a human decision on how an active subscription/billing
  history should be handled before an account can actually be deleted
  (§ 8).
- **Rezultat**: one commit, `docs(data): record remote export
  validation` (documentation only — no code/SQL/test file changed); one
  function deploy (`export-household`, `moneiro-dev`); zero other
  function redeployed; zero Lemon Squeezy contact; zero `db push`/
  migration; zero new secret; zero frontend/DNS deploy; zero Git push.
- **Dependențe externe**: none.

### Etapa 7C.2a — Account-deletion ELIGIBILITY GATE — **EXECUTED (eligibility only — not deletion)**

> **Naming note**: this document originally sketched "Etapa 7C.2a" as the
> *leave-household & ownership-transfer primitives* (kept below, unchanged
> and **still not started**, so nothing from that plan is lost). The etapa
> that actually ran under the "7C.2a" label took a different, more urgent
> scope instead — a strictly read-only **eligibility gate** deciding
> *whether* a household currently qualifies for the deletion flow 7C.2b
> will later implement. The two are independent pieces of future/executed
> work that happen to share a number; do not conflate them.

- **Scop**: implement ONLY the eligibility check — no deletion of any kind.
  Given the approved policy below, tell the owner whether their household
  currently qualifies for account deletion, and why not when it doesn't.
  Explicitly NOT implemented: `auth.admin.deleteUser()`, any household/
  profile/account/billing row deletion, any tombstone (real or otherwise).
- **Politica aprobată** (resolves § 8 decision item 2 for the
  block-vs-acknowledge question — **hard-block**, not "allow with
  acknowledgment" — and item 7 — **hard-block, no grace-hold state**, ever
  direct the user to the portal/support instead of inventing a bypass):
  1. Free plan, no current Pro access → eligible.
  2. A subscription status that currently grants Pro access (`active`,
     `on_trial`, `past_due`, or `paused` with `pause_mode='free'`) →
     blocked (`active_subscription`).
  3. `cancelled` but still inside its grace period (`now() < ends_at`,
     i.e. `get_household_entitlements()` still resolves `plan='pro'`) →
     blocked (`grace_period`) until that date.
  4. `expired`/`unpaid`/no subscription at all, once the entitlements RPC
     itself resolves that to `plan='free'` → eligible (this already covers
     a `cancelled` subscription PAST its grace period — the RPC flips
     `plan` to `'free'` at that point, no separate branch needed).
  5. More than one household member → blocked (`multiple_members`) —
     ownership transfer/leave (the OTHER "7C.2a" above) is a prerequisite
     that does not exist yet; every household has exactly one member
     today, but the check is real, computed via a real per-household
     count, never assumed.
  6. A non-owner caller → blocked (`not_owner`); only the owner can even
     attempt deletion.
  7. **Any billing-status urgency directs the user to plan management or
     support** — the app never locally clears/ignores a subscription and
     never lets deletion silently proceed disconnected from real billing
     state.
- **Future tombstone/retention limit** (§ 4.B/C policy, restated so it's
  attached to the etapa that first references it operationally): when real
  deletion (7C.2b) eventually ships, personal and financial data will be
  hard-deleted; at most a 90-day, **PII-free technical tombstone** may be
  kept solely to make a late-arriving Lemon Squeezy webhook a safe no-op
  rather than an error against a vanished household. **This retention
  window is an engineering choice, not a legal-compliance claim** — this
  document does not assert GDPR/CCPA sufficiency, per this project's
  standing rule. Neither the tombstone nor real deletion exists yet.
- **Rezultat real**:
  - `src/features/accountDeletion/deletionEligibilityHandler.ts` — the
    pure, DI-based policy handler (same architecture as
    `exportHandler.ts`/`checkoutHandler.ts`) — never re-derives the
    Free/Pro status matrix itself; consumes `get_household_entitlements()`
    (the one already-sanctioned RPC every other gate in this app reads
    from) as its only source of billing truth.
  - `supabase/functions/account-deletion-status/index.ts` — thin Deno
    entrypoint, `verify_jwt=true` (default). Deliberately runs **two**
    Supabase clients, unlike export-household's single client: `userClient`
    (anon key + caller's forwarded JWT) for `auth.getUser()`, the caller's
    own `household_members` row, and `get_household_entitlements()` (all
    already correctly scoped by RLS or the RPC's own SECURITY DEFINER
    membership check); `admin` (service_role) for **exactly one** query —
    counting a household's total members. This is unavoidable, not a
    convenience choice: `household_members_select`'s RLS policy is
    `user_id = auth.uid()` (§ 2.1), so it structurally cannot answer "how
    many members does this household have" for anyone, even the household's
    own owner — the identical reason `checkout-create`/`portal-link`
    already needed a service_role `household_members` read. The count
    query returns a bare integer (`head: true`), never row content.
  - `src/features/accountDeletion/deletionEligibilityService.ts` +
    `useDeletionEligibility.ts` (frontend), and a new Settings section,
    `DeleteAccountSection.tsx` — unlike `ExportSection`'s/`PlanSection`'s
    owner-only-hide pattern, this section renders for **every**
    authenticated user, since a non-owner needs to be told why they can't
    delete the household, not have the section silently vanish. The
    "eligible" state's own button is rendered **disabled, with no click
    handler wired at all** — this etapa never simulates or half-implements
    a delete.
  - **Response contract**: seven stable, PII-free reason codes (`eligible`,
    `active_subscription`, `grace_period`, `multiple_members`,
    `not_owner`, `inconsistent_billing`, `entitlement_unavailable`), plus
    `eligible` (boolean), `plan`, `subscriptionStatus`/`effectiveUntil`
    (only when meaningful), `memberCount` (only when computable — never
    for a non-owner, matching what RLS would show them anyway), and
    `requiresSupport` (true only for the two fail-closed/ambiguous
    reasons). Never a user id, household id, email, IP, Lemon Squeezy id,
    or provider customer/subscription id — the same discipline
    `export-household`'s manifest already follows.
  - **Fail-closed, not fail-open, on any ambiguity** — deliberately
    diverges from `entitlementsService.ts`'s own DISPLAY-only fallback
    (which defaults an unrecognized plan value to `'free'`, safe for a
    read-only badge): for this destructive gate, an unrecognized
    plan/status shape, a failed entitlements read, or a failed member-count
    read all resolve to `eligible: false` (`inconsistent_billing` or
    `entitlement_unavailable`), never to a silent "eligible" default.
- **Reautentificare — contractul pentru etapa următoare (documentat, NEIMPLEMENTAT)**:
  the destructive delete endpoint 7C.2b will build does not exist yet, and
  neither does any password re-entry UI — building either was explicitly
  out of scope this etapa. The contract this eligibility gate's reason-code
  set is designed to sit underneath, to be implemented in a future etapa:
  - The user re-enters their password; the endpoint uses the JWT from the
    **resulting** `signInWithPassword()` session, not a stale one.
  - The destructive backend checks `amr` (Authentication Methods
    Reference) for a `password` method with a **recent** timestamp
    (recommended ceiling: 10 minutes) — **never `iat` alone**, since a
    token refresh mid-session produces a new JWT whose `iat` is recent
    without the user having re-entered anything.
  - The destructive backend additionally validates the JWT's `session_id`
    against `auth.sessions`, and rejects any token missing a `session_id`
    or whose session no longer exists — this closes the specific window
    where, after a real deletion, refresh tokens/sessions are revoked but
    an already-issued JWT can remain technically valid until its own
    `exp`. Nothing in this codebase reads `amr`/`session_id`/`auth.sessions`
    today (grepped repo-wide as part of this etapa's own audit) — this is
    genuinely new work for a future etapa, not an extension of an existing
    pattern.
  - `auth.admin.deleteUser()` will exist **only** inside a server-side Edge
    Function, exactly like every other privileged operation in this
    codebase.
  - This contract's shape (the exact reason-code union) is protected by a
    dedicated stability test in `deletionEligibilityHandler.test.ts`, so a
    future re-authentication layer can be added without silently changing
    what this etapa already shipped.
- **Teste**: 25 unit tests (`deletionEligibilityHandler.test.ts` — auth,
  every policy branch from the approved decision table, fail-closed paths,
  the reason-code contract stability check, zero-PII-in-response check,
  zero-mutation-method-in-deps check), 14 structural tests
  (`accountDeletionEdgeFunctionParity.test.ts` — exactly two Supabase
  clients with service_role scoped to only the member-count query, zero
  request-body reads, zero `user_metadata` use, zero insert/update/upsert/
  delete/`auth.admin.deleteUser`, `verify_jwt` stays at its default), 16
  component tests (`DeleteAccountSection.test.tsx` — every reason state,
  the export-first reminder link, the disabled/non-clickable delete
  control, the "Manage subscription" reuse of the existing portal-link
  service, en/ro parity), and a real local-Postgres pgTAP proof
  (`account_deletion_eligibility_rls.test.sql`, 11 assertions, run against
  a real local Postgres via `supabase test db`): `get_household_entitlements()`
  itself — not just this handler's own derivation — rejects a
  cross-household call (`P0001`), and `household_members_select`'s RLS
  genuinely restricts a caller to their own row even when a second real
  member row exists in their own household (proving the service_role
  member-count read is structurally necessary, not a convenience). Full
  repo suite (157 files / 1551 tests, 1 pre-existing skip) and the full
  local pgTAP suite (468 assertions across 20 files) both green afterward.
- **Criterii de acceptare**: met — every branch of the approved policy
  table is both unit-tested and, where it depends on real Postgres
  behavior (RLS, the entitlements RPC's own membership check), pgTAP-proven
  against a real local database; the response contract carries zero PII;
  no code path can trigger, simulate, or partially perform a deletion.
- **Riscuri**: none newly introduced — this etapa is additive and strictly
  read-only. The real risk this etapa does NOT resolve: 7C.2b (the actual
  destructive backend) still needs the re-authentication/session_id
  contract above built and tested before it can safely go live — this
  gate alone is not sufficient protection for an irreversible action.
- **Rezultat**: one commit, `feat(data): add account deletion eligibility
  gate`; zero Supabase remote contact, zero deploy, zero Lemon Squeezy
  contact — local Docker only, stopped again immediately after.
- **Dependențe externe**: none.

**Leave household & ownership-transfer primitives** (the ORIGINAL 7C.2a
scope this document first sketched — kept here verbatim, still entirely
unstarted, and deliberately left unnumbered to avoid re-colliding with the
executed etapa above until a human explicitly sequences it):
- **Scop**: build the RPC(s) and RLS policy changes from § 4.A, even
  though the "other member" scenario isn't reachable yet — lays the
  groundwork so account/household deletion (7C.2b) can safely assume these
  primitives exist rather than special-casing "what if a member flow
  ships later" inline.
- **Scope note for the human**: this could also be **deferred** until a
  real invite/multi-member flow exists, since nothing exercises it today —
  § 8 flags this explicitly as a sequencing decision, not something this
  document decides.
- **Migrații probabile**: new `household_members` DELETE policy/RPC; new
  `household_members_select`-widening policy (member can see co-members of
  their own household) — narrowly scoped, not a general relaxation.
- **Teste**: pgTAP (owner-leaves-with-others blocked without transfer,
  non-owner leaves cleanly, zero-owner state is unreachable).
- **Criterii de acceptare**: a household can never end up with zero
  owners; a non-owner can remove themselves without touching anyone else's
  data.
- **Riscuri**: low — this is additive and narrowly scoped.
- **Rezultat**: not started.
- **Dependențe externe**: none.

### Etapa 7C.2b — Backend delete account/household — **EXECUTED, DEPLOYED TO MONEIRO-DEV (7C.2d)**
- **Scop**: the real, destructive account-deletion backend — `delete-account`
  (Edge Function), the two-phase deletion saga, the AMR/`session_id`
  re-authentication contract 7C.2a documented but did not build, and the
  PII-free, 90-day, HMAC-based tombstone mechanism (with the
  tombstone-aware `lemon-squeezy-webhook` update it requires). Explicitly
  NOT in scope: the final delete-confirmation UI/password form (7C.2c),
  any remote/deploy activity, any Lemon Squeezy API call.

#### Mandatory pre-code audit — what was empirically proven, not just reasoned

Before any destructive code was written, this etapa's own gate required
proving three specific things against a real local Postgres/Auth stack,
not just by reading migration SQL:

1. **Safe delete order.** The FK graph alone does not settle this: four
   tables (`bank_statement_imports.imported_by`, `receipts.created_by`,
   `receipt_audit_events.actor`, `statement_import_profiles.created_by`)
   have a direct, non-deferrable `RESTRICT` FK to `auth.users`, while ALSO
   cascading from `households` via `household_id`. A real household was
   seeded with a row in all four tables, then `auth.admin.deleteUser()`
   was called ALONE (no prior household delete) — **it failed with a real
   foreign-key violation** (confirmed twice, reproducibly). The identical
   fixture, with `DELETE FROM households` issued FIRST and
   `auth.admin.deleteUser()` called only afterward, **succeeded cleanly**,
   with zero rows left anywhere. This is why `finalize_account_deletion()`
   (below) deletes only the household, and the Edge Function calls the
   real Auth Admin API as a strictly later, separate step — this order is
   not optional, it is the only one proven to work.
2. **The AMR/`session_id` re-authentication contract is real, not
   theoretical.** A real `signInWithPassword()` against local Supabase,
   followed by a real `getClaims()` call, returned a populated `amr`
   (`[{method:'password', timestamp:...}]`) and `session_id` — both
   genuinely present in this project's JWTs, not merely typed in the SDK.
   Separately confirmed: `getClaims()`/`getUser()` on that same JWT still
   succeed AFTER `signOut()` **and** after a real `auth.admin.deleteUser()`
   — a JWT is not invalidated by either event alone. What DOES correctly
   catch both cases: `auth.sessions` itself. The session's row is deleted
   immediately on sign-out and cascades away on user deletion — confirmed
   directly. This is why the destructive backend validates `session_id`
   against `auth.sessions` itself (`verify_active_session()`, below),
   never trusting `getClaims()`/`getUser()` success alone as proof of a
   still-live session.
3. **`pg_cron` is genuinely available locally.** `CREATE EXTENSION
   pg_cron`, a real `cron.schedule()`/`cron.job`/`cron.unschedule()` round
   trip all succeeded against this project's local Postgres 17 image —
   confirmed before writing the migration, not assumed.

None of the three forced a hard-stop, but all three changed the actual
implementation from what a purely textual read of the schema would have
suggested — the safe-order finding in particular is the load-bearing one.

#### Atomicity model — an idempotent two-phase saga, not a fabricated transaction

No single Postgres transaction can span a SQL statement and an external
Auth Admin HTTP call — this document does not claim one does.
- **Phase 1** (`public.finalize_account_deletion()`, migration
  `20260802093606_add_account_deletion_backend.sql`): one real Postgres
  transaction, advisory-lock-serialized
  (`pg_advisory_xact_lock(hashtext(household_id::text),
  hashtext('account_deletion'))`, the exact existing lock-key convention
  `reserve_checkout_intent()`/the webhook RPC already use). Inside the
  same transaction: re-verify owner, re-verify exactly one member,
  re-verify Free plan (via `household_plan_snapshot()` directly — see
  below for why not `get_household_entitlements()`), record the
  caller-supplied, already-HMAC-computed tombstones, then
  `DELETE FROM households` (cascading every household-scoped table).
  Either all of this happens, or — any failed recheck, any error — none
  of it does.
- **Phase 2** (`auth.admin.deleteUser()`, called by the Edge Function):
  strictly AFTER Phase 1 has committed, never before or concurrently.
  GoTrue's own Admin API treats deleting an already-deleted user as a 404,
  which `delete-account`'s own `deleteAuthUser` deps method treats as
  success — this is what makes Phase 2 naturally idempotent under retry.
- **The durable "Phase 1 already done" signal was originally the schema's
  own existing state: the ABSENCE of a `household_members` row for the
  caller.** ***Superseded by Etapa 7C.2b.1 below*** — that same absence is
  also what a user who never started deletion at all looks like, which is
  an ambiguous, unsafe signal to authorize a destructive retry on. See the
  7C.2b.1 entry for the durable `account_deletion_operations` marker that
  replaces it.
- **Concurrency**: two simultaneous real HTTP delete requests for the
  same real, eligible household were sent together — exactly one
  household deletion occurred, the auth user ended up deleted exactly
  once, and neither request produced a 500 or a partial state (real test,
  `security-tests-data/deleteAccountEdgeLocal.test.ts`).

`finalize_account_deletion()` is `SECURITY DEFINER` (unlike
`reserve_checkout_intent()`'s `SECURITY INVOKER`) specifically because it
calls `household_plan_snapshot()` directly rather than
`get_household_entitlements()` — that public RPC's own membership check
reads `auth.uid()`, which is not meaningfully set for a service_role-
invoked call and would always fail here; calling the lower-level function
directly is safe precisely because this function has ALREADY, explicitly,
verified the caller owns the household, above.

#### Re-authentication and session validation

Before any mutation: `getUser(jwt)` (validity), then `getClaims(jwt)`
(wrapped in try/catch — proven empirically that a malformed token can
make `getClaims()` throw synchronously rather than return a graceful
error), checking `amr` for a `password`-method entry with a timestamp
within the last 10 minutes (never `iat` alone, per the original contract
— a token refresh produces a new `iat` without re-authentication), then
`session_id` validated against `auth.sessions` via the new SECURITY
DEFINER function `public.verify_active_session(session_id, user_id)`
(`auth.sessions` is GoTrue's own schema, not PostgREST-exposed and not
reachable by `service_role` through the Data API — this function is the
narrow, single-purpose, service_role-only bridge, exposing nothing beyond
a boolean).

#### Recheck at the moment of deletion — never trusts an earlier read

`finalize_account_deletion()` independently re-verifies owner/member-count/
Free-plan inside its own transaction, immediately before the delete —
never relies on 7C.2a's own eligibility-gate response, which could be
stale by the time this call happens. Any concurrent change (a webhook
granting Pro mid-request, another member joining) is caught here and
blocks the deletion with zero mutation, using the same reason codes as
7C.2a where applicable (`not_owner`, `multiple_members`,
`active_subscription`, `grace_period`, and a defensive `inconsistent_billing`
for a plan value `household_plan_snapshot()` should structurally never
return).

#### The tombstone

`public.account_deletion_tombstones` — `resource_type`
(`'ls_customer'|'ls_subscription'`), `resource_id_hmac` (64-hex-char
HMAC-SHA256), `hash_version`, `test_mode`, `created_at`, `expires_at`
(`CHECK (expires_at <= created_at + interval '90 days')`). RLS enabled,
all client privileges revoked, `service_role`-only select/insert. The
HMAC is computed **only** in Edge Function code
(`webhookHandler.ts`'s/`delete-account/index.ts`'s own `computeHmac`/
`hmacHex`, Web Crypto `crypto.subtle`), keyed by
`MONEIRO_DELETION_TOMBSTONE_SECRET` — a secret that exists only as an
Edge Function environment variable, never reused from
`LEMON_SQUEEZY_WEBHOOK_SECRET`, never stored in this database (only the
one-way hash output is). No user id, household id, email, name, or raw
provider id is ever stored. Physical cleanup is a real, tested `pg_cron`
job (`purge-expired-deletion-tombstones`, daily at 03:00 UTC, calling
`public.purge_expired_deletion_tombstones()`) — `cron.schedule()` with an
existing job name updates it in place, so re-running the migration (e.g.
via `supabase db reset`) is idempotent.

`lemon-squeezy-webhook`'s `process_lemon_squeezy_webhook()` RPC gained
exactly one new check, placed immediately after its existing idempotency-
ledger claim and before ANY event-name routing: if the event's own
`customer_id_hmac`/`subscription_id_hmac` (computed by
`webhookHandler.ts` for whichever raw id the event's payload actually
carries — proven to cover every currently-handled event type, since all
of them carry `ls_subscription_id`) matches a live, unexpired tombstone,
return `'ignored_deleted_subject'` immediately — 200, zero mutation, never
the "unknown ls_subscription_id" exception a genuinely-deleted
subscription would otherwise hit (which would otherwise mean a permanent
500/retry loop from Lemon Squeezy's side). Signature verification is
completely unaffected and unweakened — proven directly: a badly-signed
request for an already-tombstoned subject still gets 401, before the
tombstone check (or any payload parsing) ever runs. A missing
`MONEIRO_DELETION_TOMBSTONE_SECRET` degrades the webhook's tombstone
check to a no-op (hashes are `null`, so nothing ever matches) rather than
failing the whole webhook closed — a deliberate difference from
`delete-account`'s own `computeHmac`, which fails the WHOLE deletion
request if that secret is missing, since writing an under-keyed or
missing tombstone is the wrong direction to fail in for an outbound
write, unlike an inbound safety net that can safely degrade to "not
applied yet."

#### What this etapa does NOT claim

- **No Lemon Squeezy API call of any kind** — deletion never cancels a
  subscription at the provider; this remains exactly as documented at
  § 2.3/§ 4's own baseline rules.
- **No legal-compliance claim.** The 90-day tombstone retention is an
  engineering choice to keep the webhook ledger's own idempotency
  guarantee intact after a deletion — it is not, and this document does
  not assert it to be, a GDPR/CCPA/other legal-sufficiency statement.
- **A JWT issued before deletion can remain cryptographically valid until
  its own `exp`** — proven directly (`getClaims()`/`getUser()` still
  "succeed" on such a token in isolation). This is why `delete-account`
  itself never relies on JWT validity alone for its OWN authorization
  (the `session_id`-vs-`auth.sessions` check closes this specific gap for
  the destructive endpoint itself), but a already-issued JWT for a
  now-deleted user could still pass signature verification at OTHER
  endpoints until it naturally expires — those endpoints' own RLS
  ultimately still denies any real data access (the household/rows are
  gone), but this residual window is a known, accepted, time-boxed
  characteristic of JWT-based auth, not a new gap this etapa introduces.
- **No UI exists for triggering any of this yet.** `DeleteAccountSection.tsx`
  (7C.2a) is unchanged — still read-only eligibility display, its
  "eligible" button still rendered disabled with no click handler. The
  password-confirmation form and the actual "click to delete" UI are
  7C.2c, not built here.
- **Nothing here is deployed.** `delete-account` does not exist on
  `moneiro-dev` or anywhere remote — every test in this etapa ran against
  local Docker only, stopped again immediately after.
- **Nothing here changed `docs/data-lifecycle.md` § 8 item 3** (billing-
  record pseudonymization/retention duration, distinct from this etapa's
  own 90-day PII-free tombstone) — still open, still needed before
  `billing_customers`/`subscriptions`/`billing_checkout_intents` can be
  retained (rather than hard-cascade-deleted, which is what actually
  happens today) past a real deletion.
- **Migrația nu inventează un timestamp manual** — `created_at`/
  `expires_at` on `account_deletion_tombstones` use real `now()`/
  `now() + interval '90 days'` defaults, and the migration file itself
  was created only via `supabase migration new`, per this etapa's own
  requirement.
- **Teste**: 31 unit tests (`deleteAccountHandler.test.ts` — every auth/
  re-auth/billing/idempotency/failure-injection branch, mocked deps), 18
  structural tests (`deleteAccountEdgeFunctionParity.test.ts` — exactly
  two Supabase clients, `getClaims()` wrapped in try/catch, Phase 1/Phase
  2 ordering, zero client-supplied ids, zero direct Lemon Squeezy call),
  5 new webhook-handler tests for the tombstone HMACs (independently
  verified against Node's own `createHmac`), and — the real proof no mock
  can substitute for — 9 real local-HTTP tests
  (`security-tests-data/deleteAccountEdgeLocal.test.ts`, run via
  `npm run test:security:delete-account-edge-local`): the full real
  deletion (every seeded table across both CASCADE-only and the four
  RESTRICT-toward-`auth.users` tables, profile/household/membership,
  local billing rows, the real `auth.users`/`auth.sessions` rows, a fully
  untouched control household, real tombstone rows with independently-
  verified HMACs, a real tombstone-aware webhook call resolving
  `ignored_deleted_subject`, and a badly-signed request for that same
  subject still 401ing), `active_subscription`/`grace_period` blocks,
  `multiple_members`/`not_owner` blocks, a wrong confirmation body, and
  real concurrency. All passed. 11 pgTAP assertions from 7C.2a re-ran
  unaffected (this etapa touched no RLS policy). Full repository suite
  (159 files / 1605 tests) and the full local pgTAP suite (468 assertions
  / 20 files) both green afterward; `supabase db advisors --local`
  reported zero issues.
- **Criterii de acceptare**: met — every scenario in this etapa's own
  required test list was proven against a real local stack, not only
  against mocked deps; the safe-delete-order and re-authentication
  assumptions were proven empirically rather than merely reasoned from
  schema text; zero orphaned/partial state was observed under real
  concurrency.
- **Riscuri**: `delete-account` is real and destructive but **exists only
  locally** — no risk to any remote data. The residual JWT-validity-until-
  `exp` window (documented above) is accepted, not eliminated, and should
  be weighed by a human before any future remote activation. 7C.2c (the
  actual delete-confirmation UI) still needs building before an end user
  could ever reach this endpoint at all.
- **Rezultat**: one commit, `feat(data): add secure account deletion
  backend`; zero Supabase remote contact, zero deploy, zero Lemon Squeezy
  contact, zero real user/data deleted — every deleted account in every
  test was a synthetic `@example.test` fixture created fresh for that
  test run.
- **Dependențe externe**: none.

### Etapa 7C.2b.1 — Hardening: tombstone-before-ledger, durable retry marker — **EXECUTED, DEPLOYED TO MONEIRO-DEV (7C.2d)**
- **Scop**: fix two safety gaps identified in 7C.2b's own design, before
  any UI is built on top of it. Explicitly not in scope: any UI, any
  remote/deploy activity, any Lemon Squeezy API call.

#### Gap 1 — the tombstone lookup ran AFTER the ledger claim

7C.2b's own `process_lemon_squeezy_webhook()` inserted the idempotency-
ledger row (`subscription_webhook_events` — raw `resource_id` and
`ls_signature`, unhashed) BEFORE checking whether the event's subject was
tombstoned. A tombstoned event still correctly returned
`ignored_deleted_subject` and mutated nothing else, but it left the raw
provider id and the request's own signature sitting in the ledger table —
a real, if narrow, privacy leak for a subject the system is specifically
supposed to have forgotten. Fixed by reordering: the tombstone lookup
(`account_deletion_tombstones`, keyed by the caller-computed
`customer_id_hmac`/`subscription_id_hmac`) now runs immediately after the
null-argument guard, strictly before the `insert into
subscription_webhook_events` claim. A tombstoned event today writes
*nothing* — proven directly (`security-tests-data/deleteAccountEdgeLocal.test.ts`):
zero ledger rows by signature, zero by raw `resource_id`, and an identical
duplicate delivery of the same tombstoned event independently repeats
`ignored_deleted_subject` (never `duplicate` — there was never a claim to
deduplicate against). Signature verification is unaffected: it already
happens in Deno (`webhookHandler.ts`) before this RPC is ever called, so a
badly-signed request for a tombstoned subject still 401s before the
tombstone lookup runs at all.

#### Gap 2 — Phase 2 retry inferred from `household_members` absence

7C.2b's retry detection (see the amended paragraph in the 7C.2b entry
above) used "no `household_members` row for this user" as its only signal
that Phase 1 had already run. That signal is ambiguous: it is
indistinguishable from a user who never had a household, or never
initiated deletion at all, or lost their membership row for some other
reason. Fixed by adding `public.account_deletion_operations` — a durable,
explicit marker table:

```
user_id          uuid primary key references auth.users(id) on delete cascade
operation_id     uuid not null default gen_random_uuid(), unique
state            text not null default 'prepared' check (state = 'prepared')
prepared_at      timestamptz not null default now()
attempt_count    integer not null default 0
last_error_code  text  -- short fixed code only, never a raw exception message
```

RLS enabled, all privileges revoked from `anon`/`authenticated`,
`service_role`-only access, zero frontend exposure. Zero email,
household id, Lemon Squeezy id, financial data, payload, password, token,
or session id is ever stored — only the fact that Phase 1 committed for
this exact `user_id`. The row is inserted by `finalize_account_deletion()`
itself, inside the SAME transaction as the advisory lock, the eligibility
recheck, the tombstone inserts, and `DELETE FROM households` — so the
marker's mere existence is proof the whole of Phase 1 committed, never an
inference from something else's absence. Proven directly: a blocked
attempt (e.g. `active_subscription`) leaves zero marker rows (the
transaction rolled back); a successful Phase 1 leaves exactly one; after a
real `auth.admin.deleteUser()` call the marker row is gone automatically,
via `ON DELETE CASCADE` from `auth.users` — no explicit cleanup code
needed or written.

`delete-account`'s own orchestration now checks
`getPreparedOperation(userId)` first. Marker absent → normal path: look up
the caller's own membership; if that is *also* absent, this is no longer
treated as an implicit retry signal — it is a distinct, fail-closed 409
`inconsistent_deletion_state`, zero mutation. Marker present → Phase 1 is
skipped entirely (never re-run, never a duplicate tombstone) and the
request proceeds straight to Phase 2 (`auth.admin.deleteUser()`) only. A
Phase 2 failure calls the new `record_deletion_attempt_failure(user_id,
error_code)` RPC (atomic `attempt_count` increment + a short fixed error
code, service_role-only, silently a no-op if the marker is already gone) —
this call is best-effort observability only and is wrapped so it can never
mask or change the outer 500 the handler already returns.

**Re-authentication policy on retry** — deliberately the smallest attack
surface: every call to `delete-account`, fresh delete or marker-present
retry alike, requires the identical fresh AMR (`password`, ≤10 minutes)
and active `session_id` check. There is no separate "is this retry
legitimate enough to skip re-auth" code path — one uniform authorization
bar for the entire endpoint, so the marker's role is strictly limited to
"should Phase 1 run again," never "should this caller be trusted without
fresh proof of identity." Proven directly: a retry request with an
expired/missing AMR still gets `403 reauth_required`, and
`deleteAuthUser` is never called — `deleteAccountHandler.test.ts`.

**Concurrency**, proven with real HTTP requests against real households
(`security-tests-data/deleteAccountEdgeLocal.test.ts`): two simultaneous
retries against the same pre-existing marker converge to exactly one
`auth.users` deletion and zero leftover marker rows, with every response
either `200` or a clean `401` — never a `500` or a duplicated attempt.

- **Migrații/Edge Functions**: one new migration,
  `supabase/migrations/20260803114552_harden_account_deletion_saga.sql`
  (created via `supabase migration new`, never a retroactive edit of
  7C.2b's own migration) — adds `account_deletion_operations`,
  `record_deletion_attempt_failure()`, and `CREATE OR REPLACE`s both
  `finalize_account_deletion()` (adds the marker insert) and
  `process_lemon_squeezy_webhook()` (reorders the tombstone check).
  `delete-account/index.ts` gained two new deps methods
  (`getPreparedOperation`, `recordDeletionAttemptFailure`), both via the
  `service_role` `admin` client, never `userClient`.
- **Teste**: `deleteAccountHandler.test.ts` grew from 31 to 36 unit tests
  (marker-based retry branches, the `inconsistent_deletion_state` reason
  code, the reauth-on-retry contract);
  `deleteAccountEdgeFunctionParity.test.ts` grew from 18 to 22 structural
  tests (the two new deps methods use `admin` not `userClient`, are
  scoped by `user_id`, and `recordDeletionAttemptFailure` is wrapped in
  try/catch and calls the dedicated RPC rather than a raw table update).
  `security-tests-data/deleteAccountEdgeLocal.test.ts` grew from 9 to 13
  real local-HTTP tests: the full-deletion test now also asserts the
  ledger stays empty (by signature and by raw resource id) across both
  the original delivery and an identical duplicate; a new expired-
  tombstone test proves an already-expired tombstone row does NOT
  short-circuit a still-live subscription's normal processing; three new
  tests cover `inconsistent_deletion_state`, marker-present-retry-skips-
  Phase-1, and two-simultaneous-retries. All 13 pre-existing
  `security-tests-billing/webhookEdgeLocal.test.ts` tests re-ran green,
  unaffected by the reordering. Full repository suite (159 files / 1614
  tests), the full local pgTAP suite (468 assertions / 20 files, re-run
  after a real `supabase db reset --local` applying the new migration
  cleanly), `npm run build`, and `supabase db advisors --local` (zero
  issues) all passed afterward.
- **Criterii de acceptare**: met — both gaps fixed and empirically proven,
  not just reasoned; zero regression in the 13 pre-existing webhook tests
  or the 9 pre-existing deletion tests; the marker's atomicity (present
  only if Phase 1 truly committed) and automatic cleanup (CASCADE, not
  explicit code) were both proven directly against a real local Postgres
  instance.
- **Riscuri**: same as 7C.2b — real and destructive, but exists only
  locally. No new remote risk introduced; the fixes narrow, rather than
  widen, this endpoint's own attack surface.
- **Rezultat**: one commit, `fix(data): harden deletion saga and
  tombstone handling`; zero Supabase remote contact, zero deploy, zero
  Lemon Squeezy contact, zero real user/data deleted.
- **Dependențe externe**: none.

### Etapa 7C.2c — UI and E2E — **EXECUTED, DEPLOYED TO MONEIRO-DEV (7C.2d)**
- **Scop**: Settings UI for the real, destructive confirmation dialog on
  top of 7C.2a's eligibility gate and 7C.2b/7C.2b.1's real backend, plus
  unit/component coverage and a local-only Playwright E2E suite.

#### UI — `DeleteAccountDialog`

`DeleteAccountSection.tsx`'s own `eligible`-reason button (previously
rendered disabled, "coming soon") now opens `DeleteAccountDialog` — a
Modal asking for the caller's current password and the literal,
case-sensitive phrase `DELETE`. Every other eligibility reason
(`active_subscription`, `grace_period`, `multiple_members`, `not_owner`,
`inconsistent_billing`, `entitlement_unavailable`) still renders no
delete affordance at all, exactly as 7C.2a originally established — there
is deliberately no client-reachable path to even attempt a delete outside
the `eligible` state.

Submitting calls two existing/new pieces in strict sequence
(`deleteAccountService.ts`, new): (1) `reauthenticate()` — a genuinely
fresh `signInWithPassword()` call (never reusing the already-signed-in
session), gated on the same `captchaEnabled`/`TurnstileWidget` pattern
`SignInPage.tsx` already uses; its resulting access token is (2) passed
EXPLICITLY to `deleteAccount()`'s `functions.invoke('delete-account',
{headers: {Authorization: ...}})` call — confirmed against the installed
`@supabase/functions-js`'s own `invoke()` header-merge order
(`Object.assign({}, _headers, this.headers, headers)`), the invoke-level
header always wins over whatever the shared client's own ambient session
would otherwise attach. The password itself lives only in the dialog's
own local state, is sent to exactly one place
(`signInWithPassword`), is cleared on every exit path (close, error,
success, unmount), and never reaches `deleteAccount()`, logs, or storage.

On success: a toast, then the *existing* `authService.signOut()` (via
`useAuth`) — reused as-is so `AuthProvider`'s own already-existing
`SIGNED_OUT` listener clears the whole React Query cache (Security Gate
5S.5a); no second cache-clearing mechanism was added. `navigate('/auth/
sign-in', {replace: true})` runs after `signOut()` resolves, so `Back` (or
a direct hit on any `/app/*` route) can never re-show the now-deleted
account's data — `ProtectedRoute` also independently redirects away once
`status` flips to `unauthenticated`.

Every one of the eleven client-visible reason codes `delete-account` can
return (`reauth_required`, `session_invalid`, `missing_token`,
`invalid_token`, `invalid_confirmation`, `not_owner`, `multiple_members`,
`active_subscription`, `grace_period`, `inconsistent_billing`,
`inconsistent_deletion_state`) maps to a distinct, translated (ro/en)
message; a reason the backend contract never documents (e.g. its own
internal `generic_failure`) falls back to a generic message rather than
ever surfacing a raw backend string. A "blocking" subset (`not_owner`,
`multiple_members`, `active_subscription`, `inconsistent_billing`,
`grace_period`, `inconsistent_deletion_state`) fires `onBlocked`, which
re-fetches the Settings page's own eligibility query so the section
reflects the real, current reason immediately — `invalid_confirmation`
does not (it is a client-side mistake, not a change in the account's
actual eligibility).

#### Teste

- **Unit** (`deleteAccountService.test.ts`, 21 tests): the fresh-session
  contract, the explicit-header override, the full eleven-reason mapping
  (plus the `generic` fallback), and — the security-critical core — that
  the password is never passed to `functions.invoke` in any form.
- **Component** (`DeleteAccountDialog.test.tsx`, 32 tests): accessibility
  (role/title/labels/focus/close), the case-sensitive `DELETE` phrase and
  non-empty-password gating, double-click producing at most one
  `reauthenticate()` call, CAPTCHA on/off/solved, every reason-code
  message (ro/en), `onBlocked` firing only for blocking reasons, the
  password being cleared on every error/close path, and the
  success → toast → signOut → navigate ordering.
- **Component** (`DeleteAccountSection.test.tsx`, 21 tests, rewritten):
  every eligibility reason still renders correctly (the pre-existing
  7C.2a coverage), plus the new integration surface — the `eligible`
  button now opens the real dialog (mocking `useAuth`/CAPTCHA/router,
  same established pattern as `guards.test.tsx`/`SignInPage.test.tsx`),
  a real reauthenticate+delete round trip through the section, and a
  blocking response triggering `eligibility.refetch()`.
- **Playwright E2E, local-only** (`e2e-account-deletion-local/`, new
  config `playwright.account-deletion-local.config.ts`, new wrapper
  `scripts/run-account-deletion-local-e2e.mjs` / `npm run
  test:e2e:account-deletion-local` — same shape as
  `playwright.dev-auth.config.ts`/`playwright.captcha-local.config.ts`):
  10 tests against a real local Supabase stack (real Postgres, real Auth,
  real `delete-account`/`account-deletion-status`/`export-household` Edge
  Functions served via `supabase functions serve --env-file`, never a
  mock) — export (exactly one ZIP download, zero mutation), the eligible
  happy path (wrong password/wrong phrase both block; the correct pair
  really deletes household/profile/membership/auth.users/auth.sessions,
  signs out, and neither Back nor a direct `/app/*` hit restores the
  session), all four reachable blocking states (each shows its own
  message with zero delete affordance and intact data), cross-household
  isolation (a control household stays byte-for-byte untouched), and a
  real UI-driven retry after a simulated Phase-1-committed/Phase-2-not-
  yet-run state (proves the retry completes only Phase 2, per
  7C.2b.1's own marker contract). `inconsistent_deletion_state` is
  deliberately not exercised here — no membership and no marker is not a
  state the real UI/onboarding flow can produce, and reaching it would
  mean bypassing the very gate this suite tests; it is already proven
  directly at the HTTP layer by `security-tests-data/
  deleteAccountEdgeLocal.test.ts`.

  **This suite was authored and statically verified (`npx playwright test
  --config playwright.account-deletion-local.config.ts --list` correctly
  lists all 10 tests; `eslint` clean) but could NOT be executed live in
  the authoring environment — Docker Desktop's daemon would not start
  there, and the local Supabase stack requires it.** It must be run via
  `npm run test:e2e:account-deletion-local` on a machine with a working
  Docker install before this etapa's local-only destructive coverage can
  be considered proven, not just written.

- **Full repository suite**: 161 files / 1672 tests, `npm run lint`,
  `npm run typecheck`, and `npm run build` all passed. `git diff --check`
  clean. The pre-existing `security-tests-data/
  deleteAccountEdgeLocal.test.ts` (26 real local-HTTP tests) and
  `deleteAccountHandler.test.ts` were not modified and were not re-run in
  this pass (same Docker constraint as above, for the former) — they are
  unaffected by this etapa's UI-only changes.
- **Criterii de acceptare**: partially met. Met: a real user, in a real
  browser, can complete both flows end-to-end *locally, once Docker is
  available to run the suite* — the code and its non-Docker-dependent
  tests are complete and green. **Not yet independently proven in this
  pass**: the Playwright suite's own live run, `npx supabase test db`,
  the Edge-HTTP/webhook regression, and `supabase db advisors --local`
  all require the local Supabase stack and could not run here.
- **Riscuri**: low for the UI/unit-tested surface (contingent on
  7C.1/7C.2a/7C.2b/7C.2b.1 already being correct, which they are). The
  open risk is purely one of *unverified-in-this-pass*, not a known
  defect — the next session with a working Docker install must run `npm
  run test:e2e:account-deletion-local` (and the pre-existing
  Docker-dependent suites) before remote activation.
- **Rezultat**: one commit, `feat(data): add account deletion
  confirmation flow`; zero Supabase remote contact, zero deploy, zero
  Lemon Squeezy contact, zero push, zero real user/data deleted.
- **Dependențe externe**: a working local Docker install, to actually
  execute the Playwright suite and the pre-existing pgTAP/Edge-HTTP/
  webhook suites this etapa did not modify.

### Etapa 7C.2d — Remote activation on moneiro-dev, real QA deletion verified — **EXECUTED, REMOTE VERIFIED**
- **Scop**: activate the account-deletion backend (7C.2b/7C.2b.1, local
  only until now) and confirmation UI (7C.2c) on the linked Supabase
  project (`moneiro-dev`, dev/test tier — **not** production), and obtain
  the one piece of evidence no local test can produce: a real user, a
  real password, a real Cloudflare Turnstile challenge, and a real
  household genuinely destroyed over real HTTP against the real hosted
  runtime.
- **Preflight**: confirmed the linked project is exclusively
  `ulfiviabgadeeusmyovx`/`moneiro-dev` (no other project linked; no
  production project exists in this org at all); exactly two pending
  migrations, both belonging exclusively to 7C.2b/7C.2b.1 (no drift);
  `account_deletion_tombstones`/`account_deletion_operations` confirmed
  absent remotely before applying; a full read-only baseline captured
  first (2 households — the pre-existing QA Monthly/QA Annual, their
  exact ids/timestamps/member/account counts — 2 `auth.users`, 1 active
  session, 2 `subscriptions`, 2 `billing_customers`, 2
  `billing_checkout_intents`, 16 `subscription_webhook_events`, and the
  content hash/`updated_at` of all 5 already-deployed Edge Functions).
- **Migrations applied**: exactly the two authorized ones
  (`add_account_deletion_backend`, `harden_account_deletion_saga`), both
  purely additive (two new RLS-locked, service_role-only tables, three
  new `SECURITY DEFINER`/`SECURITY INVOKER` functions, two
  `CREATE OR REPLACE`s of already-existing functions that only add new
  branches, never remove or narrow existing behavior). Verified
  immediately after: households count unchanged (2), `get_advisors`
  security scan shows zero new findings (the two pre-existing WARNs —
  `get_household_entitlements`'s own `SECURITY DEFINER` exposure and
  leaked-password-protection — predate this etapa and are unrelated).
  **Migration-history divergence (not cosmetic — actually reconciled,
  Etapa 7C.2e)**: applied via the MCP `apply_migration` tool, which
  timestamps migrations at apply time (`20260803202605`/`20260803202747`)
  rather than preserving the local files' own timestamps
  (`20260802093606`/`20260803114552`). The SQL body was byte-identical,
  but `supabase migration list --linked` and `db push --linked --dry-run`
  both genuinely disagreed with local state as a result — `db push`
  actively refused with `LegacyDbPushMissingLocalError` (remote versions
  not found locally, and vice versa), which would have blocked any real
  `supabase db push` for this project going forward. This was fixed, not
  waved off, in Etapa 7C.2e: `supabase migration repair` marked the two
  apply-time versions `reverted` and the two correct local versions
  `applied` — pure tracking-table edits, zero SQL re-executed, zero
  schema/data/function touched (see that entry's own full verification).
  The local migration files themselves were never renamed or edited —
  this project's own "don't modify migrations to make deploys convenient"
  rule stayed intact; what changed was only the remote bookkeeping of
  which version strings correspond to already-applied SQL.
- **Secret configured**: `MONEIRO_DELETION_TOMBSTONE_SECRET` — confirmed
  absent beforehand (`supabase secrets list`), generated as 32 random
  bytes directly into a temp env file (never printed to any output,
  command history, or this document), set via
  `supabase secrets set --env-file`, confirmed present by name afterward
  (never by value), temp file deleted immediately.
- **Deploys**: exactly three functions, via `supabase functions deploy`
  (the same tool every prior successful deploy on this project used —
  chosen over hand-assembling the MCP `deploy_edge_function` tool's
  `files` array, which would have required manually replicating the
  relative-import bundling these functions' own "pure handler in `src/`"
  architecture depends on):
  - `account-deletion-status` — new, `ACTIVE`, `verify_jwt: true`.
  - `delete-account` — new, `ACTIVE`, `verify_jwt: true`.
  - `lemon-squeezy-webhook` — redeployed with the tombstone-aware
    version (the one already live only had the pre-7C.2b behavior),
    `ACTIVE`, `verify_jwt: false` (unchanged, matches
    `config.toml`'s own explicit override).
  Verified immediately after and again at the very end: `fx-rates`,
  `checkout-create`, `portal-link`, `export-household` all kept an
  identical content hash AND `updated_at` — zero accidental redeploy of
  any function outside this etapa's exact authorized scope.
- **Unauthenticated probes** (`account-deletion-status`, `delete-account`,
  before any real credential touched either): `OPTIONS` → `204`; `POST`
  with no `Authorization` → `401 UNAUTHORIZED_NO_AUTH_HEADER`; `POST`
  with a garbage JWT → `401 UNAUTHORIZED_INVALID_JWT_FORMAT`. Zero 5xx.
  Household count re-checked afterward: still 2 — zero mutation from any
  probe.
- **Real QA deletion test — the actual point of this etapa**: a
  brand-new, sacrificial QA account was created on `moneiro-dev`
  (`admin.auth.admin.createUser`, service_role — no CAPTCHA involved,
  matching how `signUp` itself works), seeded with a Free-plan single
  household it owns and one fictitious cash account. CAPTCHA on this
  project turned out to be **genuinely enabled** for `signInWithPassword`
  (contradicting this document's own and `docs/security.md`'s prior
  "not yet enabled on remote" note — corrected here) — a real,
  non-negotiable stop this etapa honored exactly as instructed: it did
  **not** attempt to bypass, disable, or route around Turnstile. Instead:
  the real Vite dev server (`npm run dev`, `.env.local` — already
  pre-configured for `moneiro-dev` with `VITE_CAPTCHA_ENABLED=true` and a
  real Turnstile site key) was started locally, and the repo owner
  manually signed in, opened Settings → Delete account, entered the
  password again, typed `DELETE`, and solved the real Turnstile challenge
  themselves, directly in the real `DeleteAccountDialog` UI. This process
  never observed, logged, or handled the CAPTCHA token, the password, or
  the session JWT at any point — verification was done entirely
  afterward, read-only, via service_role queries:
  - the QA household, profile, membership, and its one account are all
    gone;
  - `auth.users`/`auth.sessions` for that user are both gone;
  - the `account_deletion_operations` marker is gone (cascade-deleted
    automatically on the real `auth.admin.deleteUser()` call, exactly as
    7C.2b.1 designed — never an explicit cleanup step);
  - zero `account_deletion_tombstones` rows exist (correct: this QA
    account had no Lemon Squeezy customer/subscription history at all —
    nothing to tombstone; the "PII-free HMAC only" guarantee is trivially
    met by there being nothing to hash);
  - `households`/`auth.users` totals both back to exactly 2 — proving no
    other row anywhere was affected;
  - the pre-existing QA Monthly/QA Annual households are **byte-identical**
    to the pre-etapa baseline (same ids, same `updated_at`, same
    member/account counts, same subscription/billing_customer
    `updated_at`) — confirmed both immediately after the migrations/
    deploys and again after the real deletion;
  - `subscription_webhook_events`/`billing_checkout_intents` totals
    unchanged (16/2) — zero webhook resend, zero checkout-intent side
    effect;
  - `get_logs('edge-function')` shows exactly the expected real calls
    (`account-deletion-status` `POST 200`, `delete-account` `POST 200`,
    plus this etapa's own earlier probes) — method/status/URL/execution-
    time only, zero PII, zero raw body, zero token in any log line.
- **Cleanup**: the dev server was stopped; every temp file that ever held
  the tombstone secret or the remote service_role/API keys was deleted
  immediately after use (never committed, confirmed via `git status`
  showing nothing but the pre-existing untracked `.claude/`).
- **Teste**: none new (activation/verification only — no code, SQL, or
  test file changed). The full local validation suite (lint/typecheck/
  `npm test`/build/`git diff --check`) was re-run clean as part of this
  etapa's own gate.
- **Criterii de acceptare**: met — both new functions are live, JWT-
  protected, CORS-scoped, and a real user, through the real UI, with a
  real password and a real solved CAPTCHA, genuinely and completely
  deleted their account on `moneiro-dev`; zero other function, migration,
  or pre-existing household/row was touched in the process.
- **Riscuri**: this activation is scoped to `moneiro-dev` only; nothing
  here authorizes or implies a production deploy, which would need its
  own separate, explicit authorization. The billing-retention-duration
  decision (§ 8 item 3) remains open and unaffected by this etapa.
- **Rezultat**: one commit, `docs(data): close stage 7 remote deletion
  validation` (documentation only — no code/SQL/test file changed); two
  migrations applied, three functions deployed/redeployed (exactly as
  authorized), one secret configured, one real QA account created and
  fully deleted; zero Lemon Squeezy contact; zero `db push` beyond the
  two authorized migrations; zero frontend/DNS deploy; zero Git push.
- **Dependențe externe**: none.

### Etapa 7C.2e — Migration history reconciliation on moneiro-dev — **EXECUTED, VERIFIED**
- **Scop**: fix the migration-history tracking divergence 7C.2d's own
  entry introduced (see its "Migration-history divergence" note above) —
  bring `supabase migration list --linked` and `db push --linked
  --dry-run` back into genuine agreement with the local
  `supabase/migrations/*.sql` files. Explicitly NOT in scope: any schema,
  data, or function change — the remote schema was already byte-correct;
  only its version-tracking bookkeeping was wrong.
- **Audit before touching anything**: `git log`/`git show --stat` over
  the two commits since the prior HEAD confirmed zero application/schema
  code in either (one was E2E-orchestrator hardening, the other was
  docs-only). `supabase migration list --linked` showed exactly two local
  versions absent from remote (`20260802093606`, `20260803114552`) and
  exactly two remote versions absent from local
  (`20260803202605`, `20260803202747`) — the exact apply-time-vs-file-time
  pair 7C.2d's own entry already predicted, nothing else. `db push
  --linked --dry-run` failed outright with
  `LegacyDbPushMissingLocalError`, itself suggesting the exact repair
  command used below. A read-only schema audit (table/function
  existence, RLS, `EXECUTE`/`SELECT` grants per role, the tombstone-
  before-ledger statement ordering inside `process_lemon_squeezy_webhook`
  via `pg_get_functiondef`, the `pg_cron` job) confirmed the live schema
  already matched the local migrations' own final intended state exactly
  — nothing here was ever a schema problem, only a tracking-table one.
- **Repair executed** — `supabase migration repair --status reverted
  --linked` on the two apply-time versions, then `--status applied
  --linked` on the two real local versions. No other command touched the
  database; `apply_migration` was not used, no SQL was re-executed, no
  `db push` (non-dry-run) or `db pull` ran.
- **Verified after**: `migration list --linked` shows all 37 local
  versions with an identical remote counterpart, zero orphans either
  direction. `db push --linked --dry-run` now reports
  `{"upToDate":true,...}` — zero pending. Every count captured before the
  repair (`households`/`profiles`/`household_members`/`subscriptions`/
  `billing_customers`/`billing_checkout_intents`/
  `subscription_webhook_events`/`account_deletion_tombstones`/
  `account_deletion_operations`/`auth.users`) is identical after. The two
  pre-existing QA households (QA Monthly, QA Annual) are byte-identical
  (same ids, `updated_at`, member/account counts, subscription/billing-
  customer `updated_at`). All 7 Edge Functions kept an identical content
  hash AND `updated_at` — the repair touched only migration
  history tracking, confirmed by every other observable being unchanged.
  `get_advisors` (security) shows the same two pre-existing, unrelated
  findings — zero new.
- **Teste**: none new (tracking-only fix, no code/SQL/schema changed).
  Full local validation suite (lint/typecheck/`npm test`/build/`git diff
  --check`) re-run clean.
- **Criterii de acceptare**: met — local and remote migration history are
  now genuinely, provably aligned (not just "close enough"), `db push`
  works cleanly for this project going forward, and zero schema/data/
  function/secret was touched to get there.
- **Riscuri**: none introduced — `migration repair` only ever edits
  Supabase's own tracking table, never application schema.
- **Rezultat**: one commit, `docs(data): reconcile remote migration
  history` (documentation only). Zero SQL re-executed, zero schema/data
  mutation, zero deploy, zero Lemon Squeezy contact, zero Git push.
- **Dependențe externe**: none.

**Etapa 7 as a whole is now complete on `moneiro-dev`**, with a genuinely
aligned migration history: export (7C.1c) and account deletion (7C.2d)
are both real, deployed, and remote-verified, and 7C.2e closed the one
remaining tracking-table loose end. Nothing in 7C has been deployed to
any production project — none exists yet.

No further subdivision is proposed — four stages already separate
low-risk/additive work (7C.1, the eligibility-gate half of 7C.2a) from the
genuinely high-risk irreversible-action work (7C.2b, plus the still-unstarted
leave-household/ownership-transfer half of 7C.2a) and the user-facing
surface (7C.2c), which is the right granularity given the evidence above.

## 8. Human decisions required before implementation

1. **Export scope**: owner-only (recommended, § 3) or owner+admin?
2. ~~**Billing block policy** (§ 4.B/C): hard-block deletion while a
   subscription is `active`/`past_due`/in a cancelled grace period, or
   allow deletion with an explicit acknowledgment that Lemon Squeezy will
   keep billing separately?~~ **RESOLVED by Etapa 7C.2a's approved
   policy**: hard-block, always — no acknowledgment-and-proceed path was
   approved. `active`/`on_trial`/`past_due`/`paused`-with-Pro, and
   `cancelled` still inside its grace period, all block deletion outright;
   only `free`-resolving plans (including `cancelled` past grace,
   `expired`, `unpaid`, or no subscription at all) are eligible.
3. ~~**Billing retention duration** (§ 5): how long to retain a
   pseudonymized billing record after a household/account deletion, and
   who (support? a scheduled job?) is responsible for eventually purging
   it?~~ **RESOLVED (Etapa 8C.1)**: no pseudonymized billing record is
   retained at all — billing rows (`billing_customers`/`subscriptions`/
   `billing_checkout_intents`) hard-delete with the rest of the household
   (0-day retention), same as every other financial table. The SEPARATE
   PII-free technical tombstone (90 days, § 5) is what actually protects
   against a late Lemon Squeezy webhook — see § 5's own updated entry for
   why that already solves the concern this item was raised for, without
   needing a pseudonymized billing copy.
4. ~~**7C.2a sequencing**: build the leave-household/ownership-transfer
   primitives now, or defer them until a real invite flow is scoped?~~
   **Still open** — unaffected by Etapa 7C.2a's actual (different) scope;
   see § 7's "Leave household & ownership-transfer primitives" entry,
   still entirely unstarted.
5. **Export volume-limit threshold**: an exact row-count/byte-size cap and
   what the fallback experience is when it's hit.
6. ~~**Confirmation-phrase exact UX** (§ 4): household name vs. a fixed
   word like "DELETE", and how "recent" re-authentication needs to be.~~
   **RESOLVED by Etapa 7C.2b's implemented re-authentication contract and
   Etapa 7C.2c's implemented UI**: a 10-minute `amr`-timestamp ceiling
   (`deleteAccountHandler.ts`'s `REAUTH_MAX_AGE_MS`), and a fixed,
   case-sensitive phrase — `DELETE` — never the household name (avoids
   requiring the caller to recall/retype an arbitrary string they didn't
   choose).
7. ~~**Grace-hold vs. immediate delete**: if the billing block can't
   resolve instantly, does the account go into a time-boxed "marked for
   deletion" state, or does it simply hard-block until the user resolves
   billing themselves?~~ **RESOLVED by Etapa 7C.2a's approved policy**:
   hard-block, no grace-hold state — the user is always directed to plan
   management or support, never left in an ambiguous intermediate state.
8. **Whether to also fix, alongside 7C**, the three pre-existing schema
   gaps this audit surfaced incidentally** (§ 2.2: `savings_rate_periods`,
   `statement_transaction_matches`, `reconciliation_items` each missing
   the `forbid_household_change`/immutability trigger their siblings have)
   — unrelated to export/deletion safety, but discovered during this
   audit and worth a deliberate yes/no rather than silent carry-forward.

## Cross-references

- `docs/launch-roadmap.md` § 5 (P0-2, account/household deletion), § 6
  (Decision log items 3-4), § 7 (Etapa 7C.1/7C.2a/7C.2b/7C.2c, superseding
  the single "Etapa 7C" placeholder written during Etapa 7A).
- `docs/billing-architecture.md` — subscription status-mapping table (§ 4.B
  step 1's reference point) and the "no Live Mode/no LS API write beyond
  checkout/portal" constraint this document does not relax.
- `docs/security.md` § 5S.9a — the CSP/Edge-Function-header conventions any
  new export/delete Edge Function should follow.

## 9. Gate 13-c-b — superseding data-lifecycle current state (2026-08-22)

This section supersedes, without deleting, earlier planning statements wherever
they imply a different current Production, retention, OCR, Sentry, or deletion
status. Historical implementation evidence above remains append-only. This is a
technical contract only: it does not establish legal sufficiency or compliance,
and it avoids absolute deletion guarantees.

### 9.1 Demonstrated technical behavior

- Household-scoped application and billing rows follow the implemented
  household/user deletion flow and existing foreign-key cascades described
  above. Deletion is a two-phase saga: Phase 1 prepares the operation, creates
  any required tombstones, and deletes household-scoped data; Phase 2 deletes
  the Supabase Auth user. A Phase 2 failure can leave an
  `account_deletion_operations` marker for a retry, so deletion must not be
  described as universally instantaneous.
- `account_deletion_tombstones` contain only the implemented HMAC-based technical
  identifiers, expire no later than 90 days after creation, and are purged by the
  implemented scheduled process.
- Household export is generated and streamed without a server-side persisted
  copy, within the existing export contract.
- Raw OCR images are not persisted by the backend. Structured receipt data and
  hashes remain subject to the normal household lifecycle; this statement does
  not imply that a future enabled OCR feature has no external network metadata.
- Browser-local session state, language preferences, mapping presets, downloaded
  exports, or other local artifacts can remain on the user's device and may
  require local deletion after the server-side account flow finishes.

### 9.2 Retention not yet finalized

No period is asserted for `subscription_webhook_events`, platform/application
logs, backups, SMTP/Resend records, Lemon Squeezy records, Sentry records, or
failed/incomplete deletion-operation markers beyond the behavior directly
demonstrated above. Their retention, controller/processor treatment, deletion
expectations, and user-facing disclosure require an owner decision, provider
verification, and professional legal review before public launch. A provider's
own retention is not inferred from Moneiro's household cascades.

Sentry is conditional and remains disabled for the future Production
infrastructure until region, retention, Privacy, and CSP decisions are recorded.
OCR remains disabled for the initial launch; if it is enabled later, jsDelivr and
Project Naptha must be documented as static-asset providers and their network
metadata implications reviewed. No retention period is invented for either.

### 9.3 Environment boundary

The canonical existing project is `moneiro-dev`. The Supabase Production project
does not yet exist and is scheduled for Gate 14-a; historical use of names such
as `moneiro-prod` is not evidence of current remote Production state. Gate 13-c-b
does not create a project, contact Supabase remote, apply migrations, deploy
functions, configure providers, enable Sentry/OCR, or change any runtime data.

## 10. Gate 14-a.2 — Production candidate current-state supersession (2026-08-23)

This section supersedes, without deleting, § 9.3 only where that historical
current-state text says `moneiro-prod` did not exist. The separate project does
exist and contains the schema produced by the first 38 repository migrations:
38 application tables and 5 views. Every application table has zero rows;
`auth.users`, Storage buckets, and Storage objects also have count zero.

Seven repository migrations remain unapplied:

1. `20260819140812_ledger_keyset_pagination`
2. `20260819175349_emergency_fund_essential_spend_summary`
3. `20260819215044_transactions_keyset_pagination`
4. `20260820150412_transaction_search`
5. `20260820183500_rpc_money_text_contract`
6. `20260821154425_debt_payments_keyset_pagination`
7. `20260821215621_debt_payment_restore_and_line_lifecycle`

There is no real user or application data requiring transfer or cleanup. The
Free plan provides no automatic backups. No migration may be promoted for real
users before a fresh rehearsal and an explicit rollback decision; future data
remains blocked until the project is upgraded to Pro and the later readiness
gates are complete. This section introduces no new retention period.
