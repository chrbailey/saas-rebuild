// Addresses: which app a page belongs to, one stable key per screen, and which
// links must never be opened. Pure functions; no browser APIs.
import { knownWord } from "./words.js";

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

/** One key per screen: no record numbers, account numbers, sorting, or paging. */
export function routeKey(url, accounts = new Set()) {
  const u = parse(url);
  if (!u) return "";
  let key = pathKey(u.pathname, accounts);
  const params = [];
  let record = false;
  for (const [name, value] of u.searchParams) {
    if (name === "rectype" && /^\d{1,6}$/.test(value)) params.push(`rectype=${value}`);
    else if (VIEW_PARAMS.has(name.toLowerCase()) && /^[a-z][a-z_-]{1,30}$/i.test(value)) params.push(`${name.toLowerCase()}=${value.toLowerCase()}`);
    else if (/^([a-z]+_?)?id$/i.test(name) && !OWNER_ID.test(name) && value) record = true;
  }
  const hash = u.hash.match(/^#!?(\/.*)$/);
  if (hash) {
    const inner = parse("https://x.invalid" + hash[1]);
    if (inner && inner.pathname !== "/") key = (key === "/" ? "/" : key) + "#" + pathKey(inner.pathname, accounts);
  }
  if (record) params.push(":id");
  return key + (params.length ? "?" + params.sort((a, b) => (a === ":id") - (b === ":id") || (a < b ? -1 : 1)).join("&") : "");
}

export const isRecordRoute = (key) => /(^|[/?&]):id(?=$|[/?&#])/.test(key);

const SIGN_OUT = /(^|[/_.-])(log[-_]?(out|off)|sign[-_]?(out|off)|end[-_]?session|change[-_]?role|switch[-_]?(user|account|role|company)|impersonate)/i;
// These verbs mean "act now" even in a longer name: /delete-all, /send-invoice.
const ACTS = new Set(("delete remove destroy erase purge disconnect uninstall deactivate revoke approve reject send resend rerun execute publish unpublish unarchive merge "
  + "void refund cancel restore reset enable disable activate launch resume submit trigger duplicate clone buy checkout unsubscribe decline confirm lock unlock toggle retry finalize").split(" "));
// These also start ordinary names (/pay-runs, /close-tasks), so they count only alone or as "run-now".
const ACTS_ALONE = /^(run|pay|charge|start|stop|pause|sync|convert|archive|subscribe|accept|complete|close|reopen|install|post|process|generate|purchase)([-_](all|now|selected|this|it))?$/i;
const acts = (segment) => ACTS.has(firstWord(segment)) || ACTS_ALONE.test(segment.replace(/\.\w+$/, ""));
const FORMS = new Set("new create add import edit compose upload copy invite".split(" "));
const FILES = new Set("export download print".split(" "));
const FILE_TYPE = /\.(pdf|csv|xlsx?|zip|docx?|pptx?|ics|vcf|png|jpe?g|gif|svg|xml|json|txt|mp4|mp3|dmg|exe|pkg)$/i;
const FILE_FORMAT = /^(csv|xlsx?|pdf|xml|json|zip|print|download)$/i;
const PLANS = new Set("pricing upgrade trial addons".split(" "));
const HELP = new Set("help docs documentation academy changelog whats-new release-notes tutorials".split(" "));
const HELP_HOST = /^(help|support|docs|academy|community|status|learn|knowledge|developers?|blog)\./i;
const COMMANDS = new Set("action act do op cmd command method _method task event".split(" "));
const RISKY_TEXT = /^(delete|remove|disconnect|uninstall|deactivate|revoke|send( now)?$|approve( all)?$|reject$|publish$|run( now)?$|pay now|buy|purchase|cancel (my |your )?(plan|subscription|account))/i;

const firstWord = (segment) => segment.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().split(/[-_.:]/)[0];

/** Why a link must not be opened, or null when opening it only shows a screen. */
export function linkRisk({ href, text = "" }) {
  const u = parse(href);
  if (!u || !/^https?:$/.test(u.protocol)) return "not-a-page";
  const label = String(text).trim();
  const hashPath = /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, "") : "";
  const path = decode(u.pathname + hashPath);
  if (SIGN_OUT.test(path) || SIGN_OUT.test(u.search) || /^(log|sign) ?(out|off)\b/i.test(label)) return "sign-out";
  const segments = path.split(/[/?]/).filter(Boolean);
  const words = segments.map(firstWord);
  if (RISKY_TEXT.test(label) || segments.some(acts)) return "changes-data";
  let reason = null;
  for (const [name, value] of u.searchParams) {
    const word = firstWord(value);
    if (ACTS.has(name.toLowerCase()) || (COMMANDS.has(name.toLowerCase()) && acts(value))) return "changes-data";
    if (COMMANDS.has(name.toLowerCase()) && FORMS.has(word)) reason ||= "opens-a-form";
    if (FILES.has(name.toLowerCase()) || (/^(format|output|as|type)$/i.test(name) && FILE_FORMAT.test(value))) reason ||= "download";
  }
  if (FILE_TYPE.test(u.pathname) || words.some((w) => FILES.has(w))) return "download";
  if (reason) return reason;
  if (segments.some((s, i) => FORMS.has(words[i]) && !/^add-?ons?$/i.test(s))) return "opens-a-form";
  if (words.some((w) => PLANS.has(w)) || /^(upgrade|see plans|buy)\b/i.test(label)) return "not-in-plan";
  if (HELP_HOST.test(u.hostname) || segments.some((s) => HELP.has(s.toLowerCase()))) return "help";
  return null;
}
