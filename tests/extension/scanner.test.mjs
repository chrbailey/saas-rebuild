import assert from "node:assert/strict";
import test from "node:test";
import { addPage, createScan, runScan } from "../../extension/lib/scanner.js";

const HOST = "https://app.example.com";
const SCOPE = { label: "example.com", host: "app.example.com", domain: "example.com", protocol: "https:", origins: ["https://*.example.com/*"] };

function facts(path, extra = {}) {
  return {
    url: HOST + path, top: true, status: 200, hidden: false, settled: true, title: "", login: false, denied: false, locked: false, captcha: false,
    links: [], rowLinks: 0, recentLinks: 0, unopened: [], actions: [], fields: 0, switches: 0, tables: [], empty: false, filtered: null, seats: [], ...extra,
  };
}
const nav = (...items) => items.map(([path, text, group = ""]) => ({ href: path.startsWith("http") ? path : HOST + path, text, group, area: "nav" }));
const main = (...items) => items.map(([path, text]) => ({ href: HOST + path, text, group: "", area: "main" }));

function app(pages) {
  const visited = [];
  return { visited, driver: { async visit(url) {
    const path = url.replace(HOST, "");
    visited.push(path);
    const page = typeof pages[path] === "function" ? pages[path]() : pages[path];
    return page === undefined ? facts(path) : page;
  } } };
}
const start = (extra = {}) => createScan({ startUrl: HOST + "/home", scope: SCOPE, since: "2021-03-01", now: "2026-12-23T10:00:00Z", ...extra });
const quick = { limits: { pauseMs: 0 } };

test("menus come first, and acting or outside addresses are listed instead of opened", async () => {
  const { visited, driver } = app({
    "/home": facts("/home", { links: [...main(["/tips", "Tips"]), ...nav(["/invoices", "Invoices", "Sales"], ["/logout", "Log out"], ["/invoices/new", "New invoice"],
      ["/invoices/991", "Invoice 991"], ["https://help.example.com/a", "Help"], ["https://other.test/x", "Partner"], ["/campaigns/3/send", "Send"], ["/pricing", "Upgrade"])], unopened: ["Reports", "Jane Smith"] }),
  });
  const scan = await runScan(start(), driver, quick);
  assert.deepEqual(visited, ["/home", "/invoices", "/tips"]);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/invoices"].name, "Invoices");
  assert.equal(scan.pages["/invoices"].group, "Sales");
  assert.deepEqual(Object.fromEntries(Object.entries(scan.skipped).map(([k, v]) => [k, v.length])), { "sign-out": 1, "opens-a-form": 1, help: 1, "changes-data": 1, "not-in-plan": 1 });
  assert.deepEqual(scan.unopened, ["Reports"]);
});

test("customer names never enter the saved scan", async () => {
  const { visited, driver } = app({
    "/home": facts("/home", { links: nav(["/customers", "Customers"], ["/me", "Jane Smith"]), actions: ["Email Jane Smith"] }),
    "/customers": facts("/customers", { title: "Customers", links: main(["/customers/zanzibar-holdings", "Zanzibar Holdings"], ["/customers/archived", "Archived"]),
      tables: [{ headers: ["Name", "Zanzibar rate"], rows: 2, samples: 0, total: { value: 2, atLeast: false }, columns: [] }] }),
  });
  const scan = await runScan(start(), driver, quick);
  assert.ok(!visited.includes("/customers/zanzibar-holdings"));
  assert.ok(visited.includes("/customers/archived"));
  assert.doesNotMatch(JSON.stringify(scan), /zanzibar|jane|smith/i);
  assert.equal(scan.recordLinks, 1);
});

test("the page limit is reported, and what was left stays on the list", async () => {
  const { visited, driver } = app({ "/home": facts("/home", { links: nav(...["orders", "bills", "tasks", "deals", "leads"].map((p) => ["/" + p, p])) }) });
  const scan = await runScan(start(), driver, { limits: { pauseMs: 0, pages: 3 } });
  assert.equal(visited.length, 3);
  assert.equal(scan.status, "page-limit");
  assert.equal(scan.queue.length, 3);
  await runScan(scan, driver, { limits: { pauseMs: 0, pages: 50 } });
  assert.equal(scan.status, "done");
  assert.equal(new Set(visited).size, visited.length);
});

test("a sign-in page stops the scan, and it carries on from the same place", async () => {
  let signedIn = false;
  const { visited, driver } = app({
    "/home": facts("/home", { links: nav(["/orders", "Orders"], ["/bills", "Bills"]) }),
    "/orders": () => (signedIn ? facts("/orders") : facts("/login", { login: true })),
  });
  const saved = JSON.parse(JSON.stringify(await runScan(start(), driver, quick)));
  assert.equal(saved.status, "signed-out");
  assert.equal(saved.pages["/orders"], undefined);
  signedIn = true;
  const scan = await runScan(saved, driver, quick);
  assert.equal(scan.status, "done");
  assert.deepEqual(visited, ["/home", "/orders", "/orders", "/bills"]);
});

test("two refusals in a row stop the scan; a page the role cannot see does not", async () => {
  const links = nav(["/a", "Orders"], ["/b", "Bills"], ["/c", "Tasks"], ["/d", "Deals"]);
  const refused = app({ "/home": facts("/home", { links }), "/a": facts("/a", { status: 403 }), "/b": facts("/b", { status: 403 }) });
  assert.equal((await runScan(start(), refused.driver, quick)).status, "refused");
  assert.deepEqual(refused.visited, ["/home", "/a", "/b"]);
  const role = app({ "/home": facts("/home", { links }), "/a": facts("/a", { denied: true }), "/b": facts("/b", { denied: true }) });
  const scan = await runScan(start(), role.driver, quick);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/a"].status, "denied");
  const slow = app({ "/home": facts("/home", { links }), "/a": facts("/a", { status: 429 }) });
  assert.equal((await runScan(start(), slow.driver, quick)).status, "refused");
});

test("pages that fail to load are noted, and three in a row stop the scan", async () => {
  const links = nav(["/a", "Orders"], ["/b", "Bills"], ["/c", "Tasks"], ["/d", "Deals"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/a": null, "/b": null, "/c": null });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "not-loading");
  assert.equal(scan.pages["/a"].status, "error");
});

test("redirects do not invent features", async () => {
  const { driver } = app({
    "/home": facts("/home", { links: nav(["/forecast", "Forecast"], ["/old", "Old orders"], ["/orders", "Orders"], ["/deals", "Deals"]) }),
    "/forecast": facts("/upgrade/pro"), "/old": facts("/orders"), "/deals": facts("/deals/board"),
  });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.pages["/forecast"].status, "locked");
  assert.equal(scan.pages["/old"], undefined);
  assert.equal(scan.pages["/orders"].name, "Orders");
  assert.equal(scan.pages["/deals"].alias, "/deals/board");
});

test("one crowded page cannot use up the whole scan", async () => {
  const many = main(...Array.from({ length: 80 }, (_, i) => [`/reports/sales-${"abcdefghij"[i % 10]}${"klmnopqr"[Math.floor(i / 10)]}`, "Sales report"]));
  const { visited, driver } = app({ "/home": facts("/home", { links: nav(["/reports", "Reports"], ["/orders", "Orders"]) }), "/reports": facts("/reports", { links: many }) });
  const scan = await runScan(start(), driver, quick);
  assert.ok(visited.length <= 30, String(visited.length));
  assert.ok(scan.notOpened >= 50);
});

test("a page opened by hand joins the scan", async () => {
  const scan = await runScan(start(), app({}).driver, quick);
  addPage(scan, facts("/payroll", { title: "Payroll", links: nav(["/pay-runs", "Pay runs"]) }));
  assert.equal(scan.pages["/payroll"].name, "Payroll");
  assert.equal(scan.queue.length, 1);
  assert.throws(() => addPage(scan, facts("/x", { url: "https://other.test/x" })), /another site/);
});

test("one link that leaves the app is noted; two in a row look like sign-in and stop the scan", async () => {
  const links = nav(["/a", "Orders"], ["/b", "Bills"], ["/c", "Tasks"], ["/d", "Deals"]);
  const once = app({ "/home": facts("/home", { links }), "/a": { left: true } });
  const scan = await runScan(start(), once.driver, quick);
  assert.equal(scan.status, "done");
  assert.deepEqual(scan.skipped["leaves-the-app"].map((s) => s.path), ["/a"]);
  assert.equal(scan.pages["/a"], undefined);

  let signedIn = false;
  const gate = (path) => () => (signedIn ? facts(path) : { left: true });
  const { visited, driver } = app({ "/home": facts("/home", { links }), "/a": gate("/a"), "/b": gate("/b") });
  const saved = JSON.parse(JSON.stringify(await runScan(start(), driver, quick)));
  assert.equal(saved.status, "left-the-app");
  assert.equal(saved.skipped["leaves-the-app"], undefined);
  signedIn = true;
  assert.equal((await runScan(saved, driver, quick)).status, "done");
  assert.deepEqual(visited, ["/home", "/a", "/b", "/a", "/b", "/c", "/d"]);
});

test("pages that always leave the app cannot trap the scan", async () => {
  const links = nav(["/a", "Orders"], ["/b", "Bills"], ["/c", "Tasks"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/a": { left: true }, "/b": { left: true } });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "left-the-app");
  assert.equal((await runScan(scan, driver, quick)).status, "done");
  assert.equal(scan.skipped["leaves-the-app"].length, 2);
  assert.equal(scan.pages["/c"].status, "opened");
});
