# Moneiro Premium 1.0 — Plan de Product Completion v2

- Status: `ACTIVE` — `OD-022` signed 2026-09-29 (Tiered-B validation, 7 phases,
  checkpoints `C-1`–`C-5`, contract freeze, bundle-delta rule). Gate 33 closed
  under Tiered B at `d817479`; Gate 34 is next.
- Autoritate: ordin direct owner (2026-09-28), docs-only. Nu modifică niciun
  gate existent, nu atinge `gate-queue.md`, `agent-handoff.md`,
  `owner-decisions.md`, `launch-roadmap.md` — acelea intră sub gate-ul `N-0`.
- Numerotarea istorică `33–79` este păstrată exact (OD-021 rămâne valabil).
  Planul v2 reorganizează execuția în **7 faze + 4 gate-uri transversale noi**
  (`R-0`, `R-1`, `N-0`, `F-0`, `W`, `C`), fără să atingă Track B.
- Branch de lucru: `product/local-completion`. HEAD la emitere: `6794925`
  (`fix(ui): make application states truthful`, 2026-08-30).

## 1. Diagnosticul planului vechi (v1): 12 probleme cu dovezi

| # | Problema | Dovada (sistem real, nu memorie) | Impact |
|---|---|---|---|
| P-01 | Gate 33 început dar abandonat necomisat ~29 zile; handoff-ul afirmă fals „Gate 33… nu a început" | `git log --date` (HEAD 2026-08-30, azi 2026-09-28); `git status --porcelain` (13 modificate + 6 noi); `agent-handoff.md` vs `e2e/routing.spec.ts` + `src/components/routing/returnTo.ts` existente necomisat | Stare canonică falsă; risc drift/conflict la reluare |
| P-02 | Autorizare blanket până la Gate 79, zero checkpoint-uri owner (OD-019/020/021) | `gate-queue.md` — toate gate-urile 33–79 `AUTHORIZED_AUTO` | Drift deja produs: verdict inconsistent Gate 22 (`LOCAL_COMPLETE_REMOTE_VALIDATION_DEFERRED`) vs 23+ (`LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`); `removeByGate: Gate 26` ratat, finding-uri vii la Gate 32 |
| P-03 | Zero estimări / timeline — „până când" nu are răspuns în niciun doc | căutare după date în `gate-queue.md` + `product-completion-execplan.md` → nimic | Finanțarea și lansarea nu pot fi planificate |
| P-04 | Gate-urile 44–79 sunt rânduri de o linie, nu contracte (lipsesc allowed paths, acceptanță executabilă, verdicte) | `gate-queue.md:207-244` vs tabelul istoric cu 8 coloane | Neexecutabile ca atare; fiecare va necesita reinterpretare ad-hoc |
| P-05 | `FINAL-REMOTE-VALIDATION` e o prăpastie: 40+ commit-uri locale, zero dovezi remote, merge big-bang în master, costuri necunoscute | OD-020; `gate-queue.md` („to be defined"); `gh run list` eșuează (2026-09-28, HTTP 404 — stare remote neverificabilă) | Dacă integrarea pică, debugging pe 40+ commit-uri odată |
| P-06 | Docs append-only scăpate de sub control (`launch-roadmap.md` ~372 KB, `security.md` ~356 KB); contractul produsului se editează la fiecare gate | dimensiuni fișiere; `git diff docs/premium-product-contract.md` în working tree Gate 33 | Contradicții viitoare; căutare impracticabilă |
| P-07 | Metadata învechite: 3 finding-uri a11y cu `removeByGate: Gate 26` încă vii la Gate 32 | `src/test/a11yBaseline.json` vs checkpoint Gate 32 din execplan | Baseline-ul minte; Gate 37 pornește pe premise false |
| P-08 | Drift de mediu: Node local v26 vs CI Node 22, fără `.nvmrc`; Docker oprit; `supabase/.temp` vechi; `dist/` fără `sw.js` | `node --version`, `docker ps` (daemon oprit), `Test-Path`, listing `dist/` | Reluarea pică înainte să înceapă; artefacte vechi induc în eroare |
| P-09 | Bundle la limită (668,90 KiB vs warning 650 KiB, +15,8% relativ) fără regulă de delta per gate — iar fazele 44–79 *adaugă* cod | `scripts/bundle/bundle-budget-baseline.json` + checkpoint Gate 32 | Gate 74 poate deveni imposibil de închis |
| P-10 | Validare full (ore întregi) × 47 gate-uri, fără tiering; regula one-writer + Supabase/Playwright secvențial face costul strict aditiv | `playwright.config.ts` (6 proiecte), profilele V-FE/V-DB din queue | Costul dominant al planului, nemăsurat și neasumat |
| P-11 | Precondițiile Track B (dovezi aug 2026) vor expira până la finalul Track A; niciun watchdog de re-verificare | prereq-urile Gate 15-b vs calendar faze (§4) | GO-ul tehnic 15-a putrezește în timp |
| P-12 | Găuri de scope: analytics (blocker P1 fără niciun gate), invite-only (limbo perpetuu, OD-016), path Sentry nedefinit, `CURRENCY_BY_LANGUAGE: ro→RON` vs adevărul valutar, boundary-testele AI interzic ce Gate 52 trebuie să construiască | roadmap §5, `src/i18n/config.ts`, `src/features/ai/insightBoundary.test.ts` + `aiSurfaceBoundary.test.ts` | Surprize garantate la gate-urile 44, 52, 71 |

## 2. Principiile v2

1. **Numerotarea 33–79 nu se schimbă.** Se adaugă doar gate-uri transversale cu
   ID-uri noi, fără coliziune (`R-0`, `R-1`, `N-0`, `F-0`, `W-n`, `C-n`).
2. **Niciun gate nou nu mută Producția** și nu atinge Track B. Interdicțiile
   RED din `AGENTS.md` rămân integrale.
3. **Fiecare fază se termină cu checkpoint owner** (`C-1…C-5`): demo al
   livrabilului, micro-decizii, recalibrare velocity. Necesită `OD-022`.
4. **Contractele îngheață**: `premium-product-contract.md`, `security.md`,
   `billing-architecture.md`, `finance-architecture.md` și celelalte docs de
   contract nu se mai editează per gate. Dovada per gate merge exclusiv în
   `product-completion-execplan.md` + anexă la roadmap. Excepție: gate-ul `N-0`
   însuși și gate-uri viitoare cu autorizare explicită de amendament.
5. **Un gate = un commit local**, ca până acum; verdicte unice:
   `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED` (se normalizează și Gate 22
   retroactiv ca mențiune, fără rescriere de istoric).
6. **Orice pauză >7 zile declanșează automat un mini `R-1`** înainte de reluare
   (lecția P-01). Starea handoff-ului se corectează la fiecare reluare.

## 3. Gate-uri transversale noi (definesc, nu execută — execuția e treabă viitoare)

### R-0 — Reluare Gate 33 (V-FE, 1 commit)

- Scope: auditul fiecăruia din cele 19 path-uri murdare la 2026-09-28 contra
  scope-ului Gate 33 („Routes/guards/navigation/page tests and canonical
  docs"). `src/features/displayMode/AdvancedRouteGuard.test.tsx` — dacă e
  material Gate 35, se exclude din commit și rămâne necomisat cu mențiune.
- Apoi: finalizare validare V-FE Gate 33 (matrice deep-link/refresh/back/404 +
  `returnTo`), un commit `fix(routing): complete deep-link contracts`.
- Acceptanță: suita V-FE verde local; verdict
  `LOCAL_GREEN_REMOTE_VALIDATION_DEFERRED`; handoff corectat („Gate 33 început
  la 2026-09-XX, închis la data Y").

### R-1 — Reset mediu (infra locală, commit `chore` separat sau fără commit)

- Docker Desktop pornit, zero containere reziduale; `supabase/.temp` curățat;
  pin Node 22 (`.nvmrc` + câmp `engines` în `package.json`, aliniat cu
  `setup-node: node-version 22` din CI); `npm ci` proaspăt; `dist/` reconstruit
  sau șters (artefactul actual fără `sw.js` nu se folosește ca dovadă);
  `.env.local` prezent dar neatins ca valori.
- Acceptanță: baseline verde (lint + typecheck + build) **înainte** de orice
  edit de feature. Orice eșec aici oprește reluarea — nu se „repară din mers"
  în gate-uri de feature.

### N-0 — Normalizare guvernanță (docs-only, 1 commit)

- Template obligatoriu de record per gate (comandă exactă, exit code, totale
  teste, skip-uri, limitări) — practica informală de până acum devine checklist.
- Verdict unic + corecție metadata: `removeByGate` al celor 3 finding-uri a11y
  → Gate 37 (închidere) / Gate 73 (regresie finală).
- Freeze contracte (§2 pct. 4) + regula bundle-delta: orice gate care crește
  `initialStaticClosureGzip` cu >5 KiB sau `totalAppJsGzip` cu >10 KiB față de
  checkpoint-ul de fază trebuie să justifice în record; altfel STOP.
- Contracte complete pentru gate-urile 44–79 (allowed paths, profil detaliat,
  criterii acceptanță executabile, verdicte) — anexă la `gate-queue.md`,
  fără renumerotare.
- Propunere tiering validare (§6) spre aprobare în `OD-022`.
- Commit: `docs(governance): normalize completion-track contracts`.

### F-0 — Recon finanțare (read-only, fără commit de cod; raport în docs)

- Zero plăți, zero mutări. Doar inventar de costuri: vizibilitate repo
  (public/privat) + estimare minute Actions per run complet (CI 1 job ~10 min +
  E2E 3 shard-uri ~20 min + aux) → cost/lună la frecvența checkpoint-urilor;
  Supabase Pro ($25/lună) + confirmare backup-uri automate + LPP incluse;
  estimare counsel fiscal (Tax, PC-03); total „buget de lansare".
- Livrabil: tabel de buget, nu decizie. Decizia de plată rămâne owner-only,
  gate separat viitor.

### W-n — Watchdog Track B (read-only, la fiecare checkpoint C-n)

- Re-verificare precondiții Gate 15-b: `moneiro-prod` tot prefix 38 migrări,
  zero users/date aplicație/storage, maintenance/503 neschimbat.
- Orice drift → YELLOW, oprește faza următoare până la decizie owner.

### C-n — Checkpoint owner (review, nu gate de cod)

- Demo livrabil fază + record dovadă + micro-decizii + recalibrare velocity
  (§5). Fără aprobare C-n, faza următoare nu începe (amendament la OD-021 —
  vezi `OD-022` draft mai jos).

### OD-022 — SIGNED 2026-09-29 (was draft; canonical decision lives in `owner-decisions.md`)

> OD-022 — Planul v2 împarte execuția 33–79 în 7 faze cu checkpoint-uri
> owner C-1…C-5. Gate-urile rămân `AUTHORIZED_AUTO` în interiorul fazei, dar
> trecerea la faza următoare necesită C-n verde. Se adoptă tiering-ul de
> validare ales (§6), regula bundle-delta (N-0) și freeze-ul contractelor.
> OD-019/020/021 rămân valabile în rest.

## 4. Cele 7 faze — tot ce trebuie implementat

### Faza 1 — Hardening existent (gate-uri 33–43)

| Gate | Scope (neschimbat din queue) | Profil |
|---|---|---|
| 33 | deep-link/refresh/back/404 + eliminare flag-uri | V-FE |
| 34 | zero ISO brut, formatare locale/timezone centralizată | V-FE |
| 35 | paritate Simple/Advanced pe Documents/Reports/AI | V-FE |
| 36 | responsive 320–1440, reflow 200%, touch targets | V-FE |
| 37 | **închide cele 3 finding-uri a11y Onboarding** (metadata corectată în N-0) | V-FE |
| 38 | paritate RO/EN, pseudo-RTL, plurale | V-FE |
| 39 | PWA install/offline/update/cache determinist | V-FE |
| 40 | dead code, cast-uri temporare, plafoane query, bundle | V-FE |
| 41 | audit local RLS/RPC/securitate (doar findings repo-authoritative) | V-DB |
| 42 | regresie export/deletion/retenție/billing Test Mode | V-DB |
| 43 | rucsac fresh-local + walkthrough complet (checkpoint istoric Track A) | V-DB |

- **C-1 (GREEN 2026-09-29, OD-023)**: analytics → new gate `AN-1`
  (privacy-safe implementation, Phase 2 after Gate 46 — decided FOR
  implementation, not deferral); `CURRENCY_BY_LANGUAGE` (ro→RON) stays,
  audited as-is by Gate 44.
- Estimare: P50 12 zile-agent / P90 25.

### Faza 2 — Adevăr valutar (44–46 + AN-1)

- 44: audit sursă-de-adevăr (ownership valută, conversii, rotunjiri, date,
  agregate) + fixtures executabile + findings. STOP la orice formulă nouă de
  business (decizie owner).
- 45: remedieri dovedite local, zecimale exacte, separare valutară, pgTAP/wire,
  rollback.
- 46: UI/rapoarte/exporturi truthful (V-FE), fără FX provider, fără advice.
- AN-1: analytics privacy-safe (după 46): audit opțiuni, alegerea owner-ului
  în gate, implementare, dovadă no-PII/no-third-party-exfiltration.
- C-2: doar recalibrare. Estimare: P50 4 / P90 8.

### Faza 3 — Tax Organizer draft-safe (47–51)

- 47: framework versionat + registry surse imuabile + flag-uri draft (V-DB).
- 48: pack-uri draft MD/RO, fixtures, proveniență, stări missing-source —
  **non-effective, fără filing claim** (V-DB).
- 49: workflow determinist classify/review/override/unknown cu audit (V-DB).
- 50: manifest export contabil versionat + audit trail reproductibil, fără
  transmisie externă (V-DB).
- 51: labels draft, consimțământ, explicabilitate, a11y, closure locală (V-FE).
- **C-3 decide**: buget counsel fiscal? Fără el, conținutul jurisdicțional
  rămâne `AWAITING_OWNER_LEGAL` pe termen nedefinit — asumat explicit, nu
  implicit. Livrabil obligatoriu al fazei: **pachetul de întrebări pentru
  counsel** (PC-03 devine acționabil).
- Estimare: P50 6 / P90 12.

### Faza 4 — AI provider-neutral (52–58)

- 52: adaptoare + context mărginit + zero network default. **Include obligatoriu
  amendarea `insightBoundary.test.ts` / `aiSurfaceBoundary.test.ts`** (altfel
  pică legitim — P-12).
- 53: consimțământ explicit, allowlists, redacție, ștergere locală, fără
  telemetrie ascunsă.
- 54: explicații tranzacții/bugete grounded, cu surse și incertitudine.
- 55: unusual-spend determinist, explicabil (V-DB), fără scoring.
- 56: scenarii obiective/economii/datorii, fără formule noi de recomandare.
- 57: orchestrare AI/Documents/OCR/Tax provider-neutral, fallback manual.
- 58: golden evals, injection/leak, grounding, no-mutation proof.
- C-4: recalibrare. Estimare: P50 8 / P90 16.

### Faza 5 — Voice / reminders / automations (59–62)

- 59–60: captură vocală locală + fallback manual/tastat; review-before-apply,
  cancel, ambiguitate — zero mutație silențioasă. Include revizuirea
  `Permissions-Policy: microphone=()` din `public/_headers`.
- 61: reminders locale (permisiuni, timezone, dismiss/snooze), fără provider
  push/email/SMS.
- 62: automări locale reviewabile (dry-run, audit log, idempotență) (V-DB),
  fără mutație financiară nesupravegheată.
- Estimare: P50 4 / P90 9. (C-5 acoperă fazele 5–7 la final; faza 5 mică nu
  cere checkpoint separat.)

### Faza 6 — Locale (63–69)

- **63 ÎNTÂI, obligatoriu ca tooling**: rezolvare PC-05 (mapare BCP-47: NO,
  es-419, variante AR/ZH), contract fallback/lazy-load/completitudine/pseudo +
  **checker automat de completitudine dicționare**. Fără el, gate-urile 64–67
  nu sunt validabile → STOP.
- 64: DE/FR/IT/NL/DA/FI/SV/NO. 65: PT-PT/PT-BR/ES-ES/ES-419. 66: AR/HE, bidi,
  layout oglindit. 67: JA/KO/ZH/HI/BN/ID (font/fallback). Traducerile
  legale/effective rămân draft-safe.
- 68: formate numerice/valutare/date/plural/timezone (banii exacți neschimbați).
- 69: QA lingvistic + pseudo + RTL + a11y + 200%.
- Estimare: P50 10 / P90 20 (~345 fișiere dicționar — volumul e cifre, nu
  presupunere).

### Faza 7 — Închidere (70–79)

- 70–75: matrici finale de regresie (auth/onboarding/roluri; settings/billing
  Test Mode; PWA; a11y; responsive/bundle; securitate/lifecycle) — V-DB unde e
  cazul.
- 76: E2E sintetic cross-feature (fără users/date reale, provideri, plăți).
- 77: audit release-candidate + inventar findings. 78: remediere DOAR findings
  77. 79: acceptanță locală finală + handoff deferred-work.
- **C-5 final decide**: finanțarea (pe baza F-0), invite-only
  (implementat / blocat / abandonat — iese din limbo), path Sentry, ordinul
  Track B.
- Estimare: P50 12 / P90 24.

## 5. Timeline („până când") — model cu recalibrare

- Calibrare istorică (sistem real): 13 gate-uri / 2 zile la vârf (24–25 aug
  2026, gate-uri mici/medii); Gate 32 = 5 zile (gate mare); apoi 29 zile pauză
  (lecția P-01 → regula R-1).
- **Total: P50 ≈ 58 zile-agent (~12 săptămâni), P90 ≈ 117 zile-agent
  (~24 săptămâni), la 1 agent secvențial** (regula one-writer + interdicția de
  concurență Supabase/Playwright o impun matematic).
- Latența owner-ului la C-1…C-5 este în afara estimării și este variabila
  dominantă. Interval onest comunicat: **3–6 luni calendaristice** până la
  Gate 79, presupunând reluare imediată și fără pauze >7 zile.
- Regula de recalibrare: la fiecare C-n, velocity reală (gate-uri/zi pe fază)
  rescrie P50/P90 fazelor rămase în acest document (amendament N-n minor,
  fără gate nou).

## 6. Validare — tiering (tradeoff, se alege la OD-022)

- **Opțiunea A (status quo v1)**: profil complet per gate. Rigoare maximă,
  ~2–5h wall-clock per gate → ~150–250h doar validare pe 47 gate-uri.
- **Opțiunea B (recomandată)**: targeted + smoke per gate (unit/component +
  build + diff-check + spec-urile atinse), **profil complet la fiecare
  checkpoint de fază + la toate gate-urile V-DB**. ~40% mai ieftin, aceeași
  acoperire la granițele care contează (faze, migrări, securitate).
- Zero retry-uri ascunse și zero clasificare flaky rămân obligatorii în ambele
  variante (YELLOW la primul retry — regulă neschimbată).

## 7. După Gate 79 — Track B (scope neschimbat, proces nou)

1. `F-0` produce bugetul (deja făcut în v2, se reîmprospătează dacă trece
   >60 zile).
2. Owner finanțează (gate separat, plată owner-controlled) →
   `FINAL-REMOTE-VALIDATION`: integrare unică `product/local-completion` →
   master, CI/E2E exact-SHA. Dacă pică, reparația se face pe branch dedicat,
   nu prin redeschiderea gate-urilor închise.
3. Re-verificare PROASPĂTĂ a precondițiilor 15-b (watchdog W final, nu dovezi
   din aug 2026) → 15-b (owner-authorized) → 16–19.
4. Poarta de decizie invite-only + activarea Sentry (DSN prod + `connect-src`)
   intră în C-5, nu mai devreme.

## 8. Riscuri reziduale asumate explicit

- Bundle-ul poate forța redesign la Gate 74; regula delta din N-0 îl face
  vizibil din Faza 1, nu surpriză la final.
- Taxa fără counsel rămâne draft (C-3 o asumă, nu o ascunde).
- 345 fișiere i18n cer disciplină de tooling — Faza 6 e secvențializată ca
  atare (63-blocant).
- `gh run list` eșuează la emitere (HTTP 404) — dovada remote CI/E2E pentru
  SHA-uri vechi este neverificabilă din CLI; face parte din motivația F-0.
- Orice finding de securitate nou în timpul fazelor → YELLOW global, oprește
  faza (regulă neschimbată din `AGENTS.md`).

## 9. Ordinea de execuție la aprobare (binding după OD-022)

`R-1` (mediu verde) → `R-0` (închide Gate 33, 1 commit) → `N-0` (guvernanța v2,
1 commit) → `F-0` (bugetul) → Faza 1 (33–43) → C-1 → Faza 2 → … → C-5.
Niciun rând de feature nou înainte ca mediul (R-1) și contractele (N-0) să fie
verzi. Staging literal pe path-uri, fără amend/rebase/force-push, fără
atingere `master`, `.env*`, `dist`, `supabase/.temp`, `.claude`.

## Anexă A — Audit inițial R-0 (cele 19 path-uri murdare la 2026-09-28)

Modificate (13): `docs/premium-product-contract.md`,
`src/app/devRoutesIsolation.test.ts`, `src/app/routes.test.tsx`,
`src/components/routing/guards.test.tsx`, `src/components/routing/guards.tsx`,
`src/features/common/NotFoundPage.tsx`, `src/features/dev/todayFixtures.ts`,
`src/features/onboarding/OnboardingPage.tsx`,
`src/features/today/TodayDashboard.test.tsx`,
`src/features/today/TodayDashboard.tsx`, `src/features/today/TodayPage.tsx`,
`src/features/today/components/ShortcutsCard.tsx`, `src/test/a11yToday.test.tsx`.
Noi (6): `e2e/routing.spec.ts`, `src/components/routing/returnTo.test.ts`,
`src/components/routing/returnTo.ts`, `src/features/common/NotFoundPage.test.tsx`,
`src/features/displayMode/AdvancedRouteGuard.test.tsx` (candidat excludere —
verificare în R-0), `.claude/` (pre-existent, protejat, nu se atinge).

## Anexă B — Template de record per gate (obligatoriu din N-0)

Comenzi exacte + exit code-uri; totale (Vitest files/tests, script tests, a11y,
Playwright passes/skips, pgTAP, wire); capturi revizuite (viewport-uri);
delta bundle (`initialStaticClosure`, `totalAppJs` vs checkpoint fază);
limitări și retry-uri (zero ascunse); boundary-uri atinse vs deferate; următoarea
dependență. Un gate fără record complet nu primește verdict verde.

## Anexă C — Buget de lansare (F-0, 2026-09-29, read-only, zero plăți)

Bazat pe workflow-uri reale + prețuri publice (de confirmat la plată).

| # | Element | Cost / detalii | Status |
|---|---|---|---|
| 1 | GitHub Actions, run auto (push master / PR): CI 1 job (cap 10 min) + E2E 3 shard-uri (cap 30 min, real ~15–20 min conform comentariilor) + CAPTCHA-stub (cap 20 min) | ~72 min ubuntu/run ≈ **~$0,58/run dacă repo privat**, **$0 dacă public**; quota gratuită 2000 min/lună ≈ 27 run-uri | Calculat, neconfirmat remote |
| 2 | Workflows manuale (cost zero automat): `supabase-local` (cap 45 min), `cloudflare-pages` (cap 15 min, 5 guard-uri + frază de confirmare) | $0 până la dispatch owner | Prin design sigure |
| 3 | **Constatare blocantă**: API-ul GitHub nu rezolvă repo-ul (`Could not resolve to a Repository with the name 'Parabellum333/moneiro-next'`; `runs` → 404). Refuzul CI (OD-020) **nu e explicat de cost** (banal) — cauze probabile: spending limit $0 / fără metodă de plată, Actions dezactivat, token fără acces, sau problemă de cont/vizibilitate | **Necesită verificare owner** (acces, vizibilitate repo, billing GitHub) — nu e rezolvabil read-only de aici |
| 4 | Supabase Pro (preț public): **$25/lună** — backup-uri automate + Leaked Password Protection incluse = precondiții 15-b/16–19 | De confirmat la upgrade (owner-controlled) |
| 5 | Counsel fiscal MD/RO (PC-03): **NECUNOSCUT** | Input owner la C-3; fără el Taxa rămâne draft |
| 6 | Altele: domeniu `moneiro.app` (existent, costuri curente în afara scope-ului); Sentry plan Developer Free $0 (deja testat); comisioane Lemon Squeezy Live la activare | Parțial cunoscute |
| 7 | **Total estimat lansare (fără counsel)**: ~$25/lună + ~$0–5 Actions/lună | Decizie owner la C-5 / FINAL-REMOTE-VALIDATION |

Concluzie F-0: blocajul remote nu e financiar ci de acces/configurare (pct. 3) —
se rezolvă cu o sesiune owner, nu cu buget. Bugetul real de lansare e dominat
de Supabase Pro + counsel, nu de CI.
