// One person agrees, works, and sends counts back; the admin adds the files.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { assertNothingPlanted, choose, opened, save, shot, start, startScan, stored } from "./browser.mjs";
import { makeSetup } from "../../extension/lib/recording.js";
import { scopeFor } from "../../extension/lib/routes.js";
import { list, page, scanOf } from "./helpers.mjs";

let run, app;
before(async () => { run = await start(); app = run.app; });
after(() => run?.stop());

const savedScan = () => {
  const scan = scanOf([page("Invoices", "/invoices"), page("Reports", "/reports"), page("Quotes", "/quotes")]);
  return { ...scan, scope: scopeFor(app.url, null) };
};

test("staff agree, use the app, and send a file that holds counts only", async () => {
  const panel = await run.openPanel();
  await panel.evaluate(({ key, scan }) => chrome.storage.local.set({ [key]: scan }), { key: `scan:${app.host}`, scan: savedScan() });
  await panel.reload();
  await panel.waitForSelector('[data-do="setup"]');
  const setup = await save(panel, '[data-do="setup"]');
  // The other person's browser has no scan.
  const saved = await panel.evaluate(async () => { const all = await chrome.storage.local.get(); await chrome.storage.local.clear(); return all; });
  await panel.reload();
  await choose(panel, '[data-do="open-setup"]', [setup.text]);
  await panel.waitForSelector('[data-do="agree"]');
  await shot(panel, "5-agree");
  assert.equal(await stored(panel, "log"), undefined, "nothing is counted before the person agrees");
  await panel.selectOption("#role", "Finance");
  await panel.click('[data-do="agree"]');
  await panel.waitForSelector('[data-do="save-count"]');

  const work = await run.context.newPage();
  await work.goto(app.url + "/reports");
  await work.waitForSelector("saas-usage-count", { state: "attached" });
  await work.click("text=Export CSV");
  await work.click("text=Export CSV");
  await work.goto(app.url + "/invoices");
  await work.waitForSelector("saas-usage-count", { state: "attached" });
  await shot(work, "6-badge");
  await work.fill("#search", "zanzibar typed secret");
  await work.click("text=Email Ottoline Vex");
  await work.click("tbody tr:first-child a:text('INV-')");
  await work.waitForSelector("#notes");
  await work.waitForSelector("saas-usage-count", { state: "attached" });
  await work.fill("#notes", "perpetua typed secret");
  await work.click("text=Save");
  await panel.waitForFunction(async () => (await chrome.storage.local.get("log")).log.screens["/invoices/:id"]?.actions.Save === 1);

  await panel.click('[data-do="pause-count"]');
  await panel.waitForSelector("text=Counting is paused");
  await work.goto(app.url + "/quotes");
  await work.waitForSelector("saas-usage-count", { state: "attached" });
  await work.click("nav >> text=Payments");
  await work.waitForLoadState();
  const file = await save(panel, '[data-do="save-count"]');
  const usage = JSON.parse(file.text);
  assert.deepEqual(Object.keys(usage.screens).sort(), ["/invoices", "/invoices/:id", "/reports"]);
  assert.deepEqual(usage.screens["/reports"].actions, { "Export CSV": 2 });
  assert.equal(usage.screens["/invoices"].actions["Email …"], 1);
  assertNothingPlanted(file.text, "The staff file");
  assert.doesNotMatch(file.text, /typed|secret/);

  await panel.click('[data-do="stop-count"]');
  await panel.waitForSelector("text=Counting has ended");
  await work.reload();
  await work.waitForTimeout(400);
  assert.equal(await work.locator("saas-usage-count").count(), 0);
  // The same counts, as they would look a week after the person stopped.
  await panel.evaluate(async () => {
    const back = (day) => new Date(Date.parse(day) - 7 * 864e5).toISOString().slice(0, 10);
    const { log } = await chrome.storage.local.get("log");
    await chrome.storage.local.set({ log: JSON.parse(JSON.stringify(log).replace(/\d{4}-\d\d-\d\d/g, (day) => (day === log.until ? day : back(day)))) });
  });
  await panel.reload();
  await panel.waitForSelector("text=Counting has ended");
  const late = JSON.parse((await save(panel, '[data-do="save-count"]')).text);
  assert.equal(late.to, new Date(Date.parse(usage.to) - 7 * 864e5).toISOString().slice(0, 10), "saving late does not add days");

  // Back in the admin's browser, two people's files are added.
  await panel.evaluate(async (all) => { await chrome.storage.local.clear(); await chrome.storage.local.set(all); }, saved);
  await panel.reload();
  const second = JSON.stringify({ ...usage, code: "bbbbbbbb" });
  await choose(panel, '[data-do="files"]', [file.text, second]);
  await panel.waitForSelector("text=2 people added");
  const report = await run.openReport();
  await shot(report, "7-report-with-staff");
  const audit = JSON.parse((await save(report, '[data-do="audit"]')).text);
  const reports = audit.feature_inventory.find((f) => f.name === "Reports");
  assert.notEqual(reports.usage, "unknown");
  assert.match(reports.observed_signals.notes, /2 of 2 people/);
  await save(report, '[data-do="html"]');
  await report.close();
  await panel.close();
  await work.close();
});

test("the screens a scan opens are nobody's use", async () => {
  const panel = await run.openPanel();
  await panel.evaluate(() => chrome.storage.local.clear());
  await panel.reload();
  await choose(panel, '[data-do="open-setup"]', [JSON.stringify(makeSetup({ scan: savedScan(), days: 21 }))]);
  await panel.click('[data-do="agree"]');
  await panel.waitForSelector('[data-do="save-count"]');
  await startScan(panel);
  await opened(panel, 4);
  const tab = run.context.pages().find((p) => p.url().startsWith(app.url));
  assert.equal(await tab.locator("saas-usage-count").count(), 0, "no badge where nothing is counted");
  // Closing the panel leaves the scan tab open on the last screen it opened.
  await panel.close();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const work = await run.context.newPage();
  await work.goto(app.url + "/reports");
  await work.waitForSelector("saas-usage-count", { state: "attached" });
  const again = await run.openPanel();
  assert.deepEqual(Object.keys((await stored(again, "log")).screens), ["/reports"], "only the screen that the person opened");
  await again.close();
  await work.close();
});

/** The words on the page's badge. It sits in a closed root, so only the browser's own tools can read them. */
async function badge(page) {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  await cdp.detach();
  const words = [];
  const walk = (node, inside) => {
    const here = inside || node.localName === "saas-usage-count";
    if (here && node.nodeType === 3) words.push(node.nodeValue);
    for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) walk(child, here);
  };
  walk(root, false);
  return words.join(" / ");
}
async function shows(page, text) {
  let now;
  for (let i = 0; i < 40; i += 1) {
    now = await badge(page);
    if (now === text) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(now, text);
}
async function pressBadge(page) {
  const box = await page.locator("saas-usage-count").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.right - 30, y: r.top + r.height / 2 }; });
  await page.mouse.click(box.x, box.y);
}

test("every open page shows the real state, and its button does what it says", async () => {
  const ON = "Counting screens and buttons / Pause";
  const PAUSED = "Counting is paused / Resume";
  const panel = await run.openPanel();
  await panel.evaluate(() => chrome.storage.local.clear());
  await panel.reload();
  await choose(panel, '[data-do="open-setup"]', [JSON.stringify(makeSetup({ scan: savedScan(), days: 21 }))]);
  const [one, two] = [await run.context.newPage(), await run.context.newPage()];
  await one.goto(app.url + "/reports");
  await two.goto(app.url + "/invoices");
  await panel.click('[data-do="agree"]');
  for (const page of [one, two]) await shows(page, ON);

  await panel.click('[data-do="pause-count"]');
  for (const page of [one, two]) await shows(page, PAUSED);
  await one.goto(app.url + "/quotes");
  await shows(one, PAUSED);
  const opens = async () => Object.fromEntries(Object.entries((await stored(panel, "log")).screens).map(([key, value]) => [key, value.opens]));
  assert.deepEqual(await opens(), { "/reports": 1, "/invoices": 1 });
  await pressBadge(two);
  for (const page of [one, two]) await shows(page, ON);
  await panel.waitForFunction(async () => (await chrome.storage.local.get("log")).log.screens["/quotes"]);
  assert.deepEqual(await opens(), { "/reports": 1, "/invoices": 1, "/quotes": 1 }, "the screen in view counts from here on, and none counts twice");

  // A page that missed the news still says "Pause", and pressing that must never start the count.
  await panel.evaluate(async () => { const { log } = await chrome.storage.local.get("log"); await chrome.storage.local.set({ log: { ...log, paused: true } }); });
  assert.equal(await badge(two), ON);
  await pressBadge(two);
  await shows(two, PAUSED);
  assert.equal((await stored(panel, "log")).paused, true);

  await panel.click('[data-do="stop-count"]');
  for (const page of [one, two]) await shows(page, "");
  // The same open pages take part in a second count.
  await panel.click('[data-do="forget-count"]');
  await panel.click('[data-do="forget-count"]');
  await choose(panel, '[data-do="open-setup"]', [JSON.stringify(makeSetup({ scan: savedScan(), days: 21 }))]);
  await panel.click('[data-do="agree"]');
  for (const page of [one, two]) await shows(page, ON);
  await panel.waitForFunction(async () => Object.keys((await chrome.storage.local.get("log")).log?.screens || {}).length === 2);
  assert.deepEqual(await opens(), { "/invoices": 1, "/quotes": 1 });
  for (const page of [one, two, panel]) await page.close();
});

test("the outcome of a button far down the panel is on the screen", async () => {
  const panel = await run.openPanel();
  await panel.setViewportSize({ width: 420, height: 500 });
  await panel.evaluate(({ key, scan }) => chrome.storage.local.clear().then(() => chrome.storage.local.set({ [key]: scan })), { key: `scan:${app.host}`, scan: savedScan() });
  await panel.reload();
  const seen = async (selector, text) => {
    await panel.waitForSelector(`${selector}:has-text("${text}")`);
    const box = await panel.locator(selector).boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 500, `"${text}" is at ${box.y}`);
  };
  await choose(panel, '[data-do="files"]', ['{"hello": [']);
  await seen("[role=alert]", "This is not a usage file");
  await choose(panel, '[data-do="files"]', [JSON.stringify({ type: "saas-rebuild/usage-file", version: 1, app: app.host, code: "aaaaaaaa", role: "Other", from: "2026-12-01", to: "2026-12-02", counted: [{ from: "2026-12-01", to: "2026-12-02" }], screens: {} })]);
  await seen("[role=status]", "1 file added");
  await panel.evaluate(() => chrome.storage.local.clear());
  await panel.reload();
  await choose(panel, '[data-do="open-setup"]', ['{"hello": [']);
  await seen("[role=alert]", "This is not a setup file from the usage audit.");
  await panel.close();
});

test("two open reports share their answers, and neither loses one", async () => {
  const panel = await run.openPanel();
  const records = [list(9, 9)];
  const scan = { ...savedScan(), pages: Object.fromEntries(["Invoices", "Quotes", "Orders", "Bills"].map((name) => page(name, `/${name.toLowerCase()}`, { tables: records })).map((p) => [p.key, p])) };
  await panel.evaluate(({ key, value }) => chrome.storage.local.set({ [key]: value }), { key: `scan:${app.host}`, value: scan });
  const [one, two] = [await run.openReport(), await run.openReport()];
  const saved = () => panel.evaluate((key) => chrome.storage.local.get(key).then((all) => all[key]), `answers:${app.host}`);
  const shown = (report) => report.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-answer]")].map((el) => [el.dataset.answer, el.value])));
  await one.selectOption('[data-answer="/invoices"]', "stops");
  await two.selectOption('[data-answer="/quotes"]', "fine");
  await Promise.all([one.selectOption('[data-answer="/orders"]', "slows"), two.selectOption('[data-answer="/bills"]', "stops")]);
  const all = { "/invoices": "stops", "/quotes": "fine", "/orders": "slows", "/bills": "stops" };
  for (const report of [one, two]) await report.waitForFunction((n) => [...document.querySelectorAll("[data-answer]")].filter((el) => el.value).length === n, 4);
  assert.deepEqual(await saved(), all);
  assert.deepEqual(await shown(one), all);
  assert.deepEqual(await shown(two), all);
  await one.selectOption('[data-answer="/quotes"]', "");
  await two.waitForFunction(() => document.querySelector('[data-answer="/quotes"]').value === "");
  assert.equal("/quotes" in (await saved()), false);
  await Promise.all([one.close(), two.close()]);
  await panel.close();
});

test("the report of an SAP launchpad offers no plan to replace it", async () => {
  const panel = await run.openPanel();
  const orders = page("Manage Purchase Orders", "/flp#/purchase-order-manage", { tables: [list(9, 9)] });
  const open = async (params) => {
    const scan = { ...scanOf([orders], { params }), scope: scopeFor(app.url, null) };
    await panel.evaluate(({ key, value }) => chrome.storage.local.set({ [key]: value }), { key: `scan:${app.host}`, value: scan });
    return run.openReport();
  };
  const other = await open({});
  assert.equal(await other.isVisible("#plan"), true);
  await other.close();
  const sap = await open({ "/flp": ["#app"] });
  assert.equal(await sap.isVisible('[data-do="html"]'), true, "the report can be saved");
  assert.equal(await sap.isVisible("#plan"), false);
  await sap.selectOption("[data-answer]", "stops");
  await sap.waitForFunction(() => document.querySelector("[data-answer]").value === "stops");
  assert.doesNotMatch(await sap.innerText("main"), /replac/i);
  await sap.close();
  await panel.close();
});

test("an answer stays with its page when the page gets a new key", async () => {
  const panel = await run.openPanel();
  const kept = await panel.evaluate(async () => {
    const { answersKey, read, saveScan, write } = await import("./store.js");
    const host = "answers.example.com";
    await write(answersKey(host), { "/list": "fine", "/orders": "stops" });
    await saveScan({ scope: { host }, queue: [], pages: {} }, {}, [["/list", "/list?kind=bills"], ["/other", "/other?kind=x"]]);
    return read(answersKey(host));
  });
  assert.deepEqual(kept, { "/list?kind=bills": "fine", "/orders": "stops" });
  await panel.close();
});

test("no page of the extension reported an error", () => assert.deepEqual(run.errors, []));
