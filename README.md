# SaaS Rebuild

[![Contract tests](https://github.com/chrbailey/saas-rebuild/actions/workflows/ci.yml/badge.svg)](https://github.com/chrbailey/saas-rebuild/actions/workflows/ci.yml)
[![Reference implementation](https://github.com/chrbailey/saas-rebuild/actions/workflows/test.yml/badge.svg)](https://github.com/chrbailey/saas-rebuild/actions/workflows/test.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Prove what your SaaS actually does. Keep every byte of your data. Rebuild only the part you need.**

Renewal in six weeks and nobody can say which of the modules you pay for are
used? Migration on the calendar with the data export scheduled for *after*
the contract decision, when the attachments, audit history, and configuration
that explain the data are the first things lost?

SaaS Rebuild is a free, open-source (MIT) set of tools for a business app or ERP
that you administer. They help you find out which parts your company uses, get a
full copy of your data out, and plan a smaller replacement for the parts that
matter.

### Start with your question

| Your question | Use this | What you need | What you get |
|---|---|---|---|
| What does my company use in this app? | [Chrome extension](#the-chrome-extension) | Chrome and an admin sign-in | One report: used, idle, not yet known, and what could replace the used parts |
| Which apps on our SAP Fiori launchpad get used? | The same extension, [on the launchpad](extension/README.md#on-an-sap-fiori-launchpad) | Chrome and a launchpad sign-in | Each app as used or not yet known. It never calls one idle |
| Which scripts touch our NetSuite transactions? | [NetSuite audit prompt](#the-netsuite-audit-prompt) | Claude in Chrome and a NetSuite Administrator session | A first report on script deployments, their triggers, and any evidence they ran |
| Can something do a first pass for me? | [Autopilot](#autopilot-log-in-approve-once-watch) | Claude Code and your own sign-in | A live status page, then one spec to build from |
| Should we renew, shrink, or replace it? | [Full teardown](#what-a-teardown-produces), in Claude Code or the [browser workspace](https://saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app) | Admin access, exports, and time | A cited verdict for every feature, an export plan, and a rebuild plan |
| How do I get our data out? | [Extraction recipes](#every-documented-way-to-get-your-data-out-of-29-b2b-apps) | Nothing | The documented export routes for 29 apps |
| What does a finished rebuild look like? | [Export-compliance screening](#reference-rebuild-export-compliance) | Python 3.11 or later | A working replacement for one kind of SaaS |

You can start small: the extension's results load into the full toolkit, so a
first scan is a head start on a full teardown.
[How the parts work together](#how-the-parts-work-together) shows the path.

**What a full teardown leaves you with:**

- **An evidence-cited verdict for every feature**, KEEP / SIMPLIFY / DROP /
  DEFER. The schemas reject a verdict with no cited evidence, and the
  validator never lets a quiet 30-day log prove a year-end feature unused.
- **An export plan and preservation manifest.** Run approved exports
  separately, record coverage and gaps, and check the captured file hashes.
- **A rebuild plan with historical replay acceptance criteria** for testing
  the replacement before cutover.

**Who it is for.** IT and ops admins facing a renewal or true-up; finance and
ops leads who have to sign it; teams leaving NetSuite, Salesforce, QuickBooks,
HubSpot, Microsoft 365, or another of the
[29 applications with a documented export route](skills/saas-rebuild/corpus/README.md#covered-applications);
consultants and MSPs who want the rationalization engagement as a repeatable,
machine-checked deliverable; builders replacing a bloated tool with something
smaller.

**Where it stops.** It reads only the part you already own: configuration,
data, observed workflows, integrations, contracts, and history. It does not
touch vendor source code or bypass access controls. The 29 export recipes are
researched from vendor documentation and not yet verified against live
tenants, so every route is a hypothesis to check in your own account. The other
parts have limits too, and [what is in this repository](#what-is-in-this-repository)
says how far each one has been tested. Use it only on software and data you are
authorized to administer.

**Looking for problems in SAP transactions instead?** That is a separate
project, [SAP Transaction Forensics](https://github.com/chrbailey/SAP-Transaction-Forensics).
It reads the orders, deliveries, invoices, and journal entries themselves, and
looks for problems in them. SaaS Rebuild looks at features and screens, and asks
which of them are used.

## Five-minute quickstart (no tenant required)

Ready to look at an app of your own? Go to [the Chrome extension](#the-chrome-extension)
or [the NetSuite audit prompt](#the-netsuite-audit-prompt). The three doors below
let you try the rest without one.

**Door 1 — the hosted browser workspace, nothing to install.**

1. Open [saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app](https://saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app)
   and click **Open the workspace**.
2. Paste an Anthropic API key when asked. The app is fully static: the key
   is kept in your browser's localStorage and sent only to
   `api.anthropic.com`. Clear it from the same dialog whenever you like.
3. Pick a model (Claude Opus 5 by default; Sonnet 5 or Haiku 4.5 for cheaper
   passes), optionally tick a reference playbook, and optionally attach one
   of the 29 extraction recipes for the application you are auditing.
4. Type something like *"Tear down the CRM tenant I administer and tell me
   what we actually use."* The assistant opens with the scoping questions,
   then asks you to run exports and queries in your own tenant and paste the
   sanitized results. It has no connector into your account, and the protocol
   instructs it never to ask for credentials.

Every artifact below arrives as a fenced block with a download button.
Sessions autosave in the browser and the conversation can be exported and
re-imported, so a teardown can pause and resume (reselect the protocol,
model, and playbooks after importing on another machine). Expect real API spend on a serious engagement;
the protocol prompt is large, and prompt caching is on to reduce it. Want to
look before you paste a key? The [recipe corpus](#every-documented-way-to-get-your-data-out-of-29-b2b-apps)
is browsable at `#/corpus` without one.

The same app can be served locally from a clone
(`cd web && python3 -m http.server 8080`, then open `http://localhost:8080`);
see [`web/README.md`](web/README.md).

**Door 2 — the Claude Code plugin.** Inside Claude Code:

```text
/plugin marketplace add chrbailey/saas-rebuild
/plugin install saas-rebuild@chrbailey-plugins
```

That adds two slash commands: `/saas-rebuild:saas-rebuild` (the teardown
protocol) and `/saas-rebuild:export-compliance` (the reference rebuild).
Unlike the browser workspace, Claude Code can use whatever authorized
connectors and files you give it, so the export steps can run in the same
session.

**Door 3 — see the machine checks bite.** From a clone of this repository, run
the same validator CI runs against the fictional worked example:

```bash
python -m pip install --requirement requirements-dev.txt
python skills/saas-rebuild/tools/validate_artifacts.py examples/synthetic-crm
```

Expected output:

```text
artifact validation passed (4 features, 4 pairs)
```

That one line means every artifact passed its JSON Schema and the cross-file
checks schemas cannot express: evidence ids resolve, graph edges land on real
nodes, dataset lineages never cross roles, and every preserved file has the
byte size and SHA-256 digest its manifest claims. Change one digit of a digest
in `preservation-manifest.json` and the command exits non-zero. Then read the
verdicts it produced in
[`examples/synthetic-crm/usage-analysis.md`](examples/synthetic-crm/usage-analysis.md);
a test fails if that Markdown ever drifts from the JSON it is rendered from.

**Then, on a tenant you administer.** In Claude Code (in the workspace, type
the same sentence without the slash command):

```text
/saas-rebuild:saas-rebuild Tear down the CRM tenant I administer and tell me what we actually use.
```

In Claude Code, if the application is one of the
[29 covered applications](skills/saas-rebuild/corpus/README.md#covered-applications),
the protocol starts from that recipe's documented export routes; in the
workspace, attach the recipe in step 3 to give the assistant the same start.
Every route is a hypothesis to verify in your tenant, not a promise.

### Manual skill install

```bash
cp -R skills/saas-rebuild ~/.claude/skills/
```

For a project-scoped install, copy it to `.claude/skills/saas-rebuild/` in
that project. Review any project skill before accepting the workspace trust
prompt.

Versioned ZIPs, `SHA256SUMS`, and build-provenance attestations are published
on [GitHub Releases](https://github.com/chrbailey/saas-rebuild/releases). They
are generated from the tagged source rather than committed back into the
repository.

## What a teardown produces

You walk away with a folder that answers the three questions a renewal, a
migration, or a rebuild actually turns on: *what do we use*, *what must we
keep*, and *what would replace it*. It locks the definition of success before
the evidence walk, then scores the observed system against that exact benchmark
without converting unknowns into zeros. Half of it is for machines and half
for the people who have to sign off:

| Artifact | Role |
|---|---|
| `teardown.json` | Resumable run state, preflight status, data boundary, and action log |
| `autopilot.json` | The steps of an autopilot run, what the signed-in role can do, and what still needs a person |
| `success-profile.json` | Approved, pre-evidence outcomes, weighted criteria, acceptance methods, non-goals, and constraints |
| `evaluation-scorecard.json` | Evidence-cited benchmark crosswalk with score, assessed coverage, must-have gate, and benchmark digest |
| `feature-inventory.json` | Features, usage, verdicts, and typed evidence citations |
| `interviews.jsonl` | Optional: pseudonymous interview statements, given with consent, that interview citations link to |
| `inventory.md` | Human-readable surface inventory |
| `usage-analysis.md` | KEEP / SIMPLIFY / DROP / DEFER decisions and reasons |
| `graph.json` | Typed feature, process, entity, script, report, and integration graph |
| `extraction-runbook.md` | Supported route, fields, cadence, and validation for each retained entity |
| `preservation-manifest.json` | Full-tenant export inventory, file digests, gaps, and acceptance |
| `pairs.jsonl` | Provenance-bearing behavior and judgment pairs with isolated dataset roles |
| `REBUILD_PLAN.md` | Target selection, milestones, bridges, replay criteria, and cutover gates |

Verdicts control what is rebuilt; they never control what is preserved.

Two tools turn the same folder into pages for people: `status.html`, the live
results page, and `rebuild-spec.html` with its `rebuild-spec.json`, the spec to
build from. The [command-line tools](#command-line-tools) section has both.

Here is what a verdict table looks like, copied from the
[synthetic worked example](examples/synthetic-crm)'s `usage-analysis.md`.
Each row cites evidence ids that resolve to typed citations with a coverage
horizon; the example was built so that all four verdicts appear and so that
the DROP and the DEFER differ only in how far the evidence reaches:

| Feature | Verdict | Why | Evidence |
|---|---|---|---|
| `customer-search` | KEEP | Observed daily lookup is required to service customers; retain the behavior behind a smaller search contract. | `ev-search-runtime`, `ev-search-criticality` |
| `bulk-customer-import` | SIMPLIFY | Keep weekly CSV ingestion but replace flexible mappings with a versioned template and deterministic validation. | `ev-import-runtime` |
| `social-enrichment` | DROP | The disabled connector has zero executions across the complete synthetic history and supports no identified process. | `ev-enrich-config`, `ev-enrich-runtime` |
| `annual-tax-certificate` | DEFER | The short window cannot establish non-use for an annual obligation; obtain year-end evidence before selecting the target. | `ev-tax-window`, `ev-tax-contract` |

`ev-enrich-runtime` has `all-time` coverage, so zero executions can support a
DROP. `ev-tax-window` covers 60 days that exclude year end, so zero runs
cannot demote an annual obligation, and the feature is DEFER with usage
`unknown`. That asymmetry is the rule the validator enforces: configuration
alone does not prove use, and a short window does not prove non-use.

## The Chrome extension

The [SaaS Usage Audit extension](extension/README.md) is the quickest way to see
what one app is used for. Sign in to the app as its admin, open the extension,
and approve that one site. It opens the app's menu pages, reads the lists on
them, and writes one report.

- **Used** needs evidence: a list with records in it, a recent date in the app's
  own "last used" column, or counted use by staff. For lists of set-up items, such
  as workflows, records alone are not enough.
- **Idle** needs proof too, such as an empty list in an account you confirm is
  over a year old.
- **Not yet known** is everything else. It is never counted as idle.

Fixed rules decide this, never a model. The guide lists
[all of them](extension/README.md#how-it-decides).

Then you can:

- **Count real use.** Staff who agree can count the screens and buttons they use
  for a few weeks. Each person sends a file back, and you add it to the report.
- **Answer "Would work stop?"** for each used feature. The answers decide what a
  replacement must do.
- **Ask for a replacement plan.** This is optional. The report shows the exact
  text first, and you can paste it into Claude or use your own Anthropic API key.
- **Save the results** as a web page or PDF, a CSV table, or an audit file that
  the rest of this toolkit can load.

**What it leaves alone.** It does not press the app's buttons, fill in its forms,
or read cookies or passwords. It blocks edit and delete requests (PUT, PATCH, and
DELETE) from the scan tab while it runs. It does not block POST, because many apps
use POST to read, so a page that saves something when it opens can still do so.
Results stay in your browser until you save or send them.

**On an SAP Fiori launchpad** it opens each tile's app as a screen of its own.
Nothing there is called idle and no replacement is suggested, because a launchpad
shows only the apps your roles include, and SAP can leave out rows your sign-in
may not see.

**How far it has been tested:** on fictional apps, and on a mock launchpad built
with OpenUI5. It has not been run on a live vendor account, a real SAP system, or
SAP's own launchpad. It is not in the Chrome Web Store or in the GitHub Releases,
so you [load it from this repository](extension/README.md#install-it).

## The NetSuite audit prompt

Sign in to NetSuite in Chrome, open the Claude in Chrome side panel, and paste the
[audit prompt](skills/saas-rebuild/references/netsuite-chrome-audit.md). Claude
starts with transaction script deployments and returns a first report with the
records they affect, their triggers, and any evidence they ran. Type **continue**
to review more deployments and the related forms, fields, and workflows. The
prompt keeps Claude to read-only pages and tells it not to open individual
transactions, customers, or employees.

See the [first report](skills/saas-rebuild/references/netsuite-audit-example.md)
it aims for, which is fictional. The hosted workspace has the same prompt with a
copy button on its [NetSuite page](https://saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app/#/netsuite). Neither
needs an API key.

## Autopilot: log in, approve once, watch

For a first pass that needs no setup, ask for an autopilot run:

```text
/saas-rebuild:saas-rebuild Autopilot my HubSpot. Just run it and show me what I actually use.
```

You log in yourself and answer one question about what may be read. The run
then records what your role can do, starts the app's own exports, maps every
screen, and attaches usage evidence, while a local `status.html` page shows
live progress and ends on one number: how many of the features found show
evidence of use. Accounts without admin access get findings scoped to that
role, and "not yet known" is never counted as unused.

Autopilot is a first pass, not the full teardown. It runs no interviews,
reads no contracts, uses no API token, calls no model endpoint, and produces
no scorecard; it lists those as follow-ups. The
[autopilot protocol](skills/saas-rebuild/references/autopilot.md) is
app-neutral. The first app-specific
[run sheet is for HubSpot](skills/saas-rebuild/references/autopilot-hubspot.md)
and has been checked twice against a live Free-plan account. Paid-tier screens and
non-admin accounts are still unverified there.

When the pass finishes, one command turns the run folder into a portable
spec, `rebuild-spec.json` with a readable `rebuild-spec.html` beside it:

```text
python skills/saas-rebuild/tools/build_spec.py ~/Documents/saas-rebuild/teardowns/hubspot
```

The spec lists what to build (only features with usage evidence), what not to
build, what is still undecided, and the recorded history cases a rebuild has
to reproduce. Any person or language model can build from that one file.

The results page is not sent anywhere unless you choose to share it.

## How the parts work together

Most routes end in the same kind of folder, so you can begin with the quickest one
and go deeper later.

```mermaid
flowchart TD
    X["Chrome extension"] -->|audit file| I["import_audit.py"]
    I --> F["Run folder<br/>teardown.json · feature-inventory.json"]
    P["Autopilot in Claude Code"] --> F
    T["Full teardown<br/>Claude Code or browser workspace"] --> F
    R["Extraction recipes"] -.->|export routes to check| T
    J["Jev model perception<br/>optional, can only raise scrutiny"] -.-> F
    F --> V["validate_artifacts.py<br/>refuses what the evidence does not support"]
    F --> S["render_status.py<br/>status.html"]
    F --> B["build_spec.py<br/>rebuild-spec.json and .html"]
```

- **The extension's word is not taken on trust.** `import_audit.py` works out every
  usage and verdict again with the toolkit's own rules, and refuses a file that
  does not agree.
- **The browser workspace has no file system.** It gives you each file as a
  download, and you put them in one folder to run the tools on them.
- **The NetSuite prompt gives a written report,** not files for this folder. Use it
  as a starting point for a teardown.
- **Export-compliance screening stands alone.** It is an example of a finished
  rebuild, not a step in a teardown.

## Command-line tools

They run on your own computer, from a clone of this repository. Most of them read a
run folder, such as `runs/example`.

| Tool | What it does | Command |
|---|---|---|
| `import_audit.py` | Loads the Chrome extension's audit file into a new run folder | `python skills/saas-rebuild/tools/import_audit.py audit.json runs/example` |
| `render_status.py` | Writes `status.html`, the results page | `python skills/saas-rebuild/tools/render_status.py runs/example` |
| `build_spec.py` | Writes `rebuild-spec.json` and `rebuild-spec.html` | `python skills/saas-rebuild/tools/build_spec.py runs/example` |
| `validate_artifacts.py` | Checks a complete teardown, file by file and across files | `python skills/saas-rebuild/tools/validate_artifacts.py runs/example` |
| `jev_run.py` | Runs the optional model perception; offline and off by default | `python skills/saas-rebuild/tools/jev_run.py --mode offline runs/example` |
| `run_evals.py` | Checks and prints the skill's evaluation cases | `python skills/saas-rebuild/tools/run_evals.py` |
| `xscreen` | Screens a party list against U.S. government lists | See the [export-compliance skill](skills/export-compliance/SKILL.md) |

Only the validator needs a package, listed in
[`requirements.txt`](skills/saas-rebuild/requirements.txt). The others use Python's
standard library. A folder from the extension or from autopilot is a first pass, so
the validator fails on it and lists the files a full teardown still has to add.

## Every documented way to get your data out of 29 B2B apps

Even if you never run a teardown, the
[extraction-recipe corpus](skills/saas-rebuild/corpus/README.md) is worth a
bookmark. For each application it records what the vendor's own terms say you
may export, every documented extraction route in preference order (bulk
export, API, report builder, file storage, audit log, configuration export),
the roles and SKUs that gate each route, rate limits, retention clues, and
where attachments and audit history hide. Every claim carries a cited, dated
source. Browse it in the
[hosted workspace](https://saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app/#/corpus)
(filter by name, vendor, or category; no API key needed) or as JSON in
[`skills/saas-rebuild/corpus/extraction-recipes/`](skills/saas-rebuild/corpus/extraction-recipes/).

Covered today (accounting, ERP, CRM, HR and payroll, spend, payments,
productivity, communication, recruiting, and project management):

Asana · BambooHR · BILL · Brex · Deel · Dynamics 365 Business Central ·
Dynamics 365 Sales · Expensify · FreshBooks · Freshsales · Google Workspace ·
Greenhouse · HubSpot · Microsoft 365 · Microsoft Teams · NetSuite · Paylocity ·
Pipedrive · QuickBooks Online · Ramp · Sage Intacct · Salesforce ·
SAP Business One · SAP Concur · Square · Stripe · Xero · Zoho Books · Zoho CRM

The target index names 100 applications; at v0.13, 29 have schema-validated
recipes, listed in the
[covered applications](skills/saas-rebuild/corpus/README.md#covered-applications)
table. Every recipe is marked `doc-derived-unverified`: researched from
vendor documentation, never yet exercised against a live account. If you
administer one of these applications, the single most valuable hour you can
give this project is to try the documented routes against reality and
[file what matched and what did not](https://github.com/chrbailey/saas-rebuild/issues/new?template=recipe-verification.yml).
The schema has `community-verified` and `tenant-verified` statuses waiting to
be earned.

## The 60-second model

Most modernization work starts from what the old product *offers*. SaaS
Rebuild starts from what one tenant *uses* and can prove.

```mermaid
flowchart TD
    A["Authorized tenant evidence"] --> B["Typed feature and process model"]
    B --> C["KEEP · SIMPLIFY · DROP · DEFER"]
    C --> D["Preservation export + target architecture"]
    D --> E["Parallel run + historical replay"]
```

Evidence is gathered in five layers, and each conclusion says which layer it
rests on:

| Layer | Questions answered | Evidence |
|---|---|---|
| Structure | What exists or was configured? | Metadata, setup, schemas, code, roles |
| Runtime | What actually happened? | Transactions, executions, audit logs, integrations |
| Human and commercial | What matters, and what was paid for? | Interviews, workarounds, contracts, SLAs |
| Preservation | What must survive even if it is not rebuilt? | Full exports, files, history, config, checksums |
| Verification | Does the replacement preserve intended behavior? | Held-out cases, replay, expected-divergence register |

Three rules do most of the work. Configuration alone does not prove use. A
short telemetry window does not prove non-use. A plausible model answer does
not prove equivalence.

**Where each capability should go.** "Distill a SaaS" is meant behaviorally:
reduce an observed system to the smallest explicit set of data contracts,
rules, workflows, and interfaces that preserve the behavior the organization
still needs. The output is not automatically a Claude skill. The protocol
selects the right runtime for each capability:

| Capability shape | Normal target |
|---|---|
| Knowledge work, analysis, document transformation | Skill plus schemas and tools |
| Deterministic calculations or file transforms | Tested library, script, or service |
| Shared transactional state, concurrency, permissions | Application, database, and auth |
| Cross-system orchestration | Workflow engine or integration service |
| Regulated or irreversible decision | Deterministic controls plus human approval |

A serious rebuild is usually hybrid. The skill may become the reasoning and
orchestration layer; it should not impersonate a ledger, identity provider, or
multi-user database.

The teardown can also emit provenance-bearing perception, judgment, replay,
and design pairs. Dataset roles are assigned by case lineage before training,
so a replay held out for acceptance cannot leak into development examples.

## Pipeline

1. **Authorize and bound the work.** Confirm tenant ownership or admin
   authority, vendor terms, data classes, model and connector boundary,
   retention clocks, and read/write scope.
2. **Inventory breadth-first.** Walk the UI and enumerate configuration,
   transaction, master-data, setup, code, report, and integration surfaces.
3. **Measure lived behavior.** Join structural evidence to runtime evidence;
   use process mining only when the event log has a defensible case notion and
   coverage window.
4. **Classify with evidence.** Assign KEEP, SIMPLIFY, DROP, or DEFER, record
   why, and retain uncertainty rather than converting missing data into zero.
5. **Preserve the full tenant.** Export every entity and attachment class,
   audit and config artifacts, identities, and replay cases; checksum the
   result and record every accepted gap.
6. **Derive the replacement.** Use the typed dependency graph to select target
   runtimes, order schemas, identify bridges, and define incremental cutover
   milestones.
7. **Verify behavior.** Hold back case lineages before any training, replay
   historical inputs against version-matched state, and separate intended
   improvements from unexplained divergence.

See [Method and intellectual lineage](docs/methodology.md) for the formal
model, failure modes, and relationship to adjacent fields.

## Proof surfaces

"Evidence-driven" is easy to say. This repository makes it checkable by
separating claims from their enforcement:

- JSON Schemas reject evidence-free verdicts, incompatible label authorities,
  and unreviewed shareable pairs.
- Extraction recipes are schema-checked against the 100-entry research
  backlog, with HTTPS, date, and uniqueness checks on each bibliography, and a
  test keeps research-session caveats in their own `research_caveats` field
  rather than in reader-facing prose. They remain documented route hypotheses;
  v0.13 does not machine-map individual claims to sources or prove that a route
  works in a tenant.
- The cross-artifact validator rejects duplicate identities, unresolved graph
  evidence, dataset lineages crossing roles, path escapes, and digest drift; a
  synthetic teardown exercises it end-to-end in CI, and the Markdown rendered
  from that teardown is tested against its JSON.
- The Chrome extension is run in a real browser in CI, against a fictional app with
  planted customer names, links that would do damage, and known answers, and
  against a mock SAP Fiori launchpad. Its rules are compared with the toolkit's
  own rules on generated cases.
- The reference screening engine runs 379 standard-library tests across Python
  3.11 to 3.14, including adversarial fail-closed cases and determinism checks.
- Skill archives are built from sorted source bytes with fixed metadata; CI
  performs independent fresh builds and verifies source parity and SHA-256
  digests without storing generated binaries in source control.
- The tag workflow generates GitHub build-provenance attestations for release
  archives.
- Public claims, their enforcement surface, and residual limitations are
  listed in the [assurance case](docs/assurance-case.md).

Test count is not treated as proof of correctness. The claims table states
what each test surface does, and does not, establish.

## What is in this repository

| Part | What it is for | How far it has been tested |
|---|---|---|
| [Chrome extension](extension/README.md) | Shows what one app is used for, from your signed-in browser | In a real browser, on fictional apps and a mock Fiori launchpad. Never on a live account |
| [`saas-rebuild` skill](skills/saas-rebuild/SKILL.md) | The full teardown protocol, for Claude Code | Its contracts, tools, and worked example are tested. Its results depend on the model, your access, and your review |
| [Autopilot](skills/saas-rebuild/references/autopilot.md) | A hands-off first pass, run by the same skill | The HubSpot run sheet: two live runs on a Free plan |
| [NetSuite audit prompt](skills/saas-rebuild/references/netsuite-chrome-audit.md) | A read-only script audit in Claude in Chrome | Only a fictional example is published |
| [Browser workspace](web/README.md) | The same protocol as a chat with your own API key, [hosted on Vercel](https://saas-rebuild-workspace-christopher-baileys-projects-7c988399.vercel.app) | Browser handlers are tested with mocked replies |
| [Extraction recipes](skills/saas-rebuild/corpus/README.md) | Documented export routes for 29 apps | Checked against a schema. All 29 are still marked as unverified on a live account |
| [Machine contracts](skills/saas-rebuild/templates) | JSON Schemas for the data files a teardown writes | Tested with valid and invalid cases |
| [Playbooks](skills/saas-rebuild/references) | Extraction, process mining, and dependency analysis, each with its failure conditions | Method documents, not code, so they are reviewed rather than tested |
| [Model perception](skills/saas-rebuild/references/model-perception.md) | Optional: lets TypeSafe's Jev model flag evidence for a second look | Tested offline, plus one recorded live call on synthetic data |
| [Worked example](examples/synthetic-crm) | A finished teardown of a made-up CRM | Validated on every change |
| [Skill evals](skills/saas-rebuild/evals/evals.json) | Realistic tasks for comparing sessions with and without the skill | Their structure is checked. People grade the results |
| [`export-compliance` skill](skills/export-compliance/SKILL.md) | Restricted-party screening, as an example of a finished rebuild | 379 tests on made-up parties. Not legal certification |

The `saas-rebuild` skill is an executable instruction and evidence protocol,
not a universal connector or a crawler that works on every product unchanged.
Platform APIs, permissions, retention windows, and data models differ; the
agent follows the protocol using the authorized tools available for that
tenant.

Where things live:

| Folder | Holds |
|---|---|
| `extension/` | The Chrome extension |
| `skills/saas-rebuild/` | The protocol, its playbooks, schemas, recipes, evals, and command-line tools |
| `skills/export-compliance/` | The screening skill and its `xscreen` engine |
| `web/` | The browser workspace. `web/data/` is a synced copy of the skills, so change the skills instead |
| `examples/` | The worked example |
| `docs/` | The [method](docs/methodology.md), the [assurance case](docs/assurance-case.md), migration guides, [research briefs](docs/corpus-batches) for the 71 apps without a recipe, session logs, and outreach drafts |
| `.claude-plugin/` | The files that let Claude Code install the skills as a plugin |
| `.claude/skills/` | For contributors: how to run the packaged extension by hand |
| `tests/`, `scripts/`, `.github/` | Tests, packaging, and the automated checks |
| `dist/` | Where packaging puts the ZIP files, which are not committed |

### Versions

The two skills are released together as ZIP files. The current release has
`saas-rebuild` 0.13.0 and `export-compliance` 0.3.0. The Chrome extension (0.1.0)
and `import_audit.py` were added after that release, so for now they are only in
this repository.

| `saas-rebuild` version | What it added | Moving up to it |
|---|---|---|
| 0.13 | Autopilot, the live status page, one portable rebuild spec per run, and the NetSuite prompt | [v0.12 → v0.13](docs/migration-v0.13.md) |
| 0.12 | Jev can suggest which feature an unlinked statement describes; only an analyst links it | [v0.11 → v0.12](docs/migration-v0.12.md) |
| 0.11 | `interviews.jsonl`, for pseudonymous, consent-scoped interview statements | [v0.10 → v0.11](docs/migration-v0.11.md) |
| 0.10 | Optional Jev model perception. It runs from the command line only, can only raise scrutiny, and never owns a verdict | [v0.9 → v0.10](docs/migration-v0.10.md) |
| 0.7 to 0.9 | A success benchmark locked before the evidence and a scorecard (0.9), stricter checks (0.8), and cited evidence for every conclusion (0.7) | [v0.8 → v0.9](docs/migration-v0.9.md), [v0.7 → v0.8](docs/migration-v0.8.md), [v0.6 → v0.7](docs/migration-v0.7.md) |

Follow the guides rather than changing the version field on old outputs. The
`scripts/migrate_*.py` files are for maintainers: they update this repository, not
your teardowns.

## Reference rebuild: export compliance

The second skill shows what the protocol is trying to produce at the end of a
rebuild. Its restricted-party screening engine keeps fetching, parsing,
matching, legal-effect rules, exit codes, and audit integrity in
deterministic Python. Model adjudication is optional and cannot clear an exact
match; a human owns the disposition.

The deterministic offline mode makes no outbound call after list refresh. If a
hosted adjudicator or critic is configured, screening sends a deliberately
minimized payload to that endpoint; it is therefore no longer a closed-network
run. See the [skill](skills/export-compliance/SKILL.md) for the legal and
operational limitations. It is an engineering reference, not proof that every
SaaS replacement has the same shape.

## Data boundary and responsible use

Use this only on software and data you are authorized to administer. Prefer
official exports and APIs, respect rate limits and contractual restrictions,
never capture credentials, and require counsel when regulated data, disputed
export rights, or prohibited automated access changes the risk.

`raw-local-only` is an **artifact distribution label**, not a claim that data
never crossed a network. A hosted model or remote browser or MCP connector can
receive whatever content it is shown. In the browser workspace, everything you
paste is sent to Anthropic's API under your own key and account terms; the
workspace itself has no server and stores nothing outside your browser. The
Chrome extension also has no server. It sends nothing out unless you ask it for a
replacement plan with your own API key. Counting staff use may need notice or
consent where you work, so check your local rules first.
Before acquisition, record the actual model, connector, storage, residency,
retention, and approval boundary in `teardown.json`; then minimize fields and
aggregate whenever record-level data is unnecessary.

The protocol does not establish legal compliance, data completeness, or
behavioral equivalence by itself. Those are acceptance claims backed by
artifacts, tests, and accountable reviewers.

## Historical public report

[Issue #1](https://github.com/chrbailey/saas-rebuild/issues/1) is an earlier
public teardown report that predates the v0.7 contracts. Its verdict taxonomy,
evidence language, and skill-only target framing are legacy rather than
normative. The repository links to that source record for transparency but
does not republish derived engagement material as part of the v0.13 evidence
base.

## Research lineage

The project combines established ideas rather than claiming a new scientific
primitive:

- [Process Mining Manifesto](https://processmining.org/old-version/files/mao-process-mining.pdf): event-log quality, discovery, and conformance.
- [W3C PROV Data Model](https://www.w3.org/TR/prov-dm/): provenance as the basis for judging reliability and trustworthiness.
- [GUI ripping research](https://www.cs.umd.edu/~atif/pubs/WCRE2013.pdf): systematic GUI traversal and model recovery.
- [Mining Specifications](https://dl.acm.org/doi/10.1145/503272.503275): inferring candidate specifications from execution traces.
- [Oracle-guided synthesis](https://people.eecs.berkeley.edu/~sseshia/pubdir/icse10-TR.pdf): input/output examples, distinguishing cases, and finite-example limits.
- [Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html): incremental replacement instead of big-bang cutover.

The original contribution is the integration: tenant-level evidence,
preservation, target selection, lineage-safe paired cases, dependency-derived
sequencing, and replay acceptance in one inspectable protocol.

## Contributing and security

The fastest ways to help need no code. If you ran a teardown, even a partial
one, [share a sanitized teardown report](https://github.com/chrbailey/saas-rebuild/issues/new?template=teardown-report.yml);
the "what this skill missed" section is where the protocol improves. If you
administer one of the 29 covered applications,
[verify an extraction recipe](https://github.com/chrbailey/saas-rebuild/issues/new?template=recipe-verification.yml)
against your tenant; the corpus stays `doc-derived-unverified` until people
who run these applications confirm or correct it. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before changing a schema, public claim, or
release artifact, and report security issues through the process in
[SECURITY.md](SECURITY.md), not a public issue.

To run the checks yourself:

```bash
python -m pip install --requirement requirements-dev.txt
python -m pytest tests/ -q                                  # contracts, tools, and docs
node --test tests/web-workspace.test.cjs                    # the browser workspace
node --test tests/extension/*.test.mjs                      # the extension's rules
npm install --no-save --no-package-lock --ignore-scripts playwright@1.63.0
npx playwright install chromium
node --test tests/extension/*.e2e.mjs                       # the extension in a browser
(cd skills/export-compliance/tools && python -m unittest discover -s xscreen/tests -t .)
python scripts/package_skills.py --check                    # release archives
python scripts/package_extension.py dist/extension.zip      # the extension as a ZIP
```

Licensed under the [MIT License](LICENSE).
