import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { addEvent, makeSetup, makeUsageFile, mergeUsage, readSetup, readUsageFile, startLog, turn } from "../../extension/lib/recording.js";
import { learnParams, screenKey } from "../../extension/lib/routes.js";
import { safePath } from "../../extension/lib/words.js";
import { buildAudit } from "../../extension/lib/evidence.js";
import { page, scanOf } from "./helpers.mjs";

const NOW = "2026-12-01T09:00:00Z";
const ABSTRACTS = screenKey("https://app.example.com/abstracts");
const scan = scanOf([page("Lease abstracts", ABSTRACTS), page("Orders", "/orders")]);
const setup = () => readSetup(JSON.stringify(makeSetup({ scan, days: 21, now: NOW })), NOW);
const at = (day) => new Date(`2026-12-${day}T12:00:00`); // the person's own noon

test("the setup file tells staff what is counted, for one app, until a date", () => {
  const file = makeSetup({ scan, days: 21, now: NOW });
  assert.equal(file.app.host, "app.example.com");
  assert.equal(file.until, "2026-12-22");
  assert.deepEqual(file.screens, [ABSTRACTS, "/orders"]);
  assert.throws(() => readSetup("{}", NOW), /not a setup file/i);
  assert.throws(() => readSetup("nope", NOW), /not a setup file/i);
  assert.throws(() => readSetup(JSON.stringify(file), "2027-01-15T00:00:00Z"), /ended/i);
  assert.throws(() => readSetup(JSON.stringify({ ...file, until: "2028-01-01" }), NOW), /90 days/);
  assert.throws(() => readSetup(JSON.stringify({ ...file, app: { ...file.app, host: "evil.test/x" } }), NOW), /not a setup file/i);
});

test("only listed words, counts, and days are kept", () => {
  const log = startLog(setup(), { role: "Finance", code: "abcd2345", now: NOW });
  addEvent(log, { kind: "open", url: "https://app.example.com/abstracts", at: at("02") });
  addEvent(log, { kind: "open", url: "https://app.example.com/customers/Zanzibar%20Holdings?q=jane", at: at("02") });
  addEvent(log, { kind: "open", url: "https://app.example.com/orders/991", at: at("03") });
  addEvent(log, { kind: "press", url: "https://app.example.com/orders", label: "Email Jane Smith", at: at("03") });
  addEvent(log, { kind: "press", url: "https://app.example.com/orders", label: "Zanzibar Holdings", at: at("03") });
  addEvent(log, { kind: "open", url: "https://other.test/orders", at: at("03") });
  addEvent(log, { kind: "open", url: "https://app.example.com/account/login?next=/orders", at: at("03") });
  assert.deepEqual(Object.keys(log.screens).sort(), [ABSTRACTS, "/customers/:id", "/orders", "/orders/:id"]);
  assert.deepEqual(log.screens["/orders"].actions, { "Email …": 1, "Other button": 1 });
  assert.doesNotMatch(JSON.stringify(log), /zanzibar|jane|smith|991/i);
});

test("the same path at another address of the app is counted as another screen", () => {
  const whole = readSetup(JSON.stringify(makeSetup({ scan, days: 21, now: NOW })), NOW, () => "example.com");
  const log = startLog(whole, { role: "Finance", code: "abcd2345", now: NOW });
  for (const host of ["app", "billing", "zanzibar"]) addEvent(log, { kind: "open", url: `https://${host}.example.com/orders`, at: at("02") });
  assert.deepEqual(Object.keys(log.screens), ["/orders", "/@billing/orders", "/@x/orders"]);
  const usage = mergeUsage([readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), scan)]);
  assert.deepEqual(Object.entries(usage.screens).map(([key, value]) => [key, value.opens]), [["/orders", 1], ["/@billing/orders", 1], ["/@x/orders", 1]]);
});

test("counting ends by itself", () => {
  const log = startLog(setup(), { role: "Finance", code: "abcd2345", now: NOW });
  assert.equal(addEvent(log, { kind: "open", url: "https://app.example.com/orders", at: new Date("2026-12-23T12:00:00Z") }), "ended");
  assert.deepEqual(log.screens, {});
});

test("only the days that counting was on are covered, whenever the file is saved", () => {
  const started = () => startLog(setup(), { role: "Finance", code: "abcd2345", now: NOW });
  const orders = (log, ...days) => days.forEach((day) => addEvent(log, { kind: "open", url: "https://app.example.com/orders", at: at(day) }));
  const result = (log, saved) => {
    const file = makeUsageFile(log, at(saved));
    const usage = mergeUsage([readUsageFile(JSON.stringify(file), scan)]);
    return [file.from, file.to, usage.windowDays, buildAudit({ scan, usage, now: "2026-12-23T10:00:00Z" }).rows.find((row) => row.name === "Orders").feature.usage];
  };
  const stopped = started();
  orders(stopped, "01", "03", "05", "08", "10", "14");
  turn(stopped, false, at("14"));
  for (const saved of ["14", "22"]) assert.deepEqual(result(stopped, saved), ["2026-12-01", "2026-12-14", 14, "daily"], `saved on December ${saved}`);

  const paused = started();
  orders(paused, "01", "02", "03", "04");
  turn(paused, false, at("04"));
  orders(paused, "09");
  turn(paused, true, at("12"));
  orders(paused, "13", "17", "20", "21");
  assert.deepEqual(result(paused, "22"), ["2026-12-01", "2026-12-22", 15, "daily"], "seven days off in the middle");
  assert.deepEqual(makeUsageFile(paused, at("22")).counted, [{ from: "2026-12-01", to: "2026-12-04" }, { from: "2026-12-12", to: "2026-12-22" }]);

  const brief = started();
  turn(brief, false, at("04"));
  turn(brief, true, at("04"));
  assert.deepEqual(makeUsageFile(brief, at("09")).counted, [{ from: "2026-12-01", to: "2026-12-09" }], "a pause within a day is not shown");
  assert.equal(makeUsageFile(started(), "2027-02-01T12:00:00Z").to, "2026-12-22", "never past the agreed end");
});

test("the time between two people's counts is not covered by either", () => {
  const file = (code, from, to) => ({ code, role: "Other", from, to, counted: [{ from, to }], screens: {} });
  const usage = mergeUsage([file("aaaaaaaa", "2026-12-01", "2026-12-07"), file("bbbbbbbb", "2026-12-15", "2026-12-21"), file("cccccccc", "2026-12-18", "2026-12-22")]);
  assert.deepEqual([usage.from, usage.to, usage.windowDays], ["2026-12-01", "2026-12-22", 15]);
});

test("of two files saved on one day, the fuller one counts", () => {
  const file = (opens) => ({ code: "aaaaaaaa", role: "Other", from: "2026-12-01", to: "2026-12-05", screens: { "/orders": { opens, days: ["2026-12-01"], actions: { Save: 1 } } } });
  for (const files of [[file(2), file(7)], [file(7), file(2)]]) assert.equal(mergeUsage(files).screens["/orders"].opens, 7);
});

test("a staff file is checked before it is merged", () => {
  const log = startLog(setup(), { role: "Finance", code: "abcd2345", now: NOW });
  addEvent(log, { kind: "open", url: "https://app.example.com/orders", at: at("02") });
  const file = makeUsageFile(log, "2026-12-10T09:00:00Z");
  const read = (change = {}) => readUsageFile(JSON.stringify({ ...file, ...change }), scan);
  assert.equal(read().screens["/orders"].opens, 1);
  assert.throws(() => read({ app: "other.test" }), /for other\.test, not app\.example\.com/);
  assert.throws(() => read({ type: "x" }), /not a usage file/i);
  assert.throws(() => read({ code: "<img>" }), /not a usage file/i);
  for (const change of [{ from: "2026-13-45" }, { from: "0001-01-01" }, { to: "2026-11-01" }, { counted: [] }, { counted: [{ from: "2026-12-05", to: "2026-12-02" }] }]) assert.throws(() => read(change), /not a usage file/i, JSON.stringify(change));
  assert.deepEqual(read({ counted: [{ from: "2020-01-01", to: "2026-12-10" }, { from: "2026-12-02", to: "2026-12-03", note: "Jane" }] }).counted, [{ from: "2026-12-02", to: "2026-12-03" }]);
  const dirty = read({ role: "Jane Smith", screens: { "/customers/zanzibar": { opens: 2.5, days: ["2026-12-02", "x"], actions: { "<b>Jane</b>": 2, Save: -4 } }, __proto__x: 1 } });
  assert.doesNotMatch(JSON.stringify(dirty), /zanzibar|jane|<b>/i);
  assert.equal(dirty.role, "Other");
});

test("a newer file from the same person replaces the older one", () => {
  const file = (code, opens, to) => ({ type: "saas-rebuild/usage-file", version: 1, app: "app.example.com", code, role: "Finance", from: "2026-12-01", to, screens: { "/orders": { opens, days: ["2026-12-01", "2026-12-02"], actions: { Save: opens } } } });
  const merged = mergeUsage([file("aaaaaaaa", 2, "2026-12-05"), file("aaaaaaaa", 5, "2026-12-14"), file("bbbbbbbb", 1, "2026-12-21")]);
  assert.equal(merged.people, 2);
  assert.equal(merged.windowDays, 21);
  assert.deepEqual(merged.screens["/orders"], { opens: 6, people: ["aaaaaaaa", "bbbbbbbb"], days: ["2026-12-01", "2026-12-02"], actions: { Save: 6 } });
  assert.equal(mergeUsage([]), null);
});

test("an evening in California is counted on that evening's date", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const evening = "2026-12-02T04:30:00Z"; // still December 1 there
    const log = startLog(readSetup(JSON.stringify(makeSetup({ scan, days: 21, now: evening })), evening), { role: "Finance", code: "abcd2345", now: evening });
    addEvent(log, { kind: "open", url: "https://app.example.com/orders", at: new Date(evening) });
    const file = readUsageFile(JSON.stringify(makeUsageFile(log, evening)), scan);
    assert.deepEqual([file.from, file.to, file.screens["/orders"].days], ["2026-12-01", "2026-12-01", ["2026-12-01"]]);
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});

test("a setup file and a count hold no name from an address", () => {
  const odd = scanOf([page("Unnamed screen", screenKey("https://app.example.com/projects/zanzibar-holdings"))], { params: { "/list.nl": ["kind"] } });
  const text = JSON.stringify(makeSetup({ scan: odd, days: 21, now: NOW }));
  assert.doesNotMatch(text, /zanzibar/i);
  const log = startLog(readSetup(text, NOW), { role: "Finance", code: "abcd2345", now: NOW });
  addEvent(log, { kind: "open", url: "https://app.example.com/projects/zanzibar-holdings", at: at("02") });
  addEvent(log, { kind: "open", url: "https://app.example.com/list.nl?kind=orders", at: at("02") });
  assert.deepEqual(Object.keys(log.screens), [Object.keys(odd.pages)[0], "/list.nl?kind=orders"]);
  assert.equal(readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), odd).screens[Object.keys(odd.pages)[0]].opens, 1);
});

/** The page script in a made-up page: what it sends, and a clock, a state, and an address to change. */
function recorder(address = "https://app.example.com/dashboards", label = "") {
  const sent = [];
  const listeners = {};
  const page = { now: Date.parse("2026-12-01T10:00:00"), state: "on", sent, hear: null, location: { href: address } };
  const part = () => ({ attachShadow: part, append() {}, addEventListener() {}, remove() {}, isConnected: true });
  class Element { matches(what) { return what.startsWith("button"); } getAttribute(name) { return name === "aria-label" ? label : ""; } innerText = "Save"; }
  const window = {};
  window.top = window;
  const listen = (type, run) => { (listeners[type] ||= []).push(run); };
  vm.runInNewContext(readFileSync(new URL("../../extension/content/recorder.js", import.meta.url), "utf8"), {
    window, Element, location: page.location, setTimeout,
    document: { visibilityState: "visible", readyState: "complete", addEventListener: listen, createElement: part }, addEventListener: listen, CSSStyleSheet: class { replaceSync() {} },
    Date: class extends Date { constructor() { super(page.now); } },
    chrome: { runtime: { sendMessage: async (message) => { sent.push(message.label && label ? message.label : message.kind || message.type); return page.state; }, onMessage: { addListener(run) { page.hear = run; } } }, storage: { onChanged: { addListener() {} } } },
  });
  page.settle = () => new Promise((resolve) => setImmediate(resolve));
  page.seen = (type) => { sent.length = 0; for (const run of listeners[type]) run({ isTrusted: true, composedPath: () => [new Element()] }); return [...sent]; };
  return page;
}

test("a tab left open for days counts once on each day it is used", async () => {
  const page = recorder();
  const { sent, seen, settle } = page;
  seen("visibilitychange");
  await settle();
  assert.deepEqual(seen("visibilitychange"), ["state"], "the same day counts once, and the badge is brought up to date");
  page.now += 864e5;
  assert.deepEqual(seen("visibilitychange"), ["open"]);
  page.now += 864e5;
  assert.deepEqual(seen("click"), ["open", "press"], "a tab that stayed in view all night");
  assert.deepEqual(seen("click"), ["press"]);
  await settle();
  page.now += 864e5;
  page.state = "paused";
  seen("visibilitychange");
  await settle();
  page.state = "on";
  sent.length = 0;
  page.hear({ type: "counting", state: page.state });
  assert.deepEqual(sent, ["open"], "a screen opened during a pause counts when counting goes on");
  page.hear({ type: "counting", state: page.state });
  assert.deepEqual(sent, ["open"]);
});

test("on a Fiori launchpad an app counts once, whatever is opened inside it", async () => {
  const flp = "https://erp.example.com/sap/bc/ui2/flp?sap-client=100";
  const page = recorder(flp + "#SalesOrder-manage");
  const go = async (hash) => { page.location.href = flp + hash; const got = page.seen("visibilitychange"); await page.settle(); return got; };
  await page.settle();
  assert.deepEqual(await go("#SalesOrder-manage&/?sap-iapp-state=TAS1"), ["state"], "the app writes its state into the address");
  assert.deepEqual(await go("#SalesOrder-manage&/Header('4500000001')"), ["state"]);
  assert.deepEqual(await go("#PurchaseOrder-manage"), ["open"]);
  assert.deepEqual(await go("#PurchaseOrder-manage?Plant=10&Group=2"), ["open"]);
  for (const inside of ["&/Items", "&/Items('7')?a=1&/b"]) assert.deepEqual(await go("#PurchaseOrder-manage?Plant=10&Group=2" + inside), ["state"], inside);
  assert.deepEqual(await go("#SalesOrder-manage"), ["open"]);
  assert.deepEqual(recorder(flp + "#Shell-home", "Manage Sales Orders\nSAP\n640\nNeutral\nopen\nNavigation Tile").seen("click"), ["Manage Sales Orders"], "a tile is pressed by its name");
});

test("what staff open inside a launchpad app counts for the app", () => {
  const flp = "/sap/bc/ui2/flp";
  const params = { [flp]: ["#app", "status"] };
  const found = { ...scanOf([page("Manage Sales Orders", `${flp}#/sales-order-manage`), page("Manage Purchase Orders", `${flp}#/purchase-order-manage`), page("Unnamed screen", screenKey(`https://app.example.com${flp}#ZBonus4711-run`, { params }))]), params };
  const log = startLog(readSetup(JSON.stringify(makeSetup({ scan: found, now: NOW })), NOW), { role: "Sales", code: "abcdefgh", now: NOW });
  for (const hash of ["#SalesOrder-manage", "#SalesOrder-manage&/Header('4500000001')", "#SalesOrder-manage?Status=open&/x", "#ZZanzibar-open?Customer=Zanzibar", "#MaintenanceOrder-find", "#ZBonus4711-run"]) addEvent(log, { kind: "open", url: `https://app.example.com${flp}?sap-client=100${hash}`, at: at("02") });
  const file = readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), found);
  assert.equal(file.screens[`${flp}#/sales-order-manage`]?.opens, 3, JSON.stringify(file.screens));
  assert.doesNotMatch(JSON.stringify([log, file]), /zanzibar|450000|4711/i);
  const { rows } = buildAudit({ scan: found, usage: mergeUsage([file]) });
  assert.match(rows.find((r) => r.name === "Manage Sales Orders").because, /^Used by 1 of 1 people/);
  assert.match(rows.find((r) => r.name === "Manage Purchase Orders").because, /Not opened by the 1 person counted/);
  assert.ok(rows.some((r) => r.name === "Maintenance Order Find") && rows.filter((r) => r.name === "Unnamed screen" && r.recorded?.opens === 1).length === 2, rows.map((r) => r.name).join());
});

test("staff use counts for a tile only when they opened that tile's own app and filter", () => {
  const flp = "/sap/bc/ui2/flp";
  const params = { [flp]: ["#app", "plant", "status", "sap-ui2-tcode"] };
  const key = (hash) => screenKey(`https://app.example.com${flp}${hash}`, { params });
  const tile = (name, hash, extra) => page(name, key(hash), extra);
  const form = { label: "Create purchase order", path: safePath(key("#Shell-startGUI?sap-ui2-tcode=ME21N")), group: "Purchasing" };
  const found = { ...scanOf([
    tile("Manage Suppliers", "#Supplier-manage?Plant=1000"), tile("Display Sales Order", "#Shell-startGUI?sap-ui2-tcode=VA03"),
    // This one did not load in the scan, but it is a tile all the same.
    tile("Manage Purchase Orders", "#PurchaseOrder-manage", { status: "failed" }), tile("Late Purchase Orders", "#PurchaseOrder-manage?Status=late"),
  ]), params, skipped: { "opens-a-form": [form] } };
  const log = startLog(readSetup(JSON.stringify(makeSetup({ scan: found, now: NOW })), NOW), { role: "Sales", code: "abcd1234", now: NOW });
  for (const hash of ["#Supplier-manage", "#Supplier-manage?Plant=2000", "#Supplier-manage?Plant=1000&/x", "#Shell-startGUI?sap-ui2-tcode=VA01", "#PurchaseOrder-manage", "#ZLeave-show"]) addEvent(log, { kind: "open", url: `https://app.example.com${flp}${hash}`, at: new Date(NOW) });
  const { rows } = buildAudit({ scan: found, usage: mergeUsage([readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), found)]) });
  const opens = (name) => rows.find((r) => r.name === name)?.recorded?.opens || 0;
  assert.deepEqual(["Manage Suppliers", "Display Sales Order", "Manage Purchase Orders", "Late Purchase Orders"].map(opens), [1, 0, 1, 0], JSON.stringify(rows.map((r) => [r.name, r.key, r.recorded?.opens])));
  assert.equal(opens("Create purchase order"), 0, "another app that has no listed name is not this form");
});

test("one tile is enough to tell what it opens from everything else that its app can open", () => {
  const flp = "https://app.example.com/sap/bc/ui2/flp";
  const gui = "https://app.example.com/sap/bc/gui/sap/its/webgui";
  const report = (name) => `${flp}#Shell-startGUI?sap-ui2-tcode=*SA38%20RS38M-PROGRAMM=${name}${"%20S_BUKRS-LOW=1000%20S_WERKS-LOW=2000%20S_GJAHR-LOW=2026".repeat(2)}`;
  for (const [own, other] of [
    [`${flp}#Shell-startGUI?sap-ui2-tcode=VA05`, `${flp}#Shell-startGUI?sap-ui2-tcode=ME23N`],
    [`${flp}#Shell-startWDA?sap-ui2-wd-appl=S_EPM&sap-ui2-wd-conf-id=ORDERS`, `${flp}#Shell-startWDA?sap-ui2-wd-appl=S_EPM&sap-ui2-wd-conf-id=STOCK`],
    [`${flp}#KPI-analyze?EvaluationId=.E.1`, `${flp}#KPI-analyze?EvaluationId=.E.2`],
    [report("ZORDERS"), report("ZSTOCK")], [report("ZORDERS"), `${flp}#Shell-startGUI?sap-ui2-tcode=ME23N`],
    [`${gui}?~transaction=VA05`, `${gui}?~transaction=ME23N`],
  ]) {
    const app = own.startsWith(flp);
    const params = learnParams([{ href: own, text: "Display Sales Orders", area: "nav", tile: true, app, route: app }], new Set());
    const found = { ...scanOf([page("Display Sales Orders", screenKey(own, { params }))]), params };
    const opens = (url) => {
      const log = startLog(readSetup(JSON.stringify(makeSetup({ scan: found, now: NOW })), NOW), { role: "Sales", code: "abcd1234", now: NOW });
      addEvent(log, { kind: "open", url, at: new Date(NOW) });
      const { rows } = buildAudit({ scan: found, usage: mergeUsage([readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), found)]) });
      return rows.find((r) => r.name === "Display Sales Orders").recorded?.opens || 0;
    };
    assert.deepEqual([opens(own), opens(other)], [1, 0], `${own}\n${other}`);
  }
});

test("records opened by staff count for their list, also where its address is kept as a code", () => {
  const scope = { ...scan.scope, domain: "example.com" };
  const zanzibar = screenKey("https://zanzibar.example.com/orders", { scope });
  const quiet = scanOf([page("Lease abstracts", ABSTRACTS), page("Orders", zanzibar)], { scope });
  const log = startLog(readSetup(JSON.stringify(makeSetup({ scan: quiet, days: 21, now: NOW })), NOW, () => "example.com"), { role: "Finance", code: "abcd2345", now: NOW });
  for (const url of ["https://app.example.com/abstracts?id=991", "https://zanzibar.example.com/orders/991/quillfeather"]) addEvent(log, { kind: "open", url, at: at("02") });
  assert.deepEqual(Object.keys(log.screens), [`${ABSTRACTS}?:id`, `${zanzibar}/:id/:x`]);
  const usage = mergeUsage([readUsageFile(JSON.stringify(makeUsageFile(log, NOW)), quiet)]);
  assert.deepEqual(buildAudit({ scan: quiet, usage, now: NOW }).rows.map((row) => [row.key, row.bucket]).sort(), [[zanzibar, "used"], [ABSTRACTS, "used"]].sort());
});
