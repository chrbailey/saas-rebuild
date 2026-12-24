// From used features to whole jobs, each with one end-to-end target.
// Fixed rules, so the same evidence always gives the same advice.

const has = (words) => new RegExp(`\\b(${words})\\b`, "i");

// Order matters: the first job whose words fit takes the feature. Inside a job,
// `flow` puts the steps in the order the work happens.
const JOBS = [
  { id: "people-and-access", name: "People and access", match: has("roles?|permissions?|user management"), flow: [] },
  { id: "hire-to-pay", name: "Hire to pay", match: has("employees?|payroll|pay ?runs?|timesheets?|time off|leave|applicants?|candidates?|recruit\\w*|onboarding|benefits|attendance|shifts?|payslips?"),
    flow: ["applicant|candidate|recruit", "onboarding", "employee", "shift|attendance|timesheet|leave|time off", "payroll|pay ?run|payslip"] },
  { id: "purchase-to-payment", name: "Purchase to payment", match: has("vendors?|suppliers?|purchase|purchasing|bills?|expenses?|requisitions?|reimbursements?|vendpymt|vendbill"),
    flow: ["vendor|supplier", "requisition", "purchase", "bill", "expense|reimbursement", "pay"] },
  { id: "lease-to-renewal", name: "Lease to renewal", match: has("leases?|lease abstracts?|tenants?|rentals?|rent roll|properties|units"), flow: ["propert|unit", "tenant", "lease", "rent"] },
  { id: "quote-to-payment", name: "Quote to payment", match: has("quotes?|quotations?|estimates?|proposals?|sales orders?|orders?|invoic\\w*|payments?|refunds?|credit (notes?|memos?)|subscriptions?|billing schedules?|dunning|contracts?|agreements?|custinvc|salesord"),
    flow: ["quote|quotation|estimate|proposal", "contract|agreement", "order|salesord", "invoice|custinvc|billing|overdue|dunning|reminder", "refund|credit", "payment"] },
  { id: "close-the-books", name: "Close the books", match: has("journals?|journal entries|ledger|accounts chart|chart of accounts|bank\\w*|reconcil\\w*|budgets?|tax\\w*|deposits?|depreciation|fixed assets?|financial\\w*|trial balance|1099"),
    flow: ["chart|ledger", "bank|deposit", "journal", "asset|depreciation", "reconcil", "tax|1099", "budget|financial"] },
  { id: "stock-to-delivery", name: "Stock to delivery", match: has("inventory|stock\\w*|items?|products?|warehouses?|shipments?|shipping|deliver\\w*|receiving|returns|transfers?|picking|packing|fulfil\\w*|lots?|serial"),
    flow: ["item|product", "receiv", "inventory|stock|lot|warehouse|transfer", "pick|pack|fulfil", "ship|deliver", "return"] },
  { id: "request-to-resolved", name: "Service request to resolved", match: has("tickets?|cases?|help ?desk|support|incidents?|requests?|knowledge|live ?chat|chats?|conversations?|inbox|sla|feedback|surveys?|satisfaction"),
    flow: ["inbox|chat|conversation|request", "ticket|case|incident|desk|support", "knowledge", "sla", "feedback|survey|satisfaction"] },
  { id: "attract-to-lead", name: "Attract to lead", match: has("campaigns?|marketing|landing|forms?|social|ads|newsletters?|segments?|audiences?|email blasts?|webinars?|seo|blog|website|lists?"),
    flow: ["segment|audience|list", "campaign|marketing|email|newsletter", "social|ads|seo|blog", "landing|website|webinar", "form"] },
  { id: "lead-to-deal", name: "Lead to signed deal", match: has("leads?|prospects?|contacts?|companies|customers?|clients?|accounts|deals?|opportunit\\w*|pipelines?|calls?|meetings?|appointments?|bookings?|sequences?|forecasts?|playbooks?"),
    flow: ["lead|prospect", "contact|compan|customer|client|account", "call|meeting|appointment|booking|sequence", "deal|opportunit|pipeline|playbook", "forecast"] },
  { id: "plan-to-done", name: "Plan to done", match: has("projects?|tasks?|issues?|milestones?|boards?|sprints?|work ?orders?|jobs?|inspections?|visits?|schedules?|calendar|resources?|time (entries|tracking)|roadmaps?"),
    flow: ["project|roadmap", "schedule|calendar|resource", "task|issue|board|sprint|milestone|order|job|visit", "time", "inspection"] },
  { id: "write-to-approved", name: "Write to approved", match: has("documents?|files?|approvals?|signatures?|e-?sign\\w*|templates?|notes?|wiki|pages?"), flow: ["template", "document|file|note|wiki|page", "approval", "sign"] },
  { id: "see-how-we-are-doing", name: "See how we are doing", match: has("reports?|reporting|dashboards?|analytics|insights?|scorecards?|kpis?|goals?|statistics|leaderboards?"), flow: ["dashboard|kpi|goal|scorecard", "report|analytics|insight"] },
];
const OTHER = { id: "other-work", name: "Other work", flow: [] };

// Moving money, filing tax, paying staff, and signing need a provider that carries the duty.
const SPECIALIST = has("payments?|payroll|pay ?runs?|payslips?|tax\\w*|1099|bank\\w*|deposits?|refunds?|signatures?|e-?sign\\w*|journals?|journal entries|ledger|reconcil\\w*|vendpymt");
const AUTOMATION = has("workflows?|automations?|reminders?|sequences?|recurring|sync|triggers?|scheduled|alerts?|approvals?|assignment rules?|macros?|flows");
const SKILL = has("reports?|reporting|dashboards?|analytics|insights?|templates?|snippets?|knowledge|proposals?|newsletters?|blog|notes?|forecasts?|scorecards?|surveys?|feedback|abstracts?|playbooks?");

export function targetFor(row) {
  const text = row.name;
  if (row.feature.kind === "automation" || (AUTOMATION.test(text) && !/^approvals?$/i.test(text))) return "automation";
  if (SPECIALIST.test(text)) return "specialist";
  if (row.feature.kind === "report" || SKILL.test(text)) return "skill";
  return "app";
}

export const TARGETS = {
  app: "Small app", automation: "Automation", skill: "Claude skill", specialist: "Specialist provider",
};

const words = (key) => key.replace(/[^a-zA-Z]+/g, " ");
function jobFor(row) {
  return JOBS.find((job) => job.match.test(row.name)) || JOBS.find((job) => job.match.test(row.group || "")) || JOBS.find((job) => job.match.test(words(row.key))) || OTHER;
}

function listing(names) {
  const lower = names.map((n) => (/^[A-Z][a-z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n));
  return lower.length < 2 ? lower[0] || "" : `${lower.slice(0, -1).join(", ")} and ${lower.at(-1)}`;
}

function recommend(steps) {
  const by = (target) => steps.filter((s) => s.target === target).map((s) => s.name);
  const parts = [];
  if (by("app").length) parts.push(`One small app for ${listing(by("app"))}, on one shared database.`);
  if (by("automation").length) parts.push(`Run ${listing(by("automation"))} as automations, without a screen.`);
  if (by("skill").length) parts.push(`A Claude skill for ${listing(by("skill"))}, working from the same data.`);
  if (by("specialist").length) parts.push(`Keep a specialist provider for ${listing(by("specialist"))} and connect it.`);
  return parts.join(" ");
}

const NEEDED = ["stops", "slows"];
const names = (rows) => rows.map((r) => r.name);

/**
 * Whole jobs, start to finish, with what still blocks each one. Only a person's
 * "fine without it" leaves a feature out. An idle one that work needs has to be
 * settled first, because the scan and the person do not agree.
 */
export function buildJobs(rows) {
  const jobs = new Map();
  for (const row of rows) {
    if (!["used", "idle", "unknown"].includes(row.bucket)) continue;
    const job = jobFor(row);
    if (!jobs.has(job.id)) jobs.set(job.id, { id: job.id, name: job.name, flow: job.flow, used: [], idle: [], unknown: [] });
    jobs.get(job.id)[row.bucket].push(row);
  }
  const place = (job, row) => {
    const at = job.flow.findIndex((stage) => new RegExp(`(${stage})`, "i").test(row.name));
    return at < 0 ? job.flow.length : at;
  };
  return [...jobs.values()].map((job) => {
    const steps = job.used.filter((row) => row.answer !== "fine").map((row) => ({ key: row.key, name: row.name, usage: row.feature.usage, target: targetFor(row), answer: row.answer, at: place(job, row) }))
      .sort((a, b) => a.at - b.at).map(({ at, ...step }) => step);
    const needed = job.idle.filter((row) => NEEDED.includes(row.answer)).map(({ name, answer }) => ({ name, answer }));
    const open = job.idle.filter((row) => !row.answer);
    const unanswered = steps.filter((s) => !s.answer).length + open.length;
    return {
      id: job.id, name: job.name, steps,
      recommendation: steps.length ? recommend(steps) : "The scan saw no use of this job, but you said that work needs it. Find out how it is done now before you plan its replacement.",
      leaveOut: names(job.idle.filter((row) => row.answer === "fine")), unneeded: names(job.used.filter((row) => row.answer === "fine")),
      needed, open: names(open), check: names(job.unknown),
      unanswered, ready: unanswered + needed.length + job.unknown.length === 0,
    };
  }).filter((job) => job.steps.length || job.needed.length).sort((a, b) => (a.id === "other-work") - (b.id === "other-work") || b.steps.length - a.steps.length);
}

// Links in a menu that were left closed on purpose may still be features in use.
const LEFT_CLOSED = ["changes-data", "leaves-the-app"];

/**
 * Things to stop paying for: whole modules that are idle and that a person said
 * nobody needs, and empty seats. `confirm` holds idle modules still to be answered.
 * A module counts only when the scan is finished and saw all of it, also the pages
 * linked inside it and those at addresses below it.
 */
export function cancelCandidates(rows, seats, scan = {}) {
  const group = new Map(rows.map((row) => [row.key, row.group]));
  const within = scan.within || {};
  // Staff files hold "/@x" for every address whose name is not kept, so all of those count as one.
  const head = (key) => key.replace(/^\/@~\w+/, "/@x").split(/[/?#]/).filter((part) => part && !part.startsWith(":"))[0];
  /** The modules a page belongs to: its own in the menu, or those of the pages that link to it. */
  const linked = (key, seen = new Set()) => {
    if (seen.has(key)) return [];
    seen.add(key);
    return group.get(key) ? [group.get(key)] : (within[key] || []).flatMap((parent) => linked(parent, seen));
  };
  /** Staff can open "/tickets/board" where the scan only saw "/tickets". */
  const modulesOf = (key) => {
    const found = linked(key);
    return found.length ? found : rows.filter((row) => row.group && head(row.key) === head(key)).map((row) => row.group);
  };
  const groups = new Map();
  for (const row of rows) {
    if (!["used", "idle", "unknown"].includes(row.bucket)) continue;
    for (const name of new Set(modulesOf(row.key))) groups.set(name, [...(groups.get(name) || []), row]);
  }
  const waiting = (scan.status && scan.status !== "done") || (scan.queue || []).length > 0;
  const shut = new Set([
    ...(scan.partGroups || []), ...LEFT_CLOSED.flatMap((reason) => (scan.skipped?.[reason] || []).map((item) => item.group)),
    ...[scan.over, scan.asked].flatMap((left) => Object.entries(left || {}).flatMap(([key, item]) => [item.group, ...modulesOf(key)])),
    ...Object.keys(scan.lost || {}).flatMap(modulesOf),
  ].filter(Boolean));
  const cancel = [];
  const confirm = [];
  for (const [name, members] of waiting ? [] : groups) {
    if (shut.has(name) || members.length < 2 || !members.every((r) => r.bucket === "idle" && (r.answer || "fine") === "fine")) continue;
    if (members.every((r) => r.answer)) cancel.push({ what: name, basis: `The scan saw no use of any screen in this part, and you said nobody needs them: ${listing(members.map((r) => r.name))}.` });
    else confirm.push(name);
  }
  const spare = Math.max(0, ...seats.map((s) => s.total - s.used));
  if (spare > 0) cancel.push({ what: `${spare} unused seat${spare === 1 ? "" : "s"}`, basis: "The billing page shows more seats paid for than assigned." });
  return { cancel, confirm };
}
