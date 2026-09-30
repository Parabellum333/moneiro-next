# Moneiro — plan de integrare a punctelor forte ale concurenței

Status: **PROPUNERE** (nu este gate autorizat). Sursa: analiza din 2026-09-30 a
Lifehacker.ru, Forbes Advisor, CNET și vc.ru (25+ aplicații: YNAB, Monarch,
Copilot, Rocket Money, PocketGuard, Quicken Simplifi, EveryDollar, WalletHub,
Wallet by BudgetBakers, Zenmoney, CoinKeeper, Monefy, Тяжеловато, Buddy, Acasa
etc.).

Conform `AGENTS.md`, fiecare etapă de mai jos devine un gate separat abia după o
decizie a proprietarului în `docs/owner-decisions.md` și o intrare în
`docs/gate-queue.md`. Numerotarea propusă (`CI-A1` … `CI-E2`) nu intră în
conflict cu gate-urile existente.

---

## 0. Principii valabile pentru toate etapele

| Principiu | De unde vine | Cum îl aplicăm |
|---|---|---|
| Viitorul, nu doar trecutul | Rocket Money, PocketGuard, Origin | Fiecare ecran principal arată și „ce urmează” |
| Simple rămâne aerisit | CNET: Monarch „prea dens” | Funcțiile noi apar implicit doar în Advanced; în Simple doar un card rezumat |
| Utilizatorul confirmă, aplicația propune | Contractul Moneiro „fără mutație tăcută” | Detecțiile (abonamente, reguli, categorii) sunt sugestii cu Acceptă/Respinge |
| Fără sfaturi financiare | Regula Moneiro AI | Textele descriu fapte și calcule, nu recomandă |
| Încredere | Recenziile 1Money/CoinKeeper (date pierdute) | Export complet păstrat, anulare vizibilă, trial fără card |
| Bani exacți | Gate-urile 44–46 | Sume ca string decimal, nicio conversie valutară implicită |
| Local-first, fără furnizori plătiți | Contractele Track A | Nicio integrare bancară/OCR/AI plătită fără decizie separată |

Fiecare gate respectă profilul de validare existent: `V-FE` pentru UI pur,
`V-DB` când apare migrare (pgTAP, wire, types, RLS pe roluri
owner/admin/member/viewer).

---

## Etapa A — „Ce urmează” pe datele existente

Scop: cea mai mare valoare cu cel mai mic risc. Nu cere furnizori, decizii
legale sau metode noi de buget.

### CI-A1. Calendarul facturilor și alerta înainte de scadență
- **Inspirație:** Rocket Money („bills due at a glance”), PocketGuard (alertă cu 3 zile înainte), Bills Monitor, Expense Manager (calendar).
- **Ce vede utilizatorul:**
  - Today: card „Urmează în 7 zile” (primele 3 plăți + total).
  - Plans → tab nou „Calendar”: vedere lună (grilă) și listă pe zile; fiecare zi arată plățile recurente, ratele de datorii și contribuțiile planificate.
  - Setare „Anunță-mă cu N zile înainte” (0/1/3/7), per regulă sau global.
- **Date:** fără migrare pentru afișare — sursele există: `recurring_rules`, `recurring_occurrences`, `debt_payments`/programul de amortizare, contribuțiile din `safeToSpend.ts` (`RecurringBill`, `ScheduledDebtPayment`, `PlannedContribution`). Preferința de alertă: migrare mică (`profiles.bill_alert_days` sau tabelă `notification_preferences`) — decizie în gate.
- **Logică:** modul pur `planning/billCalendar.ts` care unește sursele într-o listă ordonată de `UpcomingItem { date, amount, currency, kind, sourceId }`, fără să amestece valute. Alertele folosesc `features/reminders` (reparat în `9d5b9be`) și `automation` cu `occurrences` (`c218e06`).
- **Notificări:** doar în aplicație (bannere Today + badge). Web Push rămâne o decizie separată.
- **Simple/Advanced:** Simple = cardul de pe Today; Advanced = calendarul complet.
- **Teste:** unit pe `billCalendar` (luni cu 28–31 zile, fus orar Europe/Chisinau vs Bucharest, valute separate); componentă; Playwright pe navigarea lunii; a11y pe grilă (tastatură, roluri `grid`).
- **Acceptanță:** fiecare plată programată apare o singură dată, în ziua corectă, în valuta ei; alerta apare exact cu N zile înainte.
- **Efort:** M.

### CI-A2. Detectarea abonamentelor și a plăților recurente
- **Inspirație:** Rocket Money, PocketGuard, Albert (detecție automată).
- **Ce vede utilizatorul:** în Plans → Recurente, secțiunea „Am găsit posibile abonamente”: comerciant, sumă tipică, frecvență, ultimele 3 apariții. Butoane „Transformă în regulă recurentă” / „Nu e abonament”.
- **Logică:** modul pur `planning/recurringDetection.ts`: grupează tranzacțiile pe comerciant normalizat + valută; o serie devine candidat dacă are ≥3 apariții, interval lunar/săptămânal/anual cu toleranță de ±3 zile și sumă în ±10% (pragurile exportate ca constante, ca în `unusualSpend.ts`). Ignoră comercianții deja acoperiți de o regulă.
- **Date:** respingerile se țin într-o tabelă `recurring_dismissals` (household_id, merchant_key, currency) cu RLS — migrare în gate; alternativ local în prima versiune.
- **Teste:** fixture-uri deterministe (Netflix lunar, abonament anual, plăți neregulate care NU trebuie detectate, aceeași firmă în MDL și EUR = două serii).
- **Acceptanță:** zero candidați falși pe fixture-urile neregulate; nicio regulă creată fără clic.
- **Efort:** M.

### CI-A3. Prognoza de cash-flow pe 30–60 de zile
- **Inspirație:** comentatorii Lifehacker („deficitul de la mijlocul lunii înainte de salariu”), Smart Finance, CountAbout (sold proiectat), Origin (prognoză).
- **Ce vede utilizatorul:** în Reports → „Prognoză” (Advanced) un grafic de sold pe zile pentru conturile incluse în safe-to-spend, cu linie „azi” și marcaj roșu în prima zi cu sold sub zero sau sub pragul ales. În Today (Simple): o singură propoziție: „Pe 22 octombrie soldul estimat scade sub 0 MDL.”
- **Logică:** `planning/cashflowForecast.ts` = sold curent + intrări programate (venituri recurente) − ieșiri programate (din CI-A1), pe zile, per valută. Fără estimări de cheltuieli variabile în v1 (se poate adăuga opțional „media zilnică din ultimele 90 de zile”, marcată ca estimare).
- **Teste:** fixture cu salariu pe 25, chirie pe 1, rată pe 15; verificare zi cu zi; valute separate.
- **Acceptanță:** prognoza e identică cu suma manuală a fixture-ului; nicio conversie valutară.
- **Efort:** M. Depinde de CI-A1.

### CI-A4. Modul „limită zilnică”
- **Inspirație:** Тяжеловато, PocketGuard („In my pocket”).
- **Ce vede utilizatorul:** opțiune în Settings → Mod (Simple): cardul principal Today devine „Poți cheltui azi: X”. Calcul: safe-to-spend ÷ zile rămase până la următorul venit. La finalul zilei, economia se poate „lăsa pe mâine” (crește limita de mâine) sau „pune deoparte” (spre un obiectiv).
- **Logică:** extensie pură peste `safeToSpend.ts`: `dailyAllowance(result, nextIncomeDate, today)`; fără tabel nou dacă alegerea „pe mâine” e derivată (se recalculează din sold).
- **Teste:** zile rămase = 0/1, venit azi, sold negativ (afișează 0 și explicația).
- **Efort:** S.

### CI-A5. Comparație lună cu lună și watchlist
- **Inspirație:** WalletHub (compare month to month), Quicken Simplifi (watchlist).
- **Ce vede utilizatorul:** Reports → pe fiecare categorie săgeată ▲/▼ față de luna trecută și media pe 3 luni; „Urmărește categoria” adaugă categoria pe un card din Today cu progres față de o limită.
- **Date:** watchlist = coloană sau tabelă mică (`category_watch`), RLS pe gospodărie.
- **Logică:** folosește contractele de sumar din migrarea 51 (`report_summary_contracts`); fără formule noi.
- **Efort:** S–M.

**Checkpoint A:** proprietarul revede ecranele pe telefon (320–390 px) și desktop; bundle-ul respectă regula delta (≤5 KiB inițial).

---

## Etapa B — Metode de buget la alegere

### CI-B1. Selectorul de metodă și bugetul zero-based
- **Inspirație:** YNAB, EveryDollar („fiecare leu primește o destinație”), CountAbout (alegi metoda).
- **Ce vede utilizatorul:** în Plans → Buget, „Metodă”: *Pe categorii* (actual, implicit) / *Zero-based*. În zero-based, sus apare „De alocat: X” până ajunge la 0; nu poți depăși venitul alocat fără avertisment.
- **Date:** `budget_periods.method` (enum) — migrare; `budget_allocations` se păstrează. Valoare implicită = metoda actuală, deci niciun buget existent nu se schimbă.
- **Decizie proprietar:** dacă metoda e per gospodărie sau per perioadă.
- **Efort:** M.

### CI-B2. Plicuri și 50/30/20
- **Inspirație:** Goodbudget (plicuri), WalletHub (50/30/20).
- **Plicuri:** fiecare categorie are un sold care se consumă; soldul rămas trece în luna următoare dacă e activ **rollover**.
- **50/30/20:** categoriile se mapează pe Nevoi/Dorințe/Economii (maparea implicită se poate edita); afișare ca trei bare.
- **Date:** `budget_allocations.rollover boolean`, `categories.bucket` (needs/wants/savings) — migrare.
- **Atenție:** 50/30/20 este o *prezentare* a unui cadru cunoscut, nu o recomandare — textul spune „metoda 50/30/20 împarte…”, nu „ar trebui să…”.
- **Efort:** M.

### CI-B3. Venit neregulat
- **Inspirație:** Monarch (freelanceri), Quicken Simplifi (venit recurent vs nerecurent), critica CNET la YNAB.
- **Ce vede utilizatorul:** la configurarea bugetului: „Venitul meu e neregulat” → bugetul se bazează pe *minimul* sau *media* ultimelor 3 luni (alegere explicită); veniturile se pot marca recurent/nerecurent.
- **Date:** `transactions.income_kind` sau atribut pe categorie — de decis în gate.
- **Efort:** S–M.

**Checkpoint B:** toate metodele trec aceleași fixture-uri de sume exacte; comutarea metodei nu modifică nicio tranzacție.

---

## Etapa C — Introducere rapidă și categorisire corectă

### CI-C1. Reguli de categorisire
- **Inspirație:** Wallet (reguli automate), CNET (criteriu „custom rules”), plângerea generală „categorisire greșită”.
- **Ce vede utilizatorul:** Settings → Categorii → Reguli: „Dacă descrierea/comerciantul conține … atunci categoria … (și tagul …)”. După ce corectezi manual o categorie: „Aplic și pe viitor pentru «Linella»?”.
- **Unde se aplică:** la import de extras (`reconciliation/parsers`), la OCR (Documents) și la adăugare manuală — întotdeauna ca propunere vizibilă în pasul de revizuire.
- **Date:** tabelă `categorization_rules` (household_id, pattern, match_field, category_id, priority, enabled) cu RLS pe roluri; pgTAP pentru viewer (nu poate crea).
- **Teste:** conflict între reguli (prioritate), pattern cu diacritice, regulă dezactivată.
- **Efort:** M.

### CI-C2. Taguri, subcategorii și atașamente
- **Inspirație:** Money Flow (subcategorii), Финансы (taguri, comentarii, poze), Monarch (poza bonului la cash).
- **Ce vede utilizatorul:** subcategorii (Mâncare → Magazin / Restaurant / Livrare), taguri libere (#vacanță), atașare poză/bon la o tranzacție din Documents existent.
- **Date:** `categories.parent_id`, tabelă `transaction_tags`; legătura bon–tranzacție există deja parțial în `receipts`.
- **Atenție:** rapoartele trebuie să agrege corect pe părinte (fără dublă numărare) — test dedicat.
- **Efort:** M.

### CI-C3. Adăugare dintr-o atingere
- **Inspirație:** Monefy, Деньги ОК (widgeturi), Copilot (widgeturi pe ecran).
- **Ce vede utilizatorul:**
  - ecran „+” de tip calculator: tastezi suma, alegi categoria din cele mai folosite 6, gata;
  - comenzi rapide în manifestul PWA („Cheltuială nouă”, „Scanează bon”) — apar la apăsare lungă pe iconiță;
  - ultima categorie/cont folosit precompletat.
- **Notă:** widgeturile native nu sunt posibile într-un PWA; comenzile rapide din manifest sunt echivalentul realist.
- **Efort:** S–M.

### CI-C4. Cercetare: QR de pe bonul fiscal (MD/RO)
- **Inspirație:** Zenmoney (scanare bon după QR).
- **Livrabil:** doar un document de cercetare — ce conține QR-ul pe bonurile din Moldova și România, dacă datele se pot citi local fără serviciu extern, implicații de confidențialitate.
- **Decizie proprietar** înainte de orice implementare.
- **Efort:** S (cercetare).

**Checkpoint C:** timp mediu de adăugare a unei cheltuieli manuale măsurat în Playwright (număr de pași ≤ 3).

---

## Etapa D — Familie și cheltuieli împărțite

### CI-D1. Cine a cheltuit
- **Inspirație:** Personal Finance (comentatori Lifehacker), Honeydue, Monarch.
- **Ce vede utilizatorul:** fiecare tranzacție are „Plătit de: [membru]”; filtru și raport pe membru; rolurile existente decid cine vede ce.
- **Date:** `transactions.paid_by_member_id` (nullable) — migrare; RLS neschimbat pentru rândurile existente.
- **Efort:** S–M.

### CI-D2. Cheltuieli împărțite și bugete pe evenimente
- **Inspirație:** Wallet ShareCost, Buddy, Acasa.
- **Ce vede utilizatorul:** „Eveniment” (Excursie Brașov, Chirie comună) cu participanți (membri sau nume libere), cheltuieli atribuite și împărțire egală/procentuală/sume exacte; ecran „Cine cui datorează” cu decontare minimă.
- **Date:** tabele `shared_events`, `shared_event_participants`, `shared_event_shares`. Tabelul existent `transaction_splits` împarte o tranzacție pe *categorii*, deci rămâne separat.
- **Logică:** modul pur `sharing/settlement.ts` (algoritm de decontare, sume exacte, rest de rotunjire atribuit determinist).
- **Decizie proprietar:** participanții fără cont — doar nume locale (recomandat) sau invitații.
- **Efort:** L.

### CI-D3. Profil de copil și pușculiță
- **Inspirație:** Я коплю, Cash App (alocații pentru familie).
- **Ce vede utilizatorul:** profil „Copil” fără autentificare proprie, gestionat de părinte: obiectiv cu poză, alocație săptămânală, „mai sunt N săptămâni”.
- **Date:** reutilizează `savings_goals` cu un atribut de proprietar-copil; nicio tranzacție reală nu se mișcă automat.
- **Atenție:** date despre minori — revizuire de confidențialitate înainte de gate.
- **Efort:** M.

**Checkpoint D:** matricea de roluri (owner/admin/member/viewer) re-dovedită pe toate tabelele noi.

---

## Etapa E — Motivație și explicații

### CI-E1. Progres vizual și insigne
- **Inspirație:** Quicken Simplifi (insigne), Monarch (poze pe obiective).
- **Ce vede utilizatorul:** poză opțională pe obiectiv (din Documents, stocare existentă); insigne pentru obiceiuri verificabile (7 zile sub limita zilnică, prima lună cu buget respectat, fond de urgență atins); ecran „Progresul meu”.
- **Regulă:** insignele se calculează din date, nu se stochează ca adevăr; fără notificări insistente.
- **Efort:** S–M.

### CI-E2. Explicații AI legate în interfață
- **Inspirație:** Origin (AI în aplicație), Copilot (vizualizări).
- **Ce vede utilizatorul:** pe Reports și Plans, buton „De ce?” care arată explicația cu sursele și incertitudinile („Ai cheltuit cu 18% mai mult la Restaurante: 3 tranzacții noi la …”).
- **Module existente:** `ai/groundedExplanation.ts`, `ai/planNarrative.ts`, `ai/unusualSpend.ts`, `ai/aiConsent.ts` — astăzi nelegate în UI. Gate-ul trebuie să actualizeze și `src/test/responsiveBundleClosure.test.ts`, care cere acum ca aceste module să nu fie importate.
- **Limită:** fără furnizor AI extern până la checkpoint-ul C-4; fără recomandări.
- **Efort:** M.

---

## Ce nu intră în plan (și de ce)

| Funcție la concurență | Motiv |
|---|---|
| Negocierea facturilor (Rocket, PocketGuard) | Necesită parteneri și operator uman |
| Sincronizare bancară automată (Plaid, Zenmoney) | Nu există agregator acoperitor pentru MD/RO fără furnizor plătit; importul de extrase existent rămâne soluția |
| Citirea SMS-urilor bancare (Moneon, Drebedengi) | Imposibil dintr-un PWA; ar necesita aplicație nativă |
| Investiții, scor de credit, cash advance | Licențe financiare |
| Depunerea declarației fiscale (Origin, Cash App) | Blocat legal (`AWAITING_OWNER_LEGAL`, C-3) |
| Sfaturi AI personalizate | Contrar regulii Moneiro „fără sfaturi” |

---

## Ordine, dependențe și decizii

| Gate | Depinde de | Migrare | Decizie proprietar necesară |
|---|---|---|---|
| CI-A1 Calendar facturi | – | mică (preferințe alertă) | canal de notificare (doar în aplicație?) |
| CI-A2 Abonamente | – | mică (respingeri) | – |
| CI-A3 Prognoză | CI-A1 | nu | pragul de avertizare implicit |
| CI-A4 Limită zilnică | – | nu | – |
| CI-A5 Lună/lună + watchlist | – | mică | – |
| CI-B1 Zero-based | – | da | metoda per gospodărie sau per perioadă |
| CI-B2 Plicuri, 50/30/20 | CI-B1 | da | maparea implicită Nevoi/Dorințe/Economii |
| CI-B3 Venit neregulat | CI-B1 | mică | minim vs medie ca implicit |
| CI-C1 Reguli categorisire | – | da | – |
| CI-C2 Taguri, subcategorii | – | da | – |
| CI-C3 Adăugare rapidă | – | nu | – |
| CI-C4 QR bon (cercetare) | – | nu | da, înainte de implementare |
| CI-D1 Cine a cheltuit | – | da | – |
| CI-D2 Evenimente împărțite | CI-D1 | da | participanți fără cont |
| CI-D3 Profil copil | – | mică | revizuire confidențialitate |
| CI-E1 Insigne | CI-A4 | nu | – |
| CI-E2 Explicații AI | – | nu | legarea modulelor faza 3–6 |
| CI-A6 Linia de ritm (Pace) | – | nu | – |
| CI-A7 Alerte sold/buget | CI-A1 | mică | pragul implicit |
| CI-A8 Scenarii „ce-ar fi dacă” | CI-A3 | nu | – |
| CI-A9 Istoric avere netă | – | posibil (instantanee) | – |
| CI-B4 Finanțat din economii | CI-B1 | mică | – |
| CI-B5 Exclude din buget | – | mică | – |
| CI-C5 Inbox „De revizuit” | – | mică | – |
| CI-C6 Șabloane tranzacții | CI-C3 | mică | – |
| CI-C7 Modul călătorie | CI-C2 | mică | – |
| CI-C8 Module activabile | – | mică | – |
| CI-C9 Șabloane categorii, vederi salvate | – | mică | – |
| CI-C10 Iconițe și culori categorii | – | mică | – |
| CI-C11 Locație pe tranzacție | – | mică | confidențialitate |
| CI-C12 Poza extrasului / mesaj | CI-C5 | nu | furnizor AI (C-4) pentru formate necunoscute |
| CI-C13 Interfață adaptivă | CI-C8 | nu | – |
| CI-D4 Comentarii pe tranzacții | – | da | – |
| CI-D5 Datorii „cine cui” | – | da | – |
| CI-E3 Rezumat săptămânal | CI-A1 | nu | e-mail: furnizor |
| CI-E4 Dashboard personalizabil | – | mică | – |
| CI-E5 Întreabă Moneiro | CI-E2 | nu | model AI extern (C-4) |
| CI-E6 Scor sănătate explicabil | – | nu | formulare fără scoring opac |
| CI-E7 Prognoză pe categorii | – | nu | – |
| CI-E8 Mesagerie + rezumat zilnic | CI-E3 | nu | furnizori, date în afara aplicației |
| CI-E9 Google Sheets | – | nu | furnizor extern |
| CI-E10 Widgeturi | CI-C3 | nu | aplicație nativă pentru widgeturi reale |

Ordinea recomandată: **A1 → A2 → A4 → A3 → A5**, apoi **C1 → C3**, apoi B, D, E.
Motiv: A și C îmbunătățesc imediat experiența zilnică fără să schimbe semantica
banilor; B și D ating modelul de date al bugetului și al gospodăriei și au nevoie
de decizii.

## Adăugiri după cercetarea pe site-urile oficiale (2026-09-30)

Funcții noi găsite pe site-urile aplicațiilor, care nu erau în etapele de mai sus.
Fiecare se atașează unei etape existente.

| Id | Funcție | Inspirație | Etapa | Efort |
|---|---|---|---|---|
| CI-A6 | **Linia de ritm („Pace”)**: cheltuiala cumulată pe zile în luna curentă, suprapusă peste luna trecută și peste buget; arată din ziua 10 dacă luna o ia razna | PocketGuard (Pace), Copilot (spending line) | A | S–M |
| CI-A7 | **Alertă „sold sub pragul sigur”** pe cont și **alertă înainte de depășirea bugetului** (la 80% și 100%) | Rocket Money, Moneon, PocketGuard | A | S |
| CI-A8 | **Scenarii „ce-ar fi dacă”** pe prognoză: adaug o cheltuială mare, mut salariul, anulez un abonament și văd noua curbă | Quicken Simplifi, Origin | A (după A3) | M |
| CI-A9 | **Istoric de avere netă și active** (grafic în timp, nu doar valoarea de azi) | Money Manager, Copilot, Empower | A | S–M |
| CI-B4 | **Cheltuială „finanțată din economii”**: o plată legată de un obiectiv/rezervă nu apare ca depășire de buget | Critica Forbes la Copilot | B | S–M |
| CI-B5 | **Exclude din buget** o tranzacție sau un cont (rambursări, transferuri, cheltuieli de serviciu) | Quicken Simplifi | B | S |
| CI-C5 | **Inbox „De revizuit”**: tranzacțiile noi (import, OCR) se marchează revizuite; filtre + editare în bloc | Monarch, PocketGuard | C | M |
| CI-C6 | **Șabloane de tranzacții** (cafea 45 MDL, benzină) pentru adăugare dintr-o atingere | Wallet, Cash Organizer | C | S |
| CI-C7 | **Modul călătorie**: valută temporară + tag automat pe eveniment până la data întoarcerii | Money Lover | C/D | M |
| CI-C8 | **Module activabile**: utilizatorul ascunde secțiunile nefolosite (datorii, economii, documente) | Деньги ОК | C | S |
| CI-D4 | **Comentarii și reacții pe tranzacții** între membrii gospodăriei („ce e asta?” 😅) | Honeydue, CoinKeeper | D | M |
| CI-D5 | **Datorii personale „cine cui datorează”** (împrumut unui prieten), cu memento | CoinKeeper, Money Lover | D | S–M |
| CI-E3 | **Rezumat săptămânal** în aplicație (și opțional e-mail): cheltuieli, ce urmează, progres obiective | Tiller („Hello, Money”), Zenmoney (rapoarte Telegram) | E | M |
| CI-E4 | **Dashboard personalizabil**: cardurile de pe Today se reordonează/ascund | Monarch | E | M |
| CI-E5 | **„Întreabă Moneiro”** în limbaj natural („cât am dat pe mâncare în august?”), răspuns calculat din date, cu sursele | Zenmoney, CoinKeeper, Origin, Rocket (Rowan) | E | L (necesită decizia C-4 pentru orice model extern; v1 = interpretare locală a întrebărilor frecvente) |
| CI-E6 | **Scor de sănătate financiară explicabil**: listă de verificare transparentă (fond de urgență, datorii, buget), nu un număr opac | Origin (Financial Health Score) | E | M — atenție la regula „fără scoring opac” |

### A doua completare (lista proprietarului, 2026-09-30)

| Id | Funcție | Inspirație | Etapa | Efort |
|---|---|---|---|---|
| CI-C9 | **Șabloane de categorii** la onboarding (student, familie, freelancer) + **vederi salvate** (filtre salvate pe Money/Reports) | YNAB | C | S–M |
| CI-C10 | **Iconițe și culori pe categorii** alese de utilizator, afișate în liste și grafice | Copilot, Spendee | C | S–M |
| CI-C11 | **Locație opțională pe tranzacție** (doar la cerere, stocată local/în rând, fără hartă externă implicit) | Spendee | C | M — decizie de confidențialitate |
| CI-C12 | **Poza extrasului / mesaj copiat din bancă sau chat** → tranzacție propusă pentru revizuire (parser local pe formate cunoscute; AI extern doar după C-4) | CoinKeeper | C | M–L |
| CI-C13 | **Interfață adaptivă**: categoriile și acțiunile cele mai folosite urcă primele; secțiunile nefolosite se pot ascunde (vezi C8) | Деньги ОК | C | S–M |
| CI-E7 | **Prognoză de cheltuieli pe categorii** din istoricul utilizatorului (medie/tendință explicabilă, marcată ca estimare) | Zenmoney | E | M |
| CI-E8 | **Rapoarte pe mesagerie** (Telegram, Viber, WhatsApp) și **rezumat zilnic** pe e-mail, pe lângă rezumatul săptămânal E3 | Zenmoney, Tiller | E | M–L — necesită furnizori/boti și decizie de proprietar (date financiare trimise în afara aplicației) |
| CI-E9 | **Sincronizare opțională cu Google Sheets** („datele rămân în tabelul tău”), peste exportul existent | Tiller | E | L — furnizor extern, decizie separată |
| CI-E10 | **Widgeturi**: în PWA doar comenzi rapide din manifest (C3); widgeturi native reale doar într-o viitoare aplicație nativă | Copilot, Spendee, Деньги ОК | E | S (PWA) / L (nativ) |

Acoperite deja în plan: dashboard personalizabil (E4), poze pe obiective (E1),
poza bonului la cash și poze atașate (C2), Leftover (există: safe-to-spend) și
limita zilnică (A4), Pace (A6), alertă cu N zile înainte (A1, A7), mai multe
metode de buget (B1–B2), consilier AI și întrebări în limbaj natural (E2, E5),
scor de sănătate explicabil (E6), sold proiectat și prognoză (A3, A8), calendar
zilnic cu cash-flow (A1), rapoarte/asistent AI (E2, E5), introducere prin voce
(modulul `voice`, C3), modul călătorie (C7), „bugete care se țin” (alertele A7 +
Pace A6), subcategorii (C2).

Nu preluăm: testament și planificare succesorală (conținut juridic,
`AWAITING_OWNER_LEGAL`), urmărire crypto/imobiliare automată, asigurare ID theft,
monitorizare dark web, cont cu dobândă, agent de călătorii (Albert), negociere
facturi.

## Model de preț (de decis separat)

Opțiunile observate la concurență, pentru discuție, nu pentru implementare:
freemium generos (EveryDollar: categorii nelimitate gratuit), „plătești cât
vrei” (Rocket Money, Lunch Money), licență pe viață (Zenmoney, CoinKeeper,
Деньги ОК — frecventă pe piața CSI), membri de familie incluși gratuit (Monarch,
YNAB). Lecție comună din recenzii: trial fără card și anulare vizibilă.
