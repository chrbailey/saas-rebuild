# Assurance case

This document is a claim-to-evidence map, not a certification. It prevents a
public description from outrunning the repository's actual enforcement.

| Claim | Enforced or demonstrated by | Residual limitation |
|---|---|---|
| The browser workspace keeps the API key in the browser and sends it only to Anthropic | `web/app.js` stores the key in `localStorage`, calls `api.anthropic.com` directly with the documented browser-access header, and has no server component; the static deployment has no build step and no environment variables | Everything pasted into the chat reaches Anthropic under the user's own key and account terms; the workspace cannot attest to what the model provider retains |
| Claude Code can discover the plugin and its two skills | Official manifest field shapes, schema URLs, marketplace-source tests, documented namespaced invocation | Full install smoke test requires a current Claude Code binary and network access |
| The usage audit extension follows links only, and blocks PUT, PATCH, and DELETE requests from its scan tab and from the scanned app's own background worker | A browser test runs the real extension against a fictional app that tries to save on every page and links to sign-out, delete, and export addresses; no such request reaches the server. Other tests do the same with an app that sends its edits through a service worker, and with one that sends them while its page closes. Another closes the panel mid-scan and checks that the block is lifted and no page is lost, and one closes the scan tab while a page is being read | Requests to other sites are not blocked. POST requests are allowed because many apps read with them, and an unfamiliar address that changes data on opening cannot always be recognised. Not yet run on a live vendor account |
| The extension keeps no cell text, typed text, or planted customer detail | The same test searches the saved scan, the staff file, the report, the table, the audit file, and the text for Claude for planted names, emails, and typed words; labels are rebuilt from a fixed word list, unlisted words in page addresses become a code, and a menu name with any unlisted word is kept only after the admin says it is a feature | Saved files hold the app's own web address, which can include the company's name; the text for Claude leaves out a workspace's part of it. A menu name made only of listed words is kept as the app shows it, also when it is a person's name. Addresses still to open and unchecked menu names are held in browser memory until it closes. The code for a word is short and unsalted, so someone who guesses a name can check the guess |
| Staff are counted only after they agree, and a pause or stop holds on every open page | A browser test checks that nothing is counted before the person agrees, that open pages show a pause, a resume, and a stop made elsewhere without a reload, that a screen opened during a pause is not counted until counting goes on, and that pressing an out-of-date “Pause” never starts the count | A page that Chrome has put to sleep can show an old badge until someone looks at it again; its button still does only what it says. The extension cannot tell whether a person agreed freely |
| “Idle” is not concluded from a page the extension only partly read | “Idle” needs a complete, unnarrowed list and a page with nothing unexplained on it. Browser tests read easily misread layouts: filtered and paged lists, views offered as links, filters outside the main area, screens that wait for a search, queues that are empty because the work is done, two lists on a page, old dates on lists of people and things, set-up lists, boards, charts, blank placeholder rows, slow pages, failed requests, rows with no date, unreadable dates, dates that can be read two ways, old dates under a heading the scan does not know, and numbers that are not totals. A person is reported as never signed in only when the app says so. A part of the app is offered for cancelling only after a finished scan and a person's answer for each screen, and the tests read that part from menus built as lists, as plain links, and as wrapped links. A test with 1,500 random menus checks that a part with an entry the scan did not see is never taken for complete | Layouts outside these cases can still mislead it, as can a filter the page does not show or a list that takes over seven seconds to arrive. The report says what it saw and asks for a person's answer |
| On an SAP Fiori launchpad the extension opens each linked tile as its own screen, and calls nothing idle | A browser test scans a made-up launchpad whose markup follows OpenUI5 1.120: names, groups, two tiles for one app, tiles without an address, spaces, a slow start, a scan that starts inside an app, lists that wait for “Go”, and lists sorted oldest first. Unit tests keep tiles that create, post, add, copy, import, upload, or delete closed, and check that staff use counts only for the tile they opened | Not run on SAP's own launchpad shell or on a live SAP system. Spaces have to be opened by hand. Which rows and apps a sign-in cannot see is unknown, which is why nothing there is called idle |
| Extension verdicts are the toolkit's verdicts | The JavaScript rules are compared with `tools/rules` on generated features, and `import_audit.py` works out every usage and verdict again and refuses a mismatch. A browser test runs a scan while staff counting is on and checks that none of the scan's own visits are counted | Both apply the same rules to what the page showed; neither can see work done elsewhere |
| Extraction recipes are structurally reviewable | Draft 2020-12 schema, 100-entry backlog checks, filename/index parity, HTTPS/date/uniqueness bibliography tests | v0.13 does not fetch sources, type their authority, map individual claims to sources, or prove a route in any tenant |
| A non-unknown usage or verdict has cited evidence | JSON Schema conditionals and invalid fixtures | Schema validates presence/shape, not whether the citation is true or sufficient |
| Evidence lineage is explicit | Stable evidence IDs, `derived_from`, evidence class, coverage horizon, support scope | Independence and source correctness still require review |
| Every citation outside the feature inventory resolves to it | The validator resolves graph-edge, teardown-decision, and pair evidence IDs against the inventory, requires a pair's copy of a citation to equal its inventory definition field for field, and resolves `derived_from` parents; one negative test per rule | Resolution proves the citation was recorded, not that it is true or sufficient |
| Missing observations are not automatically “never” | Coverage-horizon field plus skill rules and eval expectations | A reviewer can still misclassify an allegedly all-time source |
| Success is defined before the evidence is interpreted and scoring is reproducible | Locked success-profile schema; scorecard SHA-256 binding; validator checks complete criterion coverage, evidence classes, score arithmetic, assessed coverage, must gaps, unknowns, and gate status; one negative test per rule | Approval metadata cannot prove stakeholders chose the right outcomes, and an evaluator can still mis-score a partially met criterion |
| Critical processes are computable graph objects | Business-process nodes, `supports` edges, graph schema, cross-artifact validator, synthetic example | The discovered graph can omit undocumented dependencies |
| Graph verdicts mirror the inventory | The validator compares feature and node verdicts in both directions and rejects feature nodes with no inventory entry | Agreement alone does not establish business correctness |
| DROP requires all-time non-use evidence and an explicitly noncritical classification | The validator rejects DROP for observed or unknown usage or a critical or unclassified feature; when structured runtime counts exist, it requires the decision matrix to return DROP | A reviewer must still confirm the evidence is complete, correctly scoped, and credible |
| Contract dates and timestamps are calendar-plausible | Anchored `YYYY-MM-DD` and RFC 3339 patterns in all seven teardown artifact schemas; pattern tests reject month 13, day 32, hour 24, and trailing text | Patterns do not check day against month (2026-02-31) or leap years |
| Rebuild order is dependency-derived | Explicit interaction-to-dependency projection and SCC/topological procedure | Direction mapping and boundary completeness require spot checks |
| Tenant data is preserved independently of rebuild verdict | Preservation schema requires status, files/digests, and accepted gaps; the validator verifies containment, size, SHA-256, replay-corpus record count, and duplicate listings by resolved path (a `./` spelling cannot bypass them); negative tests | Vendor export limits can make a complete export impossible |
| `teardown.json` declares the artifacts that were validated | The validator requires each declared artifact path to resolve to the file it checked; negative test | The rebuild plan is checked for existence only |
| Shareable paired cases received a separate sanitization review | Pair schema conditional requires approved review metadata | Metadata is not content inspection; re-identification risk remains contextual |
| Evaluation cases are isolated from training | Required dataset role and lineage group; the validator and negative tests reject cross-role overlap | External training pipelines must honor the recorded split |
| Historical replay is side-effect-free and version-aware | Replay context requires a legacy config reference and verified side-effect isolation | Capturing every hidden state variable is often impossible |
| Skill archives are reproducible from source | Deterministic packager enumerating git-tracked files only, byte comparison in CI, SHA-256 manifest, missing-tracked-file and untracked-file tests | Reproducibility does not by itself prove source trust or semantic correctness |
| The screening corpus matched against is the corpus the manifest attests to | `parties.jsonl` SHA-256 recorded at refresh, verified at load, refused on mismatch or absence, echoed in the `run.start` audit entry; tamper test | An attacker with write access to both the corpus and the manifest can still forge agreement; anchor the manifest externally for that threat |
| Release artifacts came from this repository workflow | GitHub artifact attestation in the tag workflow | Consumers must actually verify the attestation and repository identity |
| Test suites never run with a write-capable release token | `release.yml` grants nothing at workflow level, runs the suites in a read-only job, gives write permissions only to the release job that depends on it, and every checkout sets `persist-credentials: false`; a test asserts each of these | The release job still holds `contents: write` while it builds archives from the same tree |
| The enforcement layer cannot change without designated review | CODEOWNERS covers workflows, manifests, schemas, the validator and its wrapper, the eval runner, and `tests/`; a test asserts coverage and a single owner | CODEOWNERS is advisory unless branch protection requires code-owner review |
| Eval cases are structurally valid and their machine-checkable parts are explicit | `tools/run_evals.py` (no third-party dependency) validates the spec against `SKILL.md`, prints every case, and runs only the `machine_checks` a case declares; tests cover the spec, dry mode, and check mode | Prose expectations are graded by a person or an LLM, not by the runner; passing machine checks are necessary, never sufficient |
| The export-compliance deterministic core is tested on Python 3.11–3.14 | 379 unit/adversarial tests, hash-seed rerun, end-to-end fixture screen, cross-run disposition comparison | Fixture coverage is not legal certification or proof against all name variants |
| Export-compliance can run without outbound screening calls | Default offline backend and local fixture tests | `refresh` uses government endpoints; configured hosted model backends send minimized case data |

## Explicit non-claims

The repository does not claim:

- access to vendor source code or undocumented tenants;
- automatic support for every SaaS API or UI;
- that the recipe backlog is a market-adoption ranking, or that a
  `doc-derived-unverified` recipe is an exercised connector;
- proof that a feature is unused from a short or biased evidence window;
- causal savings from an observed process bottleneck;
- universal behavioral equivalence from a finite replay suite;
- that a skill alone is an appropriate replacement for shared transactional
  state, identity, statutory engines, or safety-critical controls;
- that `raw-local-only` describes the model or connector network boundary;
- legal advice, export authorization, or a compliance certification.

## Review rule

Any new quantitative, privacy, security, legal, compatibility, performance, or
“always/never” statement in public copy must land with one of:

1. a deterministic test or machine-enforced invariant;
2. a reproducible benchmark with environment and sample definition;
3. a primary-source citation and a clearly marked inference;
4. an explicit limitation adjacent to the claim.

If none applies, rewrite it as a hypothesis or remove it.
