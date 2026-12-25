# SaaS Usage Audit, a Chrome extension

Sign in to a business app as its admin, click the extension, and get one page
that says what your company uses, what sits idle, what is not yet known, and
what could replace the used parts from start to finish.

## Install it

You need Chrome 140 or later. It is not in the Chrome Web Store yet, so you
load it from a folder:

1. Download this repository (**Code**, then **Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Click the puzzle piece at the top right of Chrome, then the pin beside
   **SaaS Usage Audit**. Its icon now stays in the toolbar.

## Run an audit

1. Open the app and sign in as an admin. Click the extension's icon on that tab.
2. Tick the box to confirm that you may review the account, then press
   **Scan this app**. Chrome asks you to allow that one site.
3. Keep the panel open and the scan tab in front while it opens the app's menu
   pages, and do not work in the app in another tab meanwhile. Closing either one
   pauses the scan, and **Continue** goes on from there. It also stops at 150 pages, when the app asks you to sign in again, or
   when the app says it is going too fast.
4. If a menu name could be a person's or a customer's, the panel asks you
   whether it is a feature. Tick the ones that are. If one was not opened yet,
   press **Continue the scan**.
5. Open the report. Answer "Would work stop?" for each used feature. The answers
   decide what a replacement must do.
6. Save the report (a web page or PDF), the table (CSV), or the audit file.

Some menus open only with a click, and some links sound as if opening them
would change something, such as "Refund requests". The report names both kinds,
and menu entries that lead to another site. Open one yourself and press
**Add the page I'm on**.

## On an SAP Fiori launchpad

Start on the launchpad's home page. Each tile there counts as a menu entry, and
the scan opens its app as a screen of its own.

- **Spaces:** the tabs along the top have no address, so the scan reads the one
  that is open and names the others. Open each of them yourself, press **Add the
  page I'm on**, then **Continue the scan**.
- **Tiles that create, post, add, copy, import, or upload stay closed.** Such an app
  can save a draft as soon as it opens. The report names them.
- **Lists that wait for "Go"** are "not yet known". The scan does not press it.
  Counting real use, below, settles those.
- **Nothing here is called idle,** and no part is offered as one to stop paying
  for. SAP can leave out rows that your sign-in may not see, without saying so,
  and a launchpad shows only the apps that your roles include.
- **Nothing is suggested as a replacement.** The report says what is used and what
  is not yet known, and leaves out the replacement cards and the plan below.
- **The scan leaves tracks.** It opens apps as you, so SAP's own usage logs can
  show those visits. Note the time, so you can leave them out there.

This was tested on pages made with OpenUI5, the open-source part of SAP's
controls. It has not been run on SAP's own launchpad or on a live SAP system.

## Count real use

A list shows what was done. Many features, such as reports, leave no list. To
settle those, ask a few people to count their own use for some weeks:

1. In the panel, save the setup file. Send it, with this extension, to the
   people you choose. Tell them what it is for.
2. Each person opens the setup file, reads what is counted, and agrees. A badge
   with a pause button shows on every page of that app while counting is on. A
   pause or a stop, here or in the panel, holds for every open page at once. The
   tab that a scan uses is never counted, and has no badge. Days on which
   counting was paused or stopped are left out when the report works out how
   often a screen is used.
3. Each person sends their file back. Add the files in the panel.

Check your local rules on workplace monitoring first. Some places require
notice, consent, or talks with a works council.

## What it reads and keeps

| It does | It does not |
|---|---|
| Follow links in the app you approved | Press buttons, fill in forms, or open links that look like delete, send, export, or sign-out |
| Keep feature names, counts, dates, and column headings | Keep the text of table cells, or read cookies, passwords, or the app's stored data |
| Block edit and delete requests (PUT, PATCH, DELETE) from the scan tab, and from the app's own background worker, until the scan ends or the panel closes | Block POST requests, or requests the scan tab sends to sites outside your approval. Many apps use POST to read, so a page that saves something when it opens can still do so |
| Keep everything in this browser until you save or send it | Send anything to a server of ours. There is none |

Labels are rebuilt from a fixed list of business words, so a button called
"Email Jane Smith" is kept as "Email …". A menu name is kept only when every word
in it is on that list, or when you say that it is a feature. Words in the address
of a page that are not on the list are replaced by a code. The files you save do
hold the app's web address, such as "yourcompany.example.com".
The addresses still to open, and the menu names you have not checked yet, stay in
the browser's memory and are gone when you close it. After that the scan opens a
few pages again to find the addresses, and **Find the names again** does the same
for the names. A name made only of business words, such as
"Mark Price", is kept as the app shows it, so read a file before you share it.

The replacement plan is optional. The report shows the exact text first: the
product's web domain without your workspace's part of it, feature names, results,
and your answers. A company's own domain is left as it is. You can paste it into
Claude yourself, or use your own Anthropic API key. The key is held only until
the plan is back.

## How it decides

Fixed rules decide, never a model. They are the toolkit's own rules from
[`matrix.py`](../skills/saas-rebuild/tools/rules/matrix.py), and a test compares
the two versions on generated cases.

- **Used:** a list with records in it, a recent date in the app's own "last used"
  column, or counted use. For lists of set-up items, such as workflows, only the
  dates, counts of runs, or counted use will do.
- **Idle:** needs proof, and is never used on an SAP launchpad. An empty list, in
  an account you confirm is over a year old. A complete list that says "never"
  for each item. Or a complete list of work, such as orders, with nothing new for
  the 13 months before the page was read. Opening the report later changes nothing
  in it. Nothing may narrow the list, and nothing on the page may be left
  unexplained. It still means "the scan saw no use", so ask the people who would
  know.
- **Not yet known:** everything else. Examples are a board of cards, a list with a
  filter or a control the scan does not recognise, a screen that waits for a
  search, a queue that can be empty because the work is done, a list that does not
  say how long it is, a page that did not load fully, a row with no date, a
  date the scan cannot read, or a list of work that shows only old dates under a
  heading the scan does not know. Being set up is not proof of use, and a few quiet
  weeks are not proof of the opposite.

The report says that a person never signed in only when the app itself says
"never". An empty or unreadable sign-in date is reported as not known.

Old dates on a list of people, products, or contracts are normal, so there only an
old "last used" or "last activity" date counts as quiet.

A part of the app is listed as one to stop paying for only when the scan is
finished, every screen in it is idle, and you have answered that work would be
fine without each one. A part is not listed when it has a link the scan left
closed or could not follow, a name you have not checked, or a used page inside it,
or when a menu entry stands among its own that the scan cannot place.

A replacement leaves a feature out only when you say that work is fine without
it. An idle feature that you say work needs stays on its job as something to
settle, because the scan and your answer do not agree. A job counts as checked
only when nothing like that is left.

## Go further

The audit file loads into the full toolkit, which works out every verdict again
and refuses a file that does not agree:

```bash
python skills/saas-rebuild/tools/import_audit.py "SAAS - AUDIT FILE - app.example.com - Dec 23.json" runs/example
python skills/saas-rebuild/tools/render_status.py runs/example
```

## Limits

- It has been tested on fictional apps, not on a live vendor account. Expect
  gaps, and check surprising results in the app itself.
- It sees what the signed-in person can see. Work done through an API or
  another system does not show.
- It reads English labels.
- On an SAP launchpad it does not read an app that opens in a frame from another
  address, and does not follow a tile without an address. It names such a tile.
- An empty page gets about seven seconds to fill. An app that says "nothing here"
  for longer than that before its list arrives can look idle.
- It cannot see a filter that an app applies without showing it on the page.
- An app can live at several addresses, such as `app.example.com` and
  `billing.example.com`. The scan covers them and keeps their screens apart. It
  does not open an address that looks like another customer's workspace.
- Some apps use one address for several screens, such as `/list?kind=bills` and
  `/list?kind=orders`. The scan tells them apart once one page shows both in its
  menu. When no page does, only the first is listed.
- When a request for data is refused on a page, an empty list there is "not yet
  known", even if the same request is refused on every page.
- Google, Microsoft, and Zoho share one sign-in across many products, so there it
  covers only the exact address you approve.

## Test it

```bash
node --test tests/extension/*.test.mjs
npm install --no-save --no-package-lock --ignore-scripts playwright@1.63.0
npx playwright install chromium
node --test tests/extension/*.e2e.mjs
```

The second set needs a browser. It runs the real extension against a fictional
app with planted customer names, links that would do damage, and known answers.
It also reads a set of page layouts that are easy to get wrong and 1,500 random
menus with a known answer, scans a made-up SAP Fiori launchpad, and tries an app
with its own background worker, an app that saves while its page closes, a second
window, and a browser restart.
