# Session log: the usage audit extension, 2026-12-23 to 2026-12-25

What was built, what running it showed, and what was decided next. Pull request
numbers are the trail.

## Shipped

- **The usage audit, a Chrome extension** (PR #45, merged 2026-12-24). An admin
  signs in, clicks the icon, and gets one page that says what the company uses,
  what sits idle, what is not yet known, and what could replace the used parts.
  See [the extension guide](../extension/README.md).
- **A recipe for running the real package** (PR #46, merged 2026-12-25). The
  browser tests load a copy that already has permission, because no test can
  press Chrome's own prompt. The recipe in `.claude/skills/verify` runs the
  unchanged package in a visible Chrome and presses it.

## What running it showed

The tests were green, and the first full run by hand still found four faults.
All four are fixed in the pull request that adds this page, each with a test
that failed first.

| Fault | What it could cost | Fixed by |
|---|---|---|
| Closing the scan tab while a page was being read lost that page | A gap in the report that **Continue** never filled | The page stays in the queue |
| Dates under "Issued", "Paid" and similar headings were ignored | Invoices three years old were shown as used | Headings that date finished work are read when every row holds a date. Old dates under any other heading now mean "not yet known" |
| In menus that are not lists, only the first entry kept its section | No suggestion to stop paying for an unused part | Every entry below a heading gets that section. If an entry among them cannot be placed, the part is never suggested |
| Messages appeared at the top while the button was far below | A refused file looked as if nothing had happened | The panel scrolls to the message |

## Decisions

1. **Fix the faults before anything else.** Two of them made the report say
   something wrong, and the report is the product.
2. **Next is one real account, before any release.** Everything so far ran
   against made-up apps. Only the owner of an account can do this, with their own
   sign-in. It passes when no line under "Idle" or "Could stop paying for" is
   wrong. Each wrong line becomes a test page first, and a fix second.
3. **Then a second app of a different kind,** because one app proves one menu
   style and one kind of list.
4. **No Chrome Web Store listing and no version bump until both have passed.** A
   listing puts the scan in front of strangers' accounts. The folder install is
   enough for a trial.
5. **An idle list with old records stays "defer", not "drop".** The toolkit's
   rules drop a feature only when it was never used. Old records show that it
   once was, so a person decides.

## Lessons

- A green suite in a prepared browser is not a run of the product. Use the recipe
  after each change under `extension/`.
- Have a fix reviewed by someone who did not write it. The first menu fix passed
  all its tests, and could have suggested to stop paying for a part with a screen
  in daily use. The review found that by running odd menus through it.
- Hand-picked cases were not enough for that rule. The second version passed the
  reviewer's cases too, and 1,500 random menus with a known answer still broke it.
  They are a test now (`tests/extension/menus.e2e.mjs`).
- Saved evidence has to reach the verdict. The scan had already stored the newest
  date in the invoice list, and the rule that judged the list did not look at it.

## Open threads

- Not tried yet: a real account, the question about people's names in menus,
  saving the report as a PDF, and sending the plan to Claude.
- Issue #1 (NetSuite evidence) and the
  [corpus re-review](corpus-refresh-backlog.md) wait until the usage audit has
  passed its two trials. The re-review also needs a session that can reach the
  vendors' documentation sites.
