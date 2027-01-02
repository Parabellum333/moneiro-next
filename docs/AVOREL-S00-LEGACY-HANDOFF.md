# AVOREL S00 — Legacy change package

Date: 2027-01-02. Status: **partial handoff, not release approval**.

This is the exact 33-file code/asset change package for the older JavaScript static PWA, not the React/TypeScript Moneiro Next application. It is published to the approved documentation branch following explicit owner authorization of the public destination. No code was merged into master, no deploy occurred, and no unrelated legacy files, environment files, databases or user records are included. A pattern-based scan found zero token/key or credential-assignment matches; this is not an exhaustive secret audit.

## Integrity

- Baseline legacy Git commit: `524bc8dea93434bc4b784bcd45b3a2d1f5f6f7e1`, branch `chore/stage-1-prototype-cleanup`.
- Download: [AVOREL-S00-LEGACY.patch.gz](./AVOREL-S00-LEGACY.patch.gz).
- Gzip file: 320,738 bytes. SHA-256: `7BEFD6EB73E08A45647D87BF0AAC47AB11AE9712CCB46C061CD9CBAF71FBC8C0`.
- Uncompressed patch: 840,633 bytes. SHA-256: `5BA9F9F34122BEC2FF3220BC46A7EC39FA2C7F235200E461B5C176506D9FCBAE`.
- Git blob: `89e78bbc522c8cd8600cc88186a234ea0fa2a359`.
- 31 modified paths, 2 new files: `scripts/render-avorel-assets.ps1`, `test/avorel-brand.test.js`. Five PNG assets included as Git binary diffs.

## Apply only on a clean legacy checkout at the exact baseline

Extract the gzip with a gzip utility (e.g. 7-Zip) and verify both checksums. From the root of the **legacy** repository, not moneiro-next:

```powershell
git rev-parse HEAD
git status --short
git apply --check --unidiff-zero PATH_TO_EXTRACTED_PATCH
git apply --unidiff-zero PATH_TO_EXTRACTED_PATCH
node scripts/lint.js
node scripts/check-i18n.js --strict
node --test --test-isolation=none
git diff --check
```

Stop if the baseline differs, if there is an overlapping working-tree change, if any check fails, or if the intended repository is unclear. Do not apply twice on the already-rebranded workspace. No force, reset, deployment or credential changes.

## Evidence

Local checks: lint PASS; i18n strict PASS (12 lazy locales still have 26 missing keys each, prior coverage); Node 15/15 PASS using current-process isolation; whitespace check PASS; reverse applicability PASS. The standard build test process remains blocked by sandbox spawn EPERM. PNG visual review was performed for the maskable icon and social card; full browser/UI/PWA/E2E were not executed.

Product identity, provisional logo and public-facing copy changed. Existing local storage keys, technical PWA IDs, operational domain, data contracts, auth and draft legal text remain unchanged. The modern Next checkout is unavailable; do not treat the legacy patch as modern source or as completion of S00.
