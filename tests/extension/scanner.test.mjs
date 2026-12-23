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
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"], ["/deals", "Deals"]);
  const refused = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", { status: 403 }), "/bills": facts("/bills", { status: 403 }) });
  assert.equal((await runScan(start(), refused.driver, quick)).status, "refused");
  assert.deepEqual(refused.visited, ["/home", "/orders", "/bills"]);
  const role = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", { denied: true }), "/bills": facts("/bills", { denied: true }) });
  const scan = await runScan(start(), role.driver, quick);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/orders"].status, "denied");
  const slow = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", { status: 429 }) });
  assert.equal((await runScan(start(), slow.driver, quick)).status, "too-fast");
});

test("pages that fail to load are noted, and three in a row stop the scan", async () => {
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"], ["/deals", "Deals"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/orders": null, "/bills": null, "/tasks": null });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "not-loading");
  assert.equal(scan.pages["/orders"].status, "error");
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
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"], ["/deals", "Deals"]);
  const once = app({ "/home": facts("/home", { links }), "/orders": { left: true } });
  const scan = await runScan(start(), once.driver, quick);
  assert.equal(scan.status, "done");
  assert.deepEqual(scan.skipped["leaves-the-app"].map((s) => s.path), ["/orders"]);
  assert.equal(scan.pages["/orders"], undefined);

  let signedIn = false;
  const gate = (path) => () => (signedIn ? facts(path) : { left: true });
  const { visited, driver } = app({ "/home": facts("/home", { links }), "/orders": gate("/orders"), "/bills": gate("/bills") });
  const saved = JSON.parse(JSON.stringify(await runScan(start(), driver, quick)));
  assert.equal(saved.status, "left-the-app");
  assert.equal(saved.skipped["leaves-the-app"], undefined);
  signedIn = true;
  assert.equal((await runScan(saved, driver, quick)).status, "done");
  assert.deepEqual(visited, ["/home", "/orders", "/bills", "/orders", "/bills", "/tasks", "/deals"]);
});

test("pages that always leave the app cannot trap the scan", async () => {
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/orders": { left: true }, "/bills": { left: true } });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "left-the-app");
  assert.equal((await runScan(scan, driver, quick)).status, "done");
  assert.equal(scan.skipped["leaves-the-app"].length, 2);
  assert.equal(scan.pages["/tasks"].status, "opened");
});

test("a scan cut off in the middle of a page opens that page again", async () => {
  const pages = { "/home": facts("/home", { links: nav(["/orders", "Orders"], ["/bills", "Bills"]) }) };
  const { driver } = app(pages);
  let saved = null;
  // The panel closes while /orders is loading: what was last saved is all that is left.
  const cut = { visit: (url) => (url.endsWith("/orders") ? new Promise(() => {}) : driver.visit(url)) };
  runScan(start(), cut, { ...quick, onProgress: async (scan, item) => { if (item?.key === "/orders") saved = JSON.stringify(scan); } });
  while (!saved) await new Promise((resolve) => setTimeout(resolve, 5));
  const scan = await runScan(JSON.parse(saved), driver, quick);
  assert.equal(scan.status, "done");
  assert.deepEqual(Object.keys(scan.pages).sort(), ["/bills", "/home", "/orders"]);
});

test("one page that always looks like a sign-in or a robot check is passed over", async () => {
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"]);
  for (const [odd, status] of [[{ login: true }, "signed-out"], [{ captcha: true }, "challenged"]]) {
    const { driver } = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", odd) });
    const scan = await runScan(start(), driver, quick);
    assert.equal(scan.status, status);
    assert.equal((await runScan(scan, driver, quick)).status, "done");
    assert.equal(scan.pages["/orders"].status, "unread");
    assert.equal(scan.pages["/tasks"].status, "opened");
  }
  const out = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", { login: true }), "/bills": facts("/bills", { login: true }), "/tasks": facts("/tasks", { login: true }) });
  const scan = await runScan(start(), out.driver, quick);
  for (let n = 0; n < 3; n += 1) assert.equal((await runScan(scan, out.driver, quick)).status, "signed-out", "a real sign-out keeps every page waiting");
  assert.equal(scan.queue.length, 3);
});

test("waiting addresses that were lost at a restart are found again from the front page", async () => {
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/": facts("/home", { links }) });
  const scan = await runScan(start(), driver, { limits: { pauseMs: 0, pages: 1 } });
  scan.queue = scan.queue.map(({ href, ...item }) => ({ ...item, href: null }));
  scan.queue.push({ href: null, key: "/gone", label: "Gone", group: "", area: "nav" });
  await runScan(scan, driver, quick);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/orders"].status, "opened");
  assert.equal(scan.pages["/gone"].status, "queued");
  assert.equal(scan.pages["/home"].name, "Home");
});

test("a scan that found no menu starts again from the page the admin has open", async () => {
  const { visited, driver } = app({ "/home": facts("/home"), "/start": facts("/start", { links: nav(["/orders", "Orders"]) }) });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "no-menu");
  assert.equal((await runScan(scan, driver, { ...quick, from: HOST + "/start" })).status, "done");
  assert.deepEqual(visited, ["/home", "/start", "/orders"]);
});

test("a menu entry's name is reported when it could be a person, and never kept", async () => {
  const heard = [];
  const { driver } = app({ "/home": facts("/home", { links: [...main(["/kudos", "Kudos"]), ...nav(["/kudos", "Kudos"], ["/orders", "Orders"])] }) });
  const scan = await runScan(start(), driver, { ...quick, unsure: (key, label) => heard.push([key, label]) });
  assert.deepEqual(heard.map(([, label]) => label), ["Kudos"]);
  assert.equal(scan.pages[heard[0][0]].name, "Unnamed screen");
  assert.doesNotMatch(JSON.stringify(scan), /kudos/i);
});

test("three failed pages are tried once more when the scan goes on", async () => {
  const links = nav(["/orders", "Orders"], ["/bills", "Bills"], ["/tasks", "Tasks"], ["/deals", "Deals"]);
  let down = true;
  const page = (path) => () => (down ? facts(path, { status: 503 }) : facts(path));
  const { driver } = app({ "/home": facts("/home", { links }), "/orders": page("/orders"), "/bills": page("/bills"), "/tasks": page("/tasks") });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "not-loading");
  down = false;
  await runScan(scan, driver, quick);
  assert.equal(scan.status, "done");
  assert.ok(Object.values(scan.pages).every((p) => p.status === "opened"));
  assert.equal(scan.pages["/orders"].name, "Orders");
});
