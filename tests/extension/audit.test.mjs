import assert from "node:assert/strict";
import test from "node:test";
import { buildAudit } from "../../extension/lib/evidence.js";
import { mergeUsage } from "../../extension/lib/recording.js";
import { dates, lastRun, list, page, scanOf } from "./helpers.mjs";

const one = (p, options = {}, scan = {}) => {
  const audit = buildAudit({ scan: scanOf([p], scan), usage: null, answers: {}, ...options });
  return audit.rows.find((r) => r.key === p.key);
};

test("a list of work done proves use, and its dates give how often", () => {
  const row = one(page("Invoices", "/invoices", { tables: [list(1204, 25, dates("2026-12-22", "2026-11-30", 18))] }));
  assert.equal(row.bucket, "used");
  assert.equal(row.feature.usage, "daily");
  assert.equal(row.feature.observed_signals.record_count, 1204);
  assert.equal(one(page("Orders", "/orders", { tables: [list(40, 40)] })).feature.usage, "rare");
});

test("a list of set-up items does not prove use", () => {
  const row = one(page("Workflows", "/workflows", { tables: [list(12, 12, dates("2026-12-01", "2026-01-01", 9))] }));
  assert.equal(row.bucket, "unknown");
  assert.equal(row.feature.usage, "unknown");
  assert.match(row.because, /12 set up/);
  const ran = one(page("Workflows", "/workflows", { tables: [list(12, 12, lastRun(3, 9, "2026-12-20"))] }));
  assert.equal(ran.bucket, "used");
  assert.match(ran.because, /9 of 12 never ran/);
});

test("'never' needs the whole life of the account", () => {
  const empty = page("Quotes", "/quotes", { tables: [list(0, 0)], empty: true });
  assert.equal(one(empty).feature.usage, "never");
  assert.equal(one(empty).bucket, "idle");
  assert.equal(one({ ...empty, filtered: "a filter is on" }).feature.usage, "unknown");
  assert.equal(one(empty, {}, { since: null }).feature.usage, "unknown");
  assert.equal(one(empty, {}, { since: "2026-06-01" }).feature.usage, "unknown");
  assert.equal(one({ ...empty, hidden: true, settled: false }).feature.usage, "unknown");
  const never = page("Workflows", "/workflows", { tables: [list(5, 5, lastRun(0, 5, null))] });
  assert.equal(one(never).feature.usage, "never");
  assert.equal(one({ ...never, tables: [list(null, 5, lastRun(0, 5, null))] }).feature.usage, "unknown", "the page does not say the list is complete");
  assert.equal(one({ ...never, tables: [list(50, 5, lastRun(0, 5, null))] }).feature.usage, "unknown", "only part of the list was on screen");
  assert.equal(one({ ...never, tables: [list(5, 5, lastRun(0, 0, null, { never: 5 }))] }).feature.usage, "unknown", "a blank is not 'never'");
});

test("the vendor's sample records are not use", () => {
  assert.equal(one(page("Contacts", "/contacts", { tables: [{ ...list(2, 2), samples: 2 }] })).bucket, "unknown");
  assert.equal(one(page("Contacts", "/contacts", { tables: [{ ...list(null, 2), samples: 2 }] })).bucket, "unknown");
  assert.equal(one(page("Contacts", "/contacts", { tables: [{ ...list(3, 3), samples: 2 }] })).bucket, "used");
});

test("records with nothing new for over a year are idle, but not called never used", () => {
  const row = one(page("Quotes", "/quotes", { tables: [list(240, 25, dates("2023-05-04", "2022-01-01", 20))] }));
  assert.equal(row.bucket, "idle");
  assert.equal(row.feature.usage, "unknown");
  assert.equal(row.feature.verdict, "DEFER");
  assert.match(row.because, /nothing new since/i);
  const partial = one(page("Quotes", "/quotes", { tables: [list(240, 25, dates("2023-05-04", "2022-01-01", 20, { newestFirst: false }))] }));
  assert.equal(partial.bucket, "unknown", "newer rows may be on another page");
  assert.match(partial.because, /could be newer/);
});

test("old dates under a heading the scan does not know are told, not passed over", () => {
  const old = { ...list(20, 20), freshest: "2023-12-20", otherDate: "2023-12-20" };
  const row = one(page("Invoices", "/invoices", { tables: [old] }));
  assert.equal(row.bucket, "unknown");
  assert.match(row.because, /newest date in this list is Dec 20, 2023/);
  assert.equal(one(page("Invoices", "/invoices", { tables: [{ ...old, freshest: "2026-12-01" }] })).bucket, "used");
  assert.equal(one(page("Invoices", "/invoices", { tables: [{ ...old, otherDate: null }] })).bucket, "used", "a date in a title is not a date of the list");
  assert.equal(one(page("Customers", "/customers", { tables: [old] })).bucket, "used", "old dates are normal on a list of people");
});

test("an unfamiliar list counts as use only when its dates spread over time", () => {
  assert.equal(one(page("Abstracts", "/abstracts", { tables: [list(80, 25)] })).bucket, "unknown");
  assert.equal(one(page("Abstracts", "/abstracts", { tables: [list(80, 25, dates("2026-12-20", "2026-10-01", 12))] })).bucket, "used");
});

function usageFile(code, screens, extra = {}) {
  return { type: "saas-rebuild/usage-file", version: 1, app: "app.example.com", code, role: "Finance", from: "2026-12-01", to: "2026-12-21", screens, ...extra };
}
const days = (n) => Array.from({ length: n }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

test("counted use settles what a scan cannot; no counted use settles nothing", () => {
  const usage = mergeUsage([usageFile("aaaaaaaa", { "/reports": { opens: 30, days: days(12), actions: { "Export CSV": 4 } } }), usageFile("bbbbbbbb", { "/reports": { opens: 3, days: days(2), actions: {} } })]);
  const audit = buildAudit({ scan: scanOf([page("Reports", "/reports"), page("Forecast", "/forecast")]), usage, answers: {} });
  const [reports, forecast] = audit.rows;
  assert.equal(reports.bucket, "used");
  assert.equal(reports.feature.usage, "daily");
  assert.match(reports.because, /2 of 2 people/);
  assert.equal(forecast.bucket, "unknown");
  assert.match(forecast.because, /not opened by the 2 people/i);
});

test("a screen staff use but the scan missed is added", () => {
  const usage = mergeUsage([usageFile("aaaaaaaa", { "/payroll/calendar": { opens: 9, days: days(4), actions: {} }, "/orders/:id": { opens: 40, days: days(15), actions: {} } })]);
  const audit = buildAudit({ scan: scanOf([page("Orders", "/orders")]), usage, answers: {} });
  assert.deepEqual(audit.rows.map((r) => [r.name, r.bucket]), [["Orders", "used"], ["Payroll calendar", "used"]]);
});

test("a screen that was left closed keeps the name of its link when staff use it", () => {
  const log = (...keys) => mergeUsage([{ code: "a", role: "Other", from: "2026-12-01", to: "2026-12-20", counted: [{ from: "2026-12-01", to: "2026-12-20" }], screens: Object.fromEntries(keys.map((key) => [key, { opens: 2, days: ["2026-12-02"], actions: {} }])) }]);
  const closed = (label, path, group = "") => ({ "opens-a-form": [{ label, path, group }] });
  const row = (key, skipped) => buildAudit({ scan: scanOf([page("Invoices", "/invoices")], { skipped }), usage: log(key) }).rows.find((r) => r.key === key);
  const tile = row("/flp#/purchase-order-create", closed("Create purchase order", "/flp#/purchase-order-create", "Purchasing"));
  assert.deepEqual([tile.name, tile.group, tile.bucket], ["Create purchase order", "Purchasing", "used"]);
  assert.equal(row("/invoices/new", closed("New", "/invoices/new")).name, "Invoices new", "one word says less than the address");
  assert.equal(row("/quotes/new", closed("New … quote", "/quotes/new")).name, "Quotes new");
});

test("a person's answer decides keep and drop", () => {
  const pages = [page("Invoices", "/invoices", { tables: [list(90, 25)] }), page("Quotes", "/quotes", { tables: [list(0, 0)], empty: true })];
  const before = buildAudit({ scan: scanOf(pages), usage: null, answers: {} });
  assert.deepEqual(before.rows.map((r) => r.feature.verdict), [undefined, undefined]);
  const after = buildAudit({ scan: scanOf(pages), usage: null, answers: { "/invoices": "stops", "/quotes": "fine" } });
  assert.deepEqual(after.rows.map((r) => r.feature.verdict), ["KEEP", "DROP"]);
  assert.equal(after.interviews.length, 2);
  const needed = buildAudit({ scan: scanOf(pages), usage: null, answers: { "/quotes": "stops" } });
  assert.notEqual(needed.rows[1].feature.verdict, "DROP");
  const slows = buildAudit({ scan: scanOf(pages), usage: null, answers: { "/quotes": "slows" } });
  assert.notEqual(slows.rows[1].feature.verdict, "DROP", "someone still leans on it");
});

test("used features become whole jobs with one target each", () => {
  const recent = () => list(500, 25, dates("2026-12-22", "2026-11-30", 18));
  const pages = [
    page("Invoices", "/invoices", { tables: [recent()] }), page("Quotes", "/quotes", { tables: [recent()] }), page("Sales orders", "/orders", { tables: [recent()] }),
    page("Payments", "/payments", { tables: [recent()] }), page("Overdue reminders workflow", "/workflows/overdue-invoice", { tables: [list(1, 1, lastRun(1, 0, "2026-12-20"))] }),
    page("Employees", "/employees", { tables: [recent()] }), page("Custom widgets", "/widgets"),
  ];
  const audit = buildAudit({ scan: scanOf(pages), usage: null, answers: {} });
  const cash = audit.jobs.find((j) => j.id === "quote-to-payment");
  assert.deepEqual(cash.steps.map((s) => s.name), ["Quotes", "Sales orders", "Invoices", "Overdue reminders workflow", "Payments"]);
  assert.deepEqual(cash.steps.map((s) => s.target), ["app", "app", "app", "automation", "specialist"]);
  assert.match(cash.recommendation, /quotes, sales orders and invoices/i);
  assert.match(cash.recommendation, /payments/i);
  assert.equal(cash.ready, false);
  assert.ok(audit.jobs.find((j) => j.id === "hire-to-pay"));
});

test("the answers decide what a job leaves out, and what it still has to settle", () => {
  const recent = () => list(500, 25, dates("2026-12-22", "2026-11-30", 18));
  const pages = [page("Invoices", "/invoices", { tables: [recent()] }), page("Payments", "/payments", { tables: [recent()] }), page("Quotes", "/quotes", { tables: [list(0, 0)], empty: true })];
  const job = (quotes, payments = "stops") => buildAudit({ scan: scanOf(pages), answers: { "/invoices": "stops", ...(payments && { "/payments": payments }), ...(quotes && { "/quotes": quotes }) } }).jobs[0];
  const short = (j) => ({ steps: j.steps.map((s) => s.name), leaveOut: j.leaveOut, unneeded: j.unneeded, needed: j.needed.map((n) => n.name), unanswered: j.unanswered, ready: j.ready });
  const both = { steps: ["Invoices", "Payments"], leaveOut: [], unneeded: [], needed: [], unanswered: 0, ready: false };
  assert.deepEqual(short(job("fine")), { ...both, leaveOut: ["Quotes"], ready: true });
  for (const answer of ["stops", "slows"]) assert.deepEqual(short(job(answer)), { ...both, needed: ["Quotes"] }, answer);
  assert.deepEqual(short(job()), { ...both, unanswered: 1 }, "idle is not a reason to leave it out before someone says so");
  assert.deepEqual(short(job("fine", "fine")), { ...both, steps: ["Invoices"], leaveOut: ["Quotes"], unneeded: ["Payments"], ready: true }, "used, but nobody needs it");
  assert.doesNotMatch(job("fine", "fine").recommendation, /payments/i);
});

test("an idle job that work needs is kept, and one that nobody needs is not", () => {
  const jobs = (answer) => buildAudit({ scan: scanOf([page("Payroll", "/payroll", { tables: [list(0, 0)], empty: true })]), answers: answer ? { "/payroll": answer } : {} }).jobs;
  assert.deepEqual(jobs("fine"), []);
  assert.deepEqual(jobs(), []);
  const [job] = jobs("stops");
  assert.deepEqual([job.id, job.steps, job.needed.map((n) => n.name), job.ready], ["hire-to-pay", [], ["Payroll"], false]);
  assert.match(job.recommendation, /no use/i);
});

test("what could be cancelled is only what is idle with nothing left to check", () => {
  const quiet = (name, key, group) => page(name, key, { group, tables: [list(0, 0)], empty: true });
  const audit = buildAudit({ scan: scanOf([
    quiet("Campaigns", "/campaigns", "Marketing"), quiet("Contacts", "/contacts", "Marketing"),
    quiet("Tickets", "/tickets", "Service"), page("Conversations", "/chat", { group: "Service" }),
    page("Billing", "/settings/billing", { seats: [{ used: 4, total: 10 }] }),
    page("Users", "/settings/users", { tables: [list(10, 10, lastRun(7, 3, "2026-12-20", { header: "Last login", stale90: 2 }))] }),
  ]), usage: null, answers: {} });
  assert.deepEqual(audit.cancel.map((c) => c.what), ["6 unused seats"], "a module needs a person's word first");
  const say = (marketing) => buildAudit({ scan: scanOf([quiet("Campaigns", "/campaigns", "Marketing"), quiet("Contacts", "/contacts", "Marketing")]), answers: { "/campaigns": "fine", "/contacts": marketing } });
  assert.deepEqual(say("fine").cancel.map((c) => c.what), ["Marketing"]);
  assert.deepEqual(say("slows").cancel, []);
  assert.deepEqual(audit.people, { total: 10, read: 10, never: 3, stale: 2, undated: 0 });
  assert.ok(audit.rows.every((r) => r.name !== "Users" || r.bucket === "settings"));
});

test("pages outside the plan or the role are not reported as unused", () => {
  assert.equal(one(page("Forecast", "/forecast", { status: "locked" })).bucket, "not-in-plan");
  assert.equal(one(page("Payroll", "/payroll", { status: "denied", tables: [list(0, 0)], empty: true })).bucket, "unknown");
  assert.equal(one(page("Payroll", "/payroll", { status: "error" })).bucket, "unknown");
});

test("a page name that covers part of a list cannot prove 'never'", () => {
  for (const name of ["Overdue invoices", "My tasks", "Open tickets"]) assert.equal(one(page(name, "/x", { type: "data", tables: [list(0, 0)], empty: true })).bucket, "unknown", name);
});

test("two menu entries that share an address are two features", () => {
  const audit = buildAudit({ scan: scanOf([page("Shop", "/admin.php"), page("Orders", "/admin.php?page=orders"), page("Deals", "/deals"), page("Deals", "/deals?view=board")]) });
  assert.deepEqual(audit.rows.map((r) => r.name), ["Shop", "Orders", "Deals"]);
});

test("a frame that most pages share explains nothing about one of them", () => {
  const empty = (name, key, extra = {}) => page(name, key, { tables: [], empty: true, blocks: ["~side"], ...extra });
  const pages = [empty("Quotes", "/quotes"), empty("Invoices", "/invoices"), empty("Bills", "/bills", { blocks: ["~side", "~own"] }), page("Payroll", "/payroll", { status: "locked", lock: "~ad", blocks: ["~side", "~ad"] }), empty("Orders", "/orders", { lock: "~ad" }), empty("Deals", "/deals", { lock: "~ad" })];
  const audit = buildAudit({ scan: scanOf(pages) });
  assert.deepEqual(Object.fromEntries(audit.rows.map((r) => [r.name, r.bucket])), { Quotes: "idle", Invoices: "idle", Bills: "unknown", Payroll: "unknown", Orders: "idle", Deals: "idle" });
});

test("a failed load never helps to call a screen idle, however many pages share it", () => {
  const names = ["Invoices", "Orders", "Quotes", "Bills"];
  const audit = (extra) => buildAudit({ scan: scanOf(names.map((name) => page(name, "/" + name.toLowerCase(), { empty: true, ...extra }))) }).rows.map((row) => row.bucket);
  assert.deepEqual(audit({}), ["idle", "idle", "idle", "idle"]);
  assert.deepEqual(audit({ failed: true }), ["unknown", "unknown", "unknown", "unknown"]);
  assert.deepEqual(audit({ background: ["~00000001"] }), ["idle", "idle", "idle", "idle"], "a usage counter that fails on every page");
  const one = buildAudit({ scan: scanOf(names.map((name, i) => page(name, "/" + name.toLowerCase(), { empty: true, background: i ? [] : ["~00000001"] }))) });
  assert.deepEqual(one.rows.map((row) => row.bucket).sort(), ["idle", "idle", "idle", "unknown"], "on one page only, it may be the list");
});

test("a module at an address whose name is not kept is not offered while staff use it", () => {
  const quiet = (name, key) => page(name, key, { group: "Marketing", tables: [list(0, 0)], empty: true });
  const scan = scanOf([quiet("Campaigns", "/@~0123abcd/campaigns"), quiet("Contacts", "/@~0123abcd/contacts")]);
  const answers = Object.fromEntries(Object.keys(scan.pages).map((key) => [key, "fine"]));
  const audit = (screens) => buildAudit({ scan, answers, usage: mergeUsage([{ code: "abcd2345", role: "Sales", from: "2026-12-01", to: "2026-12-20", screens }]) });
  const opened = { opens: 3, days: ["2026-12-02"], actions: {} };
  assert.deepEqual(audit({ "/orders": opened }).cancel.map((c) => c.what), ["Marketing"]);
  assert.deepEqual(audit({ "/@x/segments": opened }).cancel, []);
});

test("every address staff used below one screen counts for that screen, once", () => {
  const used = (...keys) => mergeUsage([usageFile("aaaaaaaa", Object.fromEntries(keys.map((key, i) => [key, { opens: i + 1, days: days(i + 1), actions: {} }])))]);
  const rows = (pages, usage, extra = {}) => {
    const audit = buildAudit({ scan: scanOf(pages, extra), usage });
    assert.equal(new Set(audit.rows.map((r) => r.key)).size, audit.rows.length, "one row for each key");
    return audit.rows.map((r) => [r.key, r.name, r.bucket, r.recorded?.opens]);
  };
  const records = ["/orders/:id", "/orders/:id/edit", "/orders?:id", "/orders?view=board", "/orders"];
  assert.deepEqual(rows([], used(...records)), [["/orders", "Orders", "used", 15]], "the scan never reached the list");
  assert.deepEqual(rows([page("Orders", "/orders")], used(...records)), [["/orders", "Orders", "used", 15]]);
  assert.deepEqual(rows([page("Orders", "/orders"), page("Board", "/orders?view=board")], used(...records)), [["/orders", "Orders", "used", 15]]);
  assert.deepEqual(rows([page("Settings", "/settings"), page("Tags", "/settings?tab=tags")], used("/settings?tab=tags")).map((r) => r[3]), [undefined, 1], "two set-up screens stay two");
  for (const status of ["denied", "error", "unread"]) assert.deepEqual(rows([page("Payroll", "/payroll", { status })], used("/payroll")), [["/payroll", "Payroll", "used", 1]], status);
  assert.deepEqual(rows([], used("/payroll"), { queue: [{ key: "/payroll", label: "Payroll", group: "", area: "nav" }], status: "running" }), [["/payroll", "Payroll", "used", 1]]);
});

test("people and days are counted once, across every address of a screen", () => {
  const on = (...dates) => ({ opens: dates.length, days: dates, actions: {} });
  const row = (...files) => buildAudit({ scan: scanOf([page("Orders", "/orders")]), usage: mergeUsage(files) }).rows[0];
  const two = row(usageFile("aaaaaaaa", { "/orders": on("2026-12-01") }), usageFile("bbbbbbbb", { "/orders/:id": on("2026-12-02") }));
  assert.match(two.because, /^Used by 2 of 2 people on 2 days/);
  assert.match(two.feature.evidence.find((e) => e.plane === "telemetry").claim, /on 2 days by 2 of 2 people/);
  const same = row(usageFile("aaaaaaaa", { "/orders": on("2026-12-01"), "/orders/:id": on("2026-12-01") }), usageFile("bbbbbbbb", {}));
  assert.match(same.because, /^Used by 1 of 2 people on 1 day/, "never added up twice");
  const split = row(usageFile("aaaaaaaa", { "/orders": on(...days(12).slice(0, 6)), "/orders/:id": on(...days(12).slice(6)) }));
  assert.equal(split.feature.usage, "daily", "twelve days in three weeks, six on each address");
});

test("a screen that asks the admin to upgrade is in use when staff use it", () => {
  const audit = (usage) => buildAudit({ scan: scanOf([page("Forecast", "/forecast", { status: "locked" })]), usage }).rows;
  assert.deepEqual(audit(null).map((r) => r.bucket), ["not-in-plan"]);
  const [row, ...more] = audit(mergeUsage([usageFile("aaaaaaaa", { "/forecast": { opens: 9, days: days(4), actions: {} } })]));
  assert.equal(more.length, 0);
  assert.equal(row.bucket, "used");
  assert.match(row.because, /upgrade/i);
});

test("a page is judged by the day it was read, however late the report is opened", (t) => {
  const invoices = (readAt) => page("Invoices", "/invoices", { readAt, tables: [list(9, 9, dates("2026-12-20", "2026-12-01", 6))] });
  const payroll = (readAt) => page("Payroll", "/payroll", { readAt, tables: [list(0, 0)], empty: true });
  const audit = (pages, extra) => buildAudit({ scan: scanOf(pages, extra) });
  const read = "2026-12-23T10:00:00.000Z";
  const fresh = audit([invoices(read), payroll(read)]);
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2028-06-01T00:00:00Z") });
  assert.deepEqual(audit([invoices(read), payroll(read)]), fresh, "the report does not change by itself");
  assert.equal(fresh.rows[0].feature.usage, "weekly");

  // A scan that goes on in a later year does not read the earlier pages again.
  const later = "2028-05-30T09:00:00.000Z";
  const [early, late] = audit([invoices(read), page("Orders", "/orders", { readAt: later, tables: [list(9, 9, dates("2026-12-20", "2026-12-01", 6))] })], { finishedAt: later }).rows;
  assert.deepEqual([early.bucket, late.bucket], ["used", "idle"]);
  assert.deepEqual([early, late].map((row) => row.feature.evidence[0].observed_at), ["2026-12-23T10:00:00Z", "2028-05-30T09:00:00Z"]);
  const young = audit([payroll(read), page("Quotes", "/quotes", { readAt: later, tables: [list(0, 0)], empty: true })], { since: "2026-06-01", finishedAt: later }).rows;
  assert.deepEqual(young.map((row) => row.bucket), ["unknown", "idle"], "the account was not a year old when the first page was read");
  // A scan saved by an earlier copy has no time for each page.
  assert.equal(audit([invoices(undefined)], { finishedAt: null }).rows[0].bucket, "used");
});
