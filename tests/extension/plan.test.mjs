import assert from "node:assert/strict";
import test from "node:test";
import { makeBundle, toCsv } from "../../extension/lib/bundle.js";
import { buildAudit } from "../../extension/lib/evidence.js";
import { draftPlan, planInput, planRequest } from "../../extension/lib/plan.js";
import { mergeUsage } from "../../extension/lib/recording.js";
import { renderReport, standalone } from "../../extension/lib/report-view.js";
import { NOW, dates, lastRun, list, page, scanOf } from "./helpers.mjs";

const scan = scanOf([page("Invoices", "/invoices", { group: "Sales", tables: [list(1204, 25, dates("2026-12-22", "2026-11-30", 18))] }), page("<img src=x onerror=alert(1)> orders", "/orders"), page("Quotes", "/quotes", { tables: [list(0, 0)], empty: true })]);
const audit = buildAudit({ scan, usage: null, answers: { "/invoices": "stops" } });
const plan = { summary: "s", phases: [{ title: "t", build: "b", replaces: ["Invoices"], finished_when: "f" }], risks: [], questions: [] };
const reply = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const message = (text, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "thinking", thinking: "" }, { type: "text", text }] });

test("only names, results, and counts are sent", () => {
  const input = planInput({ audit, scan, usage: null });
  assert.match(input, /Invoices/);
  assert.doesNotMatch(input, /app\.example\.com|\/invoices|1,?204|2026-/);
  const request = planRequest(input);
  assert.equal(request.messages.length, 1);
  assert.equal(request.messages[0].content, input);
});

test("the report and the text for Claude never drop a feature that work needs", () => {
  const said = (quotes) => {
    const result = buildAudit({ scan, answers: { "/invoices": "stops", "/orders": "stops", ...(quotes && { "/quotes": quotes }) } });
    const input = JSON.parse(planInput({ audit: result, scan, usage: null }));
    return { html: renderReport({ audit: result, scan }), job: input.jobs[0], input };
  };
  const needed = said("stops");
  assert.deepEqual(needed.job.idle, [{ feature: "Quotes", owner_says: "work stops without it" }]);
  assert.deepEqual(needed.job.leave_out, []);
  assert.doesNotMatch(needed.html, /Leave out/);
  assert.match(needed.html, /Idle, but you said that work needs it: Quotes/);
  assert.deepEqual(said().job.idle, [{ feature: "Quotes", owner_says: "not answered" }]);
  assert.doesNotMatch(said().html, /Leave out/);
  const fine = said("fine");
  assert.deepEqual([fine.job.idle, fine.job.leave_out], [[], ["Quotes"]]);
  assert.match(fine.html, /Leave out, because it is idle and you said that nobody needs it: Quotes/);
});

test("a good answer becomes a plan, and the key goes only to Anthropic", async () => {
  const calls = [];
  const got = await draftPlan({ key: "k", input: "{}", fetcher: async (url, init) => { calls.push([url, init]); return new Response(JSON.stringify(message(JSON.stringify(plan)))); } });
  assert.deepEqual(got, plan);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "https://api.anthropic.com/v1/messages");
  assert.doesNotMatch(calls[0][1].body, /"k"/);
});

test("a refused, cut-short, or malformed answer is never shown as a plan", async () => {
  const cases = [
    [reply(message("", "refusal")), /declined/], [reply(message(JSON.stringify(plan), "max_tokens")), /cut short/], [reply(message(JSON.stringify(plan), "schema_enforcement_failed")), /not a complete plan/],
    [reply(message("{")), /not a complete plan/], [reply(message(JSON.stringify({ ...plan, phases: [{ title: "t" }] }))), /not a complete plan/], [reply({}, 401), /not accepted/],
    [reply({ error: { message: "no" } }, 400), /\(400\): no/], [async () => { throw new TypeError("x"); }, /Could not reach/],
  ];
  for (const [fetcher, problem] of cases) await assert.rejects(draftPlan({ key: "k", input: "{}", fetcher }), problem);
});

test("the report says when counting was off for part of the time", () => {
  const file = (code, from, to) => ({ code, role: "Other", from, to, counted: [{ from, to }], screens: {} });
  const html = (...files) => { const usage = mergeUsage(files); return renderReport({ audit: buildAudit({ scan, usage }), scan, usage }); };
  assert.match(html(file("aaaaaaaa", "2026-12-01", "2026-12-07"), file("bbbbbbbb", "2026-12-15", "2026-12-21")), /from Dec 1, 2026 to Dec 21, 2026, with counting on for 14 days of that time\./);
  assert.match(html(file("aaaaaaaa", "2026-12-01", "2026-12-07")), /from Dec 1, 2026 to Dec 7, 2026\. Work done by others/);
});

test("the report says on which days the pages were read", () => {
  const html = (...days) => { const read = scanOf(days.map((readAt, n) => page(`Screen ${n}`, `/screen-${n}`, { readAt }))); return renderReport({ audit: buildAudit({ scan: read }), scan: read }); };
  assert.match(html("2026-12-23T10:00:00.000Z"), /Scanned Dec 2[234], 2026, 1 page/);
  assert.match(html("2026-12-23T10:00:00.000Z", "2027-02-03T10:00:00.000Z"), /Scanned Dec 2[234], 2026 to Feb [234], 2027, 2 pages/);
});

test("a sign-in with no date is not offered as one to stop paying for", () => {
  const html = (column) => { const users = scanOf([page("Users", "/settings/users", { tables: [list(3, 3, column)] })]); return renderReport({ audit: buildAudit({ scan: users }), scan: users }); };
  const blank = html(lastRun(0, 0, null, { header: "Last login", undated: 3 }));
  assert.doesNotMatch(blank, /Could stop paying|to review|never signed in/);
  assert.match(blank, /shows no sign-in date that could be read for 3 users\. That does not mean “never”/);
  assert.match(html(lastRun(2, 0, "2026-12-20", { header: "Last login", undated: 1, stale90: 1 })), /<b>1 sign-in to review<\/b>\. Of 3 users, 1 has not signed in for 90 days\./);
  assert.match(html(lastRun(1, 2, "2026-01-20", { header: "Last login", stale90: 1 })), /Of 3 users, 2 never signed in and 1 has not signed in for 90 days\./);
});

test("page text cannot become markup in the report or the saved copy", () => {
  const html = renderReport({ audit, scan, interactive: true, plan: { at: NOW, plan: { ...plan, summary: "<script>1</script>" } } });
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;img/);
  assert.match(html, /data-answer="\/invoices"/);
  const saved = standalone(renderReport({ audit, scan }), "", "x");
  assert.doesNotMatch(saved, /<select|<script/);
});

test("the report names the forms it left closed, and each settings screen once", () => {
  const forms = [{ label: "Create purchase order", path: "/flp#/purchase-order-create" }, { label: "New …", path: "/x/new" }];
  const read = scanOf([page("Home", "/flp#/shell-home"), page("Home", "/flp#/launchpad-open-flp-page"), page("Invoices", "/invoices")], { skipped: { "opens-a-form": forms } });
  const html = renderReport({ audit: buildAudit({ scan: read }), scan: read });
  assert.match(html, /open a form for adding or importing[^<]*: Create purchase order\./);
  assert.match(html, /Settings screens found<\/h2><p>Home<\/p>/);
});

test("nothing is suggested in place of the apps on an SAP launchpad", () => {
  const flp = "/sap/bc/ui2/flp";
  const orders = page("Manage Purchase Orders", `${flp}#/purchase-order-manage`, { group: "Purchasing", tables: [list(1204, 25, dates("2026-12-22", "2026-11-30", 18))] });
  const look = (params) => {
    const read = scanOf([orders], { params });
    const result = buildAudit({ scan: read, answers: { [orders.key]: "stops" } });
    const file = makeBundle({ scan: read, usage: null, audit: result });
    // A plan can be left from before this was so.
    const old = { at: NOW, input: "", stale: true, plan: { ...plan, summary: "Build a small app." } };
    return { html: renderReport({ audit: result, scan: read, plan: old, interactive: true }), csv: toCsv(result), file: JSON.stringify(file), used: result.counts.used };
  };
  const other = look({});
  assert.match(other.html, /What should replace it.*One small app for manage Purchase Orders/s);
  assert.match(other.html, /drafted by Claude.*Build a small app\./s);
  assert.match(other.csv + other.file, /Small app.*One small app/s);
  const sap = look({ [flp]: ["#app"] });
  assert.equal(sap.used, 1);
  assert.doesNotMatch(sap.html, /replace|small app|whole job/i);
  assert.doesNotMatch(sap.csv, /Small app|Purchase to payment/);
  assert.doesNotMatch(sap.file, /small app/i);
  // What was found, and the answer that goes into the table and the audit file, stay.
  assert.match(sap.html, /Manage Purchase Orders.*data-answer=/s);
  assert.match(sap.csv, /Manage Purchase Orders,Purchasing,Used,.*,Yes,/);
});

test("a link that sounded like an action is named, so a real feature is not lost", () => {
  const html = renderReport({ audit, scan: { ...scan, skipped: { "changes-data": [{ label: "Refund requests", path: "/refund-requests" }, { label: "Email …", path: "/x" }] } } });
  assert.match(html, /did not: Refund requests\. If one is a normal screen/);
});

test("the report says how many links to recent things were left alone", () => {
  const html = (recentLinks) => { const scan = scanOf([page("Invoices", "/invoices")], { recentLinks }); return renderReport({ audit: buildAudit({ scan }), scan }); };
  assert.match(html(3), /3 links under a menu heading such as “Recent” or “Favorites” were not opened/);
  assert.doesNotMatch(html(undefined), /menu heading such as/);
});
