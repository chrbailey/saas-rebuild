// Addresses: which app a page belongs to, one stable key per screen, and which
// links must never be opened. Pure functions; no browser APIs.
import { knownWord, maskKey } from "./words.js";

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

export function inScope(url, scope) {
  const u = parse(url);
  if (!u || !scope || u.protocol !== scope.protocol) return false;
  if (u.host === scope.host) return true;
  return Boolean(scope.domain) && (u.hostname === scope.domain || u.hostname.endsWith("." + scope.domain));
}

function decode(segment) {
  try { return decodeURIComponent(segment); } catch { return segment; }
}

function looksLikeId(segment) {
  if (/^\d-\d{1,9}$/.test(segment)) return false; // HubSpot object types: 0-1, 0-3, 2-1234567
  if (/^\d+$/.test(segment)) return true;
  if (/[@\s,:]/.test(segment) || segment.length > 60) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment)) return true;
  if (/1099/.test(segment)) return false; // the tax form, a real feature name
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
export const isSignIn = (key) => /^\/(.*\/)?(log[-_]?(in|out|off)|sign[-_]?(in|out|on|off|up)|sso|saml|oauth2?|authenticate|mfa|2fa|(forgot|reset)[-_]password)([/?#]|$)/i.test(key);

/** Segments that name the customer's account rather than a screen or record. */
export function accountIds(urls) {
  const before = new Map();
  const first = new Map();
  const paths = [...new Set(urls)].map(rawSegments).filter((s) => s.length);
  for (const segments of paths) {
    first.set(segments[0], (first.get(segments[0]) || 0) + 1);
    segments.forEach((segment, i) => {
      if (!looksLikeId(segment)) return;
      if (!before.has(segment)) before.set(segment, new Set());
      before.get(segment).add(segments[i - 1] ?? "");
    });
  }
  const found = new Set([...before].filter(([, contexts]) => contexts.size >= 4).map(([segment]) => segment));
  for (const [segment, count] of first) {
    const named = segment.split(/[-_.]/).every((part) => knownWord(part));
    if (count >= 5 && count >= paths.length * 0.8 && (looksLikeId(segment) || !named)) found.add(segment);
  }
  return found;
}

const VIEW_PARAMS = new Set(["view", "tab", "section", "type", "module", "report"]);
const OWNER_ID = /^(account|org|organization|tenant|portal|workspace|company|realm|client|user|session)_?id$/i;

function pathKey(path, accounts) {
  const segments = path.split("/").filter(Boolean).map(decode).map((segment) => {
    if (accounts.has(segment)) return ":account";
    return looksLikeId(segment) ? ":id" : segment.toLowerCase();
  });
  return "/" + segments.join("/");
}

/**
 * One key per screen: no record numbers, account numbers, sorting, or paging.
 * `params` names the parameters that tell screens at one address apart.
 */
export function routeKey(url, accounts = new Set(), params = {}) {
  const u = parse(url);
  if (!u) return "";
  let key = pathKey(u.pathname, accounts);
  const hash = u.hash.match(/^#!?(\/.*)$/);
  if (hash) {
    const inner = parse("https://x.invalid" + hash[1]);
    if (inner && inner.pathname !== "/") key = (key === "/" ? "/" : key) + "#" + pathKey(inner.pathname, accounts);
  }
  const told = params[maskKey(key)] || [];
  const kept = [];
  let record = false;
  for (const [raw, value] of u.searchParams) {
    const name = raw.toLowerCase();
    if (name === "rectype" && /^\d{1,6}$/.test(value)) kept.push(`rectype=${value}`);
    else if (VIEW_PARAMS.has(name) && /^[a-z][a-z_-]{1,30}$/i.test(value)) kept.push(`${name}=${value.toLowerCase()}`);
    else if (told.includes(name) && value && value.length <= 80) kept.push(`${name}=${value.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-")}`);
    else if (/^([a-z]+_?)?id$/i.test(name) && !OWNER_ID.test(name) && value) record = true;
  }
  if (record) kept.push(":id");
  return key + (kept.length ? "?" + kept.sort((a, b) => (a === ":id") - (b === ":id") || (a < b ? -1 : 1)).join("&") : "");
}

/** The key that is kept: routeKey() with every unlisted word replaced by a code. */
export const screenKey = (url, { accounts = [], params = {} } = {}) => maskKey(routeKey(url, new Set(accounts), params));

// Filters, sorting, paging, people, and bookkeeping never make a new screen.
const SAME_SCREEN = /^(status|state|sort.*|order|order_?by|dir|direction|filters?|q|query|search|date.*|from|to|since|until|period|range|lang.*|locale|theme|page_?(no|num|number|size)|per_?page|limit|offset|cursor|start|ref|referrer|source|src|whence|sc|ts?|v|utm_.*|return.*|redirect.*|next|back|continue|owner|assignee|user|email|contact|customer|.*(token|secret|session|csrf|xsrf|auth|signature|key))$/i;

/** Which parameters tell menu entries at one address apart, such as ?type= in NetSuite. */
export function learnParams(links, accounts, params = {}) {
  const groups = new Map();
  for (const { href, text, area } of links) {
    const u = parse(href);
    if (!u || area !== "nav" || !/\p{L}{2}/u.test(text) || /^(next|prev(ious)?|first|last)\b/i.test(text)) continue;
    const path = maskKey(routeKey(href, accounts).split("?")[0]);
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push({ text, values: new Map([...u.searchParams].map(([name, value]) => [name.toLowerCase(), value])) });
  }
  const learned = { ...params };
  for (const [path, entries] of groups) {
    if (new Set(entries.map((e) => e.text)).size < 2) continue;
    const names = [...new Set(entries.flatMap((e) => [...e.values.keys()]))].filter((name) => /^[a-z][\w.-]{0,39}$/.test(name) && !SAME_SCREEN.test(name) && !/^([a-z]+_?)?id$/.test(name)
      && new Set(entries.map((e) => e.values.get(name) || "")).size > 1);
    if (names.length) learned[path] = [...new Set([...(learned[path] || []), ...names])];
  }
  return learned;
}

export const isRecordRoute = (key) => /(^|[/?&]):id(?=$|[/?&#])/.test(key);

// "deleteUser", "bulk_delete", and "bulk-delete" all split into the same words.
const split = (text) => text.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const set = (text) => new Set(text.split(/\s+/));

const SIGN_OUT = /(logout|logoff|signout|(^|[^a-z])(log[-_]out|log[-_]off|sign[-_]?out|sign[-_]?off|end[-_]?session|change[-_]?role|switch[-_]?(user|account|role|company|workspace|org|organi[sz]ation|team)|leave[-_](account|workspace|company|org|organi[sz]ation|team|session)|impersonate|masquerade|sudo|(log|sign)[-_]?in[-_]?as))([^a-z]|$)/i;
const SIGN_OUT_TEXT = /^((log|sign) ?(me )?(out|off)\b|(exit|quit)$|(leave|switch) (this |my )?(account|workspace|company|organi[sz]ation|team|session|user|role)\b|(log|sign) ?in as\b|impersonate\b)/i;
// These verbs mean "act now" wherever they stand: /invoices/bulk-delete, ?operation=delete.
const ALWAYS = set("delete remove destroy erase purge wipe discard terminate disconnect uninstall deactivate revoke downgrade unpublish unsubscribe");
// These mean it when they come first, even in a longer name: /send-invoice.
const ACTS = set("approve reject send resend rerun execute publish unarchive merge void refund cancel restore reset enable disable activate launch resume submit trigger duplicate clone buy checkout decline confirm lock unlock toggle retry finalize rebuild reindex reprocess regenerate recalculate dismiss runnow");
// These also start ordinary names (/pay-runs, /close-tasks), so they count only alone or as "run-now".
const ACTS_ALONE = /^(run|pay|charge|start|stop|pause|sync|convert|archive|subscribe|accept|complete|close|reopen|install|post|process|generate|purchase|empty|clear)([-_](all|now|selected|this|it))?$/i;
// A one-time token is only needed by an address that does something.
const ONE_TIME = /^(_?csrf\w*|_?xsrf\w*|atl_token|authenticity_token|_?wpnonce|nonce|sesskey|form_key)$/i;
// "Close period" changes the books. "Close tasks" is a list.
const ACTS_ON = /^(run|close|reopen|clear|reset|start|stop|process|lock)-(payroll|accounts?|periods?|month|quarter|year|books?|cache|data|session|import|export|sync)$/;
// With "all" or "bulk" in the same name they act on many records at once: /email-all, /mass-update.
const ACTS_ON_ALL = set("read email mail message notify remind call text mark empty clear archive close run pay charge start stop pause sync convert accept complete reopen post process generate assign reassign move copy update edit import");

function acts(segment) {
  const words = split(segment.replace(/\.\w+$/, ""));
  const [first, second] = words;
  if (!first) return false;
  return words.some((w) => ALWAYS.has(w)) || (first === "set" && second !== "up") || segment.toLowerCase() === "now" || ACTS_ON.test(words.join("-")) || ACTS.has(first) || ACTS_ALONE.test(segment.replace(/\.\w+$/, "")) || (words.length > 1 && (first === "mark" || first === "empty"))
    || (words.includes("all") && ACTS_ON_ALL.has(first)) || (/^(bulk|mass)$/.test(first) && (ACTS_ON_ALL.has(second) || ACTS.has(second)));
}
const FORMS = set("new create add import edit compose upload copy invite");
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
  "(run|execute|sync|start) (?!(history|rates?|page|here|sheets?|books?|log)\\b)\\w",
  "(e-?mail|send|text|message|notify|remind|call|archive|close|clear|approve|pay|reset|sync|run|mark)\\b.*\\ball\\b",
].join("|") + ")", "i");

/** Why a link must not be opened, or null when opening it only shows a screen. */
export function linkRisk({ href, text = "" }) {
  const u = parse(href);
  if (!u || !/^https?:$/.test(u.protocol)) return "not-a-page";
  const label = String(text).trim();
  const hashPath = /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, "") : "";
  const path = decode(u.pathname + hashPath);
  if (SIGN_OUT.test((decode(u.pathname) + u.search + u.hash).replace(/([a-z])([A-Z])/g, "$1-$2")) || SIGN_OUT_TEXT.test(label)) return "sign-out";
  const segments = path.split(/[/?]/).filter(Boolean);
  const anchor = hashPath ? [] : decode(u.hash).split(/[#!/?]/).filter(Boolean); // "#invoices/delete/5"
  const words = segments.map((s) => split(s)[0] || "");
  if (RISKY_TEXT.test(label) || [...segments, ...anchor].some(acts)) return "changes-data";
  let reason = null;
  for (const [raw, value] of u.searchParams) {
    const name = raw.toLowerCase();
    const off = /^(|0|false|no|off)$/i.test(value);
    if (ONE_TIME.test(name) || (!off && name === "set")) return "changes-data";
    if (!off && (ACTS.has(name) || ALWAYS.has(name) || (COMMANDS.has(name) && acts(value)))) return "changes-data";
    if (!FREE_TEXT.test(name) && value.length <= 60 && split(value).some((w) => ALWAYS.has(w))) return "changes-data";
    if (COMMANDS.has(name) && FORMS.has(split(value)[0])) reason ||= "opens-a-form";
    if ((!off && FILES.has(name)) || (/^(format|output|as|type)$/.test(name) && FILE_FORMAT.test(value))) reason ||= "download";
  }
  if (FILE_TYPE.test(u.pathname) || words.some((w) => FILES.has(w))) return "download";
  if (reason) return reason;
  if (segments.some((s, i) => FORMS.has(words[i]) && !/^add[-_]?ons?$/i.test(s))) return "opens-a-form";
  if (segments.some((s) => PLANS.test(s)) || /^(upgrade( now| plan| your plan)?$|see plans)/i.test(label)) return "not-in-plan";
  // "/docs" is the help pages in one app and the company's own documents in another.
  const docs = segments.some((s) => /^docs$/i.test(s)) && /\b(docs|documentation|help|guides?|api|support|learn|reference)\b/i.test(label);
  if (HELP_HOST.test(u.hostname) || docs || segments.some((s) => HELP.has(s.toLowerCase()))) return "help";
  return null;
}
