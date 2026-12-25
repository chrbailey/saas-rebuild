// The scan: which page to open next, what to keep from it, and when to stop.
// The driver opens and reads pages; everything else here is plain data.
import { accountIds, inScope, isApp, isRecordRoute, laterKey, learnParams, linkRisk, otherWorkspace, restOf, screenKey, stillAsks } from "./routes.js";
import { NO_NAME, kindOf, nameFromKey, readsLikeAFeature, screenName, tidy } from "./classify.js";
import { safeLabel, safePath } from "./words.js";

const LIMITS = { pages: 150, perParent: 25, pauseMs: 400, refusals: 2, errors: 3 };
const ASKS = "its address asks for part of the list";
const SECRET_PARAM = /token|secret|password|passwd|session|csrf|xsrf|auth|signature|sig$|^sid$|^code$|api_?key/i;

export function createScan({ startUrl, scope, since = null, now = new Date().toISOString() }) {
  return {
    version: 1, scope, since, startedAt: now, finishedAt: null, status: "ready", accounts: [], params: {},
    queue: [{ href: startUrl, key: null, label: "", group: "", area: "nav" }],
    pages: {}, seen: [], children: {}, skipped: {}, unopened: [], partGroups: [], recordLinks: 0, notOpened: 0, opened: 0,
    within: {}, // for each page, the pages whose text links to it
    over: {},   // links left out because their page has too many
    asked: {},  // menu entries that could be a feature or a customer
    checked: [], // menu entries the admin has said yes or no to
    lost: {},   // links that could not be found again after Chrome was closed
    twins: [],  // tiles of a launchpad that open an app another tile opens too
  };
}

function cleanUrl(scan, { href, route = false }) {
  const u = new URL(href);
  if (!/^#!?\//.test(u.hash) && !route) u.hash = "";
  // "#Authorization-manage" is an app. Only what follows its name can hold a secret.
  else if (isApp(href, scan)) u.hash = u.hash.replace(/([?&])([^=&?/]+)=[^&]*/g, (all, mark, name) => (SECRET_PARAM.test(name) ? mark : all));
  else if (SECRET_PARAM.test(u.hash)) u.hash = "";
  for (const name of [...u.searchParams.keys()]) if (SECRET_PARAM.test(name)) u.searchParams.delete(name);
  return u.href;
}

function skip(scan, reason, link, key, page = null) {
  const list = (scan.skipped[reason] ||= []);
  const item = { label: safeLabel(link.text) || nameFromKey(key), path: safePath(key), group: groupName(link.group) || moduleOf(scan, page) };
  if (list.length < 400 && !list.some((known) => known.path === item.path && known.group === item.group && (!link.tile || known.label === item.label))) list.push(item);
}

/** Links left closed, each once, however many parts of the app show them. */
export const leftClosed = (items) => [...new Map(items.map((item) => [`${item.path} ${item.label}`, item])).values()];

/** The part of the app a page belongs to, by its own menu entry or that of the page that led to it. */
function moduleOf(scan, page) {
  for (let at = page, n = 0; at && n < 5; at = scan.pages[at.via], n += 1) if (at.group) return at.group;
  return "";
}

const keyOf = (scan, href) => screenKey(href, scan);
const lastPart = (key) => key.split("?")[0].split(/[/#]/).pop();
const parentOf = (key) => key.split("?")[0].replace(/[/#][^/#]*$/, "");
const underRecords = (scan, key) => kindOf("", parentOf(key), scan.params).type === "data";
const groupName = (text) => (readsLikeAFeature(text) ? text : "");

/** The name a link gives its screen. "/projects/zanzibar" could be a client, whatever the label says. */
function linkName(scan, link, key) {
  if (link.area !== "nav") return safeLabel(link.text);
  return lastPart(key).startsWith("~") && underRecords(scan, key) ? NO_NAME : screenName(link.text, key);
}

/** A name for a screen. Menu labels are kept when they read like a feature; page headings must be all listed words. */
function nameOf(item, title, key) {
  if (item.area === "nav" && item.label && item.label !== NO_NAME) return item.label;
  for (const text of [item.area === "nav" ? "" : item.label, title]) {
    const safe = safeLabel(text);
    if (safe && !safe.includes("…")) return safe;
  }
  return nameFromKey(key);
}

/**
 * Learn which parameters tell screens apart. Everything known so far moves to its
 * new key: pages already read, `item` being read now, pages that wait, and what
 * refers to them. Without that a page would be listed twice, and its old key
 * would hide another screen that really lives there.
 */
function learn(scan, links, { item = null, wanted = null, renamed = () => {} } = {}) {
  const params = learnParams(links.filter((link) => inScope(link.href, scan.scope)), new Set(scan.accounts), scan.params, scan.scope);
  scan.twins ||= []; // a scan saved by an older version has none
  if (JSON.stringify(params) === JSON.stringify(scan.params)) return;
  scan.params = params;
  const moved = new Map();
  const move = (key, next) => { if (key && next !== key) moved.set(key, next); return next; };
  for (const entry of [...scan.queue, item]) if (entry?.key) entry.key = move(entry.key, entry.href ? keyOf(scan, entry.href) : laterKey(entry.key, entry.rest, params));
  for (const page of Object.values(scan.pages)) {
    page.key = move(page.key, laterKey(page.key, page.rest, params));
    if (page.alias) page.alias = move(page.alias, laterKey(page.alias, page.landed, params));
    if (page.alias === page.key) page.alias = null;
    if (page.filtered === ASKS && !stillAsks(page.landed || page.rest, params)) page.filtered = null;
  }
  if (!moved.size) return;
  const now = (key) => moved.get(key) ?? key;
  const all = (keys) => [...new Set(keys.map(now))];
  const rekey = (map) => Object.fromEntries(Object.entries(map).map(([key, value]) => [now(key), value]));
  scan.pages = Object.fromEntries(Object.values(scan.pages).map((page) => [page.key, page]));
  for (const map of ["children", "within"]) scan[map] = rekey(scan[map]);
  for (const key of Object.keys(scan.within)) scan.within[key] = all(scan.within[key]);
  for (const entry of [...Object.values(scan.pages), ...Object.values(scan.asked), ...scan.queue, item]) if (entry?.via) entry.via = now(entry.via);
  for (const twin of scan.twins) twin.key = now(twin.key);
  scan.seen = all(scan.seen);
  scan.checked = all(scan.checked);
  const keys = new Set();
  scan.queue = scan.queue.filter(({ key }) => !key || (!keys.has(key) && keys.add(key)));
  for (const [from, to] of moved) {
    if (wanted?.delete(from)) wanted.add(to);
    renamed(from, to);
  }
}

/**
 * Learn which part of every address is the customer's account number. The first
 * page may show too few links to tell, so each page is asked until one does.
 */
function learnAccounts(scan, urls, { renamed = () => {} } = {}) {
  if (scan.accounts.length) return;
  scan.accounts = [...accountIds(urls.filter((href) => inScope(href, scan.scope)))];
  if (!scan.accounts.length || !scan.opened) return;
  const swap = (key) => key && key.split("/").map((part) => (scan.accounts.includes(part) ? ":account" : part)).join("/");
  const rekey = (map) => Object.fromEntries(Object.entries(map).map(([key, value]) => [swap(key), value]));
  for (const key of new Set([...scan.seen, ...Object.keys(scan.asked)])) if (swap(key) !== key) renamed(key, swap(key));
  for (const map of ["pages", "params", "children", "over", "asked", "within"]) scan[map] = rekey(scan[map]);
  for (const page of Object.values(scan.pages)) Object.assign(page, { key: swap(page.key), alias: swap(page.alias), via: swap(page.via) });
  for (const { rest, landed } of [...Object.values(scan.pages), ...scan.queue]) for (const kept of [rest, landed]) if (kept) kept.at = swap(kept.at);
  for (const key of Object.keys(scan.within)) scan.within[key] = scan.within[key].map(swap);
  for (const item of scan.queue) Object.assign(item, { key: item.href && item.key ? keyOf(scan, item.href) : swap(item.key), via: swap(item.via) });
  scan.seen = scan.seen.map(swap);
  scan.checked = scan.checked.map(swap);
}

/**
 * Queue the links worth opening. `unsure(key, entry)` hears of each menu entry
 * whose name could be a person or a customer; the name itself is not kept.
 * Pages in `wanted` are opened again, because lost links were found on them.
 */
function takeLinks(scan, links, page, { unsure, wanted = new Set() }) {
  const seen = new Set(scan.seen);
  const nav = [];
  const rest = [];
  const again = [];
  const inside = links.filter((link) => inScope(link.href, scan.scope)).map((link) => ({ ...link, key: keyOf(scan, link.href) }));
  // Links side by side that end in unlisted words are most likely records: clients, people, projects.
  const alike = new Map();
  for (const key of new Set(inside.map((link) => link.key))) if (lastPart(key).startsWith("~")) alike.set(parentOf(key), (alike.get(parentOf(key)) || 0) + 1);
  const oneRecord = ({ key, area }) => {
    if (isRecordRoute(key)) return true;
    if (!lastPart(key).startsWith("~")) return false;
    const siblings = alike.get(parentOf(key));
    return area === "nav" ? underRecords(scan, key) && siblings > 1 : underRecords(scan, key) || (siblings > 2 && page?.type === "other" && parentOf(key) === page.key.split("?")[0]);
  };
  const here = page?.key || "/";
  for (const link of links) {
    // "Payroll" can live on a partner's site. The scan stays here, and says so.
    if (link.area === "nav" && link.text && /^https:/.test(link.href) && !inScope(link.href, scan.scope) && linkRisk(link, scan.scope.host) !== "help") skip(scan, "leaves-the-app", link, "/" + new URL(link.href).hostname + new URL(link.href).pathname, page);
  }
  for (const link of inside) {
    const { key } = link;
    const group = groupName(link.group);
    const menu = link.area === "nav";
    const risk = linkRisk(link, scan.scope.host) || (new URL(link.href).hostname.startsWith("www.") && !scan.scope.host.startsWith("www.") ? "help" : null)
      || (otherWorkspace(link.href, scan.scope) ? "leaves-the-app" : null);
    if (risk) {
      if (risk !== "not-a-page") skip(scan, risk, link, key, page);
      continue;
    }
    if (oneRecord(link)) {
      // A record on the page is content, whatever else the page says.
      if (!menu && page) page.blocks.push(key);
      // "/products/gift-cards" in a menu is a feature, "/clients/zanzibar" is not. Only
      // a person can tell. A long row of them is a list of clients or projects.
      if (menu && !isRecordRoute(key) && tidy(link.text) && alike.get(parentOf(key)) <= 12) {
        if (seen.has(key) || scan.checked.includes(key)) continue;
        scan.asked[key] ||= { group, via: here };
        unsure(key, { label: tidy(link.text), href: cleanUrl(scan, link), group });
      } else scan.recordLinks += 1;
      continue;
    }
    if (!menu && key !== here) {
      const parents = (scan.within[key] ||= []);
      if (parents.length < 8 && !parents.includes(here)) parents.push(here);
    }
    const name = linkName(scan, link, key);
    if (menu && tidy(link.text) && name !== tidy(link.text) && !scan.checked.includes(key)) unsure(key, { label: tidy(link.text) });
    if (wanted.has(key)) {
      wanted.delete(key);
      again.push({ href: cleanUrl(scan, link), key, label: "", group: "", area: "again" });
    }
    if (seen.has(key)) {
      const queued = scan.queue.find((item) => item.key === key && item.area !== "again");
      if (queued && !queued.href) queued.href = cleanUrl(scan, link);
      if (queued && queued.area !== "nav" && menu) Object.assign(queued, { label: name, group, area: "nav" });
      // The page was open before its menu entry was seen, such as the first page.
      const opened = scan.pages[key];
      if (opened && menu && !opened.menu) Object.assign(opened, { menu: true, group }, name === NO_NAME ? {} : { name, ...kindOf(name, key, scan.params) });
      // Two tiles can open one app at two places inside it. The second one is no screen of its own.
      const first = (queued || nav.find((item) => item.key === key))?.label || (opened?.menu && opened.name);
      if ((link.app || link.tile) && menu && first && first !== name && name === tidy(link.text) && opened?.type !== "home" && !scan.twins.some((twin) => twin.label === name && twin.key === key)) scan.twins.push({ label: name, key });
      continue;
    }
    if (!menu) {
      // A link left out here can still be taken from a menu, or from another page.
      if ((scan.children[here] || 0) >= LIMITS.perParent) {
        if (Object.keys(scan.over).length < 500) scan.over[key] ||= { label: name, group: moduleOf(scan, page) };
        continue;
      }
      scan.children[here] = (scan.children[here] || 0) + 1;
    }
    delete scan.over[key];
    seen.add(key);
    (menu ? nav : rest).push({ href: cleanUrl(scan, link), key, label: name, group, area: link.area, via: here, rest: restOf(cleanUrl(scan, link), scan) });
  }
  scan.seen = [...seen];
  const firstRest = scan.queue.findIndex((item) => item.area !== "nav");
  scan.queue.splice(firstRest < 0 ? scan.queue.length : firstRest, 0, ...nav);
  scan.queue.push(...rest);
  scan.queue.unshift(...again);
  countLeftOut(scan);
}
const countLeftOut = (scan) => { scan.notOpened = Object.keys(scan.over).length + Object.keys(scan.lost).length; };

const OTHER_MENU = "some with a name that could be a person's";
const BLANK = { title: "", actions: [], tables: [], seats: [], fields: 0, switches: 0, rowLinks: 0, empty: false, ever: false, failed: false, background: [], content: false, filtered: null, hidden: false, settled: true, blocks: [], controls: [], lock: null };

function pageFrom(scan, item, facts, key) {
  const name = nameOf(item, facts.title, key);
  const landed = facts.url ? restOf(cleanUrl(scan, { href: facts.url, route: true }), scan) : null;
  return {
    key, name, group: item.group || "", ...kindOf(name === NO_NAME ? "" : name, key, scan.params), status: "opened",
    alias: null, menu: item.area === "nav" && Boolean(item.label), title: safeLabel(facts.title), actions: [...new Set(facts.actions.map(safeLabel))].filter((a) => a && a !== "…").slice(0, 20),
    fields: facts.fields, switches: facts.switches, rowLinks: facts.rowLinks, empty: facts.empty, ever: Boolean(facts.ever), failed: Boolean(facts.failed), background: facts.background || [], content: Boolean(facts.content), seats: facts.seats,
    filtered: facts.filtered || (stillAsks(landed, scan.params) ? ASKS : null), rest: item.href ? restOf(cleanUrl(scan, { href: item.href, route: true }), scan) : item.rest || null, landed,
    blocks: [...(facts.blocks || [])], controls: facts.controls || [], lock: facts.lock || null, via: item.via || null,
    readAt: facts.at || null, hidden: facts.hidden, settled: facts.settled,
    tables: facts.tables.map((t) => ({
      rows: t.rows, samples: t.samples, live: t.live || 0, freshest: t.freshest || null, otherDate: t.otherDate || null, total: t.total, more: Boolean(t.more), headers: t.headers.map(safeLabel).filter(Boolean),
      columns: t.columns.map((c) => ({ ...c, header: safeLabel(c.header) || "Date" })),
    })),
  };
}

/** Note a page that was not read, with the reason as its status. */
function note(scan, item, status) {
  const key = item.key || "/";
  scan.pages[key] = { ...pageFrom(scan, item, BLANK, key), status };
}

const stems = (name) => (name.toLowerCase().match(/\p{L}{3,}/gu) || []).map((word) => word.replace(/ies$/, "y").replace(/s$/, ""));

/** The links of a page. An app on an SAP launchpad shows no way back to the tiles, but they have a fixed address. */
function linksOf(facts) {
  const home = new URL(facts.url);
  // An app can link to another app, and so can say nothing of the tiles.
  const inside = /^#(?!Shell-home\b|Launchpad-openFLPPage\b)[A-Za-z_]\w*-/i.test(home.hash);
  if (!facts.launchpad || facts.links.some((link) => link.app && (!inside || /#Shell-home\b/i.test(link.href)))) return facts.links;
  home.hash = "Shell-home";
  return [...facts.links, { href: home.href, text: "Home", area: "nav", group: "", route: true, app: true }];
}

/** File one page's facts and queue the links on it. */
function record(scan, item, facts, context = {}) {
  const links = linksOf(facts);
  learnAccounts(scan, [facts.url, ...facts.links.map((l) => l.href)], context);
  scan.opened += 1;
  learn(scan, links, { ...context, item });
  const landed = keyOf(scan, facts.url);
  const key = item.key ? keyOf(scan, item.href) : landed;
  if (!inScope(facts.url, scan.scope)) { skip(scan, "leaves-the-app", { text: item.label, group: item.group }, key); return; }
  const outcome = [401, 403].includes(facts.status) || facts.denied ? "denied" : facts.locked || linkRisk({ href: facts.url }) === "not-in-plan" ? "locked" : "opened";
  scan.seen = [...new Set([...scan.seen, key])];
  if (landed !== key && outcome === "opened") {
    const target = scan.pages[landed] || Object.values(scan.pages).find((p) => p.alias === landed) || scan.queue.find((entry) => entry.key === landed && entry.label);
    if (target) {
      // Several addresses for one page are one feature: "Old orders" opens "Orders".
      // A menu entry with another name is a feature the scan could not see, so it is listed.
      const goal = target.name || target.label;
      const same = stems(item.label || "").some((word) => stems(goal).includes(word));
      if (item.area === "nav" && item.label && !same && kindOf(item.label, key, scan.params).type !== "home") {
        note(scan, { ...item, key }, "elsewhere");
        scan.pages[key].opens = goal;
      }
      return;
    }
  }
  scan.seen = [...new Set([...scan.seen, landed])];
  let page = null;
  if (!isRecordRoute(key)) {
    page = pageFrom(scan, item, facts, key);
    page.status = outcome;
    if (landed !== key && outcome === "opened" && !isRecordRoute(landed)) page.alias = landed;
    // A second look keeps the name the menu gave.
    const before = scan.pages[key];
    if (before && !item.label) for (const part of ["name", "group", "menu", "type", "kind", "via"]) page[part] = before[part];
    scan.pages[key] = page;
  }
  const known = (labels = []) => labels.map(safeLabel).map((label) => (label && !label.includes("…") ? label : OTHER_MENU));
  // A tab of a launchpad counts as opened once its tiles were on the screen.
  scan.shown = [...new Set([...(scan.shown || []), ...known(facts.shown)])].filter((label) => label !== OTHER_MENU).slice(0, 200);
  scan.unopened = [...new Set([...scan.unopened, ...known(facts.unopened)])].filter((label) => !scan.shown.includes(label)).sort((a, b) => (a === OTHER_MENU) - (b === OTHER_MENU)).slice(0, 200);
  scan.partGroups = [...new Set([...scan.partGroups, ...(facts.partGroups || []).map(groupName)])].filter(Boolean);
  scan.recentLinks = Math.max(scan.recentLinks || 0, facts.recentLinks || 0);
  takeLinks(scan, links, page, context);
}

/** Add a page the admin opened by hand, for menus that have no address. */
export function addPage(scan, facts, unsure = () => {}, renamed = () => {}) {
  if (!inScope(facts.url, scan.scope)) throw new Error("This page is on another site.");
  if (facts.login) throw new Error("This is a sign-in page.");
  learn(scan, linksOf(facts), { renamed });
  const key = keyOf(scan, facts.url);
  if (isRecordRoute(key)) throw new Error("This page shows one record. Open the list it came from.");
  scan.queue = scan.queue.filter((item) => item.key !== key);
  record(scan, { href: facts.url, key, label: "", group: "", area: "main" }, facts, { unsure });
  return scan.pages[key];
}

/** Menu names the admin has not looked at, and that are gone because Chrome was closed. */
export function namesToFind(scan, names) {
  const keys = [...Object.keys(scan.asked || {}), ...Object.values(scan.pages).filter((page) => page.menu && page.name === NO_NAME).map((page) => page.key)];
  return [...new Set(keys)].filter((key) => !(key in names) && !scan.checked.includes(key));
}

/** The admin looked at a menu name that was not kept. `label` is null when it is not a feature. */
export function settleName(scan, key, { label = null, href = null, group = "" } = {}) {
  scan.checked = [...new Set([...scan.checked, key])];
  const asked = key in scan.asked;
  delete scan.asked[key];
  if (!label) return;
  const page = scan.pages[key];
  if (page) Object.assign(page, { name: label, menu: true, ...kindOf(label, key, scan.params) });
  for (const item of scan.queue) if (item.key === key) item.label = label;
  if (asked && href && !page && !scan.seen.includes(key)) {
    scan.seen.push(key);
    scan.queue.unshift({ href, key, label, group, area: "nav", via: "/" });
  }
}

/** What the app is asking for in place of a page, if anything. */
const asking = (facts) => (facts?.login ? "signed-out" : facts?.captcha ? "challenged" : facts?.status === 429 || facts?.slowed ? "too-fast" : null);

/** The pages on which waiting links without an address were found, and the pages those were found on. */
function pagesToReopen(scan, recall) {
  const wanted = new Set();
  const visit = (key) => {
    if (!key || wanted.has(key)) return;
    wanted.add(key);
    visit(scan.pages[key]?.via);
  };
  for (const item of scan.queue) if (!item.href) visit(item.via);
  for (const key of recall) visit((scan.asked[key] || scan.pages[key])?.via);
  return wanted;
}

/**
 * Open what is waiting until nothing is left or something stops the scan.
 * Addresses can hold names, so they are not saved for good. When the browser was
 * closed in between, `from` (or the front page) is opened to find them again.
 * `recall` holds the keys of menu names to show the admin once more, and
 * `renamed(from, to)` hears of each key that changes.
 *
 * A page stays in the queue until it is read or given up, so a closed panel loses
 * nothing. `held` marks a page to come back to:
 * - `left`: it sent the scan to another site. One such page is an outside link;
 *   two in a row are most likely a sign-in page.
 * - `asked`: it asked for a sign-in or a robot check, also after the person did
 *   that. If the next page reads well, only this page is odd.
 */
export async function runScan(scan, driver, { onProgress = async () => {}, shouldStop = () => false, unsure = () => {}, renamed = () => {}, from = null, recall = [], limits = {} } = {}) {
  const max = { ...LIMITS, ...limits };
  let refusals = 0;
  const failed = [];
  const front = from || `${scan.scope.protocol}//${scan.scope.host}/`;
  const leave = (item) => skip(scan, "leaves-the-app", { text: item.label, group: item.group }, item.key || "/");
  const giveUp = (item) => (item.area === "again" ? null : item.left ? leave(item) : note(scan, item, "unread"));
  const stop = (status) => { scan.status = status; };
  const take = (item) => { scan.queue = scan.queue.filter((entry) => entry !== item); };
  const hold = (item, why) => Object.assign(item, why, { held: true });
  const held = () => scan.queue.filter((item) => item.held);
  scan.queue = scan.queue.filter((item) => item.href || item.area !== "again");
  for (const item of scan.queue) delete item.held;
  const wanted = pagesToReopen(scan, recall);
  if (recall.length || scan.queue.some((item) => !item.href) || (scan.status === "no-menu" && !scan.queue.length)) {
    scan.queue = [{ href: front, key: null, label: "", group: "", area: "nav" }, ...scan.queue.filter((item) => item.key)];
  }
  scan.status = "running";
  while (scan.status === "running") {
    const item = scan.queue.find((entry) => entry.href && !entry.held);
    if (!item) {
      // Before the last odd pages are given up, make sure the person is signed in.
      const why = held().find((entry) => entry.why)?.why;
      let closed = false;
      if (why && asking(await driver.visit(front).catch((error) => { closed = Boolean(error?.fatal); return null; }))) { stop(why); break; }
      if (closed) { stop("tab-closed"); break; }
      for (const lost of scan.queue.filter((entry) => !entry.href)) {
        // Its address was not found again.
        take(lost);
        if (lost.area === "nav" && !scan.pages[lost.key]) note(scan, lost, "queued");
        else scan.lost[lost.key] = { label: lost.label };
      }
      countLeftOut(scan);
      const read = Object.values(scan.pages).some((page) => page.status !== "error");
      if (read && (Object.keys(scan.pages).length > 1 || scan.seen.length > 1)) stop("done");
      else stop(why || (held().length ? "left-the-app" : "no-menu"));
      break;
    }
    if (shouldStop()) { stop("paused"); break; }
    if (scan.opened >= max.pages) { stop("page-limit"); break; }
    await onProgress(scan, item);
    let facts = null;
    try { facts = await driver.visit(item.href); } catch (error) { if (error?.fatal) { stop("tab-closed"); break; } }
    const ask = asking(facts);
    if (facts?.left) {
      scan.opened += 1;
      if (item.left) { take(item); giveUp(item); } else hold(item, { left: true });
      if (held().filter((entry) => entry.left).length > 1) stop("left-the-app");
    } else if (ask) {
      // The first such page stops the scan. For the next one the front page tells whether the person is still signed in.
      const known = item.asked || (ask !== "too-fast" && held().some((entry) => entry.asked) && !asking(await driver.visit(front).catch(() => ({ login: true }))));
      hold(item, { asked: true, why: ask });
      if (!known) stop(ask);
    } else if (!facts || facts.status >= 500) {
      take(item);
      scan.opened += 1;
      if (item.area !== "again") note(scan, item, "error");
      failed.push(item);
      if (failed.length >= max.errors) {
        // One more try for each, after the person has checked the connection.
        scan.queue.unshift(...failed.filter((entry) => !entry.retried).map((entry) => ({ ...entry, retried: true })));
        stop("not-loading");
      }
    } else {
      take(item);
      failed.length = 0;
      for (const odd of held()) { take(odd); giveUp(odd); }
      refusals = [401, 403].includes(facts.status) ? refusals + 1 : 0;
      if (item.area === "again") {
        scan.opened += 1;
        takeLinks(scan, facts.links, scan.pages[item.key], { unsure, wanted });
      } else if ([404, 410].includes(facts.status) && !facts.links.length && !facts.tables.length) {
        scan.opened += 1;
        note(scan, item, "error");
      } else record(scan, item, facts, { unsure, wanted, renamed });
      if (refusals >= max.refusals) stop("refused");
    }
    if (scan.status === "running" && max.pauseMs) await new Promise((resolve) => setTimeout(resolve, max.pauseMs));
  }
  if (scan.status === "done") for (const item of held()) { take(item); giveUp(item); }
  scan.finishedAt = new Date().toISOString();
  await onProgress(scan, null);
  return scan;
}
