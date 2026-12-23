// Ordinary page layouts that are easy to misread, read by the real page reader
// in a real browser. Each case says what an honest report may conclude.
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { extractPage, mergeFrames, readCarefully } from "../../extension/lib/extract.js";
import { buildAudit } from "../../extension/lib/evidence.js";
import { createScan, runScan } from "../../extension/lib/scanner.js";
import { inScope, scopeFor } from "../../extension/lib/routes.js";

const { chromium } = createRequire(import.meta.url)("playwright");
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const day = (n, options = { month: "short", day: "numeric", year: "numeric" }) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-US", options);
const rows = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const table = (heads, body, note = "") => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table><p>${note}</p>`;
const menu = (...items) => `<nav>${items.map(([href, text]) => `<a href="${href}">${text}</a> `).join("")}</nav>`;
const later = (html, ms) => `<script>setTimeout(()=>{document.getElementById("box").innerHTML=${JSON.stringify(html)}},${ms})</script>`;

/** Scan a small site and return the finished scan, its audit, and what the server was asked for. */
async function scanSite(pages, { answers = {}, runs = 1 } = {}) {
  const asked = [];
  const server = http.createServer((request, response) => {
    asked.push(request.url);
    const { pathname } = new URL(request.url, "http://x");
    const found = pages[request.url] ?? pages[pathname];
    if (found?.to) { response.writeHead(302, { location: found.to }); return response.end(); }
    response.writeHead(found?.status || (found ? 200 : 404), { "content-type": "text/html; charset=utf-8" });
    return response.end(found ? `<!doctype html><html lang="en"><body>${found.body ?? found}` : "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const scope = scopeFor(base + "/", null);
  const page = await browser.newPage({ locale: "en-US" });
  const read = async () => {
    const frames = [];
    for (const frame of page.frames()) frames.push(await frame.evaluate(`(${extractPage})(${JSON.stringify({ now: Date.now(), locale: "en-US" })})`));
    return mergeFrames(frames, (url) => inScope(url, scope));
  };
  const scan = createScan({ startUrl: base + "/home", scope, since: "2021-01-01" });
  const names = {};
  const statuses = [];
  for (let n = 0; n < runs; n += 1) {
    await runScan(scan, { async visit(url) { await page.goto(url); return readCarefully(read); } }, { limits: { pauseMs: 0 }, unsure: (key, label) => { names[key] = label; } });
    statuses.push(scan.status);
  }
  await page.close();
  server.closeAllConnections();
  server.close();
  const audit = buildAudit({ scan, answers });
  return { scan, audit, asked, names, statuses, row: (name) => audit.rows.find((r) => r.name === name) };
}

/** One page per case, all in one app, so a wrong answer names its case. */
async function judge(cases) {
  const nav = menu(["/home", "Home"], ...cases.map(([name, path]) => [path, name]));
  const site = await scanSite({ "/home": nav + "<main><h1>Home</h1></main>", ...Object.fromEntries(cases.map(([name, path, body]) => [path, `${nav}<main><h1>${name}</h1>${body}</main>`])) });
  const got = Object.fromEntries(cases.map(([name]) => [name, `${site.row(name)?.bucket}`]));
  assert.deepEqual(got, Object.fromEntries(cases.map(([name, , , want]) => [name, want])), JSON.stringify(site.audit.rows.map((r) => [r.name, r.because]), null, 1));
  return site;
}

describe("page layouts", { concurrency: 4 }, () => {
test("a busy page is not empty because one part of it is", () => judge([
  ["Products", "/products", `<p>214 products</p><div>${rows(40, (i) => `<div class="card"><b>Product ${i}</b><p>${i ? "In stock" : "No image available"}</p></div>`).join("")}</div>`, "unknown"],
  ["Deals", "/deals", `<div class="col"><h2>Open 31</h2>${rows(31, (i) => `<div>Deal ${i}</div>`).join("")}</div><div class="col"><h2>Lost</h2><p>No deals in this stage yet</p></div>`, "unknown"],
  ["Leads", "/leads", `<button title="Select a List View">Recently Viewed</button>${table(["Name", "Created"], [])}<p>You haven't viewed any Leads recently.</p>`, "unknown"],
  ["Quotes", "/quotes", `<p>You don't have any quotes yet.</p><button>Create quote</button>`, "idle"],
  ["Campaigns", "/campaigns", `${table(["Name", "Created"], [])}<p>No campaigns found</p>`, "idle"],
  ["Overdue invoices", "/invoices/overdue", `<p>No invoices found</p>`, "unknown"],
]));

test("a tab that counts records beside an empty one shows the list is used", async () => {
  const site = await judge([
    ["Estimates", "/estimates", `<div role="tablist"><button role="tab" aria-selected="true">Sent (0)</button><button role="tab">Accepted (12)</button></div><p>No estimates found</p>`, "unknown"],
    ["Contracts", "/contracts", `<button>Lost 0</button><button>Won 12</button><p>No contracts found</p>`, "unknown"],
    ["Tasks", "/tasks", `<div><button>Last 30 days</button></div><p>No tasks found</p>`, "unknown"],
    ["Bills", "/bills", `<div role="tablist"><button role="tab" aria-selected="true">All (0)</button><button role="tab">Won (0)</button></div><button>Page 1</button><p>No bills found</p>`, "idle"],
    ["Deals", "/deals", rows(4, (i) => `<div class="card"><b>Deal ${i}</b><p>Created ${day(i)}</p></div>`).join(""), "unknown"],
  ]);
  assert.match(site.row("Tasks").because, /covers part/);
  assert.match(site.row("Deals").because, /content/);
});

test("part of a list does not speak for all of it", async () => {
  const site = await judge([
    ["Customers", "/customers", `${table(["Name", "Created"], rows(25, (i) => [`C${i}`, day(1500 - i * 3)]))}<button>Previous</button><button>Next</button>`, "used"],
    ["Workflows", "/workflows", `${table(["Name", "Last run"], rows(25, (i) => [`Draft ${i}`, "Never"]))}<button>1</button><button>2</button><button>Next</button>`, "unknown"],
    ["Macros", "/macros", table(["Name", "Last run"], rows(4, (i) => [`Draft ${i}`, "Never"])), "unknown"],
    ["Sequences", "/sequences", table(["Name", "Last run"], rows(4, (i) => [`Draft ${i}`, "Never"]), "4 sequences"), "idle"],
    ["Triggers", "/triggers", `<button role="tab" aria-selected="true">My triggers</button>${table(["Name", "Last run"], [["a", day(700)], ["b", day(800)]], "2 triggers")}`, "used"],
  ]);
  assert.match(site.row("Customers").because, /25 records or more/);
});

test("a list narrowed in any of the usual ways proves nothing about never", () => judge([
  ["Expenses", "/expenses", `<label>From <input type="date" value="2026-12-01"></label><p>No expenses found</p>`, "unknown"],
  ["Invoices", "/invoices", `<select aria-label="Status"><option>All</option><option selected>Overdue</option></select><p>No invoices found</p>`, "unknown"],
  ["Payments", "/payments", `<input role="combobox" aria-label="Date" value="Last 30 days"><p>No payments found</p>`, "unknown"],
  ["Orders", "/orders", `<a class="tab" aria-current="page" href="/orders">Open</a> <a class="tab" href="/orders?s=all">All</a><p>No orders found</p>`, "unknown"],
  ["Bills", "/bills", `${table(["No", "Created"], [])}<p>Showing 0 to 0 of 0 entries (filtered from 1,204 total entries)</p>`, "unknown"],
  ["Tasks", "/tasks", `<label><input type="checkbox" checked> Hide completed</label><p>No tasks found</p>`, "unknown"],
  ["Tickets", "/tickets", `<select aria-label="Status"><option selected>All statuses</option><option>Open</option></select><select aria-label="Rows"><option>10</option><option selected>25</option></select><p>No tickets found</p>`, "idle"],
]));

test("dates without a year are this year's", async () => {
  const recent = { month: "short", day: "numeric" };
  const site = await judge([
    ["Tickets", "/tickets", table(["Subject", "Updated"], [...rows(12, (i) => [`T${i}`, day(i * 2, recent)]), ["Old", day(800)], ["Older", day(900)]], "14 tickets"), "used"],
    ["Orders", "/orders", table(["Order", "Updated"], [["A", "Q3 sprint"], ["B", day(800)], ["C", day(900)]], "3 orders"), "used"],
    ["Quotes", "/quotes", table(["Quote", "Updated"], [["B", day(800)], ["C", day(900)]], "2 quotes"), "idle"],
  ]);
  assert.match(site.row("Tickets").because, new RegExp(`newest ${day(0)}`));
});

test("a slow page is read once it has arrived", async () => {
  const site = await judge([
    ["Invoices", "/invoices", `<div id="box"><p>No invoices found</p></div>${later(table(["No", "Created"], rows(25, (i) => [`I${i}`, day(i)]), "1–25 of 1,204"), 1500)}`, "used"],
    ["Orders", "/orders", `<div id="box">${table(["No", "Created"], rows(10, () => ["<span></span>", "<span></span>"]))}</div>${later("<p>No orders yet</p>", 1500)}`, "idle"],
  ]);
  assert.match(site.row("Invoices").because, /1,204 records/);
});

test("an app that starts slowly is not finished after one page", async () => {
  const nav = menu(["/invoices", "Invoices"], ["/orders", "Orders"]);
  const site = await scanSite({ "/home": `<div id="box"><p>Loading your workspace</p></div>${later(nav + "<main><h1>Home</h1></main>", 1500)}`, "/invoices": nav, "/orders": nav });
  assert.deepEqual(Object.keys(site.scan.pages).sort(), ["/home", "/invoices", "/orders"]);
  const blank = await scanSite({ "/home": "<main><h1>Home</h1></main>" });
  assert.equal(blank.scan.status, "no-menu");
});

test("numbers beside a list are not its total, and paging is not a seat count", async () => {
  const site = await judge([
    ["Orders", "/orders", `<div><span>500 free emails</span></div>${table(["No", "Created"], [])}<p>No orders yet</p>`, "unknown"],
    ["Bills", "/bills", `${table(["No", "Created"], [])}<button>25 rows</button><p>No bills yet</p>`, "idle"],
    ["Users", "/settings/users", table(["Name", "Last login"], rows(10, (i) => [`U${i}`, i < 3 ? "Never" : day(i)]), "Showing 1–10 of 412 users"), "settings"],
    ["Billing", "/settings/billing", "<p>Showing 1–25 of 412 users</p><p>4 of 10 seats used</p>", "settings"],
  ]);
  assert.deepEqual(site.audit.cancel.map((c) => c.what), ["6 unused seats"]);
  assert.deepEqual(site.audit.people, { total: 412, read: 10, never: 3, stale: 0 });
});

test("names in menus stay out of everything that is kept", async () => {
  const top = `<header><a href="/home">Home</a><a href="/u/ottoline-vex">Ottoline Vex</a><a href="/kudos">Kudos</a><a href="/reports?owner=ottoline.vex@planted.test&view=ottoline-vex">Reports</a></header>
    <nav><h3>Projects</h3>${["zanzibar-holdings", "quillfeather-ltd", "okonkwo-partners", "bramblewick"].map((p) => `<a href="/projects/${p}">${p.replace(/-/g, " ")}</a>`).join("")}</nav>`;
  const site = await scanSite({ "/home": top, "/u/ottoline-vex": top, "/kudos": top, "/reports": top });
  assert.doesNotMatch(JSON.stringify({ ...site.scan, queue: [] }), /ottoline|vex|zanzibar|quillfeather|okonkwo|bramblewick|planted/i);
  assert.ok(!site.asked.some((url) => url.startsWith("/projects/")), "one client's project is a record, not a feature");
  assert.deepEqual(Object.values(site.names).sort(), ["Kudos", "Ottoline Vex"], "the admin is asked about these");
});

test("a settings page with a password box and a robot badge do not stop the scan", async () => {
  const side = `<div class="side"><a href="/home">Home</a><a href="/settings/email-server">Email server</a><a href="/forms">Forms</a><a href="/invoices">Invoices</a></div>`;
  const site = await scanSite({ "/home": side, "/settings/email-server": `${side}<h1>Email server</h1><form><input name="host"><input type="password" name="p"></form>`,
    "/forms": `${side}<h1>Forms</h1><div class="grecaptcha-badge" style="width:256px;height:60px">badge</div>`, "/invoices": side });
  assert.deepEqual(site.statuses, ["done"]);
  assert.equal(Object.keys(site.scan.pages).length, 4);
});

test("screens that share an address and differ in one parameter stay apart", async () => {
  const list = "/app/accounting/transactions/transactionlist.nl?Transaction_TYPE=";
  const nav = menu(["/home", "Home"], [list + "CustInvc&whence=", "Invoices"], [list + "SalesOrd&whence=", "Sales orders"], [list + "Estimate&whence=", "Quotes"],
    ["/scriptlet.nl?script=101&deploy=1", "Fixed assets"], ["/scriptlet.nl?script=202&deploy=1", "Electronic payments"], ["/admin.php?page=orders", "Shop orders"], ["/admin.php?page=coupons", "Coupons"]);
  const site = await scanSite({ "/home": nav, "/scriptlet.nl": nav, "/admin.php": nav, "/app/accounting/transactions/transactionlist.nl": nav,
    [list + "SalesOrd&whence="]: nav + table(["No", "Date"], rows(20, (i) => [`SO${i}`, day(i)]), "1 to 20 of 9,000") });
  assert.deepEqual(site.audit.rows.map((r) => r.name).sort(), ["Coupons", "Electronic payments", "Fixed assets", "Home", "Invoices", "Quotes", "Sales orders", "Shop orders"]);
  assert.match(site.row("Sales orders").because, /9,000 records/);
});

test("a menu entry that opens another page is listed, and server errors stop the scan", async () => {
  const nav = menu(["/home", "Home"], ["/payroll", "Payroll"], ["/invoices", "Invoices"]);
  const site = await scanSite({ "/home": nav, "/payroll": { to: "/home" }, "/invoices": nav });
  assert.equal(site.row("Payroll").bucket, "unknown");
  assert.match(site.row("Payroll").because, /opens “Home”/);
  const paths = ["orders", "bills", "tasks", "deals", "leads"].map((p) => ["/" + p, p]);
  const down = await scanSite({ "/home": menu(...paths), ...Object.fromEntries(paths.map(([p]) => [p, { status: 503, body: "Service unavailable" }])) });
  assert.equal(down.scan.status, "not-loading");
  assert.equal(down.asked.filter((url) => url !== "/home" && url !== "/favicon.ico").length, 3);
});
});
