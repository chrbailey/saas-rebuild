import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { addEvent, makeSetup, makeUsageFile, mergeUsage, readSetup, readUsageFile, startLog, turn } from "../../extension/lib/recording.js";
import { screenKey } from "../../extension/lib/routes.js";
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

test("a tab left open for days counts once on each day it is used", async () => {
  const sent = [];
  const listeners = {};
  let now = Date.parse("2026-12-01T10:00:00");
  let state = "on";
  let hear;
  const part = () => ({ attachShadow: part, append() {}, addEventListener() {}, remove() {}, isConnected: true });
  class Element { matches(what) { return what.startsWith("button"); } getAttribute() { return ""; } innerText = "Save"; }
  const window = {};
  window.top = window;
  const listen = (type, run) => { (listeners[type] ||= []).push(run); };
  vm.runInNewContext(readFileSync(new URL("../../extension/content/recorder.js", import.meta.url), "utf8"), {
    window, Element, location: { href: "https://app.example.com/dashboards" }, setTimeout,
    document: { visibilityState: "visible", readyState: "complete", addEventListener: listen, createElement: part }, addEventListener: listen, CSSStyleSheet: class { replaceSync() {} },
    Date: class extends Date { constructor() { super(now); } },
    chrome: { runtime: { sendMessage: async (message) => { sent.push(message.kind || message.type); return state; }, onMessage: { addListener(run) { hear = run; } } }, storage: { onChanged: { addListener() {} } } },
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const seen = (type) => { sent.length = 0; for (const run of listeners[type]) run({ isTrusted: true, composedPath: () => [new Element()] }); return [...sent]; };
  seen("visibilitychange");
  await settle();
  assert.deepEqual(seen("visibilitychange"), ["state"], "the same day counts once, and the badge is brought up to date");
  now += 864e5;
  assert.deepEqual(seen("visibilitychange"), ["open"]);
  now += 864e5;
  assert.deepEqual(seen("click"), ["open", "press"], "a tab that stayed in view all night");
  assert.deepEqual(seen("click"), ["press"]);
  await settle();
  now += 864e5;
  state = "paused";
  seen("visibilitychange");
  await settle();
  state = "on";
  sent.length = 0;
  hear({ type: "counting", state });
  assert.deepEqual(sent, ["open"], "a screen opened during a pause counts when counting goes on");
  hear({ type: "counting", state });
  assert.deepEqual(sent, ["open"]);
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
