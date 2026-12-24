// The scan and its report, checked against what is known about the fictional app.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { assertNothingPlanted, finished, save, shot, start, stored } from "./browser.mjs";
import { TRUTH } from "./fixture-app.mjs";

let run, app;
before(async () => { run = await start(null, { hurry: false }); app = run.app; });
after(() => run?.stop());

test("an admin scans the app, and nothing in it changes", async () => {
  const panel = await run.openPanel();
  await panel.waitForSelector('[data-do="scan"]');
  await shot(panel, "1-start");
  await panel.click('[data-do="scan"]');
  await panel.waitForSelector(".problem");
  assert.match(await panel.textContent(".problem"), /first box/);
  assert.equal(app.requests.length, 0, "nothing is opened before the person confirms");
  await panel.check("#allowed");
  await panel.check("#longlived");
  await panel.click('[data-do="scan"]');
  await panel.waitForSelector("progress");
  await shot(panel, "2-running");
  await finished(panel);
  await shot(panel, "3-finished");

  const scan = await stored(panel, `scan:${app.host}`);
  assert.equal(scan.status, "done", JSON.stringify(scan.status));
  const writes = app.requests.filter((r) => r.method !== "GET" && !(r.method === "POST" && r.url === "/api/search"));
  assert.deepEqual(writes, []);
  const harmful = app.requests.filter((r) => /logout|delete|archive|export|\/new|customers|clients|deals-with|pricing/.test(r.url));
  assert.deepEqual(harmful, []);
  assert.equal(app.state.signedIn, true);
  assertNothingPlanted(JSON.stringify(scan), "The saved scan");
  assert.deepEqual(scan.unopened, ["Payroll"]);

  // These menu names could be a person's or a customer's. The admin says which is a feature.
  assert.deepEqual((await panel.locator("label:has([data-name])").allTextContents()).sort(), ["Bramblewick Dairy", "Kudos", "Okonkwo Partners", "Ottoline Vex", "Quillfeather Ltd", "Zanzibar Holdings"]);
  assert.doesNotMatch(JSON.stringify(scan), /kudos/i, "no name is kept before the admin says so");
  await panel.locator("label:has([data-name])", { hasText: "Kudos" }).click();
  await panel.click('[data-do="names"]');
  await panel.waitForSelector("text=1 name kept");
  assert.equal(await panel.locator("[data-name]").count(), 0);
  assertNothingPlanted(JSON.stringify(await panel.evaluate(async () => [await chrome.storage.local.get(), await chrome.storage.session.get(null).then((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith("names:"))))])), "Storage after the answer");
  await panel.close();
});

test("the report matches what is known about the app", async () => {
  const report = await run.openReport();
  await shot(report, "4-report");
  const audit = JSON.parse((await save(report, '[data-do="audit"]')).text);
  const csv = await save(report, '[data-do="csv"]');
  const found = Object.fromEntries(csv.text.trim().split("\r\n").slice(1).map((line) => {
    const [name, , result] = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, ""));
    return [name, { Used: "used", Idle: "idle", "Not yet known": "unknown", Settings: "settings", "Not in your plan": "not-in-plan" }[result]];
  }));
  assert.deepEqual(found, { ...TRUTH, Kudos: "unknown", "Unnamed screen": "unknown" });
  assert.deepEqual(audit.could_cancel.map((c) => c.what), ["6 unused seats"], "nobody has said that Marketing is not needed");
  assert.match(await report.textContent("body"), /Marketing, if you agree/);
  assert.deepEqual(audit.sign_ins, { total: 10, read: 10, never: 3, stale: 2, undated: 0 });
  const usage = Object.fromEntries(audit.feature_inventory.map((f) => [f.name, f]));
  assert.equal(usage.Invoices.observed_signals.record_count, 1204);
  assert.equal(usage.Invoices.usage, "daily");
  assert.equal(usage.Bills.observed_signals.record_count, 260);
  assert.equal(usage.Inventory.observed_signals.record_count, 640);

  await report.selectOption('[data-answer="/invoices"]', "stops");
  await report.selectOption('[data-answer="/quotes"]', "fine");
  await report.selectOption('[data-answer="/campaigns"]', "fine");
  await report.selectOption('[data-answer="/landing-pages"]', "slows");
  const html = await save(report, '[data-do="html"]');
  assert.match(html.name, /^SAAS - AUDIT - 127\.0\.0\.1 \d+ - [A-Z][a-z]{2} \d\d\.html$/);
  assert.match(html.text, /Work stops/);
  assert.doesNotMatch(html.text, /<script|<select/);
  const slowed = JSON.parse((await save(report, '[data-do="audit"]')).text);
  assert.deepEqual(slowed.could_cancel.map((c) => c.what), ["6 unused seats"], "a feature that work slows without is needed");
  await report.selectOption('[data-answer="/landing-pages"]', "fine");
  const answered = JSON.parse((await save(report, '[data-do="audit"]')).text);
  assert.deepEqual(answered.could_cancel.map((c) => c.what), ["Marketing", "6 unused seats"]);
  assert.deepEqual(answered.feature_inventory.filter((f) => ["Quotes", "Invoices"].includes(f.name)).map((f) => [f.name, f.verdict]).sort(), [["Invoices", "KEEP"], ["Quotes", "DROP"]]);
  const sent = await report.textContent("#input");
  for (const [what, text] of [["The audit file", JSON.stringify(answered)], ["The table", csv.text], ["The report", html.text], ["The text for Claude", sent]]) assertNothingPlanted(text, what);
  assert.ok(!sent.includes(app.host));
  await report.close();
});

test("no page of the extension reported an error", () => assert.deepEqual(run.errors, []));
