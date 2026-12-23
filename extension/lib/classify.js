// What kind of screen this is. The kind decides what its record count can prove:
// invoices on a list were used; workflows on a list were only set up.
import { knownWord, safePath } from "./words.js";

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

/** @returns {{type: string, kind: string}} kind uses the feature-inventory vocabulary. */
export function classifyRoute(label, key = "") {
  const path = key.replace(/[?#=&]/g, "/").split("/").filter((s) => s && !/^[:~]/.test(s)).join(" ").replace(/[-_.]/g, " ");
  // The menu's own name is the better witness; the address settles the rest.
  for (const text of [label, path]) {
    if (!text) continue;
    const rule = RULES.find(([, , words]) => words.test(text));
    if (rule) return { type: rule[0], kind: rule[1] };
    if (RECORDS.test(text)) return { type: "data", kind: "screen" };
  }
  return { type: "other", kind: "screen" };
}

const titled = (words) => words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** The last meaningful part of an address, as a name. */
export function nameFromKey(key) {
  const segments = key.split("?")[0].split(/[/#]/).filter((s) => s && !s.startsWith(":") && !/^(app|index|list|view|all|home|\d-\d+)$/.test(s));
  const last = safePath("/" + (segments.at(-1) || "home")).slice(1);
  return last === ":x" ? NO_NAME : titled(last.replace(/\.\w+$/, "").split(/[-_]/)).slice(0, 60) || "Home";
}

export const NO_NAME = "Unnamed screen";
/** A menu label without its counter: "Inbox (12)" is "Inbox". Empty when it holds an address, a price, or a long number. */
export function tidy(label) {
  const text = String(label || "").replace(/\s+/g, " ").replace(/\s*[(\[]?\b\d[\d,]*\+?[)\]]?$/, "").trim();
  return text.length > 60 || /[@$€£]|\d{4,}/.test(text) ? "" : text;
}

/**
 * A screen's name. The app's own label is kept when it has a listed word.
 * "Jane Smith" on the profile menu has none, so the address names the screen,
 * or nobody does until the admin says the label is a feature.
 */
export function screenName(label, key) {
  const text = tidy(label);
  return (text.match(/\p{L}+/gu) || []).some((w) => knownWord(w)) ? text : nameFromKey(key);
}
