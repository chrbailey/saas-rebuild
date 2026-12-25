// Reads one open page. extractPage() is injected into the app's tab, so it must
// be self-contained: no imports, no outside names. It only reads. It returns
// counts, dates, headings, and link addresses, never a table cell's text.

export async function extractPage(options = {}) {
  const now = options.now || Date.now();
  const settle = options.settleMs ?? 500;
  const patience = options.patienceMs ?? 8000;
  const stuck = options.stuckMs ?? 4000;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const DAY = 86400000;

  // ---- walk the page, including open shadow roots (Salesforce, ServiceNow)
  const shadowOf = (el) => {
    try { return globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el) || el.shadowRoot; } catch { return el.shadowRoot; }
  };
  function all(selector, root = document) {
    const out = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll("*")) {
      if (!el.localName.includes("-") && !el.shadowRoot) continue;
      const shadow = shadowOf(el);
      if (shadow) out.push(...all(selector, shadow));
    }
    return out;
  }
  const up = (el) => el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  function closest(el, selector, limit = 60) {
    for (let node = el, n = 0; node && n < limit; node = up(node), n += 1) if (node.matches(selector)) return node;
    return null;
  }
  // Text the page shows is compared between pages by code, so no words leave this function.
  const code = (text) => { let hash = 2166136261; for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619); return (hash >>> 0).toString(36); };
  const clean = (value, max = 80) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  const label = (el) => clean(el.getAttribute("aria-label") || (el.innerText ?? el.textContent) || el.textContent || el.getAttribute("title") || el.value);
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };

  // ---- wait until the page stops changing and says it is no longer loading
  const size = () => (document.body ? document.body.getElementsByTagName("*").length + ":" + document.body.textContent.length : "0");
  const BUSY = "[aria-busy=true],[role=progressbar]:not([aria-valuenow]),[class*=skeleton i],[class*=shimmer i],[class*=spinner i],.loading,.loader";
  // A page of SAP's controls that has drawn none of them yet.
  const undrawn = () => Boolean(document.getElementById("sap-ui-bootstrap")) && !document.querySelector("[data-sap-ui]");
  const blankRow = (row) => !row.textContent.trim() && !row.querySelector("input,select,textarea");
  const loading = () => all(BUSY).some(visible) || undrawn()
    || all("tbody").some((body) => body.rows.length > 0 && [...body.rows].every(blankRow) && visible(body))
    || /(^|\n)\s*(loading|please wait)( (your|the) [^\n]{1,30})?\s*(\.{2,}|…)?\s*(\n|$)/i.test(document.body?.innerText || "");
  let last = "";
  let still = 0;
  let unchanged = 0;
  // A spinner that never goes away costs a few seconds, and the page stays marked as not settled.
  for (const start = Date.now(); Date.now() - start < patience && still < settle && unchanged < stuck;) {
    await wait(100);
    const current = size();
    unchanged = current === last && document.readyState !== "loading" ? unchanged + 100 : 0;
    still = unchanged && !loading() ? still + 100 : 0;
    last = current;
  }

  // An SAP Fiori launchpad: "#PurchaseOrder-manage" names an app, and every app has the same
  // address before it. The home page shows a tile for each app that this sign-in may open.
  const INTENT = /^#[A-Za-z_]\w*-[A-Za-z_][\w-]*(~[^?&]*)?([?&].*)?$/;
  const TILE = ".sapMGT";
  const drawnBySap = Boolean(document.querySelector(".sapUiBody,[data-sap-ui-area]"));
  const launchpad = drawnBySap && (INTENT.test(location.hash) || all(`a[href]${TILE}`).some((a) => INTENT.test(a.hash)));
  // A tile's label also holds its subtitle, its number, and the words "Navigation Tile".
  const tileName = (tile) => clean(tile.querySelector(".sapMGTHdrTxt")?.innerText || (tile.getAttribute("aria-label") || "").trim().split("\n")[0] || label(tile));

  const NAV = "nav,header,aside,[role=navigation],[role=menubar],[role=menu],[role=banner],[role=tablist]";
  const ROW = "tbody tr,[role=row],[role=listitem] article,[role=gridcell]";
  const RECENTS = /\b(recent|recently|favou?rites?|pinned|starred|bookmarks?|last viewed|jump back|continue where)\b/i;

  const BUTTON = "button,[role=button],[role=menuitem],[role=tab],[aria-haspopup],[aria-expanded],summary";
  const LIST = "ul,ol,menu,[role=menu],[role=list],[role=group]";
  // Buttons that do something here, and open no screen.
  const ACTS = /^\W*(add|new|create|collapse|hide|close|search|filter|sort|edit|pin|toggle)\b/i;
  /** Whether a box beside a menu entry is an entry of the same kind, and not a list or a part of its own. */
  function alike(el, node) {
    if (el.localName !== node.localName || el.matches(LIST)) return false;
    const inside = el.querySelectorAll("a[href]").length;
    return el.matches("a[href]") || inside === 1 || (inside > 1 && el.localName === "li");
  }
  /**
   * What stands above a menu entry and can be its heading. Entries side by side share the
   * one above the first. A button, a counter, or a badge below a heading does not replace it.
   */
  const maybe = new Set();
  function above(node) {
    let before = node.previousElementSibling;
    for (let n = 0; before && n < 60 && alike(before, node); n += 1) before = before.previousElementSibling;
    let button = null;
    for (let n = 0; before && n < 10 && !before.matches("a[href]") && !before.querySelector("a[href]"); n += 1) {
      const text = label(before);
      const press = before.matches(BUTTON) ? before : before.querySelector(BUTTON);
      // A list item that folds, or that says two things, is an entry of its own.
      const entry = before.localName === "li" && (press || before.querySelector("ul,ol") || pieces(before).length > 1);
      const open = press && (press.getAttribute("aria-expanded") === "true" || (visible(press) && !visible(node)));
      const only = press && !open && label(press) === text;
      if (!entry && !only && !(text && (!/\p{L}/u.test(text) || /^(new|beta)$/i.test(text)))) return before;
      // With no heading above it, a button can be the heading of a part, or an entry.
      if (only && !entry && !ACTS.test(text)) button = before;
      before = before.previousElementSibling;
    }
    // Between two entries it is an entry too.
    if (before && alike(before, node)) return null;
    if (button) maybe.add(button);
    return button;
  }
  /** The heading over a part of the page, and the text of it. */
  function headOf(el, beside) {
    for (let node = el, n = 0; node && n < 6 && !node.matches("nav,aside,header,body"); node = up(node), n += 1) {
      const named = node !== el && node.getAttribute("aria-label");
      if (named) return { el: node, text: clean(named, 40) };
      const heading = beside ? above(node) : node.previousElementSibling;
      if (heading && !heading.matches("a[href]") && !heading.querySelector("a[href],input,table")) {
        const text = label(heading);
        if (text && text.length <= 40) return { el: heading, text };
      }
    }
    return null;
  }
  const group = (el) => headOf(el, false)?.text || "";
  /** Every entry of the menus with its heading. "Sales" for Sales > Invoices. */
  const entries = [];
  function place(el) {
    const head = headOf(el, true);
    entries.push({ el, head });
    return head?.text || "";
  }
  /**
   * The parts that may hold more than the entries placed under them: another entry
   * stands among theirs, and no other heading comes between. Nothing can be said about all of such a part.
   */
  function unsureParts() {
    const parts = new Map();
    const own = new Map();
    for (const { el, head } of entries) {
      own.set(el, head?.el);
      if (head && !parts.has(head.el)) parts.set(head.el, { text: head.text, members: [] });
      if (head) parts.get(head.el).members.push(el);
    }
    const inOrder = [...new Set([...parts.keys(), ...own.keys()])].sort((one, two) => (one.compareDocumentPosition(two) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const closes = (next, head) => parts.has(next) && (/^h[1-6]$/.test(next.localName) || (next.localName === head.localName && next.className === head.className));
    return inOrder.filter((head, place) => {
      if (!parts.has(head)) return false;
      if (maybe.has(head)) return true;
      const { members } = parts.get(head);
      let box = members[0];
      while (box && (box.matches("a,li") || box.querySelectorAll("a[href]").length < 2 || !members.every((el) => box.contains(el)))) box = box.parentElement;
      // A list ends where it is closed. A plain box below the heading can be one entry with a list of its own.
      if (box && !box.matches(LIST) && !box.contains(head)) box = box.parentElement;
      for (let n = place + 1; n < inOrder.length && !closes(inOrder[n], head); n += 1) {
        if (own.has(inOrder[n]) && own.get(inOrder[n]) !== head && (!box || box.contains(inOrder[n]))) return true;
      }
      return false;
    }).map((head) => parts.get(head).text);
  }

  const links = [];
  let rowLinks = 0;
  let recentLinks = 0;
  // Menu entries this reader cannot follow, because they have no address.
  const unopened = [];
  const partGroups = [];
  for (const a of all("a[href],area[href]")) {
    const tile = launchpad && closest(a, TILE);
    if (!tile && closest(a, ROW)) { rowLinks += 1; continue; }
    const nav = Boolean(tile || closest(a, NAV));
    // "#Supplier-display?Supplier=100" on a page opens one record. On a tile it opens an app.
    if (launchpad && !nav && INTENT.test(a.hash) && /[?]|&\/./.test(a.hash)) { rowLinks += 1; continue; }
    let heading = nav ? place(a) : "";
    // A tile among the favorites is an app all the same.
    if (tile && RECENTS.test(heading)) heading = "";
    // What a person opened lately is no part of the app.
    if (RECENTS.test(nav ? heading : group(a))) { recentLinks += 1; continue; }
    if (/^\s*(#!?|javascript:.*)?\s*$/i.test(a.getAttribute("href"))) {
      // "Sales" above its own submenu only folds it. "Pay runs" on its own opens a screen.
      const inner = a.nextElementSibling?.querySelector?.("a[href]") || a.parentElement?.matches("li") && a.parentElement.querySelectorAll("a[href]").length > 1;
      if (nav && !inner && !a.matches("[role=tab]")) { unopened.push(label(a)); partGroups.push(heading); }
      continue;
    }
    // "#invoices" is a screen of its own in some apps, and a place on this page in others.
    let anchor = a.hash && !/^#!?\//.test(a.hash) ? a.hash.slice(1) : "";
    try { anchor = decodeURIComponent(anchor); } catch { /* "100%" is no code, so it stays as it is */ }
    const route = Boolean(anchor) && !document.getElementById(anchor) && !document.getElementsByName(anchor).length;
    links.push({ href: a.href, text: tile ? tileName(tile) : label(a), area: nav ? "nav" : "main", group: heading, ...(route ? { route } : {}), ...(tile ? { tile: true } : {}), ...(launchpad && route && INTENT.test(a.hash) && a.href.split(/[?#]/)[0] === location.href.split(/[?#]/)[0] ? { app: true } : {}) });
    if (links.length >= 4000) break;
  }

  if (launchpad) for (const tile of all(TILE)) if (!closest(tile, "a[href]") && !tile.querySelector("a[href]")) { unopened.push(tileName(tile)); partGroups.push(place(tile)); }

  // The tab of the launchpad whose tiles are on the screen. In any other place a tab says nothing about tabs elsewhere.
  const shown = [];
  const tiles = launchpad && /^#?$|^#(Shell-home|Launchpad-openFLPPage)\b/i.test(location.hash);
  for (const el of all("button,[role=button],[role=menuitem],[role=tab],summary,[aria-haspopup],[aria-expanded]")) {
    if (el.matches("a[href]") || !closest(el, NAV) || closest(el, ROW) || (drawnBySap && !visible(el))) continue;
    if (tiles && el.matches("[role=tab][aria-selected=true]")) { shown.push(label(el)); continue; }
    const panel = el.getAttribute("aria-controls") && document.getElementById(el.getAttribute("aria-controls"));
    const next = panel || (el.localName === "summary" ? el.parentElement : el.nextElementSibling);
    if (next?.querySelector?.("a[href]") || el.getAttribute("aria-expanded") === "true") continue;
    const opens = el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded") || el.localName === "summary";
    if (opens || el.matches("[role=menuitem],[role=tab]")) { unopened.push(label(el)); partGroups.push(place(el)); }
    // A plain button can open a screen of the part it stands in. "Add order" and an icon do not.
    else if (/\p{L}/u.test(label(el)) && !ACTS.test(label(el))) partGroups.push(place(el));
  }
  partGroups.push(...unsureParts());

  // ---- dates
  const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const DAYS = "sun mon tue wed thu fri sat".split(" ");
  const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
  const month = (name) => MONTHS.indexOf(name.slice(0, 3));
  const find = (text, pattern) => text.match(new RegExp(pattern));
  // "Dec 23" without a year is the latest one that is not in the future.
  function latest(index, date) {
    const year = new Date(now).getUTCFullYear();
    const day = Date.UTC(year, index, date);
    return day <= now + DAY ? day : Date.UTC(year - 1, index, date);
  }
  const UNIT = { min: 60000, h: 3600000, d: DAY, w: 7 * DAY, mo: 30.4 * DAY, y: 365 * DAY };
  const DMY = /\b(\d{1,2})(?:[/.](\d{1,2})[/.](\d{4}|\d{2})|-(\d{1,2})-(\d{4}))\b/;
  function readDate(text, dayFirst) {
    const s = clean(text, 60).toLowerCase();
    let m;
    if ((m = s.match(/\b(\d{4})-(\d{2})-(\d{2})/))) return Date.UTC(+m[1], m[2] - 1, +m[3]);
    if ((m = find(s, `\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})`))) return Date.UTC(+m[3], month(m[1]), +m[2]);
    if ((m = find(s, `\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]${MONTH},?[ -](\\d{4})`))) return Date.UTC(+m[3], month(m[2]), +m[1]);
    if ((m = s.match(DMY))) {
      const [one, two, year] = [+m[1], +(m[2] ?? m[4]), +(m[3] ?? m[5])];
      const [number, day] = dayFirst ? [two, one] : [one, two];
      if (number <= 12 && day <= 31) return Date.UTC(year < 100 ? 2000 + year : year, number - 1, day);
    }
    if ((m = find(s, `\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?\\b(?!,? ?\\d{4})`))) return latest(month(m[1]), +m[2]);
    if ((m = find(s, `\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]${MONTH}(?![a-z])`))) return latest(month(m[2]), +m[1]);
    // Only a month is known: its last day, so a list never looks older than it is.
    if ((m = find(s, `^${MONTH},? (\\d{4})$`))) return Math.min(now, Date.UTC(+m[2], month(m[1]) + 1, 0));
    if (/\bjust now\b|\btoday\b/.test(s)) return now;
    if (/\byesterday\b/.test(s)) return now - DAY;
    if ((m = s.match(/\b(an?|\d+)\s*(min(?:ute)?s?|m|h(?:ou)?rs?|h|days?|d|wks?|weeks?|w|mo(?:nth)?s?|y(?:ea)?rs?|y)\s+ago\b/))) {
      const unit = m[2] === "m" || m[2].startsWith("mi") ? "min" : m[2].startsWith("mo") ? "mo" : m[2][0];
      return now - (/^a/.test(m[1]) ? 1 : +m[1]) * UNIT[unit];
    }
    if (/^\d{1,2}:\d{2}( ?[ap]\.?m\.?)?$/.test(s)) return now;
    if ((m = s.match(/^(?:last )?(sun|mon|tue|wed|thu|fri|sat)(?:[a-z]*day)?(?:,? (?:at )?\d{1,2}:\d{2}.*)?$/))) return now - (((new Date(now).getUTCDay() - DAYS.indexOf(m[1]) + 6) % 7) + 1) * DAY;
    return null;
  }
  // "3d" in a date column is three days ago.
  const SHORT_AGO = /^\d{1,3} ?(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)$/i;
  // Every date in a text, because one cell can hold "Created / updated".
  const DATES = new RegExp([
    "\\b\\d{4}-\\d{2}-\\d{2}", `\\b${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?\\b`, `\\b\\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH}(?:,?[ -]\\d{4})?(?![a-z])(?! \\d{1,2}(?:st|nd|rd|th)?\\b)`, DMY.source,
    "\\b(?:an?|\\d+)\\s*(?:min(?:ute)?s?|m|h(?:ou)?rs?|h|days?|d|wks?|weeks?|w|mo(?:nth)?s?|y(?:ea)?rs?|y)\\s+ago\\b", "\\b(?:just now|today|yesterday)\\b",
  ].join("|"), "gi");
  const datesIn = (text) => [text, ...(text.match(DATES) || [])].flatMap((t) => [readDate(t, false), readDate(t, true), SHORT_AGO.test(t) ? now : null]).filter((d) => d !== null && Number.isFinite(d));
  /** A cell that holds a date and nothing else, so no hours, and no title with a date in it. */
  const isDate = (text) => Boolean(text.match(DATES)) && !text.replace(DATES, "").replace(/t?\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?( ?[ap]\.?m\.?)?( ?(z|utc|gmt|[+-]\d{2}:?\d{2}))?/i, "").replace(/\b(at|on|mon|tue|wed|thu|fri|sat|sun)\b|[\s,.·|()–—-]/gi, "");
  /** The separate pieces of text in a box, because "Order 8" and "Aug 2" can touch. */
  function pieces(el) {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && out.length < 60) if (walker.currentNode.data.trim()) out.push(clean(walker.currentNode.data, 200));
    return out;
  }
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

  // ---- tables: counts and date ranges per column, never cell text
  const ACTIVITY = /\b(created|added|modified|updated|date|submitted|completed|closed|received|posted|activity|sent|entered|opened|last)\b/i;
  // "Last viewed" is what the signed-in person looked at, not what the company does.
  const NOT_ACTIVITY = /\b(last (viewed|opened|visited)|recently viewed|due|expir\w*|renew\w*|start|end|next|birth\w*|target|scheduled|close date|deadline|valid)\b/i;
  // Words that head the day a piece of work was done in some apps, and an amount,
  // hours, or a yes in others. They count only when every row holds a date.
  const PERHAPS = /\b(issued|ordered|placed|paid|invoiced|billed|shipped|delivered|dispatched)\b/i;
  // A birthday is no date of the list, and "last viewed" is one person's own history.
  const NOT_OF_LIST = /\b(birth\w*|born|dob|viewed|visited)\b/i;
  // Whose name or what comment, not when. "Last viewed by me" is one person's own history.
  const NOT_WHEN = /\b(by|name|note|notes|comment|reason|message|status|method|type|number|no|id)\b/i;
  const USED = /\b(last (used|run|ran|sent|login|log in|logged in|signed in|sign[- ]?in|active|activity|seen|executed|enrolled|submitted))\b/i;
  const TALLY = /^(# ?(of )?)?(total )?(runs?|views?|uses|times used|executions?|enrolled|enrollments?|sends?|sent|opens?|submissions?|responses?|usage( count)?|sessions?)$/i;
  const NEVER = /^(never|never (run|used|sent|logged in|signed in|opened|viewed)|not (yet )?(run|used))$/i;

  // "Active", "Running": an item that is still at work, however old its date.
  const LIVE = /^(active|open|opened|running|live|in progress|ongoing|on ?going|on|enabled|published|current|sending|scheduled|recurring|pending|processing|started|approved|on track|to do|new)$/i;

  function readTable(table) {
    const native = table.localName === "table";
    // Older apps put the headings in the first row of the body.
    const first = native && !table.tHead ? table.tBodies[0]?.rows[0] : null;
    const top = native ? table.tHead?.rows[table.tHead.rows.length - 1] || (first && [...first.cells].every((cell) => cell.localName === "th") ? first : null) : null;
    let heads = native ? [...(top?.cells || [])] : [...table.querySelectorAll("[role=columnheader]")];
    let rows = native
      ? [...table.tBodies].flatMap((body) => [...body.rows]).filter((row) => row !== top)
      : [...table.querySelectorAll("[role=row]")].filter((row) => !row.querySelector("[role=columnheader]"));
    const cellsOf = (row) => (native ? [...row.cells] : [...row.querySelectorAll("[role=gridcell],[role=cell],[role=rowheader]")]);
    // SAP hides the heading of a column of checkboxes from readers, and draws its cells outside the rows.
    // Elsewhere a hidden heading can stand over a column of dates, so the table stays unclear.
    const seen = native || !closest(table, ".sapUiTable") ? heads : heads.filter((head) => !closest(head, "[aria-hidden=true]", 3));
    if (seen.length < heads.length && rows.length && rows.every((row) => cellsOf(row).length === seen.length)) heads = seen;
    const headers = heads.map((cell) => label(cell));
    if (headers.length < 2) return null;
    // A month calendar is drawn as a table. Its cells are days, not records.
    if (headers.length >= 5 && headers.filter((h) => /^(sun|mon|tue|wed|thu|fri|sat|[smtwf])([a-z]*)( \d{1,2})?$/i.test(h)).length >= 5) return null;
    // A single cell spanning the table is the "no records yet" message. In SAP's list, cells that only draw an edge do not count.
    const real = (cells) => (table.matches(".sapMListTbl") ? cells.filter((cell) => cell.getAttribute("role") !== "presentation") : cells).length;
    rows = rows.filter((row) => real(cellsOf(row)) >= Math.max(2, real(heads) / 2) && !blankRow(row));
    const samples = rows.filter((row) => /\(sample\b|\bsample (contact|company|deal|record|data)\b|\bdemo (data|record)\b/i.test(row.textContent)).length;
    const columns = [];
    const textOf = (cell) => (cell ? cell.querySelector("time[datetime]")?.getAttribute("datetime") || clean(cell.innerText ?? cell.textContent, 60) : "");
    // The newest date anywhere in the list, also a date to come or one under another
    // heading. A list with one of those is not idle.
    const found = rows.flatMap((row) => cellsOf(row).flatMap((cell) => [textOf(cell), ...pieces(cell)])).filter((t) => /\d|day|now/i.test(t)).flatMap(datesIn);
    const freshest = found.length ? isoDay(Math.max(...found)) : null;
    const live = rows.filter((row) => cellsOf(row).some((cell) => LIVE.test(textOf(cell)) || cell.querySelector("[role=switch][aria-checked=true],input[type=checkbox][role=switch]:checked"))).length;
    // A column of numbers can add up to a "Total" that is not the length of the list.
    const sums = headers.some((_, i) => {
      const texts = rows.map((row) => textOf(cellsOf(row)[i])).filter(Boolean);
      return texts.length > 0 && texts.filter((t) => /^[^\p{L}\d]*((USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|INR|CHF|MXN|BRL|SEK|NOK|DKK|PLN|ZAR|SGD|HKD|US|CA|AU|R|C|A|kr)\W*)?\d[\d,. ]*[^\p{L}\d]*(k|m|hrs?|h|kg|lbs?|pcs|ea|USD|EUR|GBP|CAD|AUD|kr)?$/iu.test(t) && readDate(t, false) === null && readDate(t, true) === null && !SHORT_AGO.test(t)).length >= texts.length / 2;
    });
    // Dates in columns whose heading does not say what they are the dates of.
    const others = [];
    const datesOnly = (i) => {
      const found = rows.map((row) => textOf(cellsOf(row)[i])).filter(isDate);
      return found.length * 2 >= rows.length ? found.flatMap(datesIn) : [];
    };
    headers.forEach((header, i) => {
      const lastUsed = USED.test(header) && !NOT_WHEN.test(header);
      const tally = TALLY.test(header.replace(/[^\w# ]/g, "").trim());
      const when = !NOT_ACTIVITY.test(header) && !NOT_WHEN.test(header);
      const activity = lastUsed || (ACTIVITY.test(header) && when) || (PERHAPS.test(header) && when && rows.every((row) => isDate(textOf(cellsOf(row)[i]))));
      if (!activity && !NOT_OF_LIST.test(header)) others.push(...datesOnly(i));
      if (!activity && !tally) return;
      const texts = rows.map((row) => textOf(cellsOf(row)[i])).map((t) => (SHORT_AGO.test(t) ? `${t} ago` : t));
      if (tally) {
        const numbers = texts.map((t) => (/^[\d,. ]+$/.test(t) ? Number(t.replace(/[, ]/g, "")) : NaN)).filter(Number.isFinite);
        if (numbers.length) columns.push({ header, use: "tally", counted: numbers.length, sum: numbers.reduce((a, b) => a + b, 0), positive: numbers.filter((n) => n > 0).length });
        if (numbers.length || !activity) return;
      }
      const parts = texts.map((t) => (/\b\d{4}-\d{2}-\d{2}/.test(t) ? null : t.match(DMY))).filter(Boolean).map((m) => [+m[1], +(m[2] ?? m[4])]);
      const told = parts.some(([one, two]) => one > 12 || two > 12);
      const dayFirst = told ? parts.some(([one]) => one > 12) : !/^en-US|^en$/i.test(options.locale || navigator.language);
      const read = texts.map((t) => readDate(t, dayFirst));
      const past = (d) => d !== null && d <= now + DAY;
      const dates = read.filter(past);
      // "05/11" can be May or November. The later reading keeps a list from looking older than it is.
      const swapped = parts.length && !told ? texts.map((t) => readDate(t, !dayFirst)) : [];
      const latest = read.map((d, n) => Math.max(...[d, swapped[n] ?? null].filter(past))).filter(Number.isFinite);
      // Only the word "never" says never. An empty cell or a dash says nothing.
      const saidNever = texts.filter((t) => NEVER.test(t)).length;
      const undated = texts.filter((t) => /^[-–—]*$/.test(t)).length;
      const unread = texts.filter((t, n) => read[n] === null).length - saidNever - undated;
      if (!dates.length && !unread && !(lastUsed && (saidNever || undated))) return;
      const days = [...new Set(dates.map(isoDay))].sort();
      const sort = closest(heads[i], "[aria-sort]")?.getAttribute("aria-sort");
      const falling = dates.every((d, n) => n === 0 || d <= dates[n - 1]);
      columns.push({
        header, use: lastUsed ? "last-used" : "activity", counted: dates.length, saidNever, undated, unread,
        latest: dates.length ? isoDay(Math.max(...latest)) : null,
        newest: days.at(-1) ?? null, oldest: days[0] ?? null, days: days.length,
        stale90: latest.filter((d) => now - d > 90 * DAY).length,
        newestFirst: falling && (sort === "descending" || (days.length >= 3 && dates.length === rows.length)),
      });
    });
    return { headers: headers.slice(0, 20), rows: rows.length, samples, freshest, otherDate: others.length ? isoDay(Math.max(...others)) : null, live, columns, total: readTotal(table, rows.length, sums), more: more.next || more.pages > 1 || grows(table) };
  }
  /** SAP's lists end in "More", or load more rows when the reader scrolls down. */
  const grows = (table) => table.matches(".sapMListTbl") && [...(closest(table, ".sapMList")?.querySelectorAll(".sapMGrowingListTrigger") || [])].some(visible);

  // ---- "1–25 of 1,204", "116 contacts", "Total: 57"
  /** "1,204" is 1204, "12.5K" is about 12500, and "4.5" is no count at all. */
  function count(text) {
    const m = text.trim().match(/^(\d{1,3}(?:[.,\s]\d{3})+|\d+)$/);
    if (m) return { value: Number(m[1].replace(/\D/g, "")), about: false };
    const short = text.trim().match(/^(\d+(?:[.,]\d+)?)\s?([km])$/i);
    return short ? { value: Math.round(Number(short[1].replace(",", ".")) * (/k/i.test(short[2]) ? 1e3 : 1e6)), about: true } : null;
  }
  const heading = [...all("h1"), ...all("[role=heading][aria-level='1']")].find(visible);
  const stem = (word) => word.toLowerCase().replace(/ies$/, "y").replace(/(s|x|z|ch|sh)es$/, "$1").replace(/s$/, "");
  const stems = (text) => (String(text).match(/[a-z]{3,}/gi) || []).map(stem);
  // "116 contacts" is a total on the contacts page. "500 free emails" is not a total anywhere.
  const names = new Set([...stems(heading ? label(heading) : ""), ...stems(location.pathname + location.hash)]);
  const GENERIC = new Set(["record", "result", "item", "entry", "row", "data", "thing"]);
  const counted = new Set(["total", ...GENERIC, ...names]);
  const more = all("button,[role=button],a,[role=link]").filter((el) => !closest(el, ROW) && !el.disabled && !closest(el, "[aria-disabled=true],.disabled", 3) && visible(el)).map(label)
    .reduce((found, text) => ({ next: found.next || /^[^a-z]*((go to )?(the )?next( page)?|(load|show|view|see) more|older)[^a-z]*$/i.test(text) || /^[›»→>]+$/.test(text), pages: found.pages + /^\d{1,4}$/.test(text) }), { next: false, pages: 0 });
  const NOT_TOTAL = /per page|selected|filter|ago|minute|hour|day|week|month|year|step|version|%|seats?|licen[sc]es?|unread|notification/i;
  const SAP_LIST = ".sapMListTbl";
  const NUMBER = "\\d[\\d,.]*(?:\\s?[km]\\b)?";
  /**
   * SAP's lists: "Sales Orders (640)" above the rows, "[ 20 / 640 ]" below them. A number in
   * brackets can also be a key, "Zanzibar Holdings (17300001)", or a year, "Budget (2026)". So
   * only the title of the list itself counts, only when the list says that it goes on, and a
   * long number only when it is written as a count: "1,204".
   */
  function sapTotal(table, rows) {
    const list = closest(table, ".sapMList,.sapUiTable");
    if (!list || !rows) return null;
    const said = (selector, pattern) => [...list.querySelectorAll(selector)].map((el) => clean(el.textContent).match(pattern)?.[1]).find((text) => text && count(text)?.value >= rows);
    const exact = (text) => ({ value: count(text).value, atLeast: false, about: false });
    const below = said(".sapMGrowingListDescription", /\/ ?(\d[\d.,\s]*?) ?\]$/);
    if (below) return exact(below);
    const above = said("[role=toolbar] .sapMTitle,.sapMTB .sapMTitle", /\((\d[\d.,\s]*)\)$/);
    if (!above) return null;
    if (count(above).value === rows || (grows(table) && /^\d{1,3}([.,\s]\d{3})*$/.test(above))) return exact(above);
    // The other list counts its rows itself.
    return table.matches(SAP_LIST) ? { value: rows, atLeast: true, about: false } : null;
  }
  function readTotal(table, rows, sums) {
    const said = sapTotal(table, rows);
    if (said) return said;
    // A shadow root is a step of its own: the total often sits beside the table inside it.
    for (let box = table, n = 0; box && n < 6; box = box.parentNode || box.host, n += 1) {
      if (n && box.querySelectorAll("table,[role=grid],[role=table],[role=treegrid]").length > 1) break;
      const texts = [];
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT);
      for (let el = box.localName ? walker.currentNode : walker.nextNode(); el; el = walker.nextNode()) {
        if (el.children.length > 4 || closest(el, ROW, 8) || closest(el, "tfoot,button,[role=button],select,script,style", 4)) continue;
        const t = clean(el.textContent, 80);
        if (t && t.length < 70 && /\d/.test(t)) texts.push(t);
      }
      for (const t of texts) {
        const m = t.match(new RegExp(`\\d[\\d,.]*\\s*(?:-|–|—|to)\\s*\\d[\\d,.]*\\s+of\\s+(about\\s+|over\\s+)?(${NUMBER})(\\+)?`, "i"));
        const total = m && count(m[2].replace(/[.,]$/, ""));
        if (total) return { value: total.value, atLeast: Boolean(m[3]) || /over/i.test(m[1] || ""), about: total.about || /about/i.test(m[1] || "") };
      }
      for (const t of texts) {
        if (NOT_TOTAL.test(t)) continue;
        const m = t.match(new RegExp(`^(total(?: records)?|count|showing all)\\s*:?\\s*(${NUMBER})(\\+)?(?:\\s+([a-z][a-z ]{2,30}))?$`, "i")) || t.match(new RegExp(`^()(${NUMBER})(\\+)?\\s+([a-z][a-z ]{2,30})$`, "i"));
        const total = m && (!m[4] || stems(m[4]).every((word) => counted.has(word))) && count(m[2]);
        // A number smaller than the list is not its length. A bare "Total 4,500"
        // under a column of numbers, with no way to a second page, is most likely money.
        if (!total || total.value < rows || (!m[4] && total.value > rows && sums && !more.next && more.pages < 2)) continue;
        return { value: total.value, atLeast: Boolean(m[3]), about: total.about };
      }
    }
    // In this list of SAP's the attribute counts only the rows drawn so far.
    const declared = table.matches(SAP_LIST) ? 0 : Number(table.getAttribute("aria-rowcount"));
    if (declared > rows) return { value: declared - 1, atLeast: false, about: false };
    return null;
  }

  const TABLE = "table,[role=grid],[role=table],[role=treegrid]";
  const lists = new Set(); // the tables that were read, and hold rows
  const tables = all(TABLE).filter((t) => !closest(up(t) || t, TABLE) && visible(t)).slice(0, 12).flatMap((t) => {
    const found = readTable(t);
    if (found?.rows) lists.add(t);
    return found ? [found] : [];
  });

  // ---- what else is on the page
  // A page proves "never used" only when everything on it can be explained. So
  // the code below looks for what it knows and hands on the rest, as codes.
  // The scanner drops what most pages of the app share, such as a side menu.
  const marked = document.querySelector("main,[role=main]");
  const main = marked || document.body || document.documentElement;
  const inMenu = (el) => {
    const menu = closest(el, "nav,header,aside,footer,[role=navigation],[role=menubar],[role=banner]");
    // Some apps put the page's title and its filters in a header of their own.
    return Boolean(menu) && !closest(menu, "main,[role=main]") && !(heading && menu.matches("header") && menu.contains(heading));
  };
  const mainText = clean(main.innerText ?? main.textContent, 4000);
  const pageText = clean(document.body?.innerText ?? "", 4000);
  const rowsShown = tables.reduce((n, t) => n + t.rows, 0);

  const SOME = /\b(my|mine|me|recent|recently|assigned|unassigned|open|opened|closed|active|inactive|unread|today|today's|tomorrow|yesterday|overdue|unpaid|paid|late|pending|drafts?|upcoming|new|archived|deleted|flagged|starred|favou?rites?|completed|cancelled|only|(un)?(solved|resolved|fulfilled|shipped|delivered|processed|sent|approved|matched|billed|invoiced|read)|won|lost|rejected|finished|expired|waiting|awaiting|scheduled|exceptions?|history)\b/i;
  const TIME = /\b(last|past|this|previous|current) (\d+ )?(day|week|month|quarter|year)s?\b|\b(today|yesterday|year to date|[ymq]td)\b/i;
  const DATED = new RegExp(`\\b${MONTH} \\d{1,2}\\b|\\b${MONTH} \\d{4}\\b|\\b\\d{1,2} ${MONTH}\\b|\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b\\d{4}-\\d{2}\\b`, "i");
  const narrow = (text) => TIME.test(text) || DATED.test(text);
  const FACET = /^(status|type|category|owner|date( range)?|created( date| at| on)?|updated|tags?|labels?|customer|vendor|supplier|assignee|assigned to|priority|amount|location|department|source|channel|stage|currency|project|team|name|due date|(payment|fulfil?lment|order) status|(more|all|show|add|advanced) filters?|filters?|filter by|sort( by)?|group by|columns?|view|views)$/i;
  const LAYOUT = /^(list|table|grid|board|kanban|cards?|gallery|calendar|timeline|map|chart|split|compact|comfortable|overview|summary|general|details?)( view)?$/i;
  const NEUTRAL = /\b(rows?|per page|page|page size|sort\w*|order by|group by|columns?|density|language|locale|theme|time ?zone|currency|layout)\b/i;
  const purpose = (el) => clean([el.getAttribute("aria-label"), el.labels?.[0]?.textContent, el.name, el.id, el.title].filter(Boolean).join(" ").replace(/[-_]/g, " "), 200);
  /** Does this choice stand for the whole list? "All (0)", "Status", "Everyone", "25", or the page's own name. */
  function whole(text) {
    const t = clean(text).replace(/^(status|type|owner|date|created|view|show|filter|assigned to)\s*:\s*/i, "").replace(/[\s(]*\b\d[\d,]*\)?( ?(rows|items|entries|per page|\/ ?page))?$/i, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!t || FACET.test(t) || LAYOUT.test(t)) return true;
    if (SOME.test(t) || narrow(t)) return false;
    return /^(all|any|every(one|body|thing)?|no filters?|none|default|select|choose|pick|search)\b/i.test(t) || (stems(t).length > 0 && stems(t).every((word) => names.has(word)));
  }
  // Buttons that do something, or only move around the page.
  const TOOL = /^(\+ ?)?(add|create|new|import|export|upload|download|print|refresh|reload|search|find|sort|group|customi[sz]e|settings|options|more|actions?|bulk|help|learn|watch|read|see how|get started|start|connect|invite|set ?up|explore|take|try|upgrade|buy|see plans|contact|give|feedback|close|dismiss|got it|ok|okay|cancel|skip|not now|share|save|edit|manage|configure|enable|send|email|record|schedule|book|request|generate|sync|scan|copy|browse|use|build|go to|back|next|prev(ious)?|first|last|delete|remove|archive|merge|assign|approve|expand|collapse|toggle|menu|select|choose|pay|run|page \d+$)\b/i;
  const tool = (text) => !/\p{L}|\p{N}/u.test(text) || (drawnBySap && /^(un)?pin( header)?$/i.test(text)) || (TOOL.test(text) && !narrow(text) && !/\d/.test(text.replace(/^page \d+$/i, "")));

  const hard = [];   // reasons the list is certainly narrowed
  const loose = [];  // controls nobody can explain
  const chosen = "[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-current]:not([aria-current=false])";
  const EMPTY_BOX = /(empty|blank|zero)[-_]?(state|slate|data|view|message)|blankslate|(^|[\s_-])(?<!\b(non|not|hide|if)[-_])empty(?![a-z:])|(^|\s)no[-_](data|results?|records?|items?)(?![a-z:])/i;
  // The app's own "nothing here" panels. Everything inside one explains the emptiness.
  const panels = new Set();
  const panelOf = (el) => {
    for (let node = el; node && node !== main && node !== document.body; node = up(node)) {
      if (EMPTY_BOX.test([node.getAttribute("class"), node.id, node.getAttribute("data-testid")].filter(Boolean).join(" ")) && !(heading && node.contains(heading)) && node.getElementsByTagName("*").length < 80) return node;
    }
    return null;
  };
  const inPanel = (el) => panels.has(panelOf(el));
  const filled = (text) => /[ (]([1-9][\d,]*)\+?\)?$/.test(text) && /^\p{L}/u.test(text) && !/^page\b/i.test(text) && !narrow(text);
  let holds = false; // the page certainly has content
  const CONTROL = "button,[role=button],[role=tab],[role=radio],[role=option],[role=switch],[role=checkbox],summary,[aria-haspopup]";
  const samePage = (a) => { try { return a.localName === "a" && (!/^https?:/.test(a.protocol) || (a.href.split("#")[0] === location.href.split("#")[0] && !/^#!?\/./.test(a.hash))); } catch { return true; } };
  // "Yet" speaks of the whole past. Without it, "No tasks" can mean that all are done.
  let ever = false;
  const EVER = /\byet\b|\bever\b|\bfirst\b|\bget started\b|\b(haven['’]?t|have not|has not|hasn['’]?t) \w+/i;
  /** "No invoices yet" on the invoices page says "whole". "No invoices for today" says "part". */
  function nothing(text) {
    const t = text.replace(/^(sorry|oops|hmm|looks like|it looks like)[,!.]? /i, "").trim();
    if (/\b0\s*(?:-|–|—|to)\s*0\s+of\s+0\b|^(showing )?0 of 0\b|^total:? 0$/i.test(t) || /^nothing (here|to (see|show|display)|yet)\b/i.test(t)) return "whole";
    const first = t.split(/[.!?](?:\s|$)/)[0];
    const m = first.match(/^(?:there (?:are|is)(?: currently| still)? )?(?:currently )?(?:no|zero|0)\s+(.+)$/i)
      || first.match(/^(?:you|we) (?:currently )?(?:don['’]t|do not|haven['’]t|have not|have no)(?: yet| currently)?(?: (?:have|created?|added?|sent|made|set up|received|got|get))*\s+(?:any |an? |your first )?(.+)$/i)
      || first.match(/^(?:your |all )?([\p{L} -]{3,40}?) (?:you \w+ )?will (?:show|appear|be (?:shown|listed))(?: up)? here$/iu)
      || first.match(/^(?:create|add|send|set up|import|make|record) (?:your|an?|the) (?:very )?(first .+|.+ to get started)$/i);
    if (!m) return null;
    const [noun, ...tail] = m[1].replace(/^first /i, "").replace(/ to get started$/i, "").split(/\s+(?=(?:yet|found|available|here|exists?|to (?:show|display|see|view|list)|at (?:this|the)|right now|currently|were|was|have|has|match\w*|with|for|in|on|from|that|which|assigned|due|created|added|recorded|sent|planned|scheduled|awaiting|waiting|pending|needing|requiring|ready|left|remaining|outstanding|to \w+)\b)/i);
    const words = noun.match(/[\p{L}\p{N}'-]+/gu) || [];
    if (!words.length || words.length > 5) return null;
    if (tail.some((part) => !/^(yet|found|available|here|exists?|to (show|display|see|view|list)|at (this|the) (time|moment)|right now|currently|were|was|have|has|(been |were )*(created|added|recorded|found|sent)( yet)?|in (the |this )?(table|list|grid))$/i.test(part))) return "part";
    const head = stem(words.at(-1));
    if (!names.has(head) && !GENERIC.has(head)) return null;
    return SOME.test(noun) && !names.has(stem((noun.match(SOME) || [""])[0])) ? "part" : "whole";
  }
  const PAGER = /^(page )?[01]?( ?(of|\/) ?[01])?$|^(rows|items|results|entries|records) per page:? \d+$|^total:?$|^[^\d]{0,24}(?<!\d)0+([.,]0+)?(?![\d.,]*\d)[^\d]{0,24}$|^\d+ ?(rows|items|entries|results)? ?(per|\/) ?page:?$|^(rows|items|results|entries|records) per page:?$|^(show|showing|entries)( \d+)?( entries)?:?$/i;
  // "Vendors you add will show up here" explains an empty page. "Your invoice was paid" is news.
  const GUIDE = /^(when|once|as soon as|use|create|add|start|set up|import|connect|invite|try|learn|read|see|get|keep|track|manage|organi[sz]e|turn|build|send|share|collect|save|here you)\b|\byou(['’]ll| can| could)\b|\bwill (appear|show|be (listed|shown))\b|^need help/i;
  const TRIAL = /\btrial\b.*\b(ends?|expires?|left|remaining|over)\b|\b(left|remaining|free|your)\b.*\btrial\b/i;
  const LOCK = /\b(upgrade (to|your plan)|not (included|available) (in|on) your (current )?plan|unlock (this|with)|start (your |a )?free trial|available on (the )?\w+ plans?)\b/i;
  // A sentence about the page, such as "Invoices help you get paid faster." It must not tell the reader to look elsewhere.
  const ELSEWHERE = /\b(search\w*|filters?|criteria|select\w*|choose|pick|enter|type|above|below|left|right|top|view|another|other|switch|open|closed|completed|archived?)\b/i;
  const prose = (text) => /^\p{Lu}[^\d:]*[.!]$/u.test(text) && text.split(" ").length > 3 && !ELSEWHERE.test(text);
  // The page tried to load something and could not, so an empty list says nothing.
  const FAILED = /\b(could ?n['’o]?t|can(['’]?t|not| not)|unable to|failed( to)?|problem|trouble|error)\b.{0,30}\b(load\w*|fetch\w*|get|retriev\w*|display\w*|show\w*|connect\w*|reach\w*)\b|\b(load|fetch|connection|network|server|request)\w* (error|failed|problem|timed? ?out)\b|\b(something|an error) (went wrong|occurred|happened)\b|\btry again\b|\btemporarily unavailable\b|\btoo many requests\b/i;
  const own = (text) => stems(text).length > 0 && stems(text).every((word) => names.has(word)) && !/\d/.test(text);

  const said = new Set();
  const blocks = [];
  let lock = null;
  let failed = false;
  // "6 tickets" or "1–25 of 57" beside a list only says how long it is.
  const LENGTH = /^(showing |viewing |displaying )?[\d,.]+ ?(-|–|—|to) ?[\d,.]+ of (about |over )?[\d,.]+\+?( \p{L}+){0,3}$/iu;
  const length = (text) => LENGTH.test(text) || (/^((showing|viewing|displaying|all|total|count):? ?)*[\d,.]+\+?( \p{L}+){0,3}$/iu.test(text) && stems(text).filter((word) => !/^(showing|viewing|displaying|all|count)$/.test(word)).every((word) => counted.has(word)));
  // Text that is not a control, joined to the smallest box that holds it.
  const SKIP = `${CONTROL},select,option,textarea,[role=menu],[role=listbox],[role=combobox],[role=menuitem],thead,[role=columnheader],tfoot,caption,script,style,template,noscript`;
  const texts = new Map();
  const inside = all("*", main);
  for (const el of new Set([main, ...inside, ...all("*", document.body || main)])) {
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data).join(" ").trim();
    if (!text || closest(el, SKIP) || lists.has(closest(el, TABLE)) || !visible(el)) continue;
    const link = closest(el, "a[href]");
    // Plain links are judged by their address. A card that is a link shows a record.
    if (link && link.children.length < 2) continue;
    const field = closest(el, "label");
    if (field && (field.control || field.querySelector("input,select,textarea"))) continue;
    let box = el;
    while (box !== main && up(box) && getComputedStyle(box).display === "inline") box = up(box);
    texts.set(box, clean(`${texts.get(box) || ""} ${text}`, 300));
    if (texts.size > 400) break;
  }
  if (texts.size > 400) holds = true;
  for (const [box, text] of texts) {
    if (FAILED.test(text)) failed = true;
    if (inMenu(box)) continue;
    const verdict = nothing(text);
    if (verdict) said.add(verdict);
    if (verdict === "whole" && EVER.test(text)) ever = true;
    if (verdict === "whole" && panelOf(box)) panels.add(panelOf(box));
  }
  let sentences = 0;
  let around = 0;
  for (const [box, text] of texts) {
    if (!/\p{L}|\p{N}/u.test(text) || box === heading || heading?.contains(box)) continue;
    // In a menu or a side column, only something that counts or shows records matters.
    // Its numbers change from page to page, so they are left out of the code.
    if (inMenu(box)) { if (/\d/.test(text) || /\S\s*\n\s*\S/.test(closest(box, "a[href]")?.innerText || "")) blocks.push(text.replace(/\d[\d,.:]*/g, "0")); continue; }
    if (nothing(text)) continue;
    if (LOCK.test(text)) { lock ??= text; continue; }
    if (PAGER.test(text) || FACET.test(text.replace(/:$/, "")) || own(text) || TRIAL.test(text) || (rowsShown > 0 && length(text))) continue;
    if (GUIDE.test(text) && !/[\d:]/.test(text) && text.split(" ").length > 3 && !/\b(search\w*|filters?|criteria|select|choose|above|below|left|right|another)\b/i.test(text)) continue;
    if (inPanel(box) && !/\b(filters?|criteria|above|below)\b/i.test(text)) continue;
    if (prose(text) && (sentences += 1) <= 3) continue;
    blocks.push(text);
    around += 1;
  }
  const large = (el) => { const r = el.getBoundingClientRect(); return r.width >= 150 && r.height >= 80 && visible(el) && !inMenu(el); };
  const sealed = (frame) => { try { return !frame.contentDocument; } catch { return true; } };
  if (inside.some((el) => /^(canvas|video|object|embed)$/.test(el.localName) && large(el)) || inside.some((el) => el.localName === "iframe" && large(el) && sealed(el))
    || inside.some((el) => el.localName === "svg" && el.querySelectorAll("text").length > 2 && large(el)) || inside.filter((el) => el.localName === "img" && large(el)).length > 3) holds = true;
  if (!rowsShown) {
    if (tables.some((t) => t.total?.value === 0)) said.add("whole");
    if (tables.some((t) => t.total?.value)) holds = true;
  }

  // ---- a list drawn with plain boxes: many alike, each with a date
  // It can show that a feature is used. It never proves the opposite.
  if (!rowsShown && !said.size) {
    const kindOf = (el) => el.localName + "." + (el.getAttribute("class") || "");
    for (const parent of [main, ...inside]) {
      if (parent.children.length < 5 || inMenu(parent) || closest(parent, `${TABLE},${CONTROL},[role=tablist],[role=toolbar],[role=listbox],form,select,svg`)) continue;
      const kinds = new Map();
      for (const child of parent.children) if (/^(div|li|article|section|a)$/.test(child.localName) && visible(child)) kinds.set(kindOf(child), [...(kinds.get(kindOf(child)) || []), child]);
      const alike = [...kinds.values()].sort((one, two) => two.length - one.length)[0] || [];
      if (/\b(news|updates?|announcements?|activity|tips|blog|articles?|releases?)\b|what['’]s new/i.test(`${group(parent)} ${parent.getAttribute("class") || ""}`)) continue;
      const days = alike.map((child) => pieces(child).flatMap(datesIn).filter((d) => d <= now + DAY)).filter((found) => found.length).map((found) => isoDay(Math.max(...found)));
      if (alike.length < 5 || days.length < alike.length * 0.8) continue;
      const sorted = [...new Set(days)].sort();
      tables.push({
        headers: [], rows: alike.length, samples: 0, freshest: sorted.at(-1), live: 0, total: readTotal(parent, alike.length, false), more: more.next || more.pages > 1,
        columns: [{ header: "Date", use: "activity", counted: days.length, saidNever: 0, undated: alike.length - days.length, unread: 0, latest: sorted.at(-1), newest: sorted.at(-1), oldest: sorted[0], days: sorted.length, stale90: 0, newestFirst: days.length >= 3 && days.every((d, n) => n === 0 || d <= days[n - 1]) }],
      });
      holds = true;
      break;
    }
  }

  // The same address with another query is another view of this list: "/orders?status=fulfilled".
  const DRAWN = /^(sort.*|order(_?by)?|dir|direction|page|p|per_?page|limit|offset|cursor|start|lang.*|locale|theme|layout|display|ref|utm_.*|return.*|redirect.*)$/i;
  function otherView(a) {
    let to; try { to = new URL(a.href); } catch { return false; }
    if (to.origin !== location.origin || to.pathname.replace(/\/$/, "") !== location.pathname.replace(/\/$/, "") || to.search === location.search) return false;
    return [...to.searchParams].some(([name, value]) => value && !DRAWN.test(name) && new URLSearchParams(location.search).get(name) !== value);
  }
  const CURRENT = ".active,.selected,.is-active,.current";
  const PLACE = /\b(locations?|sites?|branch(es)?|stores?|region|subsidiary|entity|fiscal (year|period))\b/i;
  const PICKED = /^(location|site|branch|store|region|subsidiary|entity|fiscal (year|period))\s*:\s*/i;
  for (const el of all(`${CONTROL},a[href],${chosen},.active,.selected,.is-active`)) {
    if (closest(el, ROW) || closest(el, "thead,[role=columnheader],.sapMGrowingList") || !visible(el)) continue;
    const text = label(el);
    const outside = inMenu(el);
    if (el.matches("a[href],button,[role=button],[role=tab]") && !outside && filled(text)) holds = true;
    // A link to "Fulfilled" or "Closed" says that this page holds the rest. The scanner drops those in the app's own menu.
    if (el.matches("a[href]") && !samePage(el) && !tool(text)) {
      const current = el.matches(`${chosen},${CURRENT}`) || el.parentElement?.matches(`li:is(${CURRENT})`);
      if (otherView(el) ? !(current && whole(text)) : text.length <= 40 && (SOME.test(text) || narrow(text)) && !own(text)) { loose.push(text); continue; }
    }
    // A location or period picker narrows every list, wherever it sits.
    const shown = clean(el.innerText || el.value || text);
    if (el.matches("[role=combobox],[aria-haspopup=listbox]") || PICKED.test(shown)) {
      if (PLACE.test(`${purpose(el)} ${shown}`) && !own(shown) && !tool(shown) && !whole(shown.replace(PICKED, "")) && !/^(change|switch|manage)\b/i.test(shown)) { hard.push("a picker limits it to one part of the company"); continue; }
    }
    if (/^(clear|reset|remove) (all )?filters?|^clear all$|\bfilters?\s*\(?[1-9]\d*\)?|\b[1-9]\d* (active )?filters?\b/i.test(text)) hard.push("a filter is on");
    else if (TIME.test(text) && text.length <= 40 && /^((date|created|period|status|owner|view|show)\s*:?\s*)?(last|past|this|previous|current|today|yesterday|year|[ymq]td)\b/i.test(text)) hard.push("the list covers part of the records");
    else if (new RegExp(`${DATED.source}.*(-|–|—|to|until).*(${DATED.source}|\\d)`, "i").test(text) && text.length <= 60 && !el.matches("a[href]:not([role])")) hard.push("a date range is set");
    if (outside) continue;
    // Beside a tab that is selected, the other tabs do nothing.
    if (el.matches("[role=tab],[role=radio]") && !el.matches(chosen) && closest(el, "[role=tablist],[role=radiogroup]")?.querySelector(chosen)) continue;
    if (/^recent(ly)?( viewed| items| records)?$/i.test(text)) { hard.push("it shows only what you viewed recently"); continue; }
    const state = el.getAttribute("aria-selected") || el.getAttribute("aria-pressed") || el.getAttribute("aria-checked");
    if (el.matches(chosen)) {
      if (el.matches("[role=option]") || whole(text) || /^\d*$/.test(text)) continue;
      if (SOME.test(text) || narrow(text)) hard.push("a saved view is on"); else loose.push(text);
    } else if (el.matches(".active,.selected,.is-active") && !el.matches(CONTROL)) {
      if (text.length <= 30 && !whole(text) && (SOME.test(text) || narrow(text))) hard.push("a saved view is on");
    } else if (state === null && el.matches("[role=combobox],input,select")) {
      continue;
    } else if ((el.matches(CONTROL) ? state === null : samePage(el)) && (!inPanel(el) || SOME.test(text)) && !whole(text) && !tool(text)) {
      if (el.matches("a[href]") && links.length && links.some((l) => l.area === "nav" && l.text === text)) continue;
      loose.push(text);
    }
  }
  for (const el of all("select,[role=combobox]").filter((c) => visible(c) && !inMenu(c) && !closest(c, ROW))) {
    const text = el.localName === "select" ? clean(el.selectedOptions[0]?.textContent) : clean(el.value || el.innerText);
    if (NEUTRAL.test(purpose(el)) || whole(text)) continue;
    if (SOME.test(text) || narrow(text) || (el.localName === "select" && el.selectedIndex > 0)) hard.push("a filter is on"); else loose.push(text);
  }
  for (const el of all("header select,nav select,aside select,header [role=combobox],nav [role=combobox],aside [role=combobox]").filter((c) => visible(c) && inMenu(c))) {
    if (PLACE.test(purpose(el)) && !whole(el.localName === "select" ? el.selectedOptions[0]?.textContent : el.value || el.innerText)) hard.push("a picker limits it to one part of the company");
  }
  // Some screens show nothing until the reader has searched.
  if (!rowsShown && /\b(press|choose|click|select|tap) ["“”'‘’]?go(?=["“”'‘’.,;:)]|\s*$)/im.test(mainText)) hard.push("the page shows nothing until someone chooses Go");
  const presses = (pattern) => all("button,[role=button],input[type=submit]").some((el) => visible(el) && !inMenu(el) && pattern.test(label(el)));
  const go = presses(/^(search|find|go|apply|run( report)?|show|display|view|submit|retrieve|get)( \w+)?$/i);
  const asks = (el) => clean(`${purpose(el)} ${el.placeholder || ""}`);
  const fields = all("input:not([type]),input[type=text],input[type=number],input[type=tel],input[type=email],textarea").filter((i) => visible(i) && !inMenu(i) && !closest(i, ROW) && !closest(i, "thead") && !i.matches("[role=combobox]") && !NEUTRAL.test(asks(i)) && !/\b(search|filter|find|keywords?|quick|add|new|create|invite)\b/i.test(asks(i)));
  if (fields.length || (go && all("select,[role=combobox]").some((c) => visible(c) && !inMenu(c) && !closest(c, ROW) && !NEUTRAL.test(purpose(c))))) hard.push("the page has fields to fill in, and may show nothing until then");
  else if (!ever && presses(/^(search|find|go)( \w+)?$/i)) hard.push("the page may show nothing until someone searches");
  for (const el of all("input").filter((i) => visible(i) && !inMenu(i) && !closest(i, ROW) && !closest(i, "thead") && !i.matches("[role=combobox]"))) {
    if (NEUTRAL.test(purpose(el))) continue;
    if (/^(checkbox|radio)$/.test(el.type)) {
      const text = clean(el.closest("label")?.textContent || purpose(el));
      if (el.checked && !whole(text)) hard.push("part of the list may be hidden");
      // "☐ Call the landlord" is a task, not a filter.
      else if (!el.checked && text.split(" ").length > 2 && !/\b(show|hide|only|include|select|all|remember|enable|allow)\b/i.test(text)) loose.push(text);
    } else if (/^(date|month|week|datetime-local|time)$/.test(el.type)) { if (el.value) hard.push("a date range is set"); }
    else if (/^(text|search|number|tel|email|url)$/.test(el.type) && el.value.trim() && !whole(el.value)) hard.push("a filter or search box is filled in");
  }
  if (all("[class*=chip i],[class*=token i],[class*=pill i]").some((el) => visible(el) && !inMenu(el) && !closest(el, ROW) && /[✕✖×⨯]\s*$/.test(el.textContent))) hard.push("a filter is on");
  if (/\bfiltered from [\d,]+/i.test(mainText)) hard.push("a filter is on");
  if (/\bno match(es|ing)?\b|\bno \w+( \w+)? match(es|ed|ing)?\b/i.test(mainText)) hard.push("the page says nothing matches the current view");
  if (heading && (SOME.test(label(heading)) || narrow(label(heading)))) hard.push("its heading says it shows part of a list");
  if (/\b(match|matching) (your|the|these|this) (search|filters?|criteria|view)\b|\btry (adjusting|changing|removing|a different)\b/i.test(mainText)) hard.push("the page says nothing matches the current view");
  if (/\bviewed\b.{0,40}\brecently\b|\brecently viewed\b/i.test(mainText) && !rowsShown) hard.push("it shows only what you viewed recently");

  if (said.has("part")) hard.push("the page speaks of part of the list");
  // So a short, old, or empty list there proves nothing about the company.
  if (launchpad || location.pathname.startsWith("/sap/")) hard.push("SAP can leave out rows that your sign-in may not see, without saying so");
  const filtered = hard[0] || null;
  const empty = !rowsShown && !holds && said.has("whole") && !said.has("part");
  const content = holds;
  const codes = (list) => [...new Set(list.map(code))].slice(0, 80);
  // An app can hide that its own data request was refused behind an empty list. One
  // address can serve every list, so failing on every page excuses nothing. Only a
  // usage counter, known by its name, is dropped when it fails across the app.
  const COUNTER = /(^|\/)(beacons?|telemetry|heartbeat|ping|keep-?alive|rum|pixel|sentry|csp-reports?)\/?$/i;
  const site = location.hostname.split(".").slice(-2).join(".");
  const refused = performance.getEntriesByType("resource").filter((entry) => /^(fetch|xmlhttprequest)$/.test(entry.initiatorType) && entry.responseStatus >= 400 && entry.responseStatus !== 404)
    .flatMap((entry) => { try { const u = new URL(entry.name); return u.hostname.endsWith(site) ? [{ path: u.pathname.replace(/\d+/g, "0"), status: entry.responseStatus }] : []; } catch { return []; } });
  const background = refused.map(({ path }) => path).filter((path) => COUNTER.test(path));

  // ---- sign-in pages, refusals, and pages outside the plan
  const NOT_APP = /privacy|terms|legal|cookie|help|support|contact|status|language|forgot|reset|password|register|create|(sign|log) ?(up|in|on)/i;
  const appLinks = new Set(links.filter((l) => l.href.startsWith(location.origin + "/") && l.text && !NOT_APP.test(l.text)).map((l) => l.href)).size;
  const passwords = all("input[type=password]").filter(visible);
  const asksToSignIn = [document.title, ...all("h1,h2,button,[role=button],input[type=submit]").filter(visible).map(label)].some((text) => /\b(log|sign)[ -]?(in|on)\b/i.test(text));
  const login = (passwords.length === 1 && !/new-password/.test(passwords[0].autocomplete) && appLinks < (asksToSignIn ? 5 : 3))
    || (/\/(login|log-in|signin|sign-in|sso|authenticate)(\/|$)/i.test(location.pathname) && all("form input").length > 0 && !rowsShown && appLinks < 3);
  const denied = pageText.length < 1500 && /\b(access denied|not authori[sz]ed|unauthori[sz]ed|forbidden|(don't|do not) have (the )?(permission|access)|insufficient (permission|privilege)s?|no permission)\b/i.test(pageText);
  const locked = !rowsShown && !holds && !said.size && Boolean(lock) && around < 4;
  // The small reCAPTCHA badge sits on ordinary pages. A real check fills a page that has no menu.
  const captcha = appLinks < 3 && all("iframe[src*=captcha],iframe[src*='challenges.cloudflare'],[class*=captcha]").some((el) => !closest(el, ".grecaptcha-badge") && visible(el));

  // "4 of 10 seats used" and "6 of 10 seats left" say the same. A paging line,
  // "1–25 of 412 users", says nothing, and free seats cost nothing.
  const seats = [];
  for (const part of String(main.innerText ?? main.textContent).split(/\n|[;·|•]|[.,](?=\s)/)) {
    const m = part.match(/(\d[\d,]*)\s*(?:of|\/|out of)\s*(\d[\d,]*)\s*([a-z-]+\s)?(?:seats?|users?|licen[sc]es?)\b/i);
    if (!m) continue;
    const before = part.slice(0, m.index);
    const after = part.slice(m.index + m[0].length);
    const [n, total] = [m[1], m[2]].map((text) => Number(text.replace(/\D/g, "")));
    if (/(\d\s*[-–—]|\bto)\s*$/i.test(before) || n > total || /\b(free|view|viewers?|guests?|read|lite|included|collaborators?)\b/i.test(before + (m[3] || "")) || /\bfree plan\b|\btrial\b/i.test(after)) continue;
    const spare = /\b(left|free|available|remaining|unused|unassigned|open|not (used|assigned|in use))\b/i;
    if (spare.test(after) || spare.test(before)) seats.push({ used: total - n, total });
    else if (/\b(used|using|in use|assigned|occupied|taken|filled)\b/i.test(before + " " + after)) seats.push({ used: n, total });
  }

  const actions = all("button,[role=button],input[type=submit],a[class*=btn],a[class*=button]", document)
    .filter((el) => !closest(el, NAV) && !closest(el, ROW) && !closest(el, TILE) && !closest(el, ".sapMGrowingList") && visible(el)).map(label).filter((text) => text && !(drawnBySap && /^((un)?pin|expand|collapse)( header)?$/i.test(text)));

  return {
    url: location.href, at: new Date(now).toISOString(),
    top: window === window.top,
    status: performance.getEntriesByType("navigation")[0]?.responseStatus || 0,
    hidden: document.visibilityState === "hidden",
    settled: still >= settle,
    title: heading ? label(heading) : "",
    login: Boolean(login), denied, locked, captcha,
    links, rowLinks, recentLinks,
    launchpad, shown: shown.filter(Boolean), unopened: [...new Set(unopened)].filter(Boolean).slice(0, 200), partGroups: [...new Set(partGroups)].filter(Boolean),
    actions: [...new Set(actions)].slice(0, 30),
    fields: all("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea").filter((el) => closest(el, "form,main,[role=main]") && !closest(el, NAV) && visible(el)).length,
    switches: all("input[type=checkbox],[role=switch]").filter((el) => !closest(el, ROW) && visible(el)).length,
    tables, content, empty, ever, failed: failed || refused.length > background.length, background: codes(background), slowed: refused.some(({ status }) => status === 429), filtered, seats: seats.slice(0, 5),
    blocks: codes(blocks), controls: codes(loose.map((text) => text.replace(/\d[\d,.]*/g, "0"))), lock: lock && code(lock),
  };
}

/** Join the frames of one page. Apps such as NetSuite draw the content in a frame. */
export function mergeFrames(frames, belongs = () => true) {
  const usable = frames.filter((frame) => frame && belongs(frame.url));
  const top = usable.find((frame) => frame.top);
  if (!top) return null;
  const inner = usable.filter((frame) => frame !== top && (frame.links.length || frame.tables.length || frame.empty || frame.content || frame.blocks.length));
  const pages = [top, ...inner];
  const flat = (key) => pages.flatMap((page) => page[key] || []);
  return {
    ...top,
    title: top.title || inner.find((frame) => frame.title)?.title || "",
    denied: pages.some((p) => p.denied), locked: pages.some((p) => p.locked), captcha: pages.some((p) => p.captcha),
    content: pages.some((p) => p.content), empty: !pages.some((p) => p.content) && pages.some((p) => p.empty), settled: pages.every((p) => p.settled),
    ever: pages.some((p) => p.ever), failed: pages.some((p) => p.failed), slowed: pages.some((p) => p.slowed), background: flat("background"),
    filtered: pages.map((p) => p.filtered).find(Boolean) || null,
    links: flat("links"), unopened: flat("unopened"), partGroups: flat("partGroups"), blocks: flat("blocks"), controls: flat("controls"), lock: pages.map((p) => p.lock).find(Boolean) || null, actions: flat("actions"), tables: flat("tables"), seats: flat("seats"),
    rowLinks: pages.reduce((n, p) => n + p.rowLinks, 0), recentLinks: pages.reduce((n, p) => n + p.recentLinks, 0),
    fields: pages.reduce((n, p) => n + p.fields, 0),
  };
}

/**
 * Read a page, and look again a little later when it seemed to have nothing on it.
 * Some apps say "nothing here" until their data arrives, so an empty list waits longest.
 */
export async function readCarefully(read, { waitMs = 3000, emptyMs = 6500 } = {}) {
  const first = await read();
  if (!first || first.login) return first;
  const bare = first.empty || first.tables.some((t) => !t.rows);
  // An app on a launchpad has no menu of its own, so its rows say that it is there.
  if (!bare && first.settled && (first.links.length || (first.launchpad && first.tables.length))) return first;
  await new Promise((resolve) => setTimeout(resolve, bare ? emptyMs : waitMs));
  return (await read()) || first;
}
