// What kind of screen this is. The kind decides what its record count can prove:
// invoices on a list were used; workflows on a list were only set up.
import { onLaunchpad } from "./routes.js";
import { TERMS, knownWord, safePath, splitHost } from "./words.js";

const has = (words) => new RegExp(`\\b(${words})\\b`, "i");
const RULES = [
  ["log", "report", has("audit|audit logs?|activity logs?|login history|change logs?|system logs?|event logs?|security history|execution logs?")],
  ["billing", "setting", has("billing|licen[sc]es?|seats|account usage|your plan|manage plan")],
  ["people", "setting", has("users|user management|team members|teammates|user accounts|roles|permission sets?|profiles and permissions")],
  ["integration", "integration", has("integrations?|connected apps?|connections|connectors?|webhooks?|api|api keys?|marketplace|app store|private apps?|installed apps?")],
  ["setup", "automation", has("workflows?|automations?|flows|sequences?|triggers?|macros?|playbooks?|cadences?|scheduled (jobs|scripts|tasks)|scripts?|assignment rules?|chatflows?|bots?|recurring")],
  ["report", "report", has("reports?|reporting|dashboards?|analytics|insights?|forecasts?|scorecards?|statistics|leaderboards?|kpis?")],
  ["setup", "form", has("forms|surveys?|landing pages|questionnaires?")],
  ["setup", "setting", has("templates?|snippets?|custom (fields|objects|properties)|layouts?|pipelines? (settings|stages)|tags|labels|saved (views|searches)|price (lists|books)|canned (replies|responses)|numbering|categories|segments?|lists|views")],
  // "Payments" is work done. "Payment methods" is a list someone set up once.
  ["setup", "setting", /\w (types?|methods?|policies|terms|titles|rooms|status(es)?|catalog(ue)?|calendars?|reasons?|stages|rules|codes|sources|levels|groups|teams)$|\b(e-?mail|bank|social|sending) (accounts|domains|addresses)$/i],
  ["settings", "setting", has("settings?|preferences?|configuration|setup|branding|notifications?|security|company (information|profile)|my profile|customi[sz]ation|data management|import|localization|currencies|taxes")],
  ["home", "screen", has("home|overview|getting started|welcome|start here")],
];

// Records of work that happened. A count of these is use.
const RECORDS = has("invoices?|estimates?|quotes?|quotations?|proposals?|orders?|sales|payments?|receipts?|refunds?|credit (notes?|memos?)|bills|expenses?|purchase orders?|requisitions?|vendors?|suppliers?|"
  + "customers?|contacts?|companies|accounts|clients?|leads?|prospects?|deals?|opportunities|cases?|tickets?|requests?|incidents?|conversations?|inbox|calls?|meetings?|appointments?|bookings?|reservations?|"
  + "projects?|tasks?|issues?|milestones?|timesheets?|time entries|time tracking|jobs?|work orders?|inspections?|visits?|"
  + "items|products?|inventory|stock|shipments?|deliveries|returns|transfers?|assets?|warehouses?|"
  + "employees?|applicants?|candidates?|time off|leave|payroll|pay runs?|reviews?|"
  + "journal entries|journals?|transactions?|deposits?|budgets?|contracts?|agreements?|documents?|files?|notes?|approvals?|leases?|properties|tenants?|members?|donations?|campaigns?|emails?|events?|subscriptions?");

// Lists that grow each time work is done, so a list with nothing new shows that the
// work stopped. A list of people, products, or contracts can stay the same for
// years and be needed every day.
const WORK = has("invoices?|estimates?|quotes?|quotations?|proposals?|orders?|sales|payments?|receipts?|refunds?|credit (notes?|memos?)|bills|expenses?|requisitions?|leads?|deals?|opportunities|cases?|tickets?|requests?|incidents?|conversations?|inbox|"
  + "calls?|meetings?|appointments?|bookings?|reservations?|tasks?|issues?|timesheets?|time entries|time tracking|jobs?|inspections?|visits?|shipments?|deliveries|returns|transfers?|"
  + "applicants?|candidates?|time off|leave|payroll|pay runs?|reviews?|journal entries|journals?|transactions?|deposits?|approvals?|donations?|campaigns?|emails?|events?");

// "billing.example.com/orders" holds orders, not billing settings.
const plainWords = (key) => splitHost(key)[1].replace(/[?#=&]/g, "/").split("/").filter((s) => s && !/^[:~]/.test(s)).join(" ").replace(/[-_.]/g, " ");

/** @returns {{type: string, kind: string}} kind uses the feature-inventory vocabulary. */
export function classifyRoute(label, key = "") {
  const path = plainWords(key);
  // The menu's own name is the better witness; the address settles the rest.
  for (const text of [label, path]) {
    if (!text) continue;
    const rule = RULES.find(([, , words]) => words.test(text));
    if (rule) return { type: rule[0], kind: rule[1] };
    if (RECORDS.test(text)) return { type: "data", kind: "screen" };
  }
  return { type: "other", kind: "screen" };
}

/** The same for a screen of a scan. All apps on a launchpad share the address before "#", so it says nothing about one of them. */
export function kindOf(label, key, params) {
  if (!onLaunchpad(key, params)) return classifyRoute(label, key);
  return key.includes("#") ? classifyRoute(label, key.slice(key.indexOf("#"))) : { type: "home", kind: "screen" };
}

/**
 * Is this a list of work done, by its name or else by its address? The last word
 * decides: "sales orders" are work, and "order contacts" are people.
 */
export function recordsWork(name, key = "") {
  for (const text of [name === NO_NAME ? "" : name, plainWords(key)]) {
    if (text && RECORDS.test(text)) return new RegExp(`(${WORK.source})$`, "i").test(text.replace(/\W*\b(list|lists|management|manager|overview|cent(er|re)|history|log|register|tracker|all|index|app|home|view)$/gi, "").trim());
  }
  return false;
}

// A queue is empty when the team is up to date, which is not the same as unused.
const QUEUE = new RegExp([
  "\\b(approvals?|queues?|inbox|outbox|backlog|triage|pending|awaiting|waiting|worklist|reconciliations?|review|due|overdue|to[- ]\\w+)\\b",
  "^(approve|pay|receive|ship|print|process|reconcile|match|fulfil+|enter|write|void|close|release|review|assign|pick|pack|post|import|run|adjust|apply|make|record|send|sign|submit|schedule|dispatch|convert|reorder|collect|confirm|issue|allocate|bill(?! payments?\\b)|invoice)\\s+\\w",
].join("|"), "i");
// Many apps hide what is done here, so "No tasks" can mean "all done". "No tasks yet" cannot.
const CLEARED = has("tasks?|to-?dos?|conversations?|messages?|chats?|requests?|alerts?|reminders?|activities|tickets?|cases?|issues?|incidents?|notifications?|follow-?ups?|work orders?|mail");
export const isQueue = (name, key = "") => [name === NO_NAME ? "" : name, plainWords(key), splitHost(key)[0].slice(2)].some((text) => QUEUE.test(text));
export const isCleared = (name, key = "") => isQueue(name, key) || [name === NO_NAME ? "" : name, plainWords(key)].some((text) => CLEARED.test(text));

const titled = (words) => words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** The last meaningful part of an address, as a name. */
export function nameFromKey(key) {
  const [host, rest] = splitHost(key);
  const segments = rest.split("?")[0].split(/[/#]/).filter((s) => s && !s.startsWith(":") && !/^(app|index|list|view|all|home|\d-\d+)$/.test(s));
  const last = safePath((rest.startsWith("/app/") ? "/app/" : "/") + (segments.at(-1) || host.slice(2) || "home")).split("/").pop();
  return last === ":x" ? NO_NAME : titled(last.replace(/\.\w+$/, "").split(/[-_]/)).slice(0, 60) || "Home";
}

export const NO_NAME = "Unnamed screen";
/** A menu label without its counter: "Inbox (12)" is "Inbox". Empty when it holds an address, a price, or a long number. */
export function tidy(label) {
  const text = String(label || "").replace(/\s+/g, " ").replace(/\s*[(\[]?\b\d[\d,]*\+?[)\]]?$/, "").trim();
  return text.length > 60 || /[@$€£]|\d{4,}/.test(text) ? "" : text;
}

/**
 * May the app's own words be kept? Only when every one is on the list, because
 * "Bill Frost" and "Siobhan O'Connor" each hold a listed word or letter.
 */
export function readsLikeAFeature(text) {
  const words = (String(text || "").replace(TERMS, "list").match(/\p{L}[\p{L}'’]*/gu) || []).map((word) => word.replace(/['’]s?$/, ""));
  return words.some((word) => word.length > 1) && words.every((word) => (word.length > 1 ? knownWord(word) : /^a$/i.test(word)));
}

/**
 * A screen's name: the app's own label, or else its address, or else nothing
 * until the admin says that the label is a feature.
 */
export function screenName(label, key) {
  const text = tidy(label);
  return readsLikeAFeature(text) ? text : nameFromKey(key);
}
