import assert from "node:assert/strict";
import test from "node:test";
import { addEvent, makeSetup, makeUsageFile, mergeUsage, readSetup, readUsageFile, startLog } from "../../extension/lib/recording.js";
import { page, scanOf } from "./helpers.mjs";

const NOW = "2026-12-01T09:00:00Z";
const scan = scanOf([page("Lease abstracts", "/abstracts"), page("Orders", "/orders")]);
const setup = () => readSetup(JSON.stringify(makeSetup({ scan, days: 21, now: NOW })), NOW);
const at = (day) => new Date(`2026-12-${day}T12:00:00Z`);

test("the setup file tells staff what is counted, for one app, until a date", () => {
  const file = makeSetup({ scan, days: 21, now: NOW });
  assert.equal(file.app.host, "app.example.com");
  assert.equal(file.until, "2026-12-22");
  assert.deepEqual(file.screens, ["/abstracts", "/orders"]);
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
  assert.deepEqual(Object.keys(log.screens).sort(), ["/abstracts", "/customers/:id", "/orders", "/orders/:id"]);
  assert.deepEqual(log.screens["/orders"].actions, { "Email …": 1, "Other button": 1 });
  assert.doesNotMatch(JSON.stringify(log), /zanzibar|jane|smith|991/i);
});

test("counting ends by itself", () => {
  const log = startLog(setup(), { role: "Finance", code: "abcd2345", now: NOW });
  assert.equal(addEvent(log, { kind: "open", url: "https://app.example.com/orders", at: new Date("2026-12-23T12:00:00Z") }), "ended");
  assert.deepEqual(log.screens, {});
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
  const dirty = read({ role: "Jane Smith", screens: { "/customers/zanzibar": { opens: 2.5, days: ["2026-12-02", "x"], actions: { "<b>Jane</b>": 2, Save: -4 } }, __proto__x: 1 } });
  assert.doesNotMatch(JSON.stringify(dirty), /zanzibar|jane|<b>/i);
  assert.equal(dirty.role, "Other");
});

test("a newer file from the same person replaces the older one", () => {
  const file = (code, opens, to) => ({ type: "saas-rebuild/usage-file", version: 1, app: "app.example.com", code, role: "Finance", from: "2026-12-01", to, screens: { "/orders": { opens, days: ["2026-12-01", "2026-12-02"], actions: { Save: opens } } } });
  const merged = mergeUsage([file("aaaaaaaa", 2, "2026-12-05"), file("aaaaaaaa", 5, "2026-12-14"), file("bbbbbbbb", 1, "2026-12-21")]);
  assert.equal(merged.people, 2);
  assert.equal(merged.windowDays, 21);
  assert.deepEqual(merged.screens["/orders"], { opens: 6, people: 2, days: 2, actions: { Save: 6 } });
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
