# AVOREL — Master Development Plan 2027

**Domeniu ales:** avorel.site
**Produs:** AVOREL Financial OS — The art of wealth.
**Versiune document:** 1.1 | **Data:** 2027-01-02
**Stare:** PROPOSED / DOCUMENTATION ONLY — nu autorizează execuția etapelor, un deploy, achiziții sau modificări de infrastructură.
**Repository de referință:** Parabellum333/moneiro-next | **Bază de documentare:** master @ c1b8c247ef4b05233abb1c9560228fee81730716.

## Cuprins

1. Viziune, scop și poziționare
2. Analiza concurenței și decizii de produs
3. Sisteme funcționale și experiențe principale
4. Diferențiatori și reguli financiare
5. Design system AVOREL Horizon
6. Arhitectură și contracte
7. Roadmap executabil S00–S20
8. Quality gates, riscuri și lansare
9. Model comercial, metrici și decizii deschise
10. Reguli de lucru și registru de progres

---

## 1. Viziune, scop și poziționare

AVOREL este un sistem personal de gestionare financiară: utilizatorul înțelege câți bani are, ce obligații urmează, ce poate cheltui în contextul planului său și impactul posibil al unei decizii. Conturile, bugetele, documentele, obiectivele și AI-ul se leagă printr-un motor financiar verificabil.

- Public principal: persoane fizice, familii, tineri profesioniști și utilizatori cu venituri variabile. Freelanceri pot organiza date personale, dar contabilitatea de firmă nu intră în prima versiune.
- Piețe inițiale propuse: Moldova și România (RO/EN prioritar; limba, țara și moneda sunt independente). Extinderea internațională vine după verificarea cererii.
- Principii: claritate înaintea complexității; local/offline unde este sigur; date portabile; acțiuni confirmate; fără scoruri inventate, solduri demo prezentate ca reale sau promisiuni de profit.
- Nu este bancă, broker, furnizor de credite, aplicație de tranzacționare sau serviciu de depunere automată a declarațiilor. Nu transferă bani și nu păstrează credențiale bancare.
- Brand ales de proprietar: AVOREL, avorel.site. Domeniul este o alegere, nu dovada înregistrării sau a drepturilor asupra mărcii. Migrarea domeniului și verificarea mărcii sunt gate-uri separate.

### Situația de plecare (nu presupune că totul funcționează în producție)

- Proiectul Moneiro Next are arhitectură React/TypeScript/Vite, Supabase, PWA, testare Vitest/Playwright și istoric de gate-uri.
- La citirea documentației, au existat module core și extensii testate local, inclusiv Tax Organizer, AI independent de furnizor, voce, reminders, automatizări și locale, unele fără integrare completă în UI.
- În GitHub, master a fost observat la SHA-ul indicat în antet, cu CI și E2E de push reușite. Acesta este un fapt punctual, nu garanția stării curente de producție și nici certificarea funcțiilor noi.
- Un checkout vechi, Moneiro/SaveFlow, este distinct de Moneiro Next. S01 verifică toate sursele înaintea oricărei migrări; nu suprascrie și nu șterge proiectele existente.
- Documentele AGENTS.md, gate-queue.md, agent-handoff.md, owner-decisions.md și restricțiile de producție existente rămân valabile. Acest plan este o propunere suplimentară, nu un override. S01 trebuie să reconcilieze starea reală și să obțină aprobarea noului track înainte de editarea aplicației.

## 2. Analiza concurenței: ce studiem și ce adaptăm

Surse: documentație publică și README-uri analizate. Nu s-au executat integral produsele concurente; funcțiile declarate sunt punct de pornire, nu audit independent. Nu se copiază interfețe, texte, active sau implementări proprietare. Reutilizarea codului necesită analiză de licență și aprobare separată; altfel implementare originală.

| Referință | Punct forte observat | Decizie AVOREL | Limită / diferențiere |
|---|---|---|---|
| [Morchis](https://github.com/lucasfmujica/morchis) | Familie, simularea cumpărăturilor, OCR, AI, PWA | Family Space, Purchase Preview, bonuri pe linii | Spații distincte și permisiuni granulare; confirmare înainte de scriere |
| [MoneyMatter](https://github.com/letehaha/moneymatter) | Import multiformat, patrimoniu, partajare și MCP | Import cu previzualizare, patrimoniu și API controlat | Fără conectare bancară directă în v1; grafic de evidențe și locale |
| [Kuber](https://github.com/t-dhruv/Kuber) | Raportare unificată, audit, AI configurabil | Motor de rapoarte, Security Center, contract comun AI | SaaS multi-tenant și onboarding simplu; drepturi pe spațiu |
| [Open Net Worth](https://github.com/open-net-worth-ai/open-net-worth) | Unelte AI, permisiuni și automatizări, simulări | AI Core, Action Preview, briefinguri opționale | Nu execută plăți, ordine de broker sau scrieri autonome |
| [Sure](https://github.com/we-promise/sure) | Vedere consolidată, clienți multipli și AI | Today, un singur ledger și API coerent | UX rafinat, lansare comercială graduală; nu repetăm complexitatea prematură |
| [Wealthfolio](https://github.com/wealthfolio/wealthfolio) | Local-first, patrimoniu, extensii și obiective | Wealth, export, offline, portabilitate | Date personale și obiective unite cu facturi/documente |
| [Actual Budget](https://github.com/actualbudget/actual) | Reconciliere, reguli, bugete și sync | Import idempotent, reconciliere, bugete robuste | Explicații complete; fără mutații ascunse |
| [Cashew](https://github.com/jameskokoska/Cashew) | Înregistrare mobilă rapidă, perioade flexibile | Quick Add, template-uri, bugete pe perioade | Design original, accesibil, nu copiem UI Material You |
| [Firefly III](https://github.com/firefly-iii/firefly-iii) | Categorii, reguli, evidență și rapoarte | Integritatea tranzacțiilor și analiza fluxului | UX mai simplu și corectitudine verificabilă |
| [FinanceOS](https://github.com/onierahman/personal-finance-platform) | OCR, import și PWA | Import Review Inbox | Licența trebuie verificată; analizăm numai ideile, nu copiem cod |
| [Sona](https://github.com/NicolaiSchmid/sona) | Dovadă documentară, reconciliere și export fiscal | Evidence Graph, Tax Organizer | Pachete jurisdicționale draft până la review uman; fără depunere |
| [Ledger Noir](https://github.com/fblazt/rn-ledger-noir) | SQLite mobil și Supabase sync | Contracte de stocare locală, coadă de sync | Conflict explicit, separare a datelor, politică de recuperare |

### Întrebări de validare pentru S01

Pentru fiecare idee: este deja implementată? există import real într-o rută? are teste? necesită migrare? cine poate citi/scrie? cât costă și în cât timp aduce valoare? care este alternativa simplă? Clasificare: KEEP / FINISH / REFACTOR / NEW / DEFER / REJECT. Nu reconstruim o funcție sănătoasă pentru că este rebranduită.

## 3. Ecosistemul funcțional: 15 sisteme

| Sistem | Rol | Prioritate |
|---|---|---|
| Today | Rezumat, priorități, safe-to-spend și următoarele scadențe | P0 |
| Money | Conturi, tranzacții, transferuri, categorii și reconciliere | P0 |
| Budget | Limite, reguli și alocări, report opțional | P0 |
| Bills | Facturi, recurențe, abonamente, calendar | P0 |
| Debt | Împrumuturi personale, simulări de rambursare | P0 |
| Goals | Economii, obiective, călătorii și contribuții | P0 |
| Wealth | Active, pasive, patrimoniu și evaluări trasabile | P2 |
| Future | Cash-flow și scenarii Digital Twin | P1 |
| Vault | Bonuri, garanții, documente și Evidence Graph | P1 |
| Tax | Organizare fiscală, clasificări draft și export contabil | P2 |
| Family | Spații comune și acces la conturi selectate | P1 |
| AI | Explicații grounded, instrumente și automatizare controlată | P1 |
| Insights | Rapoarte, tendințe și comparații | P0 |
| Connect | Import/export, sincronizare opțională, integrare controlată | P0 |
| Security | Confidențialitate, audit, sesiuni și recuperare | P0 |

P0 = obligatoriu înainte de beta core; P1 = diferențiere înainte de extindere comercială; P2 = după validarea utilizatorilor și a condițiilor relevante.

### Navigare

Nu afișăm toate cele 15 sisteme ca tab-uri. Propunere mobilă: Today, Money, +, Plans, AI. Plans grupează Budget, Bills, Debt, Goals și Future. Vault, Reports, Family, Wealth, Tax, Security, Settings și Help sunt accesibile contextual sau din meniul secundar, în funcție de modul și planul activ. Desktop: sidebar grupat + zonă de conținut + panou contextual opțional. Păstrăm contractele de navigare existente până la aprobarea explicită a redesignului.

### Fluxuri de utilizator (minimum viabil)

- Utilizator nou: alege limba și moneda, creează un cont sau folosește modul local dacă este disponibil, introduce/importă prima tranzacție și vede un sold explicat.
- Înregistrare: sumă → cont → categorie → dată → confirmare. Țintă orientativă: cheltuială simplă în sub 10 secunde după onboarding.
- Import: upload autorizat → mapare → previzualizare → dubluri → confirmare → raport de import și rollback controlat.
- Planificare: selectează scadențe și obiective → verifică safe-to-spend → compară un scenariu fără scriere → salvează scenariul opțional.
- Document: scanare → extragere câmpuri → corectare → asociere → salvare → garanție/reminder opțional.
- AI: întrebare → surse și ipoteze → răspuns → eventual propunere de acțiune → confirmare → rezultat/audit.
- Familie: invitație → acceptare → acces explicit pe rol și resursă → revocare fără scurgere de date.
- Ieșire: export complet datelor proprii, revocarea integrărilor și ștergerea contului conform politicii validate.

Roluri: owner, admin, member, viewer; permisiuni specifice resursei. Moderator/admin operațional nu primește implicit acces la finanțele personale.

## 4. Diferențiatori și reguli financiare

### D1 — Safe-to-Spend Explainable
Sumă disponibilă calculată din fondurile eligibile minus obligații, contribuții planificate neacoperite și rezervă, conform contractului monetar existent, fără deduceri duble. Afișează data/moneda, filtrele, soldul confirmat vs estimat, scadențele și simulările. Dacă date esențiale lipsesc, arată „date insuficiente”, nu o sumă fictivă. Exemplu sintetic: 20.000 - 8.000 - 4.000 - 2.000 = 6.000 MDL. Formula de producție se aprobă numai după audit.

### D2 — Financial Digital Twin
Scenarii fără mutații: cumpărare, venit variabil, cheltuială neprevăzută, schimbarea datei unui venit sau rambursare. Comparație bază vs scenariu, ipoteze explicit editabile, impact pe luni, lichiditate și obiective, intervale/limitări. Nicio predicție garantată, recomandare personalizată de investiție sau ordin financiar.

### D3 — Evidence Graph & Financial Memory
Leagă documente de tranzacții, comerciant, linii de bon, produse, garanții și metadate fiscale. Proveniență explicită pentru câmpuri OCR (sursă, moment, confidence, verificator), corecție umană, versiuni și export. Documentele și sumele originale nu sunt schimbate silențios. Price Memory compară prețurile înregistrate numai când unitățile/monedele sunt comparabile. Nu pretinde cunoașterea prețurilor din piață fără sursă.

### D4 — Financial Time & Goal Collision
Prezintă costul echivalent în ore pe baza venitului net și orelor introduse voluntar; exemplu: 3.500 / (15.000 / 160) = 37,33 ore. Nu este cost de oportunitate complet. Identifică alocări suprapuse pe baza aceleiași surse de economii; utilizatorul decide ce modifică.

### D5 — AI Core (orchestrare, nu 10 servicii)
Specializări logice: analist, buget, datorii, obiective, prognoze, documente, tax, recurențe, wealth, privacy. Inițial un singur orchestrator, tool registry și provider adapter, nu zece modele plătite simultan. Calculele provin din motor determinist; răspunsuri cu surse și interval; lipsurile sunt declarate. Tool scopes: read_only, proposal, approved_write; orice scriere financiară necesită confirmare exactă, revalidare, audit și idempotency key. Fără plăți, tranzacții bancare, broker trades, depuneri fiscale, PII către furnizor fără consimțământ sau date cross-tenant. Inbox de propuneri, dry-run și anulare compensatorie unde este posibil. Prompt injection din documente este tratat ca input neîncrezător.

### D6 — Country Intelligence & Trust Layer
Țara, limba, moneda, datele și fusul orar distincte. MD/RO: pack-uri versionate cu sursă, dată efectivă, asumpții, status draft/reviewed/approved, istoric și reguli de afișare. Tax este organizer, nu consultanță sau depunere fiscală. Data Confidence arată sursa, vechimea, lacunele și reconcilierea datelor; niciun scor opac.

### D7 — Family & Private Spaces
Spații personale și comune, cheltuieli partajate, procent/sumă, decontări înregistrate, vizibilitate explicită pe cont, viewer read-only, revocare și export pe drepturile reale. Fără acces implicit la conturi personale și fără transfer real de bani.

### Backlog diferențiator
Subscription Radar (detectare și confirmare), Financial Calendar, Life Events, Weekly Money Review, Money Map, Financial Inbox, Emergency Mode, Travel Mode, Privacy Mode. Fiecare se leagă de un sistem și un criteriu de acceptare; nu este microserviciu separat.

## 5. Design system AVOREL Horizon

Identitate: premium, calmă, memorabilă; wordmark AVOREL, logo original, fără imitarea aplicațiilor existente. Slogan propus: The art of wealth. Verificarea mărcii și a sloganului înainte de lansare. Interfețe Light/Dark și Privacy Mode.

| Token conceptual | Valoare propusă |
|---|---|
| Midnight Navy | #0B1220 |
| Cloud White | #F7F9FC |
| Emerald | #10B981 (utilizare semantică, contrast verificat) |
| Electric Blue | #4169E1 |
| Graphite | #64748B |
| Amber | #F59E0B |
| Gold (brand) | #D4B980 (accent de identitate; nu cod unic de stare) |
| Tipografie | Plus Jakarta Sans + Inter, cifre tabulare |
| Spațiere | Sistem 4/8 px; raze 12–18 px; dimensiuni adaptive |
| Accesibilitate | 44 px ținte mobile unde posibil, focus vizibil, contrast, text scalabil |

- Dashboard: o singură cifră principală (Safe-to-Spend) cu explicație; blocuri Venituri/Obligații; scadențe; progres obiective; AI insight verificabil; activitate recentă. Fără badge-uri decorative sau date fabricate.
- Money: conturi, ledger, filtre, căutare, stări distincte de pending/cleared/reconciled; quick-add ușor de accesat.
- Plans: calendar de plăți, bugete, obiective, datorii și simulator cu baseline vs scenariu.
- Vault: captură, review, document, conexiuni și garanție; stări upload/eroare și permisiuni.
- AI: răspunsuri scurte cu drill-down către sursele autorizate, confirmări vizuale ale schimbărilor.
- Simple/Advanced: aceeași bază financiară, nivel diferit de detaliu; nu ascundem riscuri sau date prin modul simplu.
- Stări obligatorii: loading, empty, error/retry, offline, stale, conflict, read-only, upgrade neînșelător, zero data.
- Verificare design: ecrane 360, 390, 768, 1024 și 1440 px; tastatură, reader, RTL, 200% text; grafic cu legendă și alternative textuale, culoarea nu este singurul semnal. Revizuire vizuală pe toate ecranele cheie.

## 6. Arhitectură și contracte

Păstrăm React + TypeScript strict + Vite și Supabase/Postgres/Edge Functions, TanStack Query, componente și token-uri, Vitest/Playwright/pgTAP, GitHub Actions și Cloudflare. Nu migrăm framework-ul doar pentru branding. Mobile Expo/React Native și desktop Tauri se evaluează după web beta. Versiunile efective se iau din lockfile, nu se impun aici.

### Domenii logice
- Core: identitate, workspace, rol, membership, entitlements, locale, feature registry.
- Financial domain: ledger, currency, balance, reconciliation, budgets, recurring, debt, goals, scenarios, reports.
- Data adapters: API client validat, persistence, offline outbox, import/export, retry și erori.
- Documents: upload privat, scanare, OCR provider, review, evidence.
- AI: read-only query tools, proposals, approvals, executions, evals, limits.
- App shell: route contracts, design system, Simple/Advanced, a11y.
- Infrastructure: migrations, backups, environment separation, observability, billing test mode.

### Entități conceptuale (nu schema nouă obligatorie)
profiles; spaces; memberships; accounts; transactions/entries; transfers; categories; rules; reconciliations; budgets/periods; recurring_rules/occurrences; debts/payments; goals/contributions; assets/valuations; scenario_snapshots; documents/receipt_items/evidence_links; country_pack_versions; ai_proposals/approvals/audit_events; import_batches; sync_operations; entitlements. S01 mapează fiecare entitate la schema reală, evitând tabele redundante.

### Invariante
1. Sume monetare reprezentate exact: unități minime ori decimal exact, contract uniform; fără float JS în calculele critice. Unități și rotunjire explicite, conversii cu sursa și momentul cursului.
2. Soldurile se derivă din ledger complet, nu din pagina curentă; transfer atomic, fără dublarea intrărilor; snapshot reconciliere și corecții auditabile.
3. Importul, recurențele, sync-ul, webhook-urile și aprobările au idempotency, constrângeri unice și teste de concurență/replay.
4. Time zone, DST, date calendaristice și timestamp distincte; teste la limită de luni și ani.
5. Izolare tenant pe fiecare tabel, RPC și fișier; server-side entitlements; JWT/rol verificat, rate limit și minim drept necesar.
6. Offline: IndexedDB sau mecanismul existent verificat; queue cu identificatori stabili, versioning, tombstone și conflict explicit; serverul rămâne autoritatea pentru date sincronizate și drepturi; fără cache privat între sesiuni. E2EE nu se promite până nu există model de chei și recuperare verificat.
7. Fișiere: private storage, limite, validare conținut, URL semnat pe durată minimă, control de acces și lifecycle.
8. Contract API: endpoint/RPC versionat, schema validată, paginare, erori structurate; niciun secret administrativ în client. Semantica endpointurilor existente păstrată până la migrare aprobată.
9. Logs redactate; observabilitate cu minimizare de date, fără PII în analytics. Retenție, export și ștergere validate.
10. Separarea local, staging, producție; niciun test cu date reale. Provider extern și costuri numai după aprobare.

---

# 7. Roadmap executabil S01–S20

S00 este **INITIATED** (planificare și identificare read-only); etapele S01–S20 sunt **PLANNED**. Ordinea de mai jos este condiționată de reconcilierea gate-urilor existente și decizia proprietarului. Fiecare etapă are dependențe, pași, livrabile și acceptare. Statusul „DONE” necesită dovadă, nu descrierea unei funcții.

## Faza A — Fundație și identitate

### S00 — AVOREL Brand Transition (prima etapă)
**Stare:** INITIATED — plan și inventar read-only; implementarea așteaptă reconcilierea copiei locale canonice și a drepturilor de scriere.
**Dependență:** identificarea și aprobarea explicită a codebase-ului, branch-ului și workspace-ului; contractele AGENTS.md existente rămân aplicabile.
**Scop:** identitatea AVOREL în produs, cod și documentația activă, cu conservarea compatibilității și a istoricului.
1. Preflight: verifică repo-ul, remote, HEAD, status, căile și workspace-ul; salvează un checkpoint și inventariază toate aparițiile Moneiro/SaveFlow, cele publice separat de identificatorii tehnici.
2. Redenumește folderul local în AVOREL numai după confirmarea că este copia canonică și că destinația este autorizată, absentă sau verificată; păstrează Git și fișierele utilizatorului.
3. Înlocuiește brandingul public în UI, titluri, i18n, manifest, metadate, logo/wordmark propriu, pagina offline, landing, README și documentația activă. Centralizează numele AVOREL și domeniul țintă avorel.site, fără activare DNS sau domeniu în producție.
4. Separă identificatorii publici de cheile persistente, tabele/RPC, package imports, storage, cookie names, provider IDs și environment names. Nu executa înlocuiri globale; păstrează compatibilitatea și migrează numai printr-o etapă aprobată cu teste/rollback.
5. Actualizează testele legitime ale etichetelor și brandingului, nu baseline-uri sau snapshot-uri fără aprobare; rulează lint, typecheck, test, build, E2E relevante și inventar al referințelor vechi rămase.
6. Publică un commit dedicat rebrandului pe branch separat aprobat, verifică diff-ul și SHA; fără merge, deploy, schimbări GitHub Environment/Cloudflare/DNS sau billing.
**Livrabil:** brand registry, mapare denumiri, raport S00, cod rebranduit în copia canonică și commit verificabil.
**Acceptare:** toate suprafețele publice aprobate folosesc AVOREL; referințele vechi rămase sunt documentate ca istorice/compatibilitate; formulele, schema, auth și datele utilizatorilor neschimbate; verificări reale trecute; orice limitare raportată.
**Poartă STOP:** dacă versiunea locală și remote diferă, calea este neautorizată, apar fișiere neașteptate sau verificările nu trec, nu marca S00 COMPLETE și nu publica modificări de aplicație.

### S01 — Master Audit & Product Architecture
**Dependență:** S00 finalizat și aprobare explicită pentru noul track. **Scop:** identificarea sursei canonice și evitarea reimplementării.
1. Inventariază repo-uri, ramuri, HEAD, diff-uri, versiuni, CI/E2E exact-SHA și toate gate-urile istorice; nu modifica nimic.
2. Compară Moneiro vechi vs Moneiro Next, inclusiv rute, contracte, migrații, RLS, module nelegate, feature registry, i18n și teste.
3. Construiește matrice competitor → cerință → fișier/rută/test → KEEP/FINISH/REFACTOR/NEW/DEFER/REJECT.
4. Inventariază licențele, riscurile, costurile și dependențele; separă secretele și serviciile reale de fixture-uri.
5. Propune ADR, roadmap actualizat, branch plan, criterii de acceptare și status gate; cere aprobarea proprietarului.
**Livrabil:** audit Markdown, inventory, traceability matrix, risk register, ADR pentru brand și bază.
**Acceptare:** sursă unică aprobată; fiecare cerință mapată; 0 modificări de producție; nicio incertitudine critică ascunsă.

### S02 — Financial Core & Data Integrity
**Dependență:** S01.
1. Documentează formulele existente și valorile exacte; păstrează semantica aprobată.
2. Auditează transferuri, refund, split, conversie, reconciliere, ștergere/restaurare și agregări complete.
3. Verifică duplicate, idempotency, concurență, DST și per-currency totals; remediază numai cu reproducere de defect.
4. Testează backfill/migration în mediu local izolat și rollback pe date sintetice.
**Livrabil:** money contract, teste de proprietăți, raport de integritate, migrații numai dacă sunt autorizate.
**Acceptare:** diferență ledger/sold 0 în fixture; transfer atomic; repetarea importului/recurrenței nu dublează suma; zero cross-currency fals.

### S03 — Security, Identity & Privacy
**Dependență:** S01–S02.
1. Auditează auth, reset, session refresh/revoke, rate limit, roles, RLS, storage, billing entitlements.
2. Validează izolarea A/B și household owner/admin/member/viewer în SQL, API și UI.
3. Threat model: XSS, CSRF după arhitectură, IDOR, injection, replay, cache cross-user, OCR files, AI exfiltration.
4. Verifică export/delete, device/session controls, backup/restore și logging redactat.
**Livrabil:** threat model, security checklist, teste de izolare, risc rezidual.
**Acceptare:** 0 high/critical neadresate; viewer fără scriere server-side; export/deletion și restaurare testate; fără secrete în diff/log.

### S04 — AVOREL Horizon Design System
**Dependență:** S01–S03, aprobarea brand/design.
1. Propune logo original și wordmark; verifică mărci/drepturi înainte de lansare.
2. Token-uri și componente reutilizabile, responsive, i18n și stări de eroare/offline/read-only.
3. Prototip original Today/Money/Plans/AI/Vault în Light/Dark; review proprietar.
4. Integrează gradual în rute, păstrând contractele de bani, a11y și auth; validare și rafinare a brandingului aprobat în S00.
5. Audit vizual și regresie; nu schimbă domenii, DNS, nume repo sau production config.
**Livrabil:** design specification, UI gallery, token registry și matrice screenshots.
**Acceptare:** 5 breakpoint-uri verificate, fără overflow neintenționat, datele nu se schimbă, WCAG 2.2 AA ca obiectiv testat; 0 titluri/labels hardcodate noi în componente.

## Faza B — Core utilizabil

### S05 — Today & Safe-to-Spend
**Dependență:** S02–S04.
1. Extrage și reprobează formula actuală, sursele, fallback și date lipsă.
2. Dashboard cu sold, disponibil, explicații, progres, calendar, insight și quick add.
3. Adaugă Financial Inbox și Spending Pace dacă nu sunt integrate; fără scor inventat.
4. Testează exemple exacte și situații lipsă/stale/offline.
**Livrabil:** Today + contract Safe-to-Spend.
**Acceptare:** orice sumă este explicabilă, zero date demo în cont real, loading/error corecte, sumă identică cu motorul.

### S06 — Money, Import, Rules & Reconciliation
**Dependență:** S02–S05.
1. Conturi, tranzacții, transferuri, categorii, tags, filtre și căutare paginată.
2. Quick Add, template-uri, bulk review cu confirmare; reguli editabile și preview.
3. Import CSV cu mapare, preview, dedupe, rollback/raport; OFX/QIF/PDF ulterior după paritate.
4. Reconciliere sold și stări pending/cleared/locked, import fixture din mai multe formate.
**Livrabil:** ledger, Import Wizard și Reconciliation.
**Acceptare:** replay fără dubluri; transfer atomic; filtrarea istorică nu afectează totalurile; bulk write confirmat; export/import roundtrip fără pierderi.

### S07 — Budget, Bills, Subscriptions & Debt
**Dependență:** S02, S05–S06.
1. Bugete flexibile, alocări, limite categorii, carryover după decizie.
2. Facturi și recurențe cu calendar; Subscription Radar propune, nu creează automat.
3. Datorii cu plăți, rate, dobânzi și comparație scenarii, asumpții etichetate.
4. Reminders locale cu timezone, snooze și opt-in; alerte fără spam.
**Livrabil:** Plans, Debt și calendar integrate.
**Acceptare:** scadențe generate o singură dată, plan fără dublarea rezervelor; scenarii fără scriere; teste luni scurte/DST.

### S08 — Goals, Life Events & Financial Time
**Dependență:** S05–S07.
1. Obiective tipuri, termene, contribuții reversibile și progres calculat.
2. Life Events + Travel Mode pe aceleași tranzacții/categorii, fără contabilitate paralelă.
3. Financial Time și Goal Collision, ipoteze editabile.
4. Teste obiectiv comun, contribuții, conversie și suprapuneri.
**Livrabil:** Goals și Life Events calculator.
**Acceptare:** 0 dublă alocare; contribuții auditabile; simulare clar marcată; estimările nu sunt promisiuni.

### S09 — Vault, OCR & Evidence Graph
**Dependență:** S03, S06.
1. Inventariază OCR/capture existente; integrează Capture → Review → Save.
2. Validează fișierul, storage privat și permisiuni; extrage merchant, dată, total, monedă și linii dacă disponibile.
3. Leagă documente de tranzacții și garanții; confidence și corecții, remindere opționale.
4. Price Memory cu unități/monede comparabile și proveniență; verifică cost/consimțământ OCR extern.
**Livrabil:** Vault și Evidence Graph, review queue și export.
**Acceptare:** document cross-user inaccesibil; OCR slab rămâne draft; o corecție nu rescrie dovada originală; dedupe și ștergere controlate.

## Faza C — Diferențiere

### S10 — Future & Financial Digital Twin
**Dependență:** S02, S05–S08.
1. Motor scenarii read-only, baseline și ipoteze explicit versionate.
2. Cash-flow zilnic/lunar pe monedă; evenimente și scadențe; indicatori de risc explicabili.
3. What-if: cumpărare, venit schimbat, cheltuială neprevăzută, plan de economii.
4. Afișează diferențele, limitele, datele lipsă; scenariile salvate separat.
**Livrabil:** Future, simulator și golden fixtures.
**Acceptare:** scenarii nu modifică ledger; baseline reproductibil la aceleași inputuri; diferențe și ipoteze vizibile; fără randamente promise.

### S11 — AVOREL AI Core & Automation
**Dependență:** S03, S05–S10, decizie provider/cost.
1. Integrează bibliotecile provider-neutral existente numai după audit; no-provider fallback.
2. Registry unelte read-only + tool scopes; context bounded, consent, redactare și cache per-user.
3. Răspunsuri grounded în query deterministă; sursă/monedă/perioadă; propuneri cu diff și confirmare explicită.
4. Briefings, anomaly detection explicabil, voce cu review și fallback manual; reminders/automations dry-run.
5. Eval set: hallucination, prompt injection, leakage, wrong total/FX, access deny, replay, unknown; rate/cost cap.
**Livrabil:** AI adapter, tool policy, Action Inbox, audit și eval report.
**Acceptare:** 0 scrieri neconfirmate; 0 divulgări cross-tenant în eval; refuz/unknown corect când sursa lipsește; plafon cost configurabil; AI poate fi oprit.

### S12 — Family & Shared Spaces
**Dependență:** S03, S06–S08.
1. Verifică schema household și rolurile existente; extinde doar dacă lipsesc contracte.
2. Spațiu personal/comun, invitație/acceptare/expirare, conturi partajate selective.
3. Split cost, cine a plătit/cine datorează și decontare ca înregistrare, nu transfer real.
4. RLS/Storage/AI context și revocare testate pentru fiecare rol.
**Livrabil:** Family UI, contract sharing, teste de izolare.
**Acceptare:** membrul nu vede conturile private; viewer nu scrie; revocarea oprește accesul și cache; sumele partajate agregate o singură dată.

### S13 — Wealth & Reports
**Dependență:** S02, S06, S10.
1. Evidență active/pasive și istoric, evaluări manuale cu dată/sursă.
2. Investiții ca tracking, fără ordine de cumpărare/vânzare. Prețuri externe numai cu surse/licență și aprobări.
3. Rapoarte complete, drill-down în ledger, money flow, net worth; export selectiv și complet.
4. Evită double-counting active, depozite, conturi și obiective; ascunde grafice când nu există date.
**Livrabil:** Wealth, central reports engine.
**Acceptare:** totalurile se reconciliază cu sursele; istoricul este paginat fără totaluri parțiale; diferențiere valori estimate vs confirmate.

### S14 — Tax Organizer & Country Intelligence
**Dependență:** S03, S09, S13 și review legal.
1. Integrează draft organizer versionat cu pack provenance, dată efectivă, source registry.
2. Clasificări fiscale propuse, review/override/unknown și missing evidence.
3. Export contabil cu manifest, surse, monedă, perioadă și dovadă; fără depunere automată.
4. MD/RO: legal content și traduceri verificate de specialist înainte de validare; păstrează eticheta DRAFT dacă lipsesc aprobări.
**Livrabil:** organizer, export, registru pachete și limite.
**Acceptare:** fiecare sumă exportată are sursă; necunoscut nu este clasificat fictiv; zero conformitate pretinsă sau transmitere fără aprobare.

## Faza D — Comercializare controlată

### S15 — Entitlements, Free/Pro & Business Validation
**Dependență:** S03, S05–S11; acord separat pentru provider.
1. Inventariază codul/plățile existente; catalog canonic și limitare server-side.
2. Definește Free/Pro; testează upgrade/downgrade, expirare, cancel, refund și webhook replay doar în test mode, fără costuri reale.
3. Măsoară costul pe utilizator activ, OCR/AI și suport; optimizează înaintea pricing.
4. Validează willingness-to-pay cu utilizatori voluntari. Nu presupune preț final.
**Livrabil:** plan matrix, unit economics worksheet, checkout test și billing tests.
**Acceptare:** flag-uri client nu acordă Pro; webhook verificat/idempotent; datele proprii exportabile indiferent de plan; zero Live activare.

### S16 — Brand Website, Onboarding & SEO
**Dependență:** S04, S15.
1. Landing originală: problemă, beneficii, demonstrație cu date marcate, prețuri provizorii/confirmate clar, FAQ, privacy.
2. Onboarding scurt; limba și moneda independente; import/mode local cu instrucțiuni.
3. SEO doar pagini publice: metadata/canonical/sitemap/robots, rute private fără indexare, 404 corect. Fără tracking ascuns.
4. Verifică brand/domain înainte de DNS; politici în draft până la legal review. Fără publicare la această etapă.
**Livrabil:** landing + onboarding local, SEO checklist, preview.
**Acceptare:** zero claim fals (financiar, legal, securitate), zero PII indexabilă, onboarding E2E și a11y verde.

### S17 — Closed Beta & Feedback
**Dependență:** P0 green, S15–S16 și aprobare distinctă pentru mediu/testeri.
1. Repetă quality gate local și verifică exact-SHA CI/E2E remote numai dacă aprobat.
2. Staging izolat cu date sintetice; actualizează suport, incident/runbook și rollback; obține review legal necesar.
3. Beta mică, voluntară, fără date reale până la autorizarea mediului; feedback și prioritizare.
4. Măsoară activare, retenție, erori, suport, time-to-first-success și cost; remediază defectele critice.
**Livrabil:** beta readiness report, issue registry, feedback și decizie go/no-go.
**Acceptare:** fără blocaje critice, date protejate, rollback testat; niciun verdict „production ready” în lipsa dovezilor.

### S18 — Mobile Android/iOS
**Dependență:** S17 și validare cerere mobilă.
1. Compară PWA actuală cu native; păstrează PWA funcțională.
2. Prototip React Native/Expo cu API și core partajate unde este justificat, secure storage, SQLite dacă adoptat.
3. Teste offline/sync conflicte, deep links, notificări cu opt-in, biometrie/applock unde disponibil.
4. Review regulilor magazinelor, privacy și billing înainte de distribuție; fără publicare automată.
**Livrabil:** builds test locale și plan distribuție.
**Acceptare:** paritate pe fluxurile principale, fără pierderi la sync, nu stochează token-uri nesigur; owner aprobă publicarea.

### S19 — Internationalization, Desktop & Integrations
**Dependență:** S17–S18; cerere și cost validate.
1. Inventariază locale existente; i18n versionat, plural/RTL, numeric, currency, date și timezone; review lingvistic.
2. Desktop Tauri numai dacă justificat, evaluare security updater și fișiere locale.
3. API/MCP scoped read-only inițial, revoke, consent, rate limits; orice write separat aprobat.
4. Evaluare open banking / import furnizor, fără credențiale bancare și fără conectare directă fără consimțământ, contracte și review.
**Livrabil:** locale release matrix, desktop feasibility, integration contract.
**Acceptare:** limba nu modifică moneda/starea; niciun locale nevalidat marcat complet; API revocabil, zero leaked secrets.

### S20 — Final Audit, Launch & Continuous Improvement
**Dependență:** S00–S19 conform scope efectiv al release-ului; nu toate extensiile P2 sunt obligatorii pentru v1.
1. Revalidează toate fluxurile, migration/recovery, security, accessibility, performance și legal gates; definește feature flags și rollback.
2. Confirmă finanțarea, CI remote, infrastructură, backup, monitorizare, DNS, domeniul, billing și suport, doar prin gate-uri owner separate.
3. Creează release candidate exact-SHA; review și GO/NO-GO uman; deploy numai după aprobarea explicită a fiecărui gate.
4. Monitorizare post-release, incident response, weekly review, backlog prioritar; păstrează export și portabilitate.
**Livrabil:** release dossier, acceptance registry, rollback plan, release notes.
**Acceptare:** toate gate-urile pentru release verde, zero blocaje critice, dovadă CI/E2E exact-SHA, rollback verificat, review juridic unde necesar, owner GO explicit.

## 8. Quality gates și controlul riscurilor

| Gate | Criteriu țintă / dovadă |
|---|---|
| QG-01 Scope | Fiecare schimbare are ID, dependență, cerință și acceptare; diff literal |
| QG-02 Money | Unit/property/integration tests: exactitate, transfer, FX, retry, reconciliere |
| QG-03 Security | RLS/API/storage A vs B și roluri; audit findings triaged, 0 critical/high deschise |
| QG-04 Type/Lint | 0 erori TypeScript și lint, fără dezactivări care ascund defecte |
| QG-05 Test | Toate testele obligatorii trecute; skip/flaky/mediu raportate, nu declarate PASS |
| QG-06 UI | Responsive, loading/error/empty/offline, keyboard, reader, RTL, 200%, contrast |
| QG-07 Perf | Buget bundle măsurat pe baseline, p95 pentru fluxuri reale și Web Vitals; ținte aprobate înainte de test |
| QG-08 Data | Import/export roundtrip, idempotency, restore și rollback local testate |
| QG-09 AI | Eval grounded, injection, PII, prompt/file isolation, tool permissions, cost cap |
| QG-10 Legal | Mărci, licențe, privacy, termeni, fiscalitate și billing revizuite de specialiști după caz |
| QG-11 Remote | CI/E2E pe SHA exact numai când permis; fără echivalarea dovezii locale cu remote |
| QG-12 Release | Owner GO, mediu verificat, backup, deploy gate, rollback și monitorizare |

Ținte de produs (de verificat, nu garanții): LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 la percentila 75 pentru scenarii/device definite; stabilim baseline real. Zero pierderi confirmate de date în testele recovery; niciun badge de „secure” fără dovezi. Setul de comenzi se derivă din package scripts și contractele repo în S01, nu inventăm rezultate.

### Registru inițial de riscuri
| ID | Risc | Măsură | Gate |
|---|---|---|---|
| R01 | Două codebase-uri / drift | Inventar și aprobare canonical branch | S01 |
| R02 | Rebrand prematur sau conflict marcă | Verificare mărci/domeniu; fără schimbări DNS automate | S04 |
| R03 | Sold incorect / duplicate | Exact money, constraints, replay și reconciliere | S02/S06 |
| R04 | Scăpare între utilizatori | RLS și teste actor × acțiune × resursă | S03/S12 |
| R05 | Offline conflict / pierdere | Versioning/outbox, retry, backup/restore | S02/S19 |
| R06 | OCR greșit | Draft, sursă, review și limite fișier | S09 |
| R07 | AI inventează cifre / costuri | Calcul determinist, approvals, eval, rate/cost cap | S11 |
| R08 | Reguli fiscale nevalidate | Draft packs, expert review, export fără filing | S14 |
| R09 | Scope creep / cost SaaS | P0/P1/P2, validare beta, price experiments | S15/S17 |
| R10 | Lansare fără backup/CI | Owner gates și release exact-SHA | S17/S20 |
| R11 | Încălcarea licențelor | Documentare surse; implementare independentă | S01/S04 |
| R12 | Concurență cu app stores/politici | Review reguli, privacy, distribuție controlată | S18 |

## 9. Business, metrici și decizii

### Release milestones
- Release A Core: S00–S09, PWA funcțională cu bani, planuri și documente de bază. Core local acceptance; nu declarăm producție live.
- Release B Intelligence: S10–S14, module activate gradual cu feature flags și review; taxe/wealth pot fi amânate.
- Release C Commercial: S15–S17; beta și model comercial valide, apoi go/no-go separat.
- Release D Global: S18–S20 etapizat, doar când suportul, bugetul și cererea justifică.

Release A nu are termen promis. După S01 estimăm effort pe sarcini și disponibilitatea reală, apoi calendar. Nu adăugăm funcții doar pentru a crește numărul modulelor.

### Propunere de planuri (de validat)
Free: conturi, evidență tranzacții, bugete, obiective de bază, export/ștergere, securitate esențială, offline acolo unde există suport verificat. Pro: AI cu limită transparentă, OCR avansat, simulator, rapoarte și automatizări avansate. Preț ipotetic $5.99/lună — nicio modificare a catalogului înainte de aprobare. Family ulterior dacă există cerere. Niciun preț, profit sau venit garantat.

### Metrici propuse
- Activare: procent care creează/importă prima tranzacție și vede explicația disponibilului.
- Time to first value și time to quick add (mediană/p90).
- Integritate: tranzacții duplicate, erori de sync, reconciliere, retry success.
- Retenție: D7/D30 în beta, weekly review completat.
- Conversie: trial/Free → Pro, churn, motivul anulării, suport.
- Cost per user activ, cost per scan, cost per AI answer, marjă după costuri directe.
- Calitate: crash/error rate, p95 latency, accesibilitate, defecte critice, satisfacție.
Nu colectăm solduri, descrieri de tranzacții sau documente ca analytics; consimțământ și minimizare. Țintele valorice se stabilesc după baseline beta.

### Decizii owner necesare (înaintea etapelor relevante)
D-01: canonical repository/branch și autorizarea track-ului AVOREL (S01).
D-02: identitate vizuală, verificarea mărcii, domeniu și strategie de migrare (S04/S20).
D-03: local-only vs sync, paritate, model chei și recuperare (S02/S03).
D-04: formule aprobate Safe-to-Spend, rollover și conversie (S02/S05/S07).
D-05: AI/OCR provider, buget, retention și consimțământ (S09/S11).
D-06: tax content și jurisdicții, review specialist (S14).
D-07: pricing, billing provider, limite, test/live (S15).
D-08: beta, finanțarea infrastructurii, CI și public launch (S17/S20).
D-09: native desktop/mobile și integrări bancare/MCP (S18/S19).

## 10. Reguli de lucru și progres

- Un singur writer; respectă AGENTS.md și gate-urile existente. Nu schimba branch, migrații, secrete, provider, billing, DNS, deployment, date reale sau politici legale în afara aprobărilor distincte.
- Pentru fiecare etapă: preflight read-only → scope explicit → implementare minimă → teste țintite → full gate dacă este necesar → review diff → commit autorizat → verificare exact-SHA (când permis) → raport și next gate.
- Nu hardcoda bani, planuri, texte UI, permisiuni sau cursuri valutare; valori canonice și proveniență explicită.
- Păstrează datele utilizatorului, codul sănătos și istoria proiectului. Backup înaintea migrărilor și rollback reproductibil. Nu înlocui implementarea existentă pe baza unei presupuneri.
- Status lifecycle: PLANNED / AUTHORIZED / IN_PROGRESS / BLOCKED / LOCAL_GREEN_REMOTE_DEFERRED / COMPLETE. Doar o etapă în lucru; COMPLETE doar cu dovezi cerute de gate.
- Progresul se calculează din criterii acceptate și scope ponderat după audit, nu din numărul de fișiere sau estimarea AI. Inițial 0/21 etape din planul nou finalizate; acesta nu este progresul Moneiro existent.

| Etapă | Status plan AVOREL | Dovezi/commit |
|---|---|---|
| S00 | INITIATED | Inventar read-only; implementare blocată până la reconcilierea bazei locale și a accesului |
| S01 | PLANNED | — |
| S02 | PLANNED | — |
| S03 | PLANNED | — |
| S04 | PLANNED | — |
| S05 | PLANNED | — |
| S06 | PLANNED | — |
| S07 | PLANNED | — |
| S08 | PLANNED | — |
| S09 | PLANNED | — |
| S10 | PLANNED | — |
| S11 | PLANNED | — |
| S12 | PLANNED | — |
| S13 | PLANNED | — |
| S14 | PLANNED | — |
| S15 | PLANNED | — |
| S16 | PLANNED | — |
| S17 | PLANNED | — |
| S18 | PLANNED | — |
| S19 | PLANNED | — |
| S20 | PLANNED | — |

### Model raport pentru fiecare etapă
- ID și scop autorizat; branch și HEAD inițial/final; fișiere schimbate.
- Cerință → implementare → test/dovadă → verdict.
- Comenzi, exit codes, rezultate, skip, limitări, CI/E2E după caz.
- Riscuri noi/deschise, costuri, decizii fără ghidaj explicit, rollback.
- Verdict STOP / BLOCKED / LOCAL_GREEN_REMOTE_DEFERRED / COMPLETE.
- Următorul gate permis; niciun pas automat dacă este necesară aprobarea owner.

### Prima acțiune recomandată
S00 — AVOREL BRAND TRANSITION. După confirmarea bazei locale și a accesului, aplicăm rebrandingul fără modificări de date sau deploy; S01 urmează după acceptarea S00. Documentarea de față nu reprezintă implementare, migrare de brand, cumpărare domeniu, aprobare juridică sau lansare.

### S00 — Jurnal de implementare (2027-01-02)

**Verdict: IN PROGRESS / PARTIAL — nu este un gate PASS.** Proprietarul a confirmat atât versiunea locală legacy, cât și Moneiro Next.

- Legacy local: rebranding vizibil în interfață, metadate, traduceri, notificări, manifest PWA, pagina offline și mentenanță; logo SVG provizoriu AVOREL și nume pachet. 26 fișiere sursă modificate și un fișier nou cu 3 teste. Cheile de date, identificatorii PWA, URL-urile active și numele tehnice necesare compatibilității au fost păstrate. Textele juridice draft păstrează referința veche până la revizuire.
- Verificări legacy: lint PASS; i18n strict PASS (acoperire existentă parțială în 12 locale lazy); testele Node 15/15 PASS cu izolarea proceselor dezactivată; build standard BLOCKED la spawn EPERM în sandbox. Fără testare completă vizuală, fără schimbări de producție.
- În așteptare: regenerare PNG/social share și validare vizuală/PWA; redenumire folder (workspace-ul părinte nu permite mutarea); commit/push legacy (fără remote configurat și metadate Git fără drept de scriere); stabilire checkout modern local și branch de cod conform AGENTS.md, apoi rebranding Next și CI.
- Publicarea acestui plan este exclusiv documentară. Nu există commit de cod legacy sau Next în acest repository, nici deploy, transfer de domeniu sau migrare de date. Nu se amestecă cele două istorii Git.

### S00 — actualizare de predare (2027-01-02)

**Verdict general: IN PROGRESS / PARTIAL (legacy implementare locală; modern BLOCKED înainte de schimbări).**

- Legacy: 31 fișiere urmărite modificate + 2 fișiere noi (generator PNG și test); toate cele cinci imagini PNG au fost regenerate, păstrând dimensiunile și căile. Inspecție vizuală a imaginii social share și a iconiței maskable: PASS pentru activele inspectate.
- Verificări: lint PASS; i18n strict PASS; 15/15 teste Node cu `--test-isolation=none`; diff whitespace PASS; patch reversibil verificat (`git apply --check --reverse --unidiff-zero`). Build normal rămâne BLOCKED (spawn EPERM); browser/E2E complet neexecutat.
- Predare autorizată explicit: [AVOREL-S00-LEGACY.patch.gz](./AVOREL-S00-LEGACY.patch.gz), pachet comprimat Git patch pentru baseline legacy `524bc8dea93434bc4b784bcd45b3a2d1f5f6f7e1`. [Instrucțiuni și verificări](./AVOREL-S00-LEGACY-HANDOFF.md). Este un artefact de cod, nu o aplicare în arborele React; repository-ul principal nu se modifică.
- Modern: owner a autorizat ramura `feature/avorel-s00-rebrand` din master și strict brand/UI/active/teste. Clonarea Git HTTPS este blocată de proxy; calea canonică modernă nu există local, Docker nu răspunde. Preflight AGENTS.md nu poate fi închis, deci nu se declară commit de aplicație modernă sau CI nou.
- Folderul legacy și repository-ul privat separat rămân de configurat cu acces de scriere; domeniul/Legal/DB/Auth/billing/deploy rămân nemodificate.

### S00 — candidat modern publicat (2027-01-02)

**Verdict general: BLOCKED / CANDIDATE — nu este un gate PASS.** Proprietarul a autorizat explicit publicarea candidatului modern nevalidat pe ramura separată, fără merge, deploy sau declararea S00 completă. Excepția se aplică numai acestui commit, nu schimbă regulile pentru alte gate-uri.

- Repository: `Parabellum333/moneiro-next`; branch `feature/avorel-s00-rebrand`; base `c1b8c247ef4b05233abb1c9560228fee81730716`; candidat `27e5604daa986f34414260908bc4970664336b55`. Verificat remote: 39/39 căi aprobate și hashuri Git identice, 0 căi suplimentare; master neschimbat.
- React: logo AVOREL (A + punct), text public, autentificare și navigare, AI, traduceri EN/RO, metadate HTML, manifest PWA, cinci PNG și două SVG, package name/lock, antet raport și teste de brand. Nu s-au schimbat dependențele, ID/scope PWA, cheile locale, fișierele DB, Auth, billing, URL-urile active, configurația legală sau conținutul draft Privacy/Terms/Refund. Denumirea fișierelor exportate este păstrată pentru compatibilitate.
- Verificări candidate: 33/33 verificări statice de contract/integritate; zero erori de parsare TypeScript cu compilator disponibil 6.0.3 (doar sintaxă, nu typecheck cu versiunea proiectului); 39/39 fișiere reproduse pe o arhivă curată (5 identice byte-for-byte, 34 text identice după normalizarea EOL); zero indicatori de tokeni/chei la scanarea automată a patchului. Vizual verificată iconița PNG 512 px. Niciun test React/Vitest/Playwright efectiv rulat; npm registry ECONNREFUSED, cache incomplet, Docker indisponibil. Zero workflow runs pentru SHA-ul candidat la momentul verificării.
- Local `I:\AVOREL` exista curat pe branch la SHA-ul de bază; workspace-ul activ rămânea `I:\moneiro`, astfel încât codul modern a fost pregătit într-o arhivă temporară read/write și apoi publicat pe GitHub conform aprobării candidate. Patch local: `I:\moneiro\docs\AVOREL-S00-MODERN-CANDIDATE.patch`, SHA256 `ECE2E511004AA6E7A28659AE354D50FD2898432D822B48916C2E98A27ECD4E6D`. Nu s-a modificat direct checkout-ul I:\AVOREL.
- Următorul pas obligatoriu: într-un terminal autorizat din I:\AVOREL, preluare fast-forward a branch-ului, `npm ci`, lint, typecheck, teste relevante, build/bundle și CI/E2E conform contractului; remediere după rezultate și actualizare gate/handoff. Nicio trecere la S01 până la acceptarea S00.

### S00 — audit de securitate, sub-gate de diagnostic (2027-01-02)

**S00 rămâne BLOCKED.** Proprietarul a raportat 43 de constatări noi față de baseline; lista integrală nu era disponibilă agentului. Un raport npm gol nu este considerat dovadă de securitate: configurația locală impunea offline iar cererea de audit online explicită a eșuat cu ECONNREFUSED. Au fost autorizate explicit o întărire izolată a verificatorului și un Draft PR pentru CI/E2E, fără merge/deploy.

- Fix `e7fe2fe130c8df7a1219f4792ba7a228a9c00b2b`, branch `feature/avorel-s00-rebrand`: 3 fișiere, comandă audit explicit online, validare completă a formei v2/numărului de constatări și respingerea payloadurilor de eroare. Zero schimbări în baseline, package.json, lockfile sau producție.
- Teste locale candidate: 12/12 scenarii pure PASS, sintaxă PASS; registrul indisponibil returnează exit 1; exact 3 căi remote și hashuri verificate. Patch local `docs/AVOREL-S00-AUDIT-HARDENING.patch`, SHA256 `24DF9A40AF3E0E303C1F3C638CCFA06553719452AE664E3A73C312B28FA9E4DB`.
- [Draft PR #3](https://github.com/Parabellum333/moneiro-next/pull/3); [CI](https://github.com/Parabellum333/moneiro-next/actions/runs/53226314898), [E2E](https://github.com/Parabellum333/moneiro-next/actions/runs/53226314966). La verificarea inițială, install/lint/typecheck și CAPTCHA-stub E2E au trecut; restul în desfășurare. Nu există autorizare de merge sau lansare.
- Cele 43 de constatări rămân de triat individual după raportul live: versiune/range afectat, dependență directă/tranzitivă, componentă runtime/dev, aplicabilitate și cea mai mică actualizare compatibilă. React Router 7.18.2 este în intervalul documentat GHSA-x8j4-g9rr-8j87 (fix 7.18.3), inclusiv Data Mode. Nu se declară remediat și nu se acceptă automat în baseline.

### S00 — triere și autorizare dependențe (2027-01-02)

**BLOCKED — audit CI FAIL.** Inventar și soluții candidate: [AVOREL-S00-SECURITY-TRIAGE.md](./AVOREL-S00-SECURITY-TRIAGE.md) (43 perechi noi, 18 pachete; 4 critical, 15 high, 19 moderate, 5 low; 8 runtime și 35 dev). Verificatorul de audit întărit funcționează în CI: `npm ci`, lint, typecheck, 4705 teste / 3 skip, build și bundle PASS, audit FAIL; verificările structurale de după audit au fost sărite. E2E: CAPTCHA-stub, shard-urile 2/3 și 3/3 PASS; shard 1/3 în curs la această verificare.

Owner a autorizat separat remedierea dependențelor și testele (inclusiv migrări majore dacă sunt necesare), pe `feature/avorel-s00-rebrand`, fără modificarea baseline, merge sau deploy. Tentativa de generare npm lockfile într-o copie izolată pentru `react-router-dom@7.18.7` a eșuat ENOTCACHED (exit 1); registrul online este inaccesibil agentului. Niciun lockfile modificat manual și niciun commit de dependențe publicat. Prima operațiune necesară: generare npm online pentru versiunea 7.x corectată (7.18.8 este o candidat recent confirmat oficial), validare locală, apoi evaluarea auditului înainte de migrarea i18next și Zod. S01 nu se începe.
