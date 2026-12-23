// The scan: which page to open next, what to keep from it, and when to stop.
// The driver opens and reads pages; everything else here is plain data.
import { accountIds, inScope, isRecordRoute, linkRisk, routeKey } from "./routes.js";
import { classifyRoute, nameFromKey, screenName } from "./classify.js";
import { knownWord, safeLabel, safePath } from "./words.js";

const LIMITS = { pages: 150, perParent: 25, pauseMs: 400, refusals: 2, errors: 3 };
const SECRET_PARAM = /token|secret|password|passwd|session|csrf|xsrf|auth|signature|sig$|^sid$|^code$|api_?key/i;

export function createScan({ startUrl, scope, since = null, now = new Date().toISOString() }) {
  return {
    version: 1, scope, since, startedAt: now, finishedAt: null, status: "ready", accounts: [],
    queue: [{ href: startUrl, key: null, label: "", group: "", area: "nav" }],
    pages: {}, seen: [], children: {}, skipped: {}, unopened: [], recordLinks: 0, notOpened: 0, opened: 0,
  };
}

function cleanUrl(href) {
  const u = new URL(href);
  if (!/^#!?\//.test(u.hash)) u.hash = "";
  for (const name of [...u.searchParams.keys()]) if (SECRET_PARAM.test(name)) u.searchParams.delete(name);
  return u.href;
}

function skip(scan, reason, link, key) {
  const list = (scan.skipped[reason] ||= []);
  const path = safePath(key);
  if (list.length < 200 && !list.some((item) => item.path === path)) list.push({ label: safeLabel(link.text) || nameFromKey(key), path });
}

/** A name for a screen. Menu labels are kept when they read like a feature; page headings must be all listed words. */
function nameOf(item, title, key) {
  if (item.label && item.area === "nav") return screenName(item.label, key);
  for (const text of [item.label, title]) {
    const safe = safeLabel(text);
    if (safe && !safe.includes("…")) return safe;
  }
  return nameFromKey(key);
}

function takeLinks(scan, links, page) {
  const accounts = new Set(scan.accounts);
  const seen = new Set(scan.seen);
  const nav = [];
  const rest = [];
  for (const link of links) {
    if (!inScope(link.href, scan.scope)) continue;
    const u = new URL(link.href);
    const key = routeKey(link.href, accounts);
    const risk = linkRisk(link) || (u.hostname.startsWith("www.") && !scan.scope.host.startsWith("www.") ? "help" : null);
    if (risk) {
      if (risk !== "not-a-page") skip(scan, risk, link, key);
      continue;
    }
    // A link under a list whose last part is not a listed word is most likely one record.
    const child = page && key.startsWith(page.key.split("?")[0] + "/") && page.type === "data" && link.area === "main";
    if (isRecordRoute(key) || (child && safePath("/" + key.split("/").pop()) === "/:x")) { scan.recordLinks += 1; continue; }
    if (seen.has(key)) {
      const queued = scan.queue.find((item) => item.key === key);
      if (queued && queued.area !== "nav" && link.area === "nav") Object.assign(queued, { label: link.text, group: link.group, area: "nav" });
      continue;
    }
    if (link.area !== "nav") {
      const parent = page?.key || "/";
      scan.children[parent] = (scan.children[parent] || 0) + 1;
      if (scan.children[parent] > LIMITS.perParent) { seen.add(key); scan.notOpened += 1; continue; }
    }
    seen.add(key);
    (link.area === "nav" ? nav : rest).push({ href: cleanUrl(link.href), key, label: queueLabel(link, key), group: groupName(link.group), area: link.area });
  }
  scan.seen = [...seen];
  const firstRest = scan.queue.findIndex((item) => item.area !== "nav");
  scan.queue.splice(firstRest < 0 ? scan.queue.length : firstRest, 0, ...nav);
  scan.queue.push(...rest);
}

const queueLabel = (link, key) => (link.area === "nav" ? screenName(link.text, key) : safeLabel(link.text));
const groupName = (text) => (text && text.split(/\s+/).some((word) => knownWord(word.replace(/[^\p{L}]/gu, ""))) ? text : "");

function pageFrom(item, facts, key) {
  const name = nameOf(item, facts.title, key);
  return {
    key, name, group: item.group || "", ...classifyRoute(name, key), status: "opened",
    alias: null, title: safeLabel(facts.title), actions: [...new Set(facts.actions.map(safeLabel))].filter((a) => a && a !== "…").slice(0, 20),
    fields: facts.fields, switches: facts.switches, rowLinks: facts.rowLinks, empty: facts.empty, filtered: facts.filtered, seats: facts.seats,
    hidden: facts.hidden, settled: facts.settled,
    tables: facts.tables.map((t) => ({
      rows: t.rows, samples: t.samples, total: t.total, headers: t.headers.map(safeLabel).filter(Boolean),
      columns: t.columns.map((c) => ({ ...c, header: safeLabel(c.header) || "Date" })),
    })),
  };
}

/** File one page's facts. Returns a stop reason, or null to go on. */
function record(scan, item, facts) {
  if (!scan.accounts.length && !scan.opened) scan.accounts = [...accountIds([facts.url, ...facts.links.map((l) => l.href)].filter((h) => inScope(h, scan.scope)))];
  const accounts = new Set(scan.accounts);
  const landed = routeKey(facts.url, accounts);
  const key = item.key || landed;
  scan.opened += 1;
  if (!inScope(facts.url, scan.scope)) { skip(scan, "leaves-the-app", { text: item.label }, key); return; }
  const outcome = [401, 403].includes(facts.status) || facts.denied ? "denied" : facts.locked || linkRisk({ href: facts.url }) === "not-in-plan" ? "locked" : "opened";
  const known = (k) => scan.pages[k] || Object.values(scan.pages).find((p) => p.alias === k);
  // Several addresses that land on one page are one feature.
  if (landed !== key && outcome === "opened") {
    if (known(landed)) { scan.seen = [...new Set([...scan.seen, key])]; return; }
    const queued = scan.queue.find((entry) => entry.key === landed);
    if (queued) { scan.seen = [...new Set([...scan.seen, key])]; return; }
  }
  scan.seen = [...new Set([...scan.seen, key, landed])];
  let page = null;
  if (!isRecordRoute(key)) {
    page = pageFrom(item, facts, key);
    page.status = outcome;
    if (landed !== key && outcome === "opened" && !isRecordRoute(landed)) page.alias = landed;
    scan.pages[key] = page;
  }
  scan.unopened = [...new Set([...scan.unopened, ...facts.unopened.map(safeLabel)])].filter((l) => l && !l.includes("…")).slice(0, 60);
  takeLinks(scan, facts.links, page);
}

/** Add a page the admin opened by hand, for menus that have no address. */
export function addPage(scan, facts) {
  if (!inScope(facts.url, scan.scope)) throw new Error("This page is on another site.");
  if (facts.login) throw new Error("This is a sign-in page.");
  const key = routeKey(facts.url, new Set(scan.accounts));
  if (isRecordRoute(key)) throw new Error("This page shows one record. Open the list it came from.");
  scan.queue = scan.queue.filter((item) => item.key !== key);
  record(scan, { href: facts.url, key, label: "", group: "", area: "main" }, facts);
  return scan.pages[key];
}

export async function runScan(scan, driver, { onProgress = async () => {}, shouldStop = () => false, limits = {} } = {}) {
  const max = { ...LIMITS, ...limits };
  let refusals = 0;
  let errors = 0;
  // Pages that sent the scan to another site. One is an outside link; two in a
  // row are most likely a sign-in page, so both are kept to try again.
  const away = [];
  const leave = (item) => skip(scan, "leaves-the-app", { text: item.label }, item.key || "/");
  const stop = (status) => { scan.status = status; };
  scan.status = "running";
  while (scan.status === "running") {
    if (!scan.queue.length) { stop("done"); break; }
    if (shouldStop()) { stop("paused"); break; }
    if (scan.opened >= max.pages) { stop("page-limit"); break; }
    const item = scan.queue.shift();
    await onProgress(scan, item);
    let facts = null;
    try { facts = await driver.visit(item.href); } catch (error) { if (error?.fatal) { scan.queue.unshift(item); stop("tab-closed"); break; } }
    if (!facts) {
      scan.opened += 1;
      errors += 1;
      const key = item.key || "/";
      scan.pages[key] = { ...pageFrom(item, { title: "", actions: [], tables: [], seats: [], fields: 0, switches: 0, rowLinks: 0, empty: false, filtered: null }, key), status: "error" };
      if (errors >= max.errors) stop("not-loading");
    } else if (facts.left) {
      scan.opened += 1;
      if (item.left) leave(item);
      else away.push({ ...item, left: true });
      if (away.length > 1) stop("left-the-app");
    } else if (facts.login) {
      scan.queue.unshift(item);
      stop("signed-out");
    } else if (facts.captcha || facts.status === 429) {
      scan.queue.unshift(item);
      stop("refused");
    } else {
      errors = 0;
      away.splice(0).forEach(leave);
      refusals = [401, 403].includes(facts.status) ? refusals + 1 : 0;
      record(scan, item, facts);
      if (refusals >= max.refusals) stop("refused");
    }
    if (scan.status === "running" && max.pauseMs) await new Promise((resolve) => setTimeout(resolve, max.pauseMs));
  }
  if (scan.status === "done") away.forEach(leave);
  else scan.queue.unshift(...away);
  scan.finishedAt = new Date().toISOString();
  await onProgress(scan, null);
  return scan;
}
