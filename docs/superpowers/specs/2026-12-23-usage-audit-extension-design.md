# Usage audit extension: design

Approved in conversation on 2026-12-23 ("admin plus a few staff").

## Intent

An admin signs in to a SaaS app, clicks one button, and gets a documented
account of what the app offers, what is used, what is idle, what is not yet
known, and what should replace it, job by job. It must work with no Claude
Code setup and no server, because the first-pass audit is what leads people to
the paid review.

## Goals

- **Scan.** One click and one site approval. Open every reachable menu and
  settings page in the admin's own signed-in browser and note features, record
  counts, last activity, and available logs.
- **Record.** Optional and by consent. A few staff count which screens and
  buttons they use for a few weeks and send the admin a file.
- **Report.** Used, idle, not yet known, and replace, with used features
  grouped into whole jobs and an end-to-end target for each job.
- **Same rules.** `tools/rules/` stays the authority. The extension carries a
  port that a parity test holds to the Python original.
- **Same pipeline.** One export loads into the existing run directory, so
  `render_status.py`, `build_spec.py`, and a full teardown continue from it.

## Non-goals and anti-goals

- No server, account, analytics, or remote code.
- No recording outside the named app, and never typed text, record contents,
  or people's names. An audit that leaks customer data is a failure even if
  the report is right.
- No clicking inside the app during a scan. Menus that only open on a click
  are counted and reported as not opened.
- No store listing and no version bump of the skill; merging must not publish.
- "Never used" is never inferred from a short window or a filtered list.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| One Chrome extension, no server | Each app is read from the screen, so custom layouts can hide counts | **Picked.** Smallest set-up, works on any web app, data stays local |
| Claude drives the browser (today's autopilot) | Reads odd screens well; needs a plan and set-up, and sends page text to a model | Kept as the deeper follow-up |
| API connectors per vendor | Best counts; needs a token and custom code for each of 29+ apps | Rejected as a first step |
| Public extension recording all browsing | Collects far more than the stated purpose needs; store rules limit that | Rejected |

## How it behaves

**Safety during a scan.** The scan runs in its own tab, moves only by opening
addresses, and never clicks. Addresses that look like log out, delete, export,
send, and similar are listed, not opened. Chrome blocks PUT, PATCH, and DELETE
requests from that tab, and from the app's own background worker, for as long as
the scan runs and its tab closes, and stops blocking them after that or when the
panel closes. Single records are never opened. The scan stops at a sign-in page,
and after two refusals in a row.

**Names.** A menu name with a word that is not on the public list could be a
person's or a customer's. It is shown to the admin and kept only if they say it is
a feature. Unlisted words in saved page addresses are replaced by a code. The app's
own web address is kept as it is, except in the text for Claude.

**Evidence.**

- A record total on a data list is use. A list of set-up items (reports,
  workflows, templates, fields) is configuration, not use, unless the list
  itself shows runs, views, or a last-used date.
- "Never used" needs one of: the app's own list says "Never"; a lifetime
  counter shows zero; or an unfiltered data list is empty and the admin says
  the company has used the app for at least a year.
- Idle needs proof, and doubt goes the other way: a filter, a control or text the
  scan cannot explain, a second list, an unreadable date, a failed request, a
  screen that waits for a search, a work queue, or a list without a clear end all
  give "not yet known". Old dates alone never make a list of
  people, products, or contracts idle.
- Recorded use gives a cadence from distinct active days over the window. No
  recorded use stays "not yet known".

**Recording.** Staff load a setup file from the admin, read a plain notice, and
start. A visible badge with a pause button stays on the app's pages. Button
labels are rebuilt from a fixed public word list before anything is stored;
every other word becomes "…". Staff can see and delete everything counted. The
file carries a role and a random code, not a name, and recording ends by itself.

**Replacement advice.** Rules map each used feature to a whole job and a
target: keep a system of record, small app, automation, or Claude skill.
Whether work would stop without a feature is a person's answer, taken in the
report. Cancel candidates are modules where every screen is idle and the admin
has answered that work would be fine without each one. The scan must be finished.
A module with a link left closed or not followed, a name not yet checked, or a used
page inside it is not a candidate.

**Claude.** Optional. It drafts the written plan from the aggregate only, after
the exact text is shown. Copy-to-clipboard works without a key. A key, if
given, is held in memory for the browser session.

## Left to the builder

Layout, wording, word-list contents, page heuristics, and file structure.

## How we will know it works

A fictional business app with planted used, idle, never-used, filtered, and
hazardous screens. The scan must match the planted truth exactly, trigger no
change on the server, and leave no planted customer name, email, or typed text
in anything saved. A live account still needs the owner's own sign-in.
