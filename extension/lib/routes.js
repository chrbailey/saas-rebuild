// Addresses: which app a page belongs to, one stable key per screen, and which
// links must never be opened. Pure functions; no browser APIs.
import { code, knownWord, maskKey } from "./words.js";

// One sign-in here covers mail, files, and chat, so only the exact address counts.
const SHARED_SUITES = new Set(["google.com", "microsoft.com", "office.com", "live.com", "office365.com", "amazon.com", "apple.com", "yahoo.com", "zoho.com", "sharepoint.com"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

function parse(url) {
  try { return new URL(url); } catch { return null; }
}

export function scopeFor(url, registrable) {
  const u = parse(url);
  if (!u) return null;
  const loopback = LOOPBACK.has(u.hostname);
  if (u.protocol !== "https:" && !(loopback && u.protocol === "http:")) return null;
  const domain = registrable && !loopback && !SHARED_SUITES.has(registrable) ? registrable.toLowerCase() : null;
  return {
    label: domain || u.hostname,
    host: u.host,
    domain,
    protocol: u.protocol,
    origins: [domain ? `https://*.${domain}/*` : `${u.protocol}//${u.hostname}/*`],
  };
}

/**
 * The product's own address, without the part a customer chose: "myshopify.com"
 * for "zanzibar.myshopify.com". A company's own domain can still be its name.
 */
export function productOf({ label, domain }) {
  const parts = label.split(".");
  if (!domain) return parts.length > 2 && !LOOPBACK.has(label) ? parts.slice(-2).join(".") : label;
  // "acme.co.uk" is one company's address. "zanzibar.myshopify.com" is a customer of another.
  return parts.length > 2 && parts.at(-2).length > 3 ? parts.slice(1).join(".") : label;
}

export function inScope(url, scope) {
  const u = parse(url);
  if (!u || !scope || u.protocol !== scope.protocol) return false;
  if (u.host === scope.host) return true;
  return Boolean(scope.domain) && (u.hostname === scope.domain || u.hostname.endsWith("." + scope.domain));
}

/** The part of a sister address that differs from the app's own: "billing" for billing.example.com. */
function sisterOf(u, scope) {
  const own = (host) => host.replace(/^www\./, "");
  if (!scope?.domain || own(u.host) === own(scope.host)) return "";
  const part = own(u.hostname) === scope.domain ? "www" : u.hostname.slice(0, -scope.domain.length - 1);
  return part + (u.port && "-" + u.port);
}

/**
 * Is this the workspace of another customer? "zanzibar.example.com" and
 * "acme.example.com" differ only in a name that a customer chose.
 */
export function otherWorkspace(url, scope) {
  const u = parse(url);
  if (!u || !scope?.domain || !u.host.endsWith("." + scope.domain) || !scope.host.endsWith("." + scope.domain)) return false;
  const [[first, ...rest], [mine, ...ours]] = [u.host, scope.host].map((host) => host.slice(0, -scope.domain.length - 1).split("."));
  const odd = (label) => label.split("-").filter((part) => part && !knownWord(part));
  return rest.join(".") === ours.join(".") && odd(first).length > 0 && odd(mine).length > 0 && !odd(first).some((part) => odd(mine).includes(part));
}

function decode(segment) {
  try { return decodeURIComponent(segment); } catch { return segment; }
}

function looksLikeId(segment) {
  if (/^\d-\d{1,9}$/.test(segment)) return false; // HubSpot object types: 0-1, 0-3, 2-1234567
  if (/^1099$|1099[-_]|[-_]1099/.test(segment)) return false; // the tax form, a real feature name
  if (/^\d+$/.test(segment)) return true;
  if (/[@\s,:]/.test(segment) || segment.length > 60) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment)) return true;
  if (/^[a-z]{1,8}[-_]\d{2,}$/i.test(segment)) return true;
  const groups = segment.match(/\d+/g) || [];
  return segment.length >= 8 && !/[-_.]/.test(segment) && (groups.length >= 2 || groups.some((g) => g.length >= 5))
    || /^[a-z]+_[a-z0-9]{12,}$/i.test(segment);
}

function rawSegments(url) {
  const u = parse(url);
  return u ? u.pathname.split("/").filter(Boolean).map(decode) : [];
}

/** Signing in and out is not a feature of the app. */
export const isSignIn = (key) => /^\/(.*\/)?(log[-_]?(in|out|off)|sign[-_]?(in|out|on|off|up)|sso|saml|oauth2?|authenticate|mfa|2fa|(forgot|reset)[-_]password)([/?#]|$)/i.test(key.replace("/@", "/"));

/**
 * Codes of the segments that name the customer's account rather than a screen
 * or a record. A workspace can be called after a person, so only codes leave here.
 */
export function accountIds(urls) {
  const before = new Map();
  const first = new Map();
  const holds = new Map();
  const paths = [...new Set(urls)].map(rawSegments).filter((s) => s.length);
  for (const segments of paths) {
    first.set(segments[0], (first.get(segments[0]) || 0) + 1);
    for (const segment of new Set(segments)) if (looksLikeId(segment)) holds.set(segment, (holds.get(segment) || 0) + 1);
    segments.forEach((segment, i) => {
      if (!looksLikeId(segment)) return;
      if (!before.has(segment)) before.set(segment, new Set());
      before.get(segment).add(segments[i - 1] ?? "");
    });
  }
  // The same number under four menus, or under every menu when there are only a few.
  const found = new Set([...before].filter(([segment, contexts]) => contexts.size >= 4 || (contexts.size >= 2 && paths.length >= 3 && holds.get(segment) === paths.length)).map(([segment]) => segment));
  for (const [segment, count] of first) {
    const named = segment.split(/[-_.]/).every((part) => knownWord(part));
    if (count >= 5 && count >= paths.length * 0.8 && (looksLikeId(segment) || !named)) found.add(segment);
  }
  return new Set([...found].map((segment) => code(segment.toLowerCase())));
}

const VIEW_PARAMS = new Set(["view", "tab", "section", "type", "module", "report"]);
const OWNER_ID = /^(account|org|organization|tenant|portal|workspace|company|realm|client|user|session|menu|action|module|view|screen|page)_?id$/i;
/**
 * An app on an SAP Fiori launchpad: "#PurchaseOrder-manage?Plant=10&/Items('7')" names the
 * app, what it starts with, and a place inside it. The place holds records and saved
 * filters, so it is left out of the key, and all of an app is one screen. Other apps have
 * addresses that look the same, so this is asked only where a launchpad was seen.
 */
function intentOf(u) {
  const m = u.hash.match(/^#([A-Za-z_]\w*-[A-Za-z_][\w-]*)(?:~[^?&]*)?(\?.*?|&(?!\/).*?)?(?:&\/(.*))?$/);
  const words = (text) => text.replace(/([a-z\d])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2");
  return m && { app: words(m[1]), action: words(m[1].slice(m[1].indexOf("-") + 1)), params: new URLSearchParams(m[2] || ""), inside: m[3] || "" };
}
/** In `params`, the mark of an address that is a launchpad. */
const APP = "#app";
/** The launchpad's own pages with the tiles. */
const isHome = (intent) => /^(shell-home|launchpad-open-?flp-?page)$/i.test(intent.app);
// "#menu_id=98&action=132" names a screen just as "?action=132" does.
const hashQuery = (u) => (/^#!?[\w.-]+=/.test(u.hash) ? new URLSearchParams(u.hash.replace(/^#!?/, "")) : []);
const paramsOf = (u) => [...u.searchParams, ...hashQuery(u)];
const plainHash = (u) => (/^#!?[^/!=&?]+(\/[^=&?]*)?$/.test(u.hash) ? u.hash.replace(/^#!?/, "") : "");

function pathKey(path, accounts) {
  const segments = path.split("/").filter(Boolean).map(decode).map((segment) => {
    if (accounts.size && accounts.has(code(segment.toLowerCase()))) return ":account";
    return looksLikeId(segment) ? ":id" : segment.toLowerCase();
  });
  return "/" + segments.join("/");
}

const SCREEN_ID = /^(menu|action|module|view|screen|page)_?id$/i;
// Filters, sorting, paging, people, and bookkeeping never make a new screen.
const SAME_SCREEN = /^(status|state|sort.*|order|order_?by|dir|direction|filters?|q|query|search|date.*|sap-.*|from|to|since|until|period|range|lang.*|locale|theme|page_?(no|num|number|size)|per_?page|limit|offset|cursor|start|ref|referrer|source|src|whence|sc|ts?|v|utm_.*|return.*|redirect.*|next|back|continue|owner|assignee|user|email|contact|customer|.*(token|secret|session|csrf|xsrf|auth|signature|key))$/i;
/** Every classic app of SAP has the same address, with another one of these. So they always count, also when there is one tile. */
const SAP_APP = /^(~transaction|sap-ui2-(tcode|wd-appl|wd-conf-id))$/;
/** "*VA03 VBAK-VBELN=4711" is the transaction VA03, and "with" what it starts: often one record. */
const startsWith = (params) => [...params].flatMap(([name, value]) => {
  const [, app, rest] = (SAP_APP.test(name.toLowerCase()) && value.match(/^\*?([^\s;]+)[\s;]*([^]*)$/)) || [];
  return app ? [[name, app], ...(rest ? [["with", rest]] : [])] : [[name, value]];
});
/** Could this parameter tell screens apart, once a menu shows two entries that differ in it? */
const canTell = (name) => /^[a-z][\w.-]{0,39}$/.test(name) && !SAME_SCREEN.test(name) && (!/^([a-z]+_?)?id$/.test(name) || SCREEN_ID.test(name));
/**
 * The same for what a tile of a launchpad starts with: "Late orders" can be the orders app with
 * ?Status=late. One tile is enough to show it, because its app can start in other ways too.
 */
const tileCanTell = (name) => /^[a-z][\w.-]{0,39}$/.test(name) && !/^sap-|token|secret|session|csrf|xsrf|auth|signature/.test(name);

/**
 * The parts of a key: where it is, what tells it apart, and what could do so but
 * is not known to yet.
 */
function readRoute(url, accounts, params, scope) {
  const u = parse(url);
  if (!u) return null;
  const sister = sisterOf(u, scope);
  const full = (path) => (sister ? "/@" + sister + (path === "/" ? "" : path) : path);
  let key = pathKey(u.pathname, accounts);
  const hash = u.hash.match(/^#!?(\/.*)$/);
  if (hash) {
    const inner = parse("https://x.invalid" + hash[1]);
    if (inner && inner.pathname !== "/") key = (key === "/" ? "/" : key) + "#" + pathKey(inner.pathname, accounts);
  }
  const at = maskKey(full(key));
  const told = params[at] || [];
  const kept = [];
  const left = {};
  const text = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-");
  // Two tiles can open one app with two numbers, and a number can be that of a record.
  const coded = (value) => (/\d/.test(value) || value.length > 80 ? code(text(value)) : text(value));
  if (told.includes(APP)) {
    // The address before "#" is that of the launchpad itself, so its own parameters name no screen.
    const intent = intentOf(u);
    if (!intent || isHome(intent)) return { at, path: full(key), kept, left, query: [] };
    // A company can put a number in the name of its own app: "#ZBonus4711-run" is no record.
    key += "#/" + intent.app.toLowerCase();
    const query = startsWith(intent.params);
    for (const [raw, value] of query) {
      const name = raw.toLowerCase();
      if (!value || !(SAP_APP.test(name) || tileCanTell(name))) continue;
      const part = `${name}=${coded(value)}`;
      if (SAP_APP.test(name) || told.includes(name)) kept.push(part); else left[name] = part;
    }
    return { at, path: full(key), kept, left, query };
  }
  // "/app#invoices" is a screen only where the menu itself uses such addresses.
  if (plainHash(u)) {
    const part = "#" + pathKey(plainHash(u), accounts);
    if (told.includes("#")) key += part; else left["#"] = part;
  }
  let record = false;
  const query = startsWith(paramsOf(u));
  for (const [raw, value] of query) {
    const name = raw.toLowerCase();
    const part = `${name}=${text(value)}`;
    const short = value && value.length <= 80;
    if (SAP_APP.test(name) && value) kept.push(`${name}=${coded(value)}`);
    else if (name === "rectype" && /^\d{1,6}$/.test(value)) kept.push(`rectype=${value}`);
    else if (VIEW_PARAMS.has(name) && /^[a-z][a-z_-]{1,30}$/i.test(value)) kept.push(`${name}=${value.toLowerCase()}`);
    else if (told.includes(name) && short) kept.push(part);
    else if (/^([a-z]+_?)?id$/i.test(name) && !OWNER_ID.test(name) && value) record = true;
    else if (canTell(name) && short) left[name] = part;
  }
  if (record) kept.push(":id");
  return { at, path: full(key), kept, left, query };
}
const joinKey = (path, kept) => path + (kept.length ? "?" + [...kept].sort((a, b) => (a === ":id") - (b === ":id") || (a < b ? -1 : 1)).join("&") : "");

/**
 * One key per screen: no record numbers, account numbers, sorting, or paging.
 * `params` names the parameters that tell screens at one address apart. A screen
 * at a sister address of `scope` starts with "/@" and the part that differs.
 */
export function routeKey(url, accounts = new Set(), params = {}, scope = null) {
  const route = readRoute(url, accounts, params, scope);
  return route ? joinKey(route.path, route.kept) : "";
}

/** The key that is kept: routeKey() with every unlisted word replaced by a code. */
export const screenKey = (url, { accounts = [], params = {}, scope = null } = {}) => maskKey(routeKey(url, new Set(accounts), params, scope));

/** Which parameters tell menu entries at one address apart, such as ?type= in NetSuite. */
export function learnParams(links, accounts, params = {}, scope = null) {
  const groups = new Map();
  const learned = { ...params };
  for (const { href, text, area, route, app } of links) {
    const u = parse(href);
    const intent = u && app ? intentOf(u) : null;
    if (intent) {
      const at = maskKey(routeKey(href, accounts, {}, scope).split("?")[0]);
      learned[at] = [...new Set([...(learned[at] || []), APP])];
    }
    if (!u || area !== "nav" || !/\p{L}{2}/u.test(text) || /^(next|prev(ious)?|first|last)\b/i.test(text)) continue;
    const path = maskKey(routeKey(href, accounts, {}, scope).split("?")[0]);
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push({ text, intent, hash: route && !intent ? plainHash(u) : "", values: new Map(startsWith(intent ? intent.params : paramsOf(u)).map(([name, value]) => [name.toLowerCase(), value])) });
  }
  for (const [path, entries] of groups) {
    const tiles = entries.some((e) => e.intent);
    if (!tiles && new Set(entries.map((e) => e.text)).size < 2) continue;
    let names = [...new Set(entries.flatMap((e) => [...e.values.keys()]))].filter((name) => (tiles ? tileCanTell(name) : canTell(name) && new Set(entries.map((e) => e.values.get(name) || "")).size > 1));
    // "?open=12" beside a customer's name is a record in a side column, not a menu entry. A tile always is one.
    const feature = ({ text }) => !/\d/.test(text) && text.split(/[^\p{L}]+/u).some((word) => word.length > 1 && knownWord(word));
    const records = (name) => !SCREEN_ID.test(name) && entries.every((e) => /^\d*$/.test(e.values.get(name) || "")) && entries.filter(feature).length < entries.length / 2 && !tiles;
    names = names.filter((name) => !records(name));
    if (new Set(entries.map((e) => e.hash)).size > 1) names.push("#");
    if (names.length) learned[path] = [...new Set([...(learned[path] || []), ...names])];
  }
  return learned;
}

// These say how a list is drawn or where the reader came from, not what is on it.
const BOOKKEEPING = /^(sap-.*|~transaction|sort.*|order|order_?by|dir|direction|page|page_?(no|num|number|size|index)|p|per_?page|limit|offset|cursor|start|lang.*|locale|theme|ref|referrer|src|whence|sc|ts?|v|version|utm_.*|_gl|return.*|redirect.*|next|back|continue|layout|display|cids|model|view_?type|module|app|script|deploy|compid|rectype|(menu|action|page)(_?id)?|(account|org|organization|tenant|portal|workspace|company|realm)(_?id)?|.*(token|secret|session|csrf|xsrf|auth|signature|key))$/i;
const PICKS = /(stage|status|state|region|owner|assign|category|priority|source|channel|team|filter|query|search|tag|segment|date|period|year|month)/i;
const WHOLE_VIEW = /^(all|any|list|table|grid|board|kanban|cards?|default|index|main|overview|0|false|no)$|(^|[-_])all($|[-_])/i;

/**
 * What to remember of an address that is not kept, so that its key can follow what
 * later pages teach: the parts that may turn out to tell it apart, in codes and
 * listed words like the key itself, and what asks for part of a list ("" for what always does).
 */
export function restOf(url, { accounts = [], params = {}, scope = null } = {}) {
  const route = readRoute(url, new Set(accounts), params, scope);
  if (!route) return null;
  const left = Object.fromEntries(Object.entries(route.left).map(([name, part]) => [name, maskKey(name === "#" ? "/" + part : "/?" + part).slice(name === "#" ? 1 : 2)]));
  const asks = route.query.filter(([name, value]) => value.trim() && !BOOKKEEPING.test(name) && !WHOLE_VIEW.test(value)).map(([raw]) => raw.toLowerCase()).map((name) => (canTell(name) && !PICKS.test(name) ? name : ""));
  return { at: route.at, left, asks: [...new Set(asks)] };
}

/** The key of such an address now that `params` may name more of its parts. */
export function laterKey(key, rest, params) {
  const names = (params[rest?.at] || []).filter((name) => Object.hasOwn(rest.left, name));
  const [path, query = ""] = key.split("?");
  const kept = query.split("&").filter(Boolean);
  const hash = names.includes("#") && !path.endsWith(rest.left["#"]) ? rest.left["#"] : "";
  return joinKey(path + hash, [...new Set([...kept, ...names.filter((name) => name !== "#").map((name) => rest.left[name])])]);
}

/** Is this address, or a page with this key, on a launchpad? And has the scan seen one at all? */
export const isApp = (url, { accounts = [], params = {}, scope = null } = {}) => Boolean(params[readRoute(url, new Set(accounts), {}, scope)?.at]?.includes(APP));
export const onLaunchpad = (key, params = {}) => Boolean(params[key.split(/[?#]/)[0]]?.includes(APP));
export const sawLaunchpad = (params = {}) => Object.values(params).some((names) => names.includes(APP));

/** Does the address itself ask for part of a list, such as ?assignee=me? */
export const stillAsks = (rest, params) => Boolean(rest) && rest.asks.some((name) => !(params[rest.at] || []).includes(name));
export const asksForPart = (url, { accounts = [], params = {}, scope = null } = {}) => stillAsks(restOf(url, { accounts, params, scope }), params);

export const isRecordRoute = (key) => /(^|[/?&]):id(?=$|[/?&#])/.test(key);
/** The screen that lists the record at this key: "/orders" for "/orders/:id/edit" and "/orders?:id". */
export const listOf = (key) => key.replace(/\/:id(?=$|[/?#]).*$/, "").replace(/[?&]:id$/, "") || key;

// "deleteUser", "bulk_delete", and "bulk-delete" all split into the same words.
const split = (text) => text.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const set = (text) => new Set(text.split(/\s+/));

const SIGN_OUT = /(logout|logoff|signout|(^|[^a-z])(log[-_]out|log[-_]off|sign[-_]?out|sign[-_]?off|end[-_]?session|change[-_]?role|switch[-_]?(user|account|role|company|workspace|org|organi[sz]ation|team)|(leave|switch)[-_](account|workspace|company|org|organi[sz]ation|team|session|store|location)|session[/_-](extend|end)|impersonate|masquerade|sudo|(log|sign)[-_]?in[-_]?as))([^a-z]|$)/i;
const SIGN_OUT_TEXT = /^((log|sign) ?(me )?(out|off)\b|(exit|quit)$|(leave|switch) (this |my )?(account|workspace|company|organi[sz]ation|team|session|user|role)\b|(log|sign) ?in as\b|impersonate\b)/i;
// These verbs mean "act now" wherever they stand: /invoices/bulk-delete, ?operation=delete.
const ALWAYS = set("delete remove destroy erase purge wipe discard terminate disconnect uninstall deactivate revoke downgrade unpublish unsubscribe unlink suspend rotate synchronize synchronise reactivate rollover rollback finalise migrate flush");
// These mean it when they come first, even in a longer name: /send-invoice.
const ACTS = set("approve reject send resend rerun execute publish unarchive merge void refund cancel restore reset enable disable activate launch resume submit trigger duplicate clone buy checkout decline confirm lock unlock toggle retry finalize rebuild reindex reprocess regenerate recalculate recalc dismiss runnow acknowledge accept renew opt switch switcher authorize authorise flushall");
// These also start ordinary names (/pay-runs, /close-tasks), so they count only alone or as "run-now".
const ACTS_ALONE = /^(run|pay|charge|start|stop|pause|sync|convert|archive|subscribe|accept|complete|close|reopen|install|post|process|generate|purchase|empty|clear|load|connect|reconnect|authori[sz]e|punch|on|off)([-_](all|now|selected|this|it))?$/i;
// A one-time token is only needed by an address that does something.
const ONE_TIME = /^(_?csrf\w*|_?xsrf\w*|atl_token|authenticity_token|_?wpnonce|nonce|sesskey|form_key)$/i;
// "Close period" changes the books. "Close tasks" is a list.
const ACTS_ON = /^(run|close|reopen|clear|reset|start|stop|process|lock)-(payroll|accounts?|periods?|month|quarter|year|books?|cache|data|session|import|export|sync)$|^(change|switch)-(plan|language|locale|currency|theme|view)$|^(end|start|claim)-(trial|tour|offer|subscription)$|^apply-(updates?|changes|coupon|discount)$|^release-(holds?|funds|payments?)$|^(clock|punch|opt|check)-?(in|out)$|^go-live$|^write-?off$|^(close|end|open)-(of-)?(the-)?(batch|day|shift|register|till|drawer)$|^mark-?all|^(e-?mail|text|call|remind|notify|charge|bill)-(overdue|late|unpaid|everyone)$|^(assign|send|move|copy|share)-to-me$/;
// These act when they end an address: "/tickets/next" takes a ticket, "/payments/capture" takes money.
const ACTS_LAST = set("next capture issue claim assign reassign calculate compute fulfill fulfil refresh fetch pull update remind notify snooze skip save commit reverse release seen dial withdraw join");
// "/company/select/7" moves the whole session to another company.
const MOVES = /(^|\/)(compan(y|ies)|organi[sz]ations?|orgs?|workspaces?|tenants?|accounts?|stores?|locations?|branch(es)?|entit(y|ies)|subsidiar(y|ies)|plans?)\/(select|choose|set|change|switch|use|pick)(\/|$)|(^|\/)(select|choose|set|change|switch|use|pick)[-_/](company|organi[sz]ation|org|workspace|tenant|account|store|location|branch|entity|subsidiary|plan)(\/|$)|(^|\/)theme\/(dark|light|auto|system)$/i;
// "/locale/fr" stores a new language for the person signed in.
const LANGUAGE = /(^|\/)(change-|set-|switch-)?(locale|lang|language)\/[a-z]{2}([-_][a-z]{2})?(\/|$)/i;
// With "all" or "bulk" in the same name they act on many records at once: /email-all, /mass-update.
const ACTS_ON_ALL = set("read email mail message notify remind call text mark empty clear archive close run pay charge start stop pause sync convert accept complete reopen post process generate assign reassign move copy update edit import fulfill fulfil issue write snooze");

function acts(segment) {
  const words = split(segment.replace(/\.\w+$/, ""));
  const [first, second] = words;
  if (!first) return false;
  return words.some((w) => ALWAYS.has(w)) || (first === "set" && second !== "up") || words.at(-1) === "now" || ACTS_ON.test(words.join("-")) || ACTS.has(first) || ACTS_ALONE.test(segment.replace(/\.\w+$/, "")) || (words.length > 1 && (first === "mark" || first === "empty"))
    || (words.includes("all") && ACTS_ON_ALL.has(first)) || (/^(bulk|mass|batch)$/.test(first) && (ACTS_ON_ALL.has(second) || ACTS.has(second)));
}
const ACTS_WHEN_ON = /^(run|sync|play|pay|charge|convert|generate|install|connect|process|calculate|force)$/;
const FORMS = set("new create add import edit compose upload copy invite");
// "New invoice" is a form. "New hires" and "Import history" are lists.
const isForm = (segment) => FORMS.has(split(segment)[0]) && !/^add[-_]?ons?$/i.test(segment) && !/[-_](\w+[^s]s|history|log|queue|status|business)$/i.test(segment);
// On a launchpad these say so anywhere in the name of an app: "#SalesOrder-quickCreate".
const STARTS = set("create upload copy");
const STARTS_TEXT = /^((mass|bulk|quick|fast) )?(create|post|upload|copy|import|add|enter)(?![-\w])(?!.* (history|log|queue|status)$)/i;
const FILES = set("export download print");
const FILE_TYPE = /\.(pdf|csv|xlsx?|zip|docx?|pptx?|ics|vcf|png|jpe?g|gif|svg|xml|json|txt|mp4|mp3|dmg|exe|pkg)$/i;
const FILE_FORMAT = /^(csv|xlsx?|pdf|xml|json|zip|print|download)$/i;
const PLANS = /^(pricing|trial|free[-_]trial|add[-_]?ons|upgrade([-_](plan|plans|now|account|subscription))?)$/i;
const HELP = set("help documentation academy changelog whats-new release-notes tutorials");
const HELP_HOST = /^(help|support|docs|academy|community|status|learn|knowledge|developers?|blog)\./i;
const COMMANDS = set("action act a do op oper operation perform cmd command method _method mode task event func function verb");
const FREE_TEXT = /^(q|query|search|name|title|label|text|return.*|redirect.*|next|back|continue|url)$/i;
const RISKY_TEXT = new RegExp("^(" + [
  "(delete|remove|disconnect|uninstall|deactivate|revoke|downgrade|unsubscribe|terminate)\\b", "empty (the |your )?(trash|bin|recycle)", "mark .*\\b(read|paid|done|complete|sent)\\b",
  "(send|approve|reject|publish|run|buy|purchase|pay|reset|restore)( now| all| more)?$", "cancel (my |your )?(plan|subscription|account)\\b",
  "(run|close|reopen|clear|start|stop|process|lock) (the |this |your |my )?(payroll|account|period|month|quarter|year|books?|cache|session)$", "back ?up now$", "(rebuild|re-?index|dismiss|save)\\b", "(connect|reconnect|authori[sz]e)$",
  "(suspend|unlink|rotate|reactivate|flush|migrate|acknowledge|synchroni[sz]e|finali[sz]e|roll ?over|roll back|release hold)\\b", "switch to\\b", "(go live|(opt|clock|punch) ?(in|out)|end (my |the )?trial)$", "(update|apply|renew|schedule|post|fulfil+) (now|all|updates?)$",
  "(run|execute|sync|start) (?!(history|rates?|page|here|sheets?|books?|log)\\b)\\w",
  "(e-?mail|send|text|message|notify|remind|call|archive|close|clear|approve|pay|reset|sync|run|mark|issue|assign)\\b.*\\ball\\b",
  "(e-?mail|text|notify|remind) (overdue|late|unpaid|customers?|clients?|statements?|invoices?|everyone|them)\\b", "(call|get|take|open|claim|serve) (the )?next\\b", "next (ticket|lead|call|case|customer|order|task|conversation|item|record)$",
  "assign to me\\b", "capture (the )?(payments?|funds)", "(close|end) (the |this )?(batch|day|shift|register|till|drawer)$", "write off\\b", "issue (the )?(invoices?|refunds?|credits?)$", "check (me )?(in|out)$",
].join("|") + ")", "i");

/**
 * Why a link must not be opened, or null when opening it only shows a screen.
 * `own` is the app's own host: an app can live at "support.example.com". `tile` marks a
 * tile of an SAP launchpad, and `app` a link that opens one of its apps.
 */
export function linkRisk({ href, text = "", area = "", app = false, tile = false }, own = "") {
  const u = parse(href);
  if (!u || !/^https?:$/.test(u.protocol)) return "not-a-page";
  const label = String(text).trim();
  const hashPath = /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, "") : "";
  const intent = app ? intentOf(u) : null;
  // A tile stays on the page that is open already, so only what follows "#" says what it does.
  const path = intent ? "" : decode(u.pathname + hashPath);
  if (SIGN_OUT.test((decode(u.pathname) + u.search + u.hash).replace(/([a-z])([A-Z])/g, "$1-$2")) || SIGN_OUT_TEXT.test(label)) return "sign-out";
  const segments = path.split(/[/?]/).filter(Boolean);
  const place = intent ? new URL("https://x.invalid/" + intent.inside.replace(/^\/+/, "")) : null;
  const anchor = hashPath || intent ? [] : decode(u.hash).split(/[#!/?]/).filter(Boolean); // "#invoices/delete/5"
  const words = segments.map((s) => split(s)[0] || "");
  // The address of a classic transaction does not say what it does, but its tile does.
  let reason = (app || tile) && (STARTS_TEXT.test(label) || isForm(label.replace(/\s+/g, "-"))) ? "opens-a-form" : null;
  // "Purchase" in a menu is the purchasing module. Anywhere else it may buy something.
  const module = area === "nav" && /^purchase$/i.test(label);
  if ((!module && RISKY_TEXT.test(label)) || LANGUAGE.test(path) || MOVES.test(path) || (segments.length > 1 && ACTS_LAST.has(segments.at(-1).toLowerCase())) || [...segments, ...anchor, ...(place ? decode(place.pathname).split("/") : [])].some((s) => acts(s) && !(module && /^purchase$/i.test(s)))) return "changes-data";
  // In a classic transaction of SAP an OK code presses a button.
  if (/okcode/i.test(decode(u.search + u.hash))) return "changes-data";
  if (intent) {
    // A tile opens the first screen of an app, so "#Payment-approve" shows a list and approves
    // nothing. "#Order-create" can save a draft as it opens.
    const verbs = split(intent.action);
    if (verbs.some((verb) => ALWAYS.has(verb))) return "changes-data";
    if (FORMS.has(verbs[0]) || verbs[0] === "post" || verbs.some((verb) => STARTS.has(verb)) || decode(place.pathname).split("/").some(isForm)) reason = "opens-a-form";
    for (const [name, value] of [...intent.params, ...place.searchParams]) if (STARTS.has(split(name)[0]) && !/^(|0|false|no|off)$/i.test(value)) reason = "opens-a-form"; // "?createMode=true"
  }
  for (const [raw, value] of [...u.searchParams, ...(intent ? [...intent.params, ...place.searchParams] : [])]) {
    // "?preferredMode=create" is a mode like any other.
    const name = intent ? split(raw).at(-1) || "" : raw.toLowerCase();
    const off = /^(|0|false|no|off)$/i.test(value);
    if (ONE_TIME.test(name) || (!off && name === "set") || /^mark_/.test(name) || (name === "archive" && /^(1|true|yes)$/i.test(value))) return "changes-data";
    if (ACTS_WHEN_ON.test(name) && /^(1|true|yes|now)$/i.test(value)) return "changes-data";
    if (!off && (ACTS.has(name) || ALWAYS.has(name) || (COMMANDS.has(name) && acts(value)))) return "changes-data";
    if (!FREE_TEXT.test(name) && value.length <= 60 && split(value).some((w) => ALWAYS.has(w))) return "changes-data";
    if (COMMANDS.has(name) && FORMS.has(split(value)[0])) reason ||= "opens-a-form";
    if ((!off && FILES.has(name)) || (/^(format|output|as|type)$/.test(name) && FILE_FORMAT.test(value))) reason ||= "download";
  }
  if (FILE_TYPE.test(u.pathname) || words.some((w) => FILES.has(w))) return "download";
  if (reason) return reason;
  if (segments.some(isForm)) return "opens-a-form";
  if (segments.some((s) => PLANS.test(s)) || /^(upgrade( now| plan| your plan)?$|see plans)/i.test(label)) return "not-in-plan";
  // "/docs" is the help pages in one app and the company's own documents in another.
  const docs = segments.some((s) => /^docs$/i.test(s)) && /\b(docs|documentation|help|guides?|api|support|learn|reference)\b/i.test(label);
  if ((u.host !== own && HELP_HOST.test(u.hostname)) || docs || segments.some((s) => HELP.has(s.toLowerCase()))) return "help";
  return null;
}
