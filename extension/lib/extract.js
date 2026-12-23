// Reads one open page. extractPage() is injected into the app's tab, so it must
// be self-contained: no imports, no outside names. It only reads. It returns
// counts, dates, headings, and link addresses, never a table cell's text.

export async function extractPage(options = {}) {
  const now = options.now || Date.now();
  const settle = options.settleMs ?? 500;
  const patience = options.patienceMs ?? 8000;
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
  const clean = (value, max = 80) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  const label = (el) => clean(el.getAttribute("aria-label") || (el.innerText ?? el.textContent) || el.textContent || el.getAttribute("title") || el.value);
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };

  // ---- wait until the page stops changing
  const size = () => (document.body ? document.body.getElementsByTagName("*").length + ":" + document.body.textContent.length : "0");
  const busy = () => all("[aria-busy=true],[role=progressbar],.spinner,.loading,.skeleton").some(visible);
  let last = "";
  let still = 0;
  for (const start = Date.now(); Date.now() - start < patience && still < settle;) {
    await wait(100);
    const current = size();
    still = current === last && document.readyState !== "loading" && !busy() ? still + 100 : 0;
    last = current;
  }

  const NAV = "nav,header,aside,[role=navigation],[role=menubar],[role=menu],[role=banner],[role=tablist]";
  const ROW = "tbody tr,[role=row],[role=listitem] article,[role=gridcell]";
  const RECENTS = /\b(recent|recently|favou?rites?|pinned|starred|bookmarks?|last viewed|jump back|continue where)\b/i;

  /** The heading a menu entry sits under: "Sales" for Sales > Invoices. */
  function group(el) {
    for (let node = el, n = 0; node && n < 6 && !node.matches("nav,aside,header,body"); node = up(node), n += 1) {
      const named = node !== el && node.getAttribute("aria-label");
      if (named) return clean(named, 40);
      const heading = node.previousElementSibling;
      if (heading && !heading.matches("a[href]") && !heading.querySelector("a[href],input,table")) {
        const text = label(heading);
        if (text && text.length <= 40) return text;
      }
    }
    return "";
  }

  const links = [];
  let rowLinks = 0;
  let recentLinks = 0;
  for (const a of all("a[href],area[href]")) {
    if (closest(a, ROW)) { rowLinks += 1; continue; }
    const nav = Boolean(closest(a, NAV));
    const heading = group(a);
    if (RECENTS.test(heading)) { recentLinks += 1; continue; }
    links.push({ href: a.href, text: label(a), area: nav ? "nav" : "main", group: nav ? heading : "" });
    if (links.length >= 600) break;
  }

  // ---- menu entries this reader cannot follow, because they have no address
  const unopened = [];
  for (const el of all("button,[role=button],[role=menuitem],[role=tab],summary,[aria-haspopup],[aria-expanded]")) {
    if (el.matches("a[href]") || !closest(el, NAV) || closest(el, ROW)) continue;
    const panel = el.getAttribute("aria-controls") && document.getElementById(el.getAttribute("aria-controls"));
    const next = panel || (el.localName === "summary" ? el.parentElement : el.nextElementSibling);
    if (next?.querySelector?.("a[href]") || el.getAttribute("aria-expanded") === "true") continue;
    const opens = el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded") || el.localName === "summary";
    if (opens || el.matches("[role=menuitem],[role=tab]")) unopened.push(label(el));
  }

  // ---- dates
  const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const UNIT = { min: 60000, h: 3600000, d: DAY, w: 7 * DAY, mo: 30.4 * DAY, y: 365 * DAY };
  function readDate(text, dayFirst) {
    const s = clean(text, 60).toLowerCase();
    let m;
    if ((m = s.match(/\b(\d{4})-(\d{2})-(\d{2})/))) return Date.UTC(+m[1], m[2] - 1, +m[3]);
    if ((m = s.match(/\b([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/)) && MONTHS.includes(m[1])) return Date.UTC(+m[3], MONTHS.indexOf(m[1]), +m[2]);
    if ((m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3})[a-z]*\.?,?[ -](\d{4})/)) && MONTHS.includes(m[2])) return Date.UTC(+m[3], MONTHS.indexOf(m[2]), +m[1]);
    if ((m = s.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})\b/))) {
      const [month, day] = dayFirst ? [+m[2], +m[1]] : [+m[1], +m[2]];
      if (month <= 12 && day <= 31) return Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], month - 1, day);
    }
    if (/\bjust now\b|\btoday\b/.test(s)) return now;
    if (/\byesterday\b/.test(s)) return now - DAY;
    if ((m = s.match(/\b(an?|\d+)\s*(min(?:ute)?s?|h(?:ou)?rs?|h|days?|d|weeks?|w|mo(?:nth)?s?|y(?:ea)?rs?|y)\s+ago\b/))) {
      const unit = m[2].startsWith("mi") ? "min" : m[2].startsWith("mo") ? "mo" : m[2][0];
      return now - (/^a/.test(m[1]) ? 1 : +m[1]) * UNIT[unit];
    }
    return null;
  }
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

  // ---- tables: counts and date ranges per column, never cell text
  const ACTIVITY = /\b(created|added|modified|updated|date|submitted|completed|closed|received|posted|activity|sent|entered|opened|last)\b/i;
  const NOT_ACTIVITY = /\b(due|expir\w*|renew\w*|start|end|next|birth\w*|target|scheduled|close date|deadline|valid)\b/i;
  const USED = /\b(last (used|run|ran|viewed|opened|sent|login|log in|logged in|signed in|sign[- ]?in|active|activity|seen|executed|enrolled|submitted))\b/i;
  const TALLY = /^(# ?(of )?)?(total )?(runs?|views?|uses|times used|executions?|enrolled|enrollments?|sends?|sent|opens?|submissions?|responses?|usage( count)?|sessions?)$/i;
  const NEVER = /^(never|never (run|used|sent|logged in|signed in|opened|viewed)|not (yet )?(run|used))$/i;

  function readTable(table) {
    const native = table.localName === "table";
    const heads = native ? [...(table.tHead?.rows[table.tHead.rows.length - 1]?.cells || [])] : [...table.querySelectorAll("[role=columnheader]")];
    let rows = native
      ? [...table.tBodies].flatMap((body) => [...body.rows])
      : [...table.querySelectorAll("[role=row]")].filter((row) => !row.querySelector("[role=columnheader]"));
    const cellsOf = (row) => (native ? [...row.cells] : [...row.querySelectorAll("[role=gridcell],[role=cell],[role=rowheader]")]);
    const headers = heads.map((cell) => label(cell));
    if (headers.length < 2) return null;
    // A single cell spanning the table is the "no records yet" message.
    rows = rows.filter((row) => cellsOf(row).length >= Math.max(2, headers.length / 2));
    const samples = rows.filter((row) => /\(sample\b|\bsample (contact|company|deal|record|data)\b|\bdemo (data|record)\b/i.test(row.textContent)).length;
    const columns = [];
    headers.forEach((header, i) => {
      const lastUsed = USED.test(header);
      const tally = TALLY.test(header.replace(/[^\w# ]/g, "").trim());
      const activity = lastUsed || (ACTIVITY.test(header) && !NOT_ACTIVITY.test(header));
      if (!activity && !tally) return;
      const texts = rows.map((row) => {
        const cell = cellsOf(row)[i];
        return cell ? cell.querySelector("time[datetime]")?.getAttribute("datetime") || clean(cell.innerText ?? cell.textContent, 60) : "";
      });
      if (tally) {
        const numbers = texts.map((t) => (/^[\d,. ]+$/.test(t) ? Number(t.replace(/[, ]/g, "")) : NaN)).filter(Number.isFinite);
        if (numbers.length) columns.push({ header, use: "tally", counted: numbers.length, sum: numbers.reduce((a, b) => a + b, 0), positive: numbers.filter((n) => n > 0).length });
        if (numbers.length || !activity) return;
      }
      const parts = texts.map((t) => t.match(/^\D*(\d{1,2})[/.](\d{1,2})[/.]\d{2,4}/)).filter(Boolean);
      const dayFirst = parts.some((m) => +m[1] > 12) || (!parts.some((m) => +m[2] > 12) && !/^en-US|^en$/i.test(options.locale || navigator.language));
      const dates = texts.map((t) => readDate(t, dayFirst)).filter((d) => d !== null && d <= now + DAY);
      const never = lastUsed ? texts.filter((t) => NEVER.test(t) || /^[-–—]+$/.test(t) || t === "").length : 0;
      if (!dates.length && !never) return;
      const days = [...new Set(dates.map(isoDay))].sort();
      const sort = closest(heads[i], "[aria-sort]")?.getAttribute("aria-sort");
      const falling = days.length >= 3 && dates.length === rows.length && dates.every((d, n) => n === 0 || d <= dates[n - 1]);
      columns.push({
        header, use: lastUsed ? "last-used" : "activity", counted: dates.length, never,
        saidNever: texts.filter((t) => NEVER.test(t)).length,
        newest: days.at(-1) ?? null, oldest: days[0] ?? null, days: days.length,
        stale90: dates.filter((d) => now - d > 90 * DAY).length,
        newestFirst: sort === "descending" || falling,
      });
    });
    return { headers: headers.slice(0, 20), rows: rows.length, samples, columns, total: readTotal(table, rows.length) };
  }

  // ---- "1–25 of 1,204", "116 contacts", "Total: 57"
  const number = (s) => Number(s.replace(/[,.\s]/g, ""));
  const NOT_TOTAL = /per page|selected|filter|ago|minute|hour|day|week|month|year|step|version|%|seats?|licen[sc]es?|unread|notification/i;
  function readTotal(table, rows) {
    // A shadow root is a step of its own: the total often sits beside the table inside it.
    for (let box = table, n = 0; box && n < 6; box = box.parentNode || box.host, n += 1) {
      if (n && box.querySelectorAll("table,[role=grid],[role=table],[role=treegrid]").length > 1) break;
      const texts = [];
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT);
      for (let el = box.localName ? walker.currentNode : walker.nextNode(); el; el = walker.nextNode()) {
        if (el.children.length > 4 || closest(el, ROW, 8) || el.matches("script,style,option")) continue;
        const t = clean(el.textContent, 80);
        if (t && t.length < 70 && /\d/.test(t)) texts.push(t);
      }
      for (const t of texts) {
        const m = t.match(/\d[\d,.]*\s*(?:-|–|—|to)\s*\d[\d,.]*\s+of\s+(?:about\s+|over\s+)?(\d[\d,.]*)(\+)?/i);
        if (m) return { value: number(m[1]), atLeast: Boolean(m[2]) };
      }
      for (const t of texts) {
        if (NOT_TOTAL.test(t)) continue;
        const m = t.match(/^(?:total|total records|count|showing(?: all)?)\s*:?\s*(\d[\d,]*)(\+)?(?:\s+[a-z ]{3,25})?$/i) || t.match(/^(\d[\d,]*)(\+)?\s+(?:total\s+)?[a-z][a-z ]{2,24}$/i);
        if (m) return { value: number(m[1]), atLeast: Boolean(m[2]) };
      }
    }
    const declared = Number(table.getAttribute("aria-rowcount"));
    if (declared > rows) return { value: declared - 1, atLeast: false };
    return null;
  }

  const tables = all("table,[role=grid],[role=table],[role=treegrid]")
    .filter((t) => !closest(up(t) || t, "table,[role=grid],[role=table],[role=treegrid]") && visible(t))
    .map(readTable).filter(Boolean).slice(0, 6);

  // ---- is the list narrowed? A narrowed list proves nothing about "never".
  const main = document.querySelector("main,[role=main]") || document.body || document.documentElement;
  const controls = all("button,[role=button],[role=tab],[role=combobox],select,[class*=filter],[class*=Filter]").filter(visible);
  let filtered = null;
  for (const el of controls) {
    const text = el.localName === "select" ? clean(el.selectedOptions[0]?.textContent) : label(el);
    if (/^(clear|reset|remove) (all )?filters?|^clear all$|\bfilters?\s*\(?[1-9]\d*\)?|\b[1-9]\d* (active )?filters?\b/i.test(text)) filtered = "a filter is on";
    else if (/^((date|created|period|status|owner|view|show)\s*:?\s*)?(last|past|this|previous) (\d+ )?(day|week|month|quarter|year)s?\b|^(status|owner|assigned to|created)\s*:\s*(?!all\b|any\b|everyone\b).+/i.test(text)) filtered = "the list covers part of the records";
    else if ((el.getAttribute("aria-selected") === "true" || el.localName === "select") && /^(my|mine|recent|recently|assigned to me|open|active|unread|today)\b/i.test(text)) filtered = "a saved view is on";
    if (filtered) break;
  }
  const query = new URLSearchParams(location.search + "&" + location.hash.split("?").slice(1).join("&"));
  if (!filtered && [...query.keys()].some((k) => /^(q|query|search|filters?|status|owner|from|since|date.*)$/i.test(k))) filtered = "the address narrows the list";

  const mainText = clean(main.innerText ?? main.textContent, 4000);
  const pageText = clean(document.body?.innerText ?? "", 4000);
  const rowsShown = tables.reduce((n, t) => n + t.rows, 0);
  const emptyText = /\b(no|zero) ([\w-]+ ){0,4}(yet|found|available|to (show|display))\b|\byou (don't|do not|haven't|have not) .{0,40}\b(yet|any)\b|\b(create|add) your first\b|\bnothing (here|to see|to show)\b|\b0 (records|results|items)\b/i;
  const noMatch = /\b(match|matching) (your|the|these|this) (search|filters?|criteria|view)\b|\btry (adjusting|changing|removing|a different)\b/i;
  const empty = rowsShown === 0 && tables.every((t) => !t.total?.value) && emptyText.test(mainText);
  if (empty && !filtered && noMatch.test(mainText)) filtered = "the page says nothing matches the current view";

  // ---- sign-in pages, refusals, and pages outside the plan
  const passwords = all("input[type=password]").filter(visible);
  const login = (passwords.length === 1 && links.filter((l) => l.area === "nav").length < 5 && !/new-password/.test(passwords[0].autocomplete))
    || (/\/(login|log-in|signin|sign-in|sso|authenticate)(\/|$)/i.test(location.pathname) && all("form input").length > 0 && rowsShown === 0);
  const denied = pageText.length < 1500 && /\b(access denied|not authori[sz]ed|unauthori[sz]ed|forbidden|(don't|do not) have (the )?(permission|access)|insufficient (permission|privilege)s?|no permission)\b/i.test(pageText);
  const locked = rowsShown === 0 && /\b(upgrade (to|your plan|now)|not (included|available) (in|on) your (current )?plan|unlock (this|with)|start (your |a )?free trial|contact sales|available on (the )?\w+ plans?)\b/i.test(mainText);
  const captcha = all("iframe[src*=captcha],iframe[src*='challenges.cloudflare'],[class*=captcha]").some(visible);

  const seats = [];
  for (const m of mainText.matchAll(/(\d[\d,]*)\s*(?:of|\/|out of)\s*(\d[\d,]*)\s*([a-z]+\s)?(seats?|users?|licen[sc]es?)\b/gi)) {
    seats.push({ used: number(m[1]), total: number(m[2]) });
  }

  const actions = all("button,[role=button],input[type=submit],a[class*=btn],a[class*=button]", document)
    .filter((el) => !closest(el, NAV) && !closest(el, ROW) && visible(el)).map(label).filter(Boolean);
  const heading = [...all("h1"), ...all("[role=heading][aria-level='1']")].find(visible);

  return {
    url: location.href,
    top: window === window.top,
    status: performance.getEntriesByType("navigation")[0]?.responseStatus || 0,
    hidden: document.visibilityState === "hidden",
    settled: still >= settle,
    title: heading ? label(heading) : "",
    login: Boolean(login), denied, locked, captcha,
    links, rowLinks, recentLinks,
    unopened: [...new Set(unopened)].filter(Boolean).slice(0, 40),
    actions: [...new Set(actions)].slice(0, 30),
    fields: all("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea").filter((el) => closest(el, "form,main,[role=main]") && !closest(el, NAV) && visible(el)).length,
    switches: all("input[type=checkbox],[role=switch]").filter((el) => !closest(el, ROW) && visible(el)).length,
    tables, empty, filtered, seats: seats.slice(0, 5),
  };
}

/** Join the frames of one page. Apps such as NetSuite draw the content in a frame. */
export function mergeFrames(frames, belongs = () => true) {
  const usable = frames.filter((frame) => frame && belongs(frame.url));
  const top = usable.find((frame) => frame.top);
  if (!top) return null;
  const inner = usable.filter((frame) => frame !== top && (frame.links.length || frame.tables.length));
  const pages = [top, ...inner];
  const flat = (key) => pages.flatMap((page) => page[key]);
  return {
    ...top,
    title: top.title || inner.find((frame) => frame.title)?.title || "",
    denied: pages.some((p) => p.denied), locked: pages.some((p) => p.locked), captcha: pages.some((p) => p.captcha),
    empty: flat("tables").every((t) => t.rows === 0) && pages.some((p) => p.empty),
    filtered: pages.map((p) => p.filtered).find(Boolean) || null,
    links: flat("links"), unopened: flat("unopened"), actions: flat("actions"), tables: flat("tables"), seats: flat("seats"),
    rowLinks: pages.reduce((n, p) => n + p.rowLinks, 0),
    fields: pages.reduce((n, p) => n + p.fields, 0),
  };
}
