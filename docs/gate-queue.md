# Moneiro gate queue

This is the only source for the next permitted action. State changes require the
active gate's authorized handoff update. There is no active gate at this
committed Phase-A checkpoint.

## Gate 14-a.3

- ID: `14-a.3`
- Title: Durable Agent Autopilot
- State: `COMPLETE`
- Autonomy: GREEN, Master Batch 1 owner authorization
- Prerequisites: Gate 14-a closed; canonical preflight clean
- Scope: install the root agent contract, adapters, handoff, queue, decisions,
  and append-only roadmap entry
- Allowed mutations: the six Phase-A paths only; literal staging, exact commit,
  normal push, CI/E2E monitoring
- Forbidden mutations: application/database/provider/remote configuration
- Stop conditions: any global YELLOW or RED condition in `AGENTS.md`
- Validation: structural contract checks plus full repository validation,
  exact-SHA CI and E2E
- Commit: `chore(agent): establish durable Moneiro autopilot`
- Verdict: complete only when commit, push, CI, and E2E are green
- Next: Gate 14-b-a

## Gate 14-b-a

- ID: `14-b-a`
- Title: Production configuration read-only audit
- State: `AUTHORIZED_AUTO`
- Autonomy: GREEN read-only
- Prerequisites: Gate 14-a.3 commit/push and exact-SHA CI/E2E success
- Scope: GitHub Environment, Supabase Auth/Edge/secret-name/SMTP,
  Cloudflare, Sentry, Lemon Squeezy, and legal/product-flag inventory
- Allowed mutations: none; read-only interfaces and report only
- Forbidden mutations: every remote/configuration/secret/provider/deploy action
- Stop conditions: unexpected Production state, target mismatch, unsafe config,
  Live billing evidence, security-critical finding, or rehearsal-safety unknown
- Validation: current evidence classified READY, EXPECTED-BLOCKED-FREE,
  MISSING, TEST/DEV, UNKNOWN, or UNSAFE; zero values and zero mutation
- Commit: none during the audit
- Verdict: complete read-only report or STOP on first YELLOW/RED
- Next: Gate 15-a if GREEN; otherwise owner decision

## Gate 15-a

- ID: `15-a`
- Title: Fresh 45-migration and 38-to-45 local rehearsal
- State: `AUTHORIZED_AUTO`
- Autonomy: GREEN local-only
- Prerequisites: Gate 14-b-a GREEN; Docker/Supabase isolated; clean repository
- Scope: fresh 45 apply, realistic 38-to-45 upgrade, synthetic data invariants,
  database/application validation, risk measurement, and local rollback rehearsal
- Allowed mutations: temporary local Docker/Supabase state and artifacts outside
  the repository
- Forbidden mutations: remote contact/mutation, committed migration edits,
  generated tracked changes, real data, or concurrent Playwright
- Stop conditions: any migration/prefix/schema/type/data/security/rollback
  failure, unmeasurable material risk, unexpected repo change, or remote contact
- Validation: migration count/order, pgTAP, wire, types, lint/advisors, exact
  money/RLS/functions/generated columns, EXPLAIN, rollback, full app validation
- Commit: none during rehearsal; successful results enter the Phase-D docs commit
- Verdict: GO or NO-GO for Gate 15-b
- Next: final batch handoff update if GREEN

## Gate 14-b-b

- ID: `14-b-b`
- Title: Production secrets and provider configuration
- State: `AWAITING_OWNER`
- Autonomy: RED
- Prerequisites: Gate 14-b-a report and explicit owner scope/credential entry
- Scope: only the exact missing configuration approved after the audit
- Allowed mutations: none until separately authorized
- Forbidden mutations: automatic secret/provider/billing/deploy changes
- Stop conditions: absent explicit owner authorization or any scope mismatch
- Validation: to be defined by the owner-approved gate
- Commit: not authorized
- Verdict: awaiting owner
- Next: owner decision

## Gate 15-b

- ID: `15-b`
- Title: Seven Production migrations
- State: `AWAITING_OWNER`
- Autonomy: RED
- Prerequisites: Gate 15-a GO, Pro/readiness decision, rollback decision,
  maintenance window, fresh Production re-audit, and explicit owner approval
- Scope: the seven known pending Production migrations only
- Allowed mutations: none until separately authorized
- Forbidden mutations: automatic Production SQL, repair, link, push, or retry
- Stop conditions: absent owner authorization or any changed precondition
- Validation: to be defined by the owner-approved Production gate
- Commit: not authorized
- Verdict: awaiting owner
- Next: owner decision

## Gates 16–19

- ID: `16–19`
- Title: Live billing, deploy, DNS, rollback/smoke tests, and launch
- State: `BLOCKED`
- Autonomy: RED / AWAITING_OWNER
- Prerequisites: legal entity/review, Pro protections, successful Production
  migration gate, provider credentials, and gate-specific owner approvals
- Scope: not authorized by Master Batch 1
- Allowed mutations: none
- Forbidden mutations: Live billing, deploy, DNS, real users/data, or launch
- Stop conditions: always stop until a dedicated owner gate exists
- Validation: gate-specific, not yet authorized
- Commit: not authorized
- Verdict: blocked/awaiting owner
- Next: owner decision
