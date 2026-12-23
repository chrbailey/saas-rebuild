// The scan: which page to open next, what to keep from it, and when to stop.
// The driver opens and reads pages; everything else here is plain data.
import { accountIds, inScope, isRecordRoute, learnParams, linkRisk, screenKey } from "./routes.js";
import { NO_NAME, classifyRoute, nameFromKey, screenName, tidy } from "./classify.js";
import { knownWord, safeLabel, safePath } from "./words.js";

const LIMITS = { pages: 150, perParent: 25, pauseMs: 400, refusals: 2, errors: 3 };
const SECRET_PARAM = /token|secret|password|passwd|session|csrf|xsrf|auth|signature|sig$|^sid$|^code$|api_?key/i;

export function createScan({ startUrl, scope, since = null, now = new Date().toISOString() }) {
  return {
    version: 1, scope, since, startedAt: now, finishedAt: null, status: "ready", accounts: [], params: {},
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

const keyOf = (scan, href) => screenKey(href, scan);
const lastPart = (key) => key.split("?")[0].split(/[/#]/).pop();
const parentOf = (key) => key.split("?")[0].replace(/[/#][^/#]*$/, "");
const underRecords = (key) => classifyRoute("", parentOf(key)).type === "data";
const groupName = (text) => (text && text.split(/\s+/).some((word) => knownWord(word.replace(/[^\p{L}]/gu, ""))) ? text : "");

/** The name a link gives its screen. "/projects/zanzibar" could be a client, whatever the label says. */
function linkName(link, key) {
  if (link.area !== "nav") return safeLabel(link.text);
  return lastPart(key).startsWith("~") && underRecords(key) ? NO_NAME : screenName(link.text, key);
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

/** Learn which parameters tell screens apart, and bring the waiting keys up to date. */
function learn(scan, links) {
  const params = learnParams(links.filter((link) => inScope(link.href, scan.scope)), new Set(scan.accounts), scan.params);
  if (JSON.stringify(params) === JSON.stringify(scan.params)) return;
  scan.params = params;
  const keys = new Set();
  scan.queue = scan.queue.filter((item) => {
    if (item.href && item.key) item.key = keyOf(scan, item.href);
    return !item.key || (!keys.has(item.key) && keys.add(item.key));
  });
}

/**
 * Queue the links worth opening. `unsure(key, label)` hears of each menu entry
 * whose name could be a person or a customer; the name itself is not kept.
 */
function takeLinks(scan, links, page, unsure) {
  const seen = new Set(scan.seen);
  const nav = [];
  const rest = [];
  const inside = links.filter((link) => inScope(link.href, scan.scope)).map((link) => ({ ...link, key: keyOf(scan, link.href) }));
  // Links side by side that end in unlisted words are most likely records: clients, people, projects.
  const alike = new Map();
  for (const key of new Set(inside.map((link) => link.key))) if (lastPart(key).startsWith("~")) alike.set(parentOf(key), (alike.get(parentOf(key)) || 0) + 1);
  const oneRecord = ({ key, area }) => {
    if (isRecordRoute(key)) return true;
    if (!lastPart(key).startsWith("~")) return false;
    const siblings = alike.get(parentOf(key));
    return area === "nav" ? underRecords(key) && siblings > 1 : underRecords(key) || (siblings > 2 && page?.type === "other" && parentOf(key) === page.key.split("?")[0]);
  };
  for (const link of inside) {
    const { key } = link;
    const risk = linkRisk(link) || (new URL(link.href).hostname.startsWith("www.") && !scan.scope.host.startsWith("www.") ? "help" : null);
    if (risk) {
      if (risk !== "not-a-page") skip(scan, risk, link, key);
      continue;
    }
    if (oneRecord(link)) { scan.recordLinks += 1; continue; }
    const name = linkName(link, key);
    if (name === NO_NAME && tidy(link.text)) unsure(key, tidy(link.text));
    if (seen.has(key)) {
      const queued = scan.queue.find((item) => item.key === key);
      if (queued && !queued.href) queued.href = cleanUrl(link.href);
      if (queued && queued.area !== "nav" && link.area === "nav") Object.assign(queued, { label: name, group: groupName(link.group), area: "nav" });
      continue;
    }
    if (link.area !== "nav") {
      const parent = page?.key || "/";
      scan.children[parent] = (scan.children[parent] || 0) + 1;
      if (scan.children[parent] > LIMITS.perParent) { seen.add(key); scan.notOpened += 1; continue; }
    }
    seen.add(key);
    (link.area === "nav" ? nav : rest).push({ href: cleanUrl(link.href), key, label: name, group: groupName(link.group), area: link.area });
  }
  scan.seen = [...seen];
  const firstRest = scan.queue.findIndex((item) => item.area !== "nav");
  scan.queue.splice(firstRest < 0 ? scan.queue.length : firstRest, 0, ...nav);
  scan.queue.push(...rest);
}

const BLANK = { title: "", actions: [], tables: [], seats: [], fields: 0, switches: 0, rowLinks: 0, empty: false, content: false, filtered: null, hidden: false, settled: true };

function pageFrom(item, facts, key) {
  const name = nameOf(item, facts.title, key);
  return {
    key, name, group: item.group || "", ...classifyRoute(name === NO_NAME ? "" : name, key), status: "opened",
    alias: null, title: safeLabel(facts.title), actions: [...new Set(facts.actions.map(safeLabel))].filter((a) => a && a !== "…").slice(0, 20),
    fields: facts.fields, switches: facts.switches, rowLinks: facts.rowLinks, empty: facts.empty, content: Boolean(facts.content), filtered: facts.filtered, seats: facts.seats,
    hidden: facts.hidden, settled: facts.settled,
    tables: facts.tables.map((t) => ({
      rows: t.rows, samples: t.samples, total: t.total, more: Boolean(t.more), headers: t.headers.map(safeLabel).filter(Boolean),
      columns: t.columns.map((c) => ({ ...c, header: safeLabel(c.header) || "Date" })),
    })),
  };
}

/** Note a page that was not read, with the reason as its status. */
function note(scan, item, status) {
  const key = item.key || "/";
  scan.pages[key] = { ...pageFrom(item, BLANK, key), status };
}

/** File one page's facts and queue the links on it. */
function record(scan, item, facts, unsure) {
  if (!scan.accounts.length && !scan.opened) scan.accounts = [...accountIds([facts.url, ...facts.links.map((l) => l.href)].filter((h) => inScope(h, scan.scope)))];
  scan.opened += 1;
  learn(scan, facts.links);
  const landed = keyOf(scan, facts.url);
  const key = item.key ? keyOf(scan, item.href) : landed;
  if (!inScope(facts.url, scan.scope)) { skip(scan, "leaves-the-app", { text: item.label }, key); return; }
  const outcome = [401, 403].includes(facts.status) || facts.denied ? "denied" : facts.locked || linkRisk({ href: facts.url }) === "not-in-plan" ? "locked" : "opened";
  scan.seen = [...new Set([...scan.seen, key])];
  if (landed !== key && outcome === "opened") {
    const target = scan.pages[landed] || Object.values(scan.pages).find((p) => p.alias === landed) || scan.queue.find((entry) => entry.key === landed);
    if (target) {
      // Several addresses that land on one page are one feature. A menu entry
      // that only leads home is a feature the scan could not see, so it is listed.
      const goal = target.name || target.label;
      const home = target.key === Object.keys(scan.pages)[0] || classifyRoute(goal, landed).type === "home";
      if (home && item.area === "nav" && item.label && item.label !== goal && classifyRoute(item.label, key).type !== "home") {
        note(scan, { ...item, key }, "elsewhere");
        scan.pages[key].opens = goal;
      }
      return;
    }
  }
  scan.seen = [...new Set([...scan.seen, landed])];
  let page = null;
  if (!isRecordRoute(key)) {
    page = pageFrom(item, facts, key);
    page.status = outcome;
    if (landed !== key && outcome === "opened" && !isRecordRoute(landed)) page.alias = landed;
    // A second look keeps the name the menu gave.
    const before = scan.pages[key];
    if (before && !item.label) for (const part of ["name", "group", "type", "kind"]) page[part] = before[part];
    scan.pages[key] = page;
  }
  scan.unopened = [...new Set([...scan.unopened, ...facts.unopened.map(safeLabel)])].filter((l) => l && !l.includes("…")).slice(0, 60);
  takeLinks(scan, facts.links, page, unsure);
}

/** Add a page the admin opened by hand, for menus that have no address. */
export function addPage(scan, facts, unsure = () => {}) {
  if (!inScope(facts.url, scan.scope)) throw new Error("This page is on another site.");
  if (facts.login) throw new Error("This is a sign-in page.");
  learn(scan, facts.links);
  const key = keyOf(scan, facts.url);
  if (isRecordRoute(key)) throw new Error("This page shows one record. Open the list it came from.");
  scan.queue = scan.queue.filter((item) => item.key !== key);
  record(scan, { href: facts.url, key, label: "", group: "", area: "main" }, facts, unsure);
  return scan.pages[key];
}

/** What the app is asking for in place of a page, if anything. */
const asking = (facts) => (facts?.login ? "signed-out" : facts?.captcha ? "challenged" : facts?.status === 429 ? "too-fast" : null);

/**
 * Open what is waiting until nothing is left or something stops the scan.
 * Addresses can hold names, so they are not saved for good. When the browser was
 * closed in between, `from` (or the front page) is opened to find them again.
 */
export async function runScan(scan, driver, { onProgress = async () => {}, shouldStop = () => false, unsure = () => {}, from = null, limits = {} } = {}) {
  const max = { ...LIMITS, ...limits };
  let refusals = 0;
  // Pages that sent the scan to another site. One is an outside link; two in a
  // row are most likely a sign-in page, so both are kept to try again.
  const away = [];
  // A page that asked for a sign-in or a robot check twice. If the next page reads
  // well, only this page is odd, and the scan goes on without it.
  const odd = [];
  const failed = [];
  const leave = (item) => skip(scan, "leaves-the-app", { text: item.label }, item.key || "/");
  const drop = (item) => note(scan, item, "unread");
  const stop = (status) => { scan.status = status; };
  if (scan.queue.some((item) => !item.href) || (scan.status === "no-menu" && !scan.queue.length)) {
    scan.queue = [{ href: from || `${scan.scope.protocol}//${scan.scope.host}/`, key: null, label: "", group: "", area: "nav" }, ...scan.queue.filter((item) => item.key)];
  }
  scan.status = "running";
  while (scan.status === "running") {
    if (!scan.queue.length) {
      if (Object.keys(scan.pages).length > 1 || scan.seen.length > 1) stop("done");
      else if (odd.length) stop(odd[0].why);
      else if (away.length) stop("left-the-app");
      else stop("no-menu");
      break;
    }
    if (shouldStop()) { stop("paused"); break; }
    if (scan.opened >= max.pages) { stop("page-limit"); break; }
    const item = scan.queue[0];
    if (!item.href) {
      // Its address was not found again.
      scan.queue.shift();
      if (item.area === "nav" && !scan.pages[item.key]) note(scan, item, "queued");
      else scan.notOpened += 1;
      continue;
    }
    // The page stays on the list until it is read, so a closed panel loses nothing.
    await onProgress(scan, item);
    let facts = null;
    try { facts = await driver.visit(item.href); } catch (error) { if (error?.fatal) { stop("tab-closed"); break; } }
    scan.queue = scan.queue.filter((entry) => entry !== item);
    const ask = asking(facts);
    if (facts?.left) {
      scan.opened += 1;
      if (item.left) leave(item);
      else away.push({ ...item, left: true });
      if (away.length > 1) stop("left-the-app");
    } else if (ask) {
      if (item.asked && !odd.length) odd.push({ ...item, why: ask });
      else {
        scan.queue.unshift(...odd.splice(0), { ...item, asked: true });
        stop(ask);
      }
    } else if (!facts || facts.status >= 500) {
      scan.opened += 1;
      note(scan, item, "error");
      failed.push(item);
      if (failed.length >= max.errors) {
        // One more try for each, after the person has checked the connection.
        scan.queue.unshift(...failed.filter((entry) => !entry.retried).map((entry) => ({ ...entry, retried: true })));
        stop("not-loading");
      }
    } else {
      failed.length = 0;
      away.splice(0).forEach(leave);
      odd.splice(0).forEach(drop);
      refusals = [401, 403].includes(facts.status) ? refusals + 1 : 0;
      record(scan, item, facts, unsure);
      if (refusals >= max.refusals) stop("refused");
    }
    if (scan.status === "running" && max.pauseMs) await new Promise((resolve) => setTimeout(resolve, max.pauseMs));
  }
  if (scan.status === "done") { away.forEach(leave); odd.forEach(drop); } else scan.queue.unshift(...odd, ...away);
  scan.finishedAt = new Date().toISOString();
  await onProgress(scan, null);
  return scan;
}
