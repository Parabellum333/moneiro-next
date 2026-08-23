# Claude adapter

`AGENTS.md` is the canonical operating contract. Before acting, read it plus
`docs/agent-handoff.md`, `docs/gate-queue.md`, and
`docs/owner-decisions.md`. Conversation memory is not authority.

Follow the same one-writer and GREEN/YELLOW/RED rules. Never inspect, create, or
modify `.claude` content. Never continue another agent's diff until it has been
audited and classified against the active gate. If this adapter conflicts with
`AGENTS.md`, `AGENTS.md` wins.
