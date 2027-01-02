# AVOREL S00 — audit și triere de securitate

Data: 2027-01-02. **S00 BLOCKED — nicio vulnerabilitate nu este declarată remediată în acest raport.**

## Dovezi
- Candidat rebrand: `27e5604daa986f34414260908bc4970664336b55`.
- Fix verificator fail-closed: `e7fe2fe130c8df7a1219f4792ba7a228a9c00b2b` (3 fișiere, fără modificări baseline/dependențe).
- [Draft PR #3](https://github.com/Parabellum333/moneiro-next/pull/3); [CI](https://github.com/Parabellum333/moneiro-next/actions/runs/53226314898); [E2E](https://github.com/Parabellum333/moneiro-next/actions/runs/53226314966).
- CI: npm ci, lint, typecheck, 4705 teste trecute / 3 sărite (371 fișiere trecute / 1 sărit), build, bundle budget PASS. Audit FAIL exact la cele 43 constatări noi. Testele structurale ulterioare nu au rulat. E2E: CAPTCHA-stub PASS; trei shard-uri principale încă în curs la ultima verificare.
- 43 perechi package/advisory noi față de baseline, nu 43 pachete distincte: 18 pachete, 4 critical, 15 high, 19 moderate, 5 low. 8 constatări în 3 pachete din arborele runtime; 35 în 15 pachete marcate dev în lockfile. Clasificarea nu demonstrează exploatabilitate în aplicație. O constatare din baseline a dispărut, informativ; baseline neschimbat.
- Registrul npm nu este accesibil agentului local; npm audit offline putea da false PASS înainte de fix. Raportul exact provine din CI online.

## Triere pe pachete
Coloana severitate: critical/high/moderate/low. Versiunile sunt cele din lockfile auditat. Țintele sunt candidați, nu remediere verificată; pentru pachete fără versiune fixă indicată se verifică intervalele oficiale și peer dependencies înainte de alegere.

| Pachet | Versiune | Arbore | Severități | Remediere propusă |
|---|---|---|---|---|
| `@vitest/mocker` | 3.2.7 | Dev | 0/0/1/0 | Actualizare coordonată cu Vitest; nu se separă modulul de versiunea suitei. |
| `cross-spawn` | 7.0.6 | Dev | 1/2/0/0 | Verificare 7.1.1+ pentru toate cele trei advisories; actualizare ESLint / foreground-child sau override compatibil testat. |
| `fast-uri` | 3.1.5 | Dev | 0/0/2/2 | Actualizare prin AJV / Workbox și verificarea tuturor celor 4 advisories. |
| `glob` | 11.1.0 | Dev | 0/0/2/1 | Actualizare Workbox / glob; verificarea versiunii patch pentru toate cele 3. |
| `i18next` | 24.2.3 | Runtime | 0/0/1/0 | Candidat 26.3.4+ (salt major); verificare react-i18next, detectarea limbii, fallback, interpolare și traduceri. |
| `js-yaml` | 4.3.1 | Dev | 0/1/0/0 | Actualizare prin @eslint/eslintrc; test lint. |
| `minimatch` | 3.1.5, 5.1.9, 10.2.5 | Dev | 0/0/2/0 | Trei familii de versiuni; actualizare selectivă prin ESLint, typescript-eslint, glob, filelist. |
| `parse5` | 7.3.0 | Dev | 0/1/0/0 | Actualizare prin jsdom; verificare test DOM și accesibilitate. |
| `postcss-selector-parser` | 6.1.4 | Dev | 0/0/2/0 | Actualizare prin Tailwind/PostCSS nested; verificare output CSS. |
| `react-router` | 7.18.2 | Runtime | 0/3/3/0 | Candidat react-router-dom 7.18.7; verificare toate cele 6 advisories, routing, auth redirect, 404 și PWA. |
| `semver` | 6.3.1, 7.8.5 | Dev | 0/0/2/0 | Două familii de versiuni; actualizare prin Babel și typescript-eslint; nu se forțează o singură majoră. |
| `serialize-javascript` | 7.0.7 | Dev | 0/0/0/1 | Actualizare prin Rollup plugin terser / Workbox; verificare build PWA. |
| `source-map-js` | 1.2.1 | Dev | 0/1/0/0 | Actualizare prin postcss; test build și CSS. |
| `terser` | 5.49.0 | Dev | 0/0/1/0 | Actualizare prin Vite și Rollup plugin terser; test build / PWA. |
| `tinypool` | 1.1.1 | Dev | 2/0/0/0 | Advisories critice: candidată 2.1.2+; Vitest 3 cere 1.x, deci necesară migrare coordonată, nu override major orb. |
| `vite` | 6.4.3 | Dev | 1/1/3/1 | Candidat minim 6.4.6+ pentru advisory critic; verificare și pentru celelalte 5, compatibilitate plugin React/PWA/Vitest. |
| `ws` | 8.21.1 | Dev | 0/5/0/0 | Actualizare jsdom / ws; test DOM și WebSocket. |
| `zod` | 3.25.76 | Runtime | 0/1/0/0 | Candidat 4.6.6+ (salt major); verificare @hookform/resolvers, validare financiară și mesaje de eroare, fără migrări DB/Edge în acest gate. |

## Inventar exact al constatărilor noi
Identificatorii numerici sunt cei din raportul npm audit de mai sus; fiecare rând este o pereche distinctă. Titlurile și detaliile tehnice sunt în logul CI.

| Pachet | Source ID | Severitate |
|---|---:|---|
| `@vitest/mocker` | 1242767 | moderate |
| `cross-spawn` | 1250823 | critical |
| `cross-spawn` | 1251546 | high |
| `cross-spawn` | 1251581 | high |
| `fast-uri` | 1243098 | moderate |
| `fast-uri` | 1243101 | low |
| `fast-uri` | 1243104 | moderate |
| `fast-uri` | 1243107 | low |
| `glob` | 1250742 | moderate |
| `glob` | 1255212 | moderate |
| `glob` | 1255221 | low |
| `i18next` | 1250194 | moderate |
| `js-yaml` | 1255210 | high |
| `minimatch` | 1244623 | moderate |
| `minimatch` | 1251034 | moderate |
| `parse5` | 1253787 | high |
| `postcss-selector-parser` | 1243379 | moderate |
| `postcss-selector-parser` | 1254467 | moderate |
| `react-router` | 1250826 | high |
| `react-router` | 1250828 | high |
| `react-router` | 1250829 | moderate |
| `react-router` | 1251023 | moderate |
| `react-router` | 1251043 | high |
| `react-router` | 1251045 | moderate |
| `semver` | 1253088 | moderate |
| `semver` | 1253089 | moderate |
| `serialize-javascript` | 1243082 | low |
| `source-map-js` | 1241209 | high |
| `terser` | 1251040 | moderate |
| `tinypool` | 1241260 | critical |
| `tinypool` | 1241261 | critical |
| `vite` | 1242622 | moderate |
| `vite` | 1242651 | moderate |
| `vite` | 1242658 | high |
| `vite` | 1242724 | low |
| `vite` | 1242730 | moderate |
| `vite` | 1253286 | critical |
| `ws` | 1251030 | high |
| `ws` | 1255200 | high |
| `ws` | 1255213 | high |
| `ws` | 1255226 | high |
| `ws` | 1255230 | high |
| `zod` | 1243066 | high |

## Ordine de remediere
1. Închidere preflight și autorizare owner pentru sub-gate separat de remediere; repo curat, branch exact, un singur writer. Nu se regenerează baseline.
2. Runtime: upgrade React Router în cadrul 7.x, apoi i18next și Zod în commituri izolate după verificarea compatibilității (majoră pentru ultimele două). Pentru fiecare npm ci, audit online atât full cât și omit=dev pentru triere, lint, typecheck, teste de domeniu și build. Zod: validarea sumelor, limitelor, importurilor, formularelor; i18next: EN/RO, fallback și pluralizare; router: navigare și auth/404/PWA.
3. Dev critic: Vite, cross-spawn, Vitest/tinypool. Verificare peer dependencies și versiuni corelate; fără expunere dev server în exterior. Verificarea pachetului PWA este obligatorie când se schimbă lanțul Vite/Workbox.
4. Restul dev: actualizare părinți în grupuri mici (ESLint/Babel, jsdom, Tailwind/PostCSS, Workbox/Rollup), inspectarea diferențelor de lockfile și a tuturor versiunilor multiple. Numai override compatibil demonstrat prin teste, nu forțarea unei majore.
5. Criteriu de acceptare: audit real fără erori de registru, zero constatări noi în gate-ul baseline existent, evaluare distinctă a constatărilor preexistente, teste/lint/typecheck/build/bundle PASS, testări structurale și E2E exact-SHA PASS, fără retry ascuns. Zero merge, deploy, date sau infrastructură. S00 rămâne BLOCKED dacă oricare lipsește.

## Referințe
Advisory React Router: https://github.com/advisories/GHSA-x8j4-g9rr-8j87 ; versiunile efectiv acceptate se reconfirmă pentru fiecare advisory folosind raportul live și sursele oficiale. Nu se execută `npm audit fix --force` și nu se editează manual lockfile pentru a ascunde rezultate.
