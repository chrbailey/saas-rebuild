# Usage Audit Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome extension that scans a signed-in SaaS app, optionally counts real feature use, and reports what is used, idle, unknown, and replaceable.

**Architecture:** `extension/` is plain ES modules with no build step. Pure modules in `extension/lib/` hold every decision and run under `node --test`; `background.js`, `panel.js`, and `report.js` only connect them to Chrome. One bundle file loads into the existing run directory through `tools/import_audit.py`.

**Tech Stack:** Manifest V3 (Chrome 140+), side panel, `scripting`, session `declarativeNetRequest`, Navigation API, `publicSuffix` where present; Python 3.11+ and `jsonschema` for the import; Playwright for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-23-usage-audit-extension-design.md`

## Global Constraints

- No runtime dependency, remote code, or server. The extension's page policy allows connections to `https://api.anthropic.com` only.
- Artifact `schema_version` stays `0.13.0`; no skill version bump.
- Site access is optional and requested per site at the click.
- Page text is untrusted: escape on render, never `innerHTML` raw page text.
- "Not yet known" is never shown or counted as unused.

## Review Focus

- A list hidden behind a saved filter shows zero: stays "not yet known".
- A row or button carries a customer name: never reaches storage or an export.
- An address changes data when merely opened (`/logout`, `/delete?id=`): never opened.
- The panel closes or the session signs out mid-scan: progress is kept and the scan resumes.
- Two staff files for the same person, or a file for another app: replaced, and refused with a reason.

## Tasks

### Task 1: Addresses and words
**Files:** `extension/lib/routes.js`, `extension/lib/words.js`; test `tests/extension/routes.test.mjs`, `words.test.mjs`
**Produces:** `scopeFor(url, registrable) -> {hosts, label}`, `inScope(url, scope)`, `routeKey(url) -> string`, `isRecordRoute(key)`, `linkRisk({href, text}) -> null | reason`, `safeLabel(text) -> string`, `safePath(key) -> string`
- [ ] Tests: ids, uuids, hash routes, HubSpot object types, NetSuite `rectype`; hazardous links refused; `safeLabel("Assign to Jane Smith") === "Assign to …"`
- [ ] Implement, run `node --test tests/extension/routes.test.mjs tests/extension/words.test.mjs`, commit

### Task 2: Verdict rules port and cadence
**Files:** `extension/lib/rules.js`; test `tests/test_extension_rules.py`
**Produces:** `deriveUsage(feature)`, `decide(feature) -> {verdict, rule_id, evidence_ids}`, `cadence(activeDays, windowDays)`. Cadence stays in JavaScript: `derive_usage` in Python accepts a declared cadence once counts are positive
- [ ] Parity test over a generated grid of features; both sides must agree on every case
- [ ] Implement both, run the full Python suite, commit

### Task 3: Reading a page and classifying it
**Files:** `extension/lib/extract.js` (`extractPage(options)`, self-contained), `extension/lib/classify.js` (`classifyRoute(label, key) -> {type, kind}`)
**Produces:** page facts `{status, login, denied, name, links, menusUnopened, buttons, fields, tables, empty, filtered}`
- [ ] Covered by the browser test in Task 7; `classifyRoute` by unit tests

### Task 4: Scan loop
**Files:** `extension/lib/scanner.js`; test `tests/extension/scanner.test.mjs`
**Produces:** `createScan({startUrl, scope, since})`, `runScan(scan, driver, {onProgress, shouldStop, limits})` where `driver = {visit(url) -> facts, {left: true}, or null}`; `addPage(scan, facts)` for a page opened by hand
- [ ] Tests with a fake driver: breadth-first, page cap reported, hazard skipped, stops on sign-in and on two refusals, resumes from saved state

### Task 5: Evidence, jobs, recording files, bundle
**Files:** `extension/lib/evidence.js`, `jobs.js`, `recording.js`, `bundle.js`; `skills/saas-rebuild/tools/import_audit.py`; tests beside each
**Produces:** `buildFeatures({scan, recordings, answers, now})`, `buildJobs(features)`, `cancelCandidates(features)`, `makeSetup`, `readSetup`, `makeUsageFile`, `readUsageFile`, `mergeUsage`, `makeBundle`
- [ ] Every feature validates against `feature-inventory.schema.json`; the imported run passes `build_spec.py` and `render_status.py`

### Task 6: Extension surfaces
**Files:** `extension/manifest.json`, `background.js`, `panel.html/js`, `report.html/js`, `ui.css`, `content/recorder.js`, `lib/report-view.js`, `lib/plan.js`, icons
- [ ] Panel: scan, progress, record, staff consent. Report: four groups, jobs, answers, import, exports, Claude draft
- [ ] `plan.js` sends `claude-opus-5-6` with structured output; checks `stop_reason` before parsing

### Task 7: Fictional app and browser test
**Files:** `tests/extension/fixture-app.mjs`, `tests/extension/browser.mjs`, and `scan`, `resume`, and `staff` `.e2e.mjs`
- [ ] Planted truth matches exactly, zero writes reach the server, no planted name, email, or typed text in any export, two staff files merge

### Task 8: Docs, packaging, CI
**Files:** `README.md`, `extension/README.md`, `docs/assurance-case.md`, `SKILL.md` pointer, `web/` page section, `scripts/package_extension.py`, `.github/workflows/ci.yml`, `.github/CODEOWNERS`
- [ ] Full suite, web sync, packaging check, fresh review, push, draft pull request
