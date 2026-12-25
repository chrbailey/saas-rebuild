import assert from "node:assert/strict";
import test from "node:test";
import { buildAudit } from "../../extension/lib/evidence.js";
import { renderReport } from "../../extension/lib/report-view.js";
import { addPage, createScan, runScan, settleName } from "../../extension/lib/scanner.js";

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
  assert.deepEqual(Object.fromEntries(Object.entries(scan.skipped).map(([k, v]) => [k, v.length])), { "sign-out": 1, "opens-a-form": 1, help: 1, "changes-data": 1, "not-in-plan": 1, "leaves-the-app": 1 });
  assert.deepEqual(scan.unopened, ["Reports", "some with a name that could be a person's"]);
});

test("two screens with the same path at two addresses of the app are both opened", async () => {
  const reports = "https://billing.example.com/reports";
  const { visited, driver } = app({
    "/home": facts("/home", { links: nav(["/reports", "Reports", "Sales"], [reports, "Reports", "Accounting"], ["https://billing.example.com/", "Billing"]) }),
    [reports]: { ...facts("/reports"), url: reports },
    "https://billing.example.com/": { ...facts("/"), url: "https://billing.example.com/" },
  });
  const scan = await runScan(start(), driver, quick);
  assert.deepEqual(visited, ["/home", "/reports", reports, "https://billing.example.com/"]);
  assert.deepEqual(Object.values(scan.pages).map((page) => [page.key, page.name, page.group]).slice(1), [["/reports", "Reports", "Sales"], ["/@billing/reports", "Reports", "Accounting"], ["/@billing", "Billing", ""]]);
});

test("another customer's workspace is never opened", async () => {
  const visited = [];
  const mine = "https://zanzibar.example.com";
  const scan = await runScan(createScan({ startUrl: mine + "/home", scope: { ...SCOPE, host: "zanzibar.example.com" }, since: "2021-03-01" }), { async visit(url) {
    visited.push(url);
    return { ...facts("/"), url, links: [["https://quillfeather.example.com/home", "Quillfeather"], ["https://quillfeather.example.com/orders", "Orders"], [mine + "/invoices", "Invoices"]].map(([href, text]) => ({ href, text, group: "", area: "nav" })) };
  } }, quick);
  assert.deepEqual(visited, [mine + "/home", mine + "/invoices"]);
  assert.equal(scan.skipped["leaves-the-app"].length, 2);
  assert.doesNotMatch(JSON.stringify({ ...scan, scope: null, queue: null }), /quillfeather/i);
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
  const out = app({ "/home": facts("/home", { links }), "/orders": facts("/orders", { login: true }), "/bills": facts("/bills", { login: true }), "/tasks": facts("/tasks", { login: true }), "/": facts("/", { login: true }) });
  const scan = await runScan(start(), out.driver, quick);
  for (let n = 0; n < 3; n += 1) assert.equal((await runScan(scan, out.driver, quick)).status, "signed-out", "a real sign-out keeps every page waiting");
  assert.equal(scan.queue.length, 3);
});

test("a tab that closes during the last look at the front page leaves the odd page waiting", async () => {
  const pages = { "/home": facts("/home", { links: nav(["/vault", "Vault"], ["/orders", "Orders"]) }), "/vault": facts("/vault", { login: true }) };
  const { driver } = app(pages);
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "signed-out");
  // The person signs in again. The other page reads well, and then the tab is closed.
  delete scan.queue;
  scan.queue = [{ href: HOST + "/vault", key: "/vault", label: "Vault", group: "", area: "nav" }];
  const closing = { async visit(url) {
    if (url === HOST + "/") throw Object.assign(new Error("The scan tab was closed."), { fatal: true });
    return driver.visit(url);
  } };
  scan.queue[0].asked = true;
  await runScan(scan, closing, quick);
  assert.equal(scan.status, "tab-closed");
  assert.deepEqual([scan.pages["/vault"], scan.queue.length], [undefined, 1]);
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
  const scan = await runScan(start(), driver, { ...quick, unsure: (key, { label }) => heard.push([key, label]) });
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

/** What is left of a scan after Chrome was closed: every address is gone. */
const restarted = (scan) => { const saved = JSON.parse(JSON.stringify(scan)); return { ...saved, queue: saved.queue.map((item) => ({ ...item, href: null })) }; };

test("after a restart, links found on pages that were read are found again", async () => {
  const top = nav(["/home", "Home"], ["/invoices", "Invoices"], ["/settings", "Settings"], ["/reports", "Reports"]);
  const side = [...top, ...nav(["/settings/taxes", "Taxes"], ["/settings/currencies", "Currencies"])];
  const { driver } = app({ "/home": facts("/home", { links: top }), "/": facts("/home", { links: top }), "/invoices": facts("/invoices", { links: [...top, ...main(["/invoices/recurring", "Recurring invoices"])] }),
    "/settings": facts("/settings", { links: side }), "/settings/taxes": facts("/settings/taxes", { links: side }), "/settings/currencies": facts("/settings/currencies", { links: side }), "/reports": facts("/reports", { links: top }) });
  let left = 4;
  const scan = restarted(await runScan(start(), driver, { ...quick, shouldStop: () => (left -= 1) < 0 }));
  assert.equal(scan.status, "paused");
  await runScan(scan, driver, quick);
  assert.equal(scan.status, "done");
  assert.deepEqual(Object.values(scan.pages).filter((p) => p.status === "opened").map((p) => p.key).sort(), ["/home", "/invoices", "/invoices/recurring", "/reports", "/settings", "/settings/currencies", "/settings/taxes"]);
  assert.equal(scan.notOpened, 0);
});

test("a link that cannot be found again after a restart is reported", async () => {
  const top = nav(["/home", "Home"], ["/orders", "Orders"]);
  const { driver } = app({ "/home": facts("/home", { links: [...top, ...main(["/tips", "Tips"])] }), "/": facts("/home", { links: top }), "/orders": facts("/orders", { links: top }) });
  let left = 2;
  const scan = restarted(await runScan(start(), driver, { ...quick, shouldStop: () => (left -= 1) < 0 }));
  await runScan(scan, app({ "/": facts("/home", { links: top }), "/home": facts("/home", { links: top }) }).driver, quick);
  assert.equal(scan.status, "done");
  assert.equal(scan.notOpened, 1);
  assert.deepEqual(Object.keys(scan.lost).length, 1);
});

test("a page that left the app just before the panel closed is still waiting", async () => {
  const links = nav(["/home", "Home"], ["/payroll", "Payroll"], ["/invoices", "Invoices"]);
  let saved = null;
  const cut = { visit: async (url) => (url.endsWith("/payroll") ? { left: true } : url.endsWith("/invoices") ? new Promise(() => {}) : facts("/home", { links })) };
  runScan(start(), cut, { ...quick, onProgress: async (scan, item) => { if (item?.key === "/invoices") saved = JSON.stringify(scan); } });
  while (!saved) await new Promise((resolve) => setTimeout(resolve, 5));
  const scan = await runScan(JSON.parse(saved), app({}).driver, quick);
  assert.deepEqual(Object.values(scan.pages).map((p) => [p.name, p.status]).sort(), [["Home", "opened"], ["Invoices", "opened"], ["Payroll", "opened"]]);
});

test("two pages in a row with their own sign-in do not hold up the rest", async () => {
  const links = nav(["/home", "Home"], ["/community", "Community"], ["/ideas", "Ideas"], ["/orders", "Orders"], ["/bills", "Bills"]);
  const { driver } = app({ "/home": facts("/home", { links }), "/community": facts("/community", { login: true }), "/ideas": facts("/ideas", { login: true }) });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.status, "signed-out");
  await runScan(scan, driver, quick);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/orders"].status, "opened");
  assert.equal(scan.pages["/community"].status, "unread");
});

test("links over the limit are named, and a menu can still open them", async () => {
  const words = "taxes roles users currencies approvals templates emails tags fields forms workflows surveys reports dashboards payments invoices quotes contracts tickets campaigns orders deals leads bills vendors budgets assets".split(" ");
  const many = main(...words.map((word) => [`/setup/${word}`, word]));
  const { driver } = app({ "/home": facts("/home", { links: [...nav(["/home", "Home"], ["/bills", "Bills"]), ...many] }), "/bills": facts("/bills", { links: nav(["/setup/budgets", "Budgets"]) }) });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.pages["/setup/budgets"].name, "Budgets");
  assert.equal(scan.notOpened, 1);
  assert.deepEqual(Object.values(scan.over).map((item) => item.label), ["Assets"]);
});

test("a menu entry that opens another feature is listed, not dropped", async () => {
  const { driver } = app({ "/home": facts("/home", { links: nav(["/employees", "Employees"], ["/payroll", "Payroll"]) }), "/payroll": facts("/employees") });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.pages["/payroll"].status, "elsewhere");
  assert.equal(scan.pages["/payroll"].opens, "Employees");
});

test("the account number is learned from a later page when the first shows too little", async () => {
  const few = nav(["/contacts/1234567/list/", "Contacts"], ["/dashboard", "Dashboard"]);
  const full = nav(...["lists", "email", "workflows", "forms", "sales", "tickets"].map((part) => [`/${part}/1234567/`, part]));
  const scan = createScan({ startUrl: HOST + "/start/1234567/", scope: SCOPE });
  let first = true;
  await runScan(scan, { visit: async (url) => { const links = first ? few : [...few, ...full]; first = false; return facts(new URL(url).pathname, { links }); } }, quick);
  assert.equal(scan.accounts.length, 1);
  assert.doesNotMatch(JSON.stringify(scan), /1234567/);
  assert.ok(scan.pages["/tickets/:account"] && scan.pages["/contacts/:account/list"]);
  assert.deepEqual(Object.keys(scan.pages).filter((key) => !key.includes(":account")), ["/dashboard"]);
});

test("an app that lives at a support address is scanned like any other", async () => {
  const at = "https://support.example.com";
  const links = ["dashboard", "tickets", "contacts"].map((name) => ({ href: `${at}/a/${name}`, text: name, group: "", area: "nav" }));
  const scan = createScan({ startUrl: `${at}/a/dashboard`, scope: { ...SCOPE, host: "support.example.com" } });
  await runScan(scan, { visit: async (url) => facts("", { url, links }) }, quick);
  assert.deepEqual(Object.keys(scan.pages).sort(), ["/a/contacts", "/a/dashboard", "/a/tickets"]);
});

test("a menu entry that could be a feature or a customer waits for the admin", async () => {
  const links = nav(["/home", "Home"], ["/products", "Products"], ["/products/gift-cards", "Gift cards"], ["/products/modifiers", "Modifiers"]);
  const heard = {};
  const { visited, driver } = app({ "/home": facts("/home", { links }) });
  const listen = { ...quick, unsure: (key, entry) => { heard[key] = entry; } };
  const scan = await runScan(start(), driver, listen);
  assert.deepEqual(Object.values(heard).map((entry) => entry.label), ["Gift cards", "Modifiers"]);
  assert.equal(Object.keys(scan.asked).length, 2);
  assert.doesNotMatch(JSON.stringify(scan), /gift|modifiers/i);
  const [gift, modifiers] = Object.keys(heard);
  settleName(scan, gift, heard[gift]);
  settleName(scan, modifiers);
  for (const key of Object.keys(heard)) delete heard[key];
  await runScan(scan, driver, listen);
  assert.equal(scan.pages[gift].name, "Gift cards");
  assert.ok(visited.includes("/products/gift-cards") && !visited.includes("/products/modifiers"));
  assert.deepEqual(heard, {}, "nothing is asked twice");
});

const BILLS = ["/list?kind=bills", "Bills"];
const ORDERS = ["/list?kind=orders", "Orders"];
const SETTINGS = ["/settings", "Settings"];

test("each page keeps the time at which it was read", async () => {
  const { driver } = app({ "/home": facts("/home", { at: "2026-12-23T10:00:00.000Z", links: nav(["/orders", "Orders"]) }), "/orders": facts("/orders", { at: "2026-12-24T08:00:00.000Z" }) });
  const scan = await runScan(start(), driver, quick);
  addPage(scan, facts("/quotes", { at: "2027-01-05T08:00:00.000Z" }));
  assert.deepEqual(Object.values(scan.pages).map((page) => page.readAt), ["2026-12-23T10:00:00.000Z", "2026-12-24T08:00:00.000Z", "2027-01-05T08:00:00.000Z"]);
});

test("a page read before its address was understood takes its real place, once", async () => {
  // Only the settings page shows both entries, so only then is it clear that "kind" tells screens apart.
  for (const first of [[BILLS, SETTINGS], [SETTINGS, BILLS]]) {
    const { visited, driver } = app({
      "/home": facts("/home", { links: nav(...first) }), "/list?kind=bills": facts("/list?kind=bills", { links: main(["/list/rules", "Rules"]) }),
      "/settings": facts("/settings", { links: [...nav(BILLS, ORDERS, ["/list", "Overview"]), ...main(["/roles", "Roles"])] }),
    });
    const scan = await runScan(start(), driver, quick);
    assert.deepEqual(Object.values(scan.pages).map((p) => `${p.key} ${p.name}`).sort(), ["/home Home", "/list Overview", "/list/rules Rules", "/list?kind=bills Bills", "/list?kind=orders Orders", "/roles Roles", "/settings Settings"]);
    assert.equal(new Set(visited).size, visited.length, "no page is opened twice");
    assert.deepEqual(Object.entries(scan.pages).filter(([key, p]) => key !== p.key), []);
    assert.equal(scan.pages["/list/rules"].via, "/list?kind=bills");
    assert.deepEqual(scan.within["/list/rules"], ["/list?kind=bills"]);
    assert.equal(scan.pages["/list?kind=bills"].filtered, null, "the address names the screen, and does not ask for part of a list");
  }
});

test("an address that is understood later still asks for part of a list when it does", async () => {
  const late = ["/list?kind=bills&status=open", "Bills"];
  const { driver } = app({ "/home": facts("/home", { links: nav(late, SETTINGS) }), "/settings": facts("/settings", { links: nav(late, ORDERS) }) });
  const scan = await runScan(start(), driver, quick);
  assert.match(scan.pages["/list?kind=bills"].filtered, /asks for part/);
});

test("a menu entry that leads to such an address keeps one row", async () => {
  const { driver } = app({
    "/home": facts("/home", { links: nav(["/payables", "Bills"], SETTINGS) }), "/payables": facts("/list?kind=bills"),
    "/settings": facts("/settings", { links: nav(BILLS, ORDERS) }),
  });
  const scan = await runScan(start(), driver, quick);
  assert.equal(scan.pages["/payables"].alias, "/list?kind=bills");
  assert.deepEqual(Object.values(scan.pages).map((p) => p.name).sort(), ["Bills", "Home", "Orders", "Settings"]);
});

test("what an address holds is remembered as codes, also when Chrome was closed", async () => {
  const secret = ["/list?kind=zanzibar", "Bills"];
  let on = 0;
  const menu = (...items) => nav(...items).map((link) => ({ ...link, route: link.href.includes("#") }));
  const pages = { "/home": facts("/home", { links: menu(secret, SETTINGS, ["/web#quillfeather", "Teams"]) }), "/settings": facts("/settings", { links: menu(secret, ORDERS, ["/web#quillfeather", "Teams"], ["/web#roles", "Roles"]) }) };
  const { driver } = app(pages);
  const scan = await runScan(start(), driver, { ...quick, shouldStop: () => (on += 1) > 2 });
  assert.deepEqual(Object.keys(scan.pages), ["/home", "/list"]);
  assert.doesNotMatch(JSON.stringify({ ...scan, queue: scan.queue.map((item) => ({ ...item, href: null })) }), /zanzibar|quillfeather/);
  const saved = JSON.parse(JSON.stringify({ ...scan, queue: scan.queue.map((item) => ({ ...item, href: null })) }));
  const done = await runScan(saved, driver, { ...quick, from: HOST + "/home" });
  assert.equal(done.status, "done");
  assert.deepEqual(Object.values(done.pages).map((p) => p.name).sort(), ["Bills", "Home", "Orders", "Roles", "Settings", "Teams"]);
  assert.ok(done.pages["/list?kind=orders"] && !done.pages["/list"] && !done.pages["/web"]);
  assert.doesNotMatch(JSON.stringify(done), /zanzibar|quillfeather/);
});

test("a menu name that waits for the admin follows its page to the new address", async () => {
  const odd = ["/list?kind=bills", "Zanzibar"];
  const { driver } = app({ "/home": facts("/home", { links: nav(odd, SETTINGS) }), "/settings": facts("/settings", { links: nav(ORDERS, ["/list?kind=bills", "Zanzibar"]) }) });
  const names = {};
  const scan = await runScan(start(), driver, { ...quick, unsure: (key, entry) => { names[key] = entry; }, renamed: (from, to) => { if (names[from]) names[to] = names[from]; delete names[from]; } });
  assert.deepEqual(Object.keys(names).filter((key) => key.startsWith("/list")), ["/list?kind=bills"], "asked once");
  assert.ok(scan.pages["/list?kind=bills"] && !scan.pages["/list"]);
});

// ---- an SAP Fiori launchpad: one address, and each app is named after "#"
const FLP = "/sap/bc/ui2/flp";
const tiles = (...items) => items.map(([to, text, group = ""]) => ({ href: HOST + (to.startsWith("#") ? FLP + to : to), text, group, area: "nav", tile: true, ...(to.startsWith("#") ? { app: true, route: true } : {}) }));
const flp = (home, others = {}) => app({ [`${FLP}#Shell-home`]: facts(`${FLP}#Shell-home`, { launchpad: true, links: home }), ...Object.fromEntries(Object.entries(others).map(([hash, links]) => [FLP + hash, facts(FLP + hash, { launchpad: true, links })])) });
const onFlp = (hash = "#Shell-home") => start({ startUrl: HOST + FLP + hash });
const reportOf = (scan) => renderReport({ scan, audit: buildAudit({ scan, answers: {} }) });

test("each closed tile is named, also when several share an address and a group", async () => {
  const codes = { ME21N: "Create Purchase Order", MIRO: "Create Supplier Invoice", ME31K: "Create Contract" };
  const scan = await runScan(onFlp(), flp(tiles(...Object.entries(codes).map(([code, name]) => [`#Shell-startGUI?sap-ui2-tcode=${code}`, name, "Purchasing"]))).driver, quick);
  assert.deepEqual(scan.skipped["opens-a-form"].map((item) => item.label), ["Create purchase order", "Create supplier invoice", "Create contract"]);
});

test("a scan that starts inside an app finds the tiles, also when the app links to another app", async () => {
  const help = tiles(["#Help-show", "Help"]);
  const { visited, driver } = flp(tiles(["#PurchaseOrder-manage", "Manage Purchase Orders"], ["#SalesOrder-manage", "Manage Sales Orders"]), { "#PurchaseOrder-manage": help, "#Help-show": help });
  await runScan(onFlp("#PurchaseOrder-manage"), driver, quick);
  assert.ok(visited.includes(`${FLP}#SalesOrder-manage`), visited.join());
});

test("two tiles that differ only in a view are both in the report", async () => {
  const scan = await runScan(onFlp(), flp(tiles(...["", "?View=late", "?tab=open"].map((query, i) => [`#PurchaseOrder-manage${query}`, ["Manage Purchase Orders", "Late Purchase Orders", "Open Purchase Orders"][i], "Purchasing"]))).driver, quick);
  assert.deepEqual(buildAudit({ scan, answers: {} }).rows.filter((r) => r.type !== "home").map((r) => r.name), ["Manage Purchase Orders", "Late Purchase Orders", "Open Purchase Orders"]);
});

test("every tile that opens an app of another tile is named", async () => {
  const home = tiles(["#Budget-plan", "Plan Budgets"], ["#Budget-plan&/Approvals", "Approvals"], ["#Leave-plan", "Plan Leave"], ["#Leave-plan&/Approvals", "Approvals"], ["#Budget-plan", "Plan Budgets", "Favorites"]);
  const scan = await runScan(onFlp(), flp(home, { "#Leave-plan": home }).driver, quick);
  const said = reportOf(scan).match(/These tiles open an app.*?\./)?.[0] || "";
  assert.deepEqual(said.match(/“[^”]+” opens “[^”]+”/g), ["“Approvals” opens “Plan Budgets”", "“Approvals” opens “Plan Leave”"], said);
});

test("a name the admin has confirmed is no second tile", async () => {
  const home = tiles(["#SalesOrder-manage", "Zanzibar Orders"], ["#CostCenter-manage", "Manage Cost Centers"]);
  const { driver } = flp(home, { "#CostCenter-manage": home });
  const scan = await runScan(onFlp(), driver, { limits: { pauseMs: 0, pages: 2 } });
  settleName(scan, `${FLP}#/sales-order-manage`, { label: "Zanzibar Orders" });
  await runScan(scan, driver, quick);
  assert.deepEqual(scan.twins, []);
});
