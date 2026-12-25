// An SAP Fiori launchpad, read by the real page reader in a real browser.
// Every app has the same address, and a tile is an ordinary link on the page.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { renderReport } from "../../extension/lib/report-view.js";
import { GO, HOME, PATH, day, launchpad } from "./launchpad.mjs";
import { scanSite as scan } from "./site.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());
const scanSite = (pages, options) => scan(browser, pages, { start: HOME, ...options });
const summary = ({ audit }) => JSON.stringify(audit.rows.map((r) => [r.name, r.group, r.bucket, r.because]), null, 1);

const APPS = {
  "PurchaseOrder-manage": ["Manage Purchase Orders", "Purchasing", { count: 1204, newest: 1, bar: true }],
  "PurchaseRequisition-process": ["Process Purchase Requisitions", "Purchasing", { count: 35, newest: 2, grid: true, shown: 10, bar: true }],
  "SupplierInvoice-manage": ["Manage Supplier Invoices", "Purchasing", { none: GO, bar: true }],
  "PurchaseOrder-create": ["Create Purchase Order", "Purchasing", { form: true }],
  "SalesOrder-manage": ["Manage Sales Orders", "Sales", { count: 640, newest: 1, step: 3, first: "old" }],
  "SalesQuotation-manage": ["Manage Sales Quotations", "Sales", { count: 12, newest: 900 }],
  "SalesReturn-manage": ["Manage Customer Returns", "Sales", { count: 8, shown: 8, newest: 800, grid: true }],
  "SalesInquiry-manage": ["Manage Sales Inquiries", "Sales", { none: "No data" }],
  "GLAccount-displayBalances": ["Display G/L Account Balances", "Finance", { none: GO }],
  "CostCenter-manage": ["Manage Cost Centers", "Finance", { count: 88, newest: 40 }],
};

describe("a Fiori launchpad", { concurrency: 8 }, () => {
test("every tile is opened as a screen of its own, with its name and its group", async () => {
  const site = await scanSite(launchpad(APPS));
  assert.equal(site.scan.status, "done");
  const want = Object.entries(APPS).filter(([key]) => key !== "PurchaseOrder-create").map(([, [name, group]]) => [name, group]);
  assert.deepEqual(site.audit.rows.filter((r) => r.type !== "home").map((r) => [r.name, r.group]), want, summary(site));
  assert.ok(Object.values(site.scan.pages).every((page) => page.status === "opened"));
  assert.ok(site.scan.pages[`${PATH}#/purchase-order-manage`], Object.keys(site.scan.pages).join("\n"));
  assert.deepEqual(site.names, {}, "no tile name needs a question");
  assert.deepEqual(site.scan.pages[`${PATH}#/sales-order-manage`].actions, ["Create", "Settings"], "folding a header is no feature");
  // An app that creates a record can save a draft as soon as it opens.
  assert.deepEqual(site.scan.skipped["opens-a-form"]?.map((item) => [item.label, item.group]), [["Create purchase order", "Purchasing"]]);
});

test("a list says what its rows prove, and an empty one proves nothing", async () => {
  const site = await scanSite(launchpad(APPS));
  const got = Object.fromEntries(site.audit.rows.map((r) => [r.name, `${r.bucket}: ${r.because}`]));
  const is = (name, pattern) => assert.match(got[name] || "missing", pattern, summary(site));
  is("Manage Purchase Orders", new RegExp(`^used: 1,204 records, newest ${day(1)}`));
  is("Process Purchase Requisitions", new RegExp(`^used: 35 records, newest ${day(2)}`));
  is("Manage Cost Centers", new RegExp(`^used: 88 set up|^used: 88 records, newest ${day(40)}`));
  is("Manage Supplier Invoices", /^unknown: The list showed no rows, but the page shows nothing until someone chooses Go/);
  is("Display G/L Account Balances", /^unknown: The list showed no rows, but the page shows nothing until someone chooses Go/);
  // 20 of 640 rows, the oldest on top.
  is("Manage Sales Orders", new RegExp(`^unknown: 640 records, and the part shown ends at ${day(1 + 620 * 3)}`));
  // SAP leaves out rows that a sign-in may not see, and does not say so.
  is("Manage Sales Quotations", new RegExp(`^unknown: The newest date shown is ${day(900)}, but SAP`));
  is("Manage Customer Returns", new RegExp(`^unknown: The newest date shown is ${day(800)}, but SAP`));
  is("Manage Sales Inquiries", /^unknown: Empty, but SAP/);
});

test("a launchpad never leads to a part to stop paying for", async () => {
  // It shows only the tiles of the person who signed in.
  const old = Object.fromEntries(Object.entries(APPS).filter(([, [, group]]) => group === "Sales").map(([key, [name, group]]) => [key, [name, group, { none: "No data" }]]));
  const { audit } = await scanSite(launchpad({ ...old, "CostCenter-manage": APPS["CostCenter-manage"] }), { answers: Object.fromEntries(Object.keys(old).map((key) => [`${PATH}#/${key.replace("Sales", "sales-").toLowerCase()}`, "fine"])) });
  assert.deepEqual([audit.counts.idle, audit.cancel, audit.confirm], [0, [], []]);
});

test("spaces without an address are named, and one that is opened by hand adds its tiles", async () => {
  const site = await scanSite(launchpad(APPS, { spaces: true }), { runs: 2, byHand: async (page) => { await page.evaluate(() => { location.hash = "#Shell-home"; }); await page.waitForSelector("[role=tab]"); await page.click("[role=tab]:nth-child(2)"); await page.waitForSelector("a[href='#SalesOrder-manage']"); } });
  assert.deepEqual(site.statuses, ["done", "done"]);
  assert.deepEqual(site.scan.unopened.filter((name) => ["Purchasing", "Sales", "Finance"].includes(name)), ["Finance"], "a space that was open is not listed as closed");
  assert.ok(!site.scan.unopened.includes("More"), "a button that is not on the screen is no menu");
  assert.ok(site.row("Manage Purchase Orders") && site.row("Manage Sales Orders"), summary(site));
  assert.equal(site.row("Manage Cost Centers"), undefined);
  assert.ok(site.audit.rows.filter((r) => r.type !== "home").every((r) => /Manage|Process/.test(r.name)), summary(site));
});

test("tiles without an address are named, not lost", async () => {
  const site = await scanSite(launchpad({ ...APPS, "Plant-monitor": ["Monitor Plant Maintenance", "Finance", { button: true }] }));
  assert.ok(site.scan.unopened.includes("Monitor plant maintenance"), site.scan.unopened.join());
});

test("a link to one record is not opened, and two tiles of one app are both read", async () => {
  const site = await scanSite(launchpad({
    "PurchaseOrder-manage": ["Manage Purchase Orders", "Purchasing", { body: `<p>Order</p><a class="sapMLnk" href="#Supplier-displayFactSheet?Supplier=100200">Zanzibar Holdings</a>` }],
    "KPI-open": ["Overdue Purchase Orders", "Purchasing", { address: "KPI-analyze?EvaluationId=.E.144", count: 3 }],
    "KPI-late": ["Late Deliveries", "Purchasing", { address: "KPI-analyze?EvaluationId=.E.145", count: 5 }],
    "Authorization-manage": ["Manage Permissions", "Security", { count: 5, newest: 3 }],
    "Discount-check": ["Check Discounts", "Security", { address: "Discount-check?Share=100%", count: 5, newest: 3 }],
    "ZZanzibar-run": ["Zanzibar Bonus Run", "Security", { count: 5, newest: 3 }],
  }));
  assert.deepEqual(Object.values(site.names), ["Zanzibar Bonus Run"], "a company's own app is opened, and its name waits for the admin");
  assert.equal(site.audit.rows.filter((r) => /^Unnamed/.test(r.name)).length, 1, summary(site));
  assert.deepEqual(site.audit.rows.filter((r) => r.type !== "home" && !/^Unnamed/.test(r.name)).map((r) => r.name).sort(), ["Check Discounts", "Late Deliveries", "Manage Permissions", "Manage Purchase Orders", "Overdue Purchase Orders"], summary(site));
  assert.equal(site.row("Manage Permissions").key, `${PATH}#/authorization-manage`);
  assert.doesNotMatch(JSON.stringify([site.scan, site.audit]), /zanzibar|100200/i);
});

test("a scan that starts inside an app finds the launchpad", async () => {
  const site = await scanSite(launchpad(APPS), { start: HOME.replace("#Shell-home", "#CostCenter-manage&/Center('4711')") });
  assert.equal(site.scan.status, "done");
  assert.deepEqual([site.row("Manage Cost Centers")?.group, site.row("Manage Purchase Orders")?.bucket], ["Finance", "used"], summary(site));
});

test("a tile among the favorites is an app like any other", async () => {
  const site = await scanSite(launchpad({ "CostCenter-manage": ["Manage Cost Centers", "Favorites", { count: 88, newest: 40 }], "SalesOrder-manage": ["Manage Sales Orders", "Recently Used", { count: 64, newest: 4 }] }));
  assert.deepEqual(["Manage Cost Centers", "Manage Sales Orders"].map((name) => [site.row(name)?.bucket, site.row(name)?.group]), [["used", ""], ["used", ""]], summary(site));
});

test("a launchpad that starts slowly is read once it is there", async () => {
  const site = await scanSite(launchpad({ "PurchaseOrder-manage": APPS["PurchaseOrder-manage"], "CostCenter-manage": APPS["CostCenter-manage"] }, { slow: 5000 }));
  assert.deepEqual(["Manage Purchase Orders", "Manage Cost Centers"].map((name) => site.row(name)?.bucket), ["used", "used"], summary(site));
});

test("the same words after # are places on the page in any other app", async () => {
  const nav = `<nav><a href="/home">Home</a><a href="/bills">Bills</a></nav>`;
  const site = await scanSite({ "/home": `${nav}<main><h1>Home</h1><a href="#Contact-us">Contact us</a><a href="#Price-list">Price list</a><a href="#Sales-orders">Sales orders</a></main>`, "/bills": `${nav}<main><h1>Bills</h1></main>` }, { start: "/home" });
  assert.deepEqual(Object.keys(site.scan.pages).sort(), ["/bills", "/home"]);
});

test("a long list drawn with SAP's controls is not whole because some rows are shown", async () => {
  // Outside a launchpad, where an old list can be called idle.
  const old = launchpad({ "SalesOrder-manage": ["Manage Sales Orders", "Sales", { count: 640, newest: 1, step: 3, first: "old" }], "SalesQuotation-manage": ["Manage Sales Quotations", "Sales", { count: 1, none: "" }] });
  const body = (key) => JSON.parse(`"${old[PATH].match(new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`))[1]}"`).replaceAll("<\\/", "</");
  const nav = `<nav><a href="/home">Home</a><a href="/sales-orders">Sales orders</a><a href="/quotations">Quotations</a></nav>`;
  const site = await scanSite({ "/home": nav, "/sales-orders": nav + body("SalesOrder-manage"), "/quotations": `${nav}<h1>Quotations</h1><table class="sapMListTbl" aria-rowcount="1"><thead><tr><th role="presentation"></th><th>Number</th><th>Created On</th><th role="presentation"></th></tr></thead><tbody><tr><td role="presentation"></td><td colspan="2">Press Go to see the list</td><td role="presentation"></td></tr></tbody></table>` }, { start: "/home" });
  assert.match(`${site.row("Sales orders")?.bucket}: ${site.row("Sales orders")?.because}`, /^unknown: 640 records, and the part shown ends at/, summary(site));
  assert.equal(site.scan.pages["/sales-orders"].tables[0].more, true);
  assert.equal(site.row("Quotations")?.bucket, "unknown", summary(site));
});

test("tiles that share an app are each listed, and none is lost without a word", async () => {
  const L = { count: 30, newest: 2 };
  const site = await scanSite(launchpad({
    "va03": ["Display Sales Order", "Sales", { ...L, address: "Shell-startGUI?sap-ui2-tcode=VA03" }],
    "me23n": ["Display Purchase Order", "Purchasing", { ...L, address: "Shell-startGUI?sap-ui2-tcode=ME23N" }],
    "PurchaseOrder-manage": ["Manage Purchase Orders", "Purchasing", L],
    "late": ["Late Purchase Orders", "Purchasing", { ...L, address: "PurchaseOrder-manage?Status=late" }],
    "client": ["Manage Quotations", "Sales", { ...L, address: "SalesQuotation-manage&sap-client=100" }],
    // The same app at two places inside it.
    "Budget-plan": ["Plan Budgets", "Finance", { ...L, address: "Budget-plan" }],
    "inside": ["Approve Budgets", "Finance", { ...L, address: "Budget-plan&/Approvals" }],
  }));
  for (const name of ["Display Sales Order", "Display Purchase Order", "Manage Purchase Orders", "Late Purchase Orders", "Manage Quotations", "Plan Budgets"]) assert.equal(site.row(name)?.bucket, "used", `${name}: ${summary(site)}`);
  assert.equal(site.row("Approve Budgets"), undefined);
  assert.match(renderReport(site), /“Approve Budgets” opens “Plan Budgets”/);
});

test("every tile without an address is named, however many there are", async () => {
  const names = ["Manage", "Display", "Monitor", "Process", "Schedule"].flatMap((verb) => ["Orders", "Invoices", "Payments", "Suppliers", "Customers", "Contracts", "Budgets", "Assets", "Projects", "Deliveries", "Returns", "Quotations", "Receipts", "Shipments"].map((noun) => `${verb} ${noun}`));
  const site = await scanSite(launchpad({ "SalesOrder-manage": APPS["SalesOrder-manage"], ...Object.fromEntries(names.map((name, i) => [`A${i}-b`, [name, "Sales", { button: true }]])) }));
  assert.equal(site.scan.unopened.filter((name) => names.some((n) => n.toLowerCase() === name.toLowerCase())).length, names.length);
});

test("a tile that starts a new record stays closed, however its address says so", async () => {
  const pages = launchpad({
    "A": ["Sales Orders in Steps", "Sales", { form: true, address: "SalesOrder-manage?preferredMode=create" }],
    "B": ["Quick Order", "Sales", { form: true, address: "SalesOrder-quickCreate" }],
    "C": ["Supplier Request", "Sales", { form: true, address: "Supplier-manage&/Supplier/create" }],
    "D": ["Create Purchase Order", "Purchasing", { form: true, address: "Shell-startGUI?sap-ui2-tcode=ME21N" }],
    "GLAccount-post": ["Ledger Documents", "Finance", { form: true }],
    "CostCenter-manage": APPS["CostCenter-manage"],
    "X-classic": ["Create Sales Order", "Sales", { form: true }],
  });
  const classic = "/sap/bc/gui/sap/its/webgui?~transaction=VA01";
  pages[PATH] = pages[PATH].replaceAll(`#X-classic\\"`, `${classic}\\"`);
  const site = await scanSite({ ...pages, "/sap/bc/gui/sap/its/webgui": "<h1>Create Sales Order</h1>" });
  assert.ok(!site.asked.some((url) => url.includes("webgui")), site.asked.join());
  assert.deepEqual(site.audit.rows.filter((r) => r.type !== "home").map((r) => r.name), ["Manage Cost Centers"], summary(site));
  assert.equal(site.scan.skipped["opens-a-form"]?.length, 6, JSON.stringify(site.scan.skipped));
});

test("a classic SAP page behind a tile is never called idle", async () => {
  const pages = launchpad({ "SalesOrder-manage": APPS["SalesOrder-manage"], "X-one": ["Purchase Orders", "Purchasing", {}], "X-two": ["Supplier Invoices", "Purchasing", {}] });
  const old = (name) => `<div class="lsPage"><h1>${name}</h1><table><thead><tr><th>Document</th><th>Created On</th></tr></thead><tbody>${[1, 2, 3].map((n) => `<tr><td>45${n}</td><td>${day(800 + n)}</td></tr>`).join("")}</tbody></table><p>1–3 of 3</p></div>`;
  pages[PATH] = pages[PATH].replaceAll(`#X-one\\"`, `/sap/bc/webdynpro/sap/z_po_list\\"`).replaceAll(`#X-two\\"`, `/classic/invoices\\"`);
  Object.assign(pages, { "/sap/bc/webdynpro/sap/z_po_list": old("Purchase Orders"), "/classic/invoices": old("Supplier Invoices") });
  const site = await scanSite(pages);
  for (const name of ["Purchase Orders", "Supplier Invoices"]) assert.match(`${site.row(name)?.bucket}: ${site.row(name)?.because}`, /^unknown: The newest date shown is .* but SAP can leave out rows/, summary(site));
  assert.deepEqual([site.audit.cancel, site.audit.confirm], [[], []]);
});

test("a number in a title counts the list only when it stands over the list", async () => {
  const items = (title, own, n, more = "") => `<div class="sapFDynamicPageTitle"><h2 class="sapMTitle"><span>${title}</span></h2></div><div class="sapMList"><div role="toolbar" class="sapMTB sapMListHdr"><h3 class="sapMTitle"><span>${own}</span></h3></div><table role="grid" class="sapMListTbl" aria-rowcount="${n + 1}"><thead><tr role="row"><th role="columnheader">Document</th><th role="columnheader">Created On</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) => `<tr role="row"><td role="gridcell">D${i}</td><td role="gridcell">${day(5 + i)}</td></tr>`).join("")}</tbody></table>${more}</div>`;
  const site = await scanSite(launchpad({
    "SupplierInvoice-list": ["Supplier Invoices", "Purchasing", { body: items("Zanzibar Holdings (17300001)", "Items", 3) }],
    "CostCenter-budget": ["Cost Center Budgets", "Finance", { body: items("Budget", "Budget (2026)", 2) }],
    "Order-list": ["Sales Orders", "Sales", { body: items("Orders", "Orders (4)", 4) }],
    "Order-one": ["Purchase Order Items", "Purchasing", { body: items("Items", "Purchase Order (4500000123)", 20, `<div class="sapMGrowingList"><div class="sapMGrowingListTrigger">More</div></div>`) }],
    "Order-year": ["Project Budgets", "Finance", { body: items("Budget", "Budget (2026)", 20, `<div class="sapMGrowingList"><div class="sapMGrowingListTrigger">More</div></div>`) }],
    "Order-more": ["Customer Orders", "Sales", { body: items("Orders", "Orders (640)", 20, `<div class="sapMGrowingList"><div class="sapMGrowingListTrigger">More</div></div>`) }],
  }));
  const is = (name, pattern) => assert.match(`${site.row(name)?.because}`, pattern, summary(site));
  is("Supplier Invoices", /^3 records?|^3 or more records/);
  is("Cost Center Budgets", /^2 records|^2 or more records/);
  is("Sales Orders", /^4 records/);
  is("Customer Orders", /^640 records/);
  is("Purchase Order Items", /^20 records or more/);
  is("Project Budgets", /^20 records or more/);
  assert.doesNotMatch(JSON.stringify(site.scan), /17300001|17,300,001|4500000123/);
});

test("a launchpad at any address is read, and its address says nothing about its apps", async () => {
  const L = { count: 30, newest: 2 };
  const pages = launchpad({ "Material-monitor": ["Monitor Material Coverage", "Stock", L], "PurchaseOrder-manage": ["Manage Purchase Orders", "Purchasing", L], "Coverage-check": ["Check Coverage", "Stock", L] });
  const sites = await Promise.all(["/launchpad#Shell-home", "/home#Shell-home", "/settings/start#Shell-home", "/sap/bc/ui5_ui5/ui2/ushell/shells/abap/FioriLaunchpad.html#Shell-home", "/site?siteId=bd6f5f9e-1d2c-4b5f-8f5b-0a1b2c3d4e5f#Shell-home"]
    .map((start) => scanSite({ [start.split(/[?#]/)[0]]: pages[PATH] }, { start }).then((site) => [start, site])));
  for (const [start, site] of sites) {
    assert.deepEqual(site.audit.rows.filter((r) => r.type !== "home").map((r) => [r.name, r.type]), [["Monitor Material Coverage", "other"], ["Check Coverage", "other"], ["Manage Purchase Orders", "data"]], `${start} ${summary(site)}`);
    assert.equal(site.audit.rows.filter((r) => r.type === "home").length <= 1, true, summary(site));
  }
});

test("no number of a record is kept when a scan starts on one or a tile opens one", async () => {
  const start = HOME.replace("#Shell-home", "#SalesOrder-manage?SalesOrder=4500012345");
  const site = await scanSite(launchpad({ ...APPS, "R": ["Zanzibar Holdings", "Purchasing", { count: 3, newest: 2, address: "Supplier-displayFactSheet?SupplierId=100200300" }] }), { start });
  assert.equal(site.scan.status, "done");
  assert.doesNotMatch(JSON.stringify([site.scan, site.audit]), /4500012345|100200300|zanzibar/i);
});
});
