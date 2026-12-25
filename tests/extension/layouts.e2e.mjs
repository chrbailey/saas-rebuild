// Ordinary page layouts that are easy to misread, read by the real page reader
// in a real browser. Each case says what an honest report may conclude.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { mergeUsage } from "../../extension/lib/recording.js";
import { scanSite as scan } from "./site.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const day = (n, options = { month: "short", day: "numeric", year: "numeric" }) => new Date(Date.now() - n * 864e5).toLocaleDateString("en-US", options);
const rows = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const table = (heads, body, note = "") => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table><p>${note}</p>`;
const menu = (...items) => `<nav>${items.map(([href, text]) => `<a href="${href}">${text}</a> `).join("")}</nav>`;
const later = (html, ms) => `<script>setTimeout(()=>{document.getElementById("box").innerHTML=${JSON.stringify(html)}},${ms})</script>`;

const scanSite = (pages, options) => scan(browser, pages, options);

/** One page per case, all in one app, so a wrong answer names its case. A case can have its own heading. */
async function judge(cases, wrap = (name, body, nav) => `${nav}<main><h1>${name}</h1>${body}</main>`) {
  const nav = menu(["/home", "Home"], ...cases.map(([name, path]) => [path, name]));
  const site = await scanSite({ "/home": wrap("Home", "", nav), ...Object.fromEntries(cases.map(([name, path, body, , title]) => [path.split("?")[0], wrap(title || name, body, nav)])) });
  const got = Object.fromEntries(cases.map(([name]) => [name, `${site.row(name)?.bucket}`]));
  assert.deepEqual(got, Object.fromEntries(cases.map(([name, , , want]) => [name, want])), JSON.stringify(site.audit.rows.map((r) => [r.name, r.because]), null, 1));
  return site;
}

describe("page layouts", { concurrency: 16 }, () => {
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
    ["Triggers", "/triggers", `<button role="tab" aria-selected="true">My triggers</button>${table(["Name", "Last run"], [["a", day(700)], ["b", day(800)]], "2 triggers")}`, "unknown"],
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
  ["Quotes", "/quotes", `<select aria-label="Status"><option selected>All statuses</option><option>Open</option></select><select aria-label="Rows"><option>10</option><option selected>25</option></select><p>No quotes found</p>`, "idle"],
]));

test("dates without a year are this year's", async () => {
  const recent = { month: "short", day: "numeric" };
  const site = await judge([
    ["Tickets", "/tickets", table(["Subject", "Updated"], [...rows(12, (i) => [`T${i}`, day(i * 2, recent)]), ["Old", day(800)], ["Older", day(900)]], "14 tickets"), "used"],
    ["Orders", "/orders", table(["Order", "Updated"], [["A", "Q3 sprint"], ["B", day(800)], ["C", day(900)]], "3 orders"), "unknown"],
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
  assert.deepEqual(site.audit.people, { total: 412, read: 10, never: 3, stale: 0, undated: 0 });
});

test("names in menus stay out of everything that is kept", async () => {
  const top = `<header><a href="/home">Home</a><a href="/u/ottoline-vex">Ottoline Vex</a><a href="/kudos">Kudos</a><a href="/reports?owner=ottoline.vex@planted.test&view=ottoline-vex">Reports</a></header>
    <nav><h3>Projects</h3>${["zanzibar-holdings", "quillfeather-ltd", "okonkwo-partners", "bramblewick"].map((p) => `<a href="/projects/${p}">${p.replace(/-/g, " ")}</a>`).join("")}</nav>`;
  const site = await scanSite({ "/home": top, "/u/ottoline-vex": top, "/kudos": top, "/reports": top });
  assert.doesNotMatch(JSON.stringify({ ...site.scan, queue: [] }), /ottoline|vex|zanzibar|quillfeather|okonkwo|bramblewick|planted/i);
  assert.ok(!site.asked.some((url) => url.startsWith("/projects/")), "one client's project is a record, not a feature");
  assert.deepEqual(Object.values(site.names).sort(), ["Kudos", "Ottoline Vex", "bramblewick", "okonkwo partners", "quillfeather ltd", "zanzibar holdings"], "the admin is asked about these");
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
  assert.match(site.row("Payroll").because, /ended on “Home”/);
  const paths = ["orders", "bills", "tasks", "deals", "leads"].map((p) => ["/" + p, p]);
  const down = await scanSite({ "/home": menu(...paths), ...Object.fromEntries(paths.map(([p]) => [p, { status: 503, body: "Service unavailable" }])) });
  assert.equal(down.scan.status, "not-loading");
  assert.equal(down.asked.filter((url) => url !== "/home" && url !== "/favicon.ico").length, 3);
});

test("an old date proves nothing about a list of people, things or places", async () => {
  const old = (i) => day(500 + i * 90);
  const site = await judge([
    ["Employees", "/employees", table(["Name", "Hire date"], rows(12, (i) => [`E${i}`, old(i)]), "12 employees"), "used"],
    ["Assets", "/assets", table(["Asset", "Purchase date"], rows(6, (i) => [`A${i}`, old(i)]), "6 assets"), "used"],
    ["Leases", "/leases", table(["Lease", "Effective date", "Expires"], rows(6, (i) => [`L${i}`, old(i), day(-500)]), "1–6 of 6"), "used"],
    ["Warehouses", "/warehouses", table(["Name", "Created"], rows(3, (i) => [`W${i}`, old(i)]), "3 warehouses"), "used"],
    ["Vendors", "/vendors", table(["Name", "Created", "Last activity"], rows(8, (i) => [`V${i}`, old(i), `${i + 1}d`]), "8 vendors"), "used"],
    ["Customers", "/customers", table(["Name", "Created", "Last activity"], rows(8, (i) => [`C${i}`, old(i), ["12-20-2026", "12-19-2026", "12-01-2026"][i % 3]]), "8 customers"), "used"],
    // A product nobody edited can still be sold every day. Only its last use would show that it is not.
    ["Products", "/products", table(["Product", "Last updated"], rows(8, (i) => [`P${i}`, old(i)]), "8 products"), "used"],
    ["Clients", "/clients", table(["Name", "Last activity"], rows(8, (i) => [`C${i}`, old(i)]), "8 clients"), "idle"],
    // These record work, so a full list with nothing new is quiet, unless one of its dates cannot be read.
    ["Orders", "/orders", table(["Order", "Created"], rows(8, (i) => [`O${i}`, old(i)]), "8 orders"), "idle"],
    ["Tickets", "/tickets", table(["Ticket", "Created", "Last updated"], rows(8, (i) => [`T${i}`, old(i), `${i + 1} days`]), "8 tickets"), "used"],
    ["Tasks", "/tasks", table(["Task", "Created", "Last updated"], rows(8, (i) => [`T${i}`, old(i), `Sprint ${i + 1}`]), "8 tasks"), "unknown"],
    ["Bills", "/bills", table(["Bill", "Created"], rows(25, (i) => [`B${i}`, day(1500 - i * 3)])), "unknown"],
  ]);
  assert.match(site.row("Tasks").because, /dates.*could not be read/);
});

test("a missing date is not a date, and it is not \"never\"", async () => {
  const old = (i) => day(500 + i * 40);
  const site = await judge([
    ["Users", "/settings/users", table(["Name", "Last login"], rows(10, (i) => [`U${i}`, ["Never", "", "", "—", "Invited", day(200)][i] ?? day(i)]), "10 users"), "settings"],
    ["Orders", "/orders", table(["Order", "Created"], rows(8, (i) => [`O${i}`, i < 3 ? old(i) : ""]), "8 orders"), "unknown"],
    ["Clients", "/clients", table(["Name", "Last activity"], rows(8, (i) => [`C${i}`, i < 5 ? old(i) : "--"]), "8 clients"), "unknown"],
    ["Sequences", "/automation/sequences", table(["Name", "Last run"], rows(8, (i) => [`S${i}`, i < 5 ? old(i) : ""]), "8 sequences"), "unknown"],
    // Another column dates every row, or the page says "Never" itself: nothing is left to explain.
    ["Bills", "/bills", table(["Bill", "Created", "Submitted"], rows(8, (i) => [`B${i}`, old(i), i < 3 ? old(i) : ""]), "8 bills"), "idle"],
    ["Rules", "/automation/rules", table(["Name", "Last run"], rows(8, (i) => [`R${i}`, i < 5 ? old(i) : "Never"]), "8 rules"), "idle"],
  ]);
  assert.deepEqual(site.audit.people, { total: 10, read: 10, never: 1, stale: 1, undated: 4 });
  for (const name of ["Orders", "Clients", "Sequences"]) assert.match(site.row(name).because, /[35] of the 8 rows shown have no date/, name);
});

test("a sign-in date that can be read two ways counts as the later one", async () => {
  // "10/12" is 10 December to the app, and October 12 to a browser set to en-US. "03/04" is long ago either way.
  const dates = ["09/12/2026", "10/12/2026", "11/12/2026", "03/04/2026"];
  const site = await scanSite({ "/home": menu(["/settings/users", "Users"]), "/settings/users": `${menu(["/settings/users", "Users"])}<h1>Users</h1>${table(["Name", "Last login"], dates.map((date, i) => [`U${i}`, date]), "4 users")}` }, { now: Date.parse("2026-12-20T12:00:00Z") });
  assert.deepEqual(site.audit.people, { total: 4, read: 4, never: 0, stale: 1, undated: 0 });
});

test("a page with two lists is as fresh as the fresher one", () => judge([
  ["Orders", "/orders", `<h2>Active</h2>${table(["Order", "Created"], rows(3, (i) => [`A${i}`, day(i * 5)]), "3 orders")}<h2>Archive</h2>${table(["Order", "Created"], rows(20, (i) => [`X${i}`, day(500 + i * 30)]), "20 orders")}`, "used"],
  ["Shipments", "/shipments", `<div class="cards">${rows(9, (i) => `<div class="card"><b>Shipment ${i}</b><p>Leaves in ${i + 2} weeks</p></div>`).join("")}</div><h2>Archive</h2>${table(["Shipment", "Completed"], rows(4, (i) => [`P${i}`, day(500 + i * 30)]), "4 shipments")}`, "unknown"],
]));

test("a narrowed list is noticed, however the page shows it", () => judge([
  ["Payments", "/payments", `<button class="picker">Dec 1, 2026 – Dec 23, 2026</button><p>No payments found</p>`, "unknown"],
  ["Invoices", "/invoices", `<input type="text" name="daterange" value="12/01/2026 - 12/23/2026"><p>No invoices found</p>`, "unknown"],
  ["Expenses", "/expenses", `<div class="month"><button aria-label="Previous month">‹</button><span>December 2026</span><button aria-label="Next month">›</button></div><p>No expenses found</p>`, "unknown"],
  ["Timesheets", "/timesheets", `<div class="month"><a href="#">‹</a><h2>December 2026</h2><a href="#">›</a></div><p>No timesheets yet</p>`, "unknown"],
  ["Tasks", "/tasks", `<p>No tasks found</p>`, "unknown", "My open tasks"],
  ["Deals", "/deals", `<label><input type="radio" name="o" checked> Mine</label><label><input type="radio" name="o"> Everyone</label><p>No deals found</p>`, "unknown"],
  ["Leads", "/leads", `<button title="Select a List View">West region web leads</button>${table(["Name", "Company"], [])}<p>No items to display.</p>`, "unknown"],
  ["Requests", "/requests", `<span class="chip">Assigned to: Me ✕</span><p>No requests found</p>`, "unknown"],
  ["Bookings", "/bookings", `<select><option>Harbour site</option><option>Hill site</option></select><p>No bookings found</p>`, "unknown"],
  ["Visits", "/visits", `<p>No visits planned for today</p>`, "unknown"],
  ["Calls", "/calls", `<button aria-pressed="true">Missed</button><button aria-pressed="false">Answered</button><p>No calls found</p>`, "unknown"],
  // An old list seen through a filter is not a quiet list.
  ["Returns", "/returns", `<button>West region</button>${table(["Return", "Created"], [["R1", day(700)], ["R2", day(800)]], "2 returns")}`, "unknown"],
]));

test("a filter in the address is noticed too", () => judge([
  ["Issues", "/issues?assignee=me", "<p>No issues found</p>", "unknown"],
  ["Tickets", "/tickets?state=open", "<p>No tickets found</p>", "unknown"],
  ["Deals", "/deals?stage=negotiation", "<p>No deals found</p>", "unknown"],
  ["Tasks", "/tasks?assigned_to=me", "<p>No tasks found</p>", "unknown"],
  ["Bills", "/bills?region=west", "<p>No bills found</p>", "unknown"],
  ["Quotes", "/quotes?sort=created&page=1&lang=en", "<p>No quotes found</p>", "idle"],
]));

test("where a full page keeps its content makes no difference", async () => {
  const cards = `<p>214 products</p><div>${rows(12, (i) => `<div class="card"><b>Item ${i}</b><p>${i ? "In stock" : "No image available"}</p></div>`).join("")}</div>`;
  const grid = `<table class="grid"><tbody><tr><th>Order</th><th>Date</th></tr>${rows(12, (i) => `<tr><td>O${i}</td><td>${day(i)}</td></tr>`).join("")}</tbody></table><div>No attachments found</div>`;
  await judge([["Products", "/products", cards, "unknown"], ["Orders", "/orders", grid, "used"]], (n, b, nav) => `${nav}<form id="aspnetForm" action="#"><main><h1>${n}</h1>${b}</main></form>`);
  await judge([["Products", "/products", cards, "unknown"]], (n, b, nav) => `${nav}<div class="layout has-toolbar"><main class="list-page with-filters"><h1>${n}</h1>${b}</main></div>`);
  await judge([
    ["Contracts", "/contracts", `<ul><li class="a">Master agreement, signed</li><li class="b">Supply agreement, signed</li></ul><h2>Templates</h2><p>No templates yet</p>`, "unknown"],
    ["Documents", "/documents", `<ul><li>Handbook</li></ul><p>No documents found</p>`, "unknown"],
    ["Projects", "/projects", `<a href="/projects/zanzibar-holdings">Zanzibar</a><p>No projects yet</p>`, "unknown"],
    ["Payments", "/payments", `<canvas width="300" height="200"></canvas><p>No data available</p>`, "unknown"],
    ["Files", "/files", `<iframe src="data:text/html,<p>12 files</p>" width="600" height="300"></iframe><p>No files yet</p>`, "unknown"],
  ]);
});

test("the admin's own views say nothing about the rest of the company", () => judge([
  ["Reports", "/reports", table(["Report", "Last viewed by me"], rows(6, (i) => [`R${i}`, "Never"]), "6 reports"), "unknown"],
  ["Dashboards", "/dashboards", table(["Dashboard", "Last viewed"], rows(6, (i) => [`D${i}`, "Never"]), "6 dashboards"), "unknown"],
]));

test("only a real total makes a list complete", async () => {
  const site = await judge([
    ["Contacts", "/contacts", table(["Name", "Created"], rows(25, (i) => [`C${i}`, day(1500 - i * 3)]), "1–25 of 12.5K"), "used"],
    ["Workflows", "/workflows", table(["Name", "Last run"], rows(25, (i) => [`W${i}`, "Never"]), "1–25 of 10K"), "unknown"],
    ["Macros", "/macros", `${table(["Name", "Last run"], rows(25, (i) => [`M${i}`, "Never"]), "Showing 25 macros")}<a href="/macros?page=2">Next ›</a>`, "unknown"],
    ["Orders", "/orders", `<div class="tile"><span>2 orders</span><small>need review</small></div>${table(["No", "Created"], rows(25, (i) => [`O${i}`, day(1500 - i * 3)]))}`, "unknown"],
    ["Sales", "/sales", `<table><thead><tr><th>Sale</th><th>Created</th><th>Qty</th></tr></thead><tbody>${rows(8, (i) => `<tr><td>S${i}</td><td>${day(i)}</td><td>${i}</td></tr>`).join("")}</tbody><tfoot><tr><td>Total</td><td></td><td>340</td></tr></tfoot></table>`, "used"],
    ["Receipts", "/receipts", `${table(["No", "Created", "Amount"], rows(5, (i) => [`R${i}`, day(i), "$900"]))}<div>Total 4,500</div>`, "used"],
    ["Items", "/items", `${table(["Item", "Modified"], rows(5, (i) => [`SKU ${i}`, day(i)]))}<div>Total: 640</div>`, "used"],
  ]);
  assert.match(site.row("Contacts").because, /about 12,500 records/);
  assert.match(site.row("Orders").because, /page shows more than this list/);
  assert.match(site.row("Sales").because, /^8 records/);
  assert.match(site.row("Receipts").because, /^5 records/);
  assert.match(site.row("Items").because, /^640 records/);
});

test("a screen that waits for a search proves nothing", () => judge([
  ["Invoices", "/invoices", `<form><label>Customer <input type="text"></label><label>Number <input type="text"></label><button>Search</button></form>${table(["No", "Created"], [])}<p>No records to display</p>`, "unknown"],
  ["Payments", "/payments", `<input type="search" aria-label="Search payments"><button>Search</button><p>Use the search above to find a payment.</p><p>0 results</p>`, "unknown"],
  ["Orders", "/orders", `<input type="search" aria-label="Search orders"><button>Search</button><p>No orders found</p>`, "unknown"],
  ["Quotes", "/quotes", `<input type="search" aria-label="Search quotes"><button>Search</button><p>No quotes yet</p>`, "idle"],
  ["Bills", "/bills", `<input type="search" placeholder="Search"><p>No matching records found</p>`, "unknown"],
]));

test("a queue that is empty because the work is done proves nothing", () => judge([
  ["Requests", "/requests", `<p>No requests awaiting approval</p>`, "unknown"],
  ["Expense approvals", "/expenses/approvals", `<p>No approvals found</p>`, "unknown"],
  ["Pay bills", "/pay-bills", `<p>No bills found</p>`, "unknown"],
  ["Approve sales orders", "/orders/approval", `<p>No orders found</p>`, "unknown"],
  ["Orders", "/orders", `<p>No orders to ship</p>`, "unknown"],
  ["Tasks", "/tasks", `<p>No tasks found</p>`, "unknown"],
  ["Tickets", "/tickets", `<div>0 tickets</div>`, "unknown"],
  ["Cases", "/cases", `<p>No cases yet</p>`, "idle"],
  ["Payments", "/payments", `<p>No payments found</p>`, "idle"],
]));

test("a link to the rest of a list shows that this page holds only a part", () => judge([
  ["Orders", "/orders", `<ul><li class="active"><a href="/orders?status=unfulfilled">Unfulfilled</a></li><li><a href="/orders?status=fulfilled">Fulfilled</a></li></ul><p>No orders yet</p>`, "unknown"],
  ["Shipments", "/shipments", `<div class="views"><a class="on" href="/shipments?view=open">To ship</a><a href="/shipments?view=done">Done</a></div><p>No shipments yet</p>`, "unknown"],
  ["Tasks", "/tasks", `<p>No tasks yet</p><a href="/tasks/completed">View completed tasks</a>`, "unknown"],
  ["Projects", "/projects", `<div class="empty-state"><p>No projects yet</p><button>Show archived projects</button></div>`, "unknown"],
  ["Documents", "/documents", `<a href="/documents?folder=7">Contracts 2024</a><a href="/documents?folder=8">Leases</a><p>No documents yet</p>`, "unknown"],
  ["Quotes", "/quotes", `<a href="/quotes?sort=created">Created</a><p>No quotes yet</p>`, "idle"],
]));

test("a filter counts wherever the page puts it", async () => {
  const on = { Conversations: `<nav><a href="/conversations?box=mine">Mine</a><a href="/conversations?box=done">Closed 1,204</a></nav>`, Bookings: `<header><button aria-haspopup="listbox" aria-label="Location">Harbour side</button></header>`,
    Quotes: `<header><button>Site: Harbour ▾</button></header>`, Orders: `<aside>${rows(6, (i) => `<a href="/orders?open=${i}"><b>Bramble ${i}</b><br><span>$${i}40.00</span></a>`).join("")}</aside>` };
  await judge([
    ["Conversations", "/conversations", `<p>No conversations yet</p>`, "unknown"],
    ["Bookings", "/bookings", `<p>No bookings yet</p>`, "unknown"],
    ["Quotes", "/quotes", `<p>No quotes yet</p>`, "unknown"],
    ["Orders", "/orders", `<p>No orders yet</p>`, "unknown"],
    ["Contracts", "/contracts", `<p>No contracts yet</p>`, "idle"],
  ], (name, body, nav) => `${nav}${on[name] || ""}<main><h1>${name}</h1>${body}</main>`);
  await judge([["Invoices", "/invoices", `<p>No invoices yet</p>`, "unknown"], ["Bills", "/bills", `<p>No bills yet</p>`, "idle"]],
    (name, body, nav) => `${nav}<header><h1>${name}</h1>${name === "Invoices" ? `<select aria-label="Status"><option>All</option><option selected>Draft</option></select>` : ""}</header><div>${body}</div>`);
});

test("other content beside an old list keeps it from being called idle", () => judge([
  ["Orders", "/orders", `${rows(4, (i) => `<div class="card"><h3>Order ${i}</h3><p>Bramble ${i}</p><button>⋮</button></div>`).join("")}${table(["No", "Created"], rows(3, (i) => [`O${i}`, day(500 + i)]), "3 orders")}`, "unknown"],
  ["Tickets", "/tickets", `<p>31 open tickets, oldest 2 days</p>${table(["No", "Created"], rows(3, (i) => [`T${i}`, day(500 + i)]), "3 tickets")}`, "unknown"],
  ["Deals", "/deals", table(["Deal", "Created / updated"], rows(3, (i) => [`D${i}`, `<div>${day(500 + i)}</div><div>${day(i)}</div>`]), "3 deals"), "unknown"],
  ["Campaigns", "/campaigns", table(["Name", "Status", "Created"], rows(3, (i) => [`C${i}`, "Running", day(500 + i)]), "3 campaigns"), "unknown"],
  ["Bills", "/bills", table(["No", "Created"], rows(3, (i) => [`B${i}`, day(500 + i)]), "3 bills"), "idle"],
  // The heading says "newest first", and the rows say otherwise.
  ["Quotes", "/quotes", table(["No", "Created"], rows(5, (i) => [`Q${i}`, day(500 + (i % 2) * 40)]), "1–5 of 90").replace("<th>Created", `<th aria-sort="descending">Created`), "unknown"],
  ["Receipts", "/receipts", table(["No", "Created"], rows(5, (i) => [`R${i}`, day(500 + i)]), "1–5 of 90").replace("<th>Created", `<th aria-sort="descending">Created`), "idle"],
]));

test("a list someone set up once is not work done", () => judge([
  ...["Payment methods", "Leave policies", "Event types", "Job titles", "Meeting rooms", "Email accounts"].map((name) => [name, "/" + name.toLowerCase().replace(" ", "-"), table(["Name", "Created"], rows(5, (i) => [`X${i}`, day(500 + i)]), `5 ${name.toLowerCase()}`), "unknown"]),
  ["Payments", "/payments", table(["No", "Created"], rows(5, (i) => [`P${i}`, day(500 + i)]), "5 payments"), "idle"],
]));

test("a list that could not be loaded is not an empty one", async () => {
  const names = ["Invoices", "Quotes", "Orders", "Bills"];
  const nav = menu(["/home", "Home"], ...names.map((name) => ["/" + name.toLowerCase(), name]));
  const site = (body) => ({ "/home": nav, ...Object.fromEntries(names.map((name) => ["/" + name.toLowerCase(), `${nav}<main><h1>${name}</h1>${body(name)}</main>`])) });
  const buckets = (done) => names.map((name) => done.row(name).bucket);
  const said = scanSite(site((name) => `<div role="alert">We could not load this list. Try again later.</div><p>No ${name.toLowerCase()} yet</p>`));
  const load = (name) => `<div id="l"></div><script>fetch("/api/${name.toLowerCase()}").then((r)=>r.ok?r.json():[]).then((d)=>{document.getElementById("l").innerHTML="<p>No ${name.toLowerCase()} yet</p>"});fetch("/api/beacon")</script>`;
  const answer = (path, status) => (request, response) => { if (!request.url.startsWith("/api")) return false; response.writeHead(request.url.split("?")[0] === path ? status : 200); response.end("[]"); return true; };
  const [everywhere, refused, beacon, slowed] = await Promise.all([said, ...[["/api/invoices", 500], ["/api/beacon", 403], ["/api/invoices", 429]].map(([path, status]) => scanSite(site(load), { serve: answer(path, status) }))]);
  // One address can serve every list, so it can fail on every page and still be about the list.
  const [shared, metrics] = await Promise.all([
    scanSite(site((name) => load(name).replace(/\/api\/(\w+)"/, `/api/list?entity=$1"`)), { serve: answer("/api/list", 500) }),
    scanSite(site((name) => load(name).replace("/api/beacon", "/api/metrics")), { serve: answer("/api/metrics", 500) }),
  ]);
  assert.deepEqual(buckets(shared), ["unknown", "unknown", "unknown", "unknown"], "a failed load shared by all lists");
  assert.deepEqual(buckets(metrics), ["unknown", "unknown", "unknown", "unknown"], "figures are not a usage counter");
  assert.deepEqual(buckets(everywhere), ["unknown", "unknown", "unknown", "unknown"], "the same error on every page is still an error");
  assert.deepEqual(buckets(refused), ["unknown", "idle", "idle", "idle"], "the page hides that its own request was refused");
  assert.deepEqual(buckets(beacon), ["idle", "idle", "idle", "idle"], "a usage counter that fails everywhere is not about the list");
  assert.equal(slowed.scan.status, "too-fast");
});

test("an empty page is given time to fill", async () => {
  const nav = menu(["/home", "Home"], ["/invoices", "Invoices"]);
  const site = await scanSite({ "/home": nav, "/invoices": `${nav}<main><h1>Invoices</h1><div id="box"><p>No invoices yet</p></div></main>${later(table(["No", "Created"], rows(25, (i) => [`I${i}`, day(i)]), "1–25 of 1,204"), 6000)}` }, { wait: {} });
  assert.equal(site.row("Invoices").bucket, "used");
});

test("a list drawn without a table shows use, and never the opposite", async () => {
  const card = (tag, i, age) => `<${tag} class="row"><span>Bramble ${i}</span><span>${day(age + i)}</span><span>Open</span></${tag}>`;
  const site = await judge([
    ["Tickets", "/tickets", `<div class="list">${rows(25, (i) => card("div", i, 0)).join("")}</div><div>1–25 of 1,204</div>`, "used"],
    ["Tasks", "/tasks", `<ul>${rows(9, (i) => card("li", i, 0)).join("")}</ul>`, "used"],
    ["Orders", "/orders", `<ul>${rows(9, (i) => `<li><span>Order ${i + 1}</span><span>${day(500 + i)}</span></li>`).join("")}</ul>`, "unknown"],
    ["Bills", "/bills", `<h2>What's new</h2><ul>${rows(6, (i) => card("li", i, 0)).join("")}</ul>`, "unknown"],
    ["Appointments", "/appointments", `<table><thead><tr>${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<th>${d}</th>`).join("")}</tr></thead><tbody>${rows(5, (w) => `<tr>${rows(7, (d) => `<td>${w * 7 + d + 1}</td>`).join("")}</tr>`).join("")}</tbody></table>`, "unknown"],
  ]);
  assert.match(site.row("Tickets").because, /1,204 records/);
});

test("menu entries that cannot be followed are reported", async () => {
  const nav = `<nav><a href="/home">Home</a><div><h3>Payroll</h3><ul><li><a href="/timesheets">Timesheets</a></li><li><a href="/expenses">Expenses</a></li><li><a href="#" onclick="return false">Pay runs</a></li><li><a href="javascript:void(0)">Payslips</a></li></ul></div>
    <div><h3>Service</h3><ul><li><a href="/cases">Cases</a></li><li><a href="/contracts">Contracts</a></li><li><a href="https://partner.example/visits">Visits</a></li></ul></div><ul><li><a href="#">Reports</a><ul><li><a href="/reports/sales">Sales report</a></li></ul></li></ul></nav>`;
  const empty = (name) => `${nav}<main><h1>${name}</h1><p>No ${name.toLowerCase()} yet</p></main>`;
  const many = `${nav}<main><h1>Home</h1>${rows(700, (i) => `<a href="/tags?tag=t${i}">t${i}</a>`).join(" ")}</main><nav><a href="/orders">Orders</a></nav>`;
  const site = await scanSite({ "/home": many, "/timesheets": empty("Timesheets"), "/expenses": empty("Expenses"), "/cases": empty("Cases"), "/contracts": empty("Contracts"), "/orders": empty("Orders"), "/reports/sales": nav });
  assert.deepEqual(site.scan.unopened, ["Pay runs", "Payslips"], "a heading that only folds its own links is not a screen");
  assert.deepEqual(site.scan.skipped["leaves-the-app"].map((item) => [item.label, item.group]), [["Visits", "Service"]]);
  assert.equal(site.row("Orders").bucket, "idle", "the menu is read to its end");
  assert.deepEqual(["Timesheets", "Expenses", "Cases", "Contracts"].map((name) => site.row(name).bucket), ["idle", "idle", "idle", "idle"]);
  assert.deepEqual(site.audit.confirm, [], "neither part of the app was seen in full");
});

test("dates of work are read under the names that apps give them", async () => {
  const old = (head, make = (i) => day(1100 + i)) => table(["No", head], rows(20, (i) => [`N${i}`, make(i)]));
  const site = await judge([
    ["Invoices", "/invoices", `<p>20 invoices</p>${old("Issued")}`, "idle"],
    ["Orders", "/orders", `<p>20 orders</p>${old("Ordered on")}`, "idle"],
    ["Deliveries", "/deliveries", `<p>20 deliveries</p>${old("Delivered")}`, "idle"],
    ["Contracts", "/contracts", `<p>20 contracts</p>${old("Issued")}`, "used"],
    ["Payments", "/payments", `<p>20 payments</p>${old("Paid", (i) => day(i))}`, "used"],
    // The same word can head a column that holds no date.
    ["Bills", "/bills", `<p>20 bills</p>${table(["No", "Paid", "Created"], rows(20, (i) => [`B${i}`, i % 2 ? "Yes" : "No", day(1100 + i)]))}`, "idle"],
    ["Quotes", "/quotes", `<p>20 quotes</p>${old("Geprüft")}`, "unknown"],
  ]);
  assert.equal(site.scan.pages["/payments"].tables[0].columns[0].newest, new Date().toISOString().slice(0, 10));
});

test("a date under a newly known heading never outweighs what the rest of the list says", async () => {
  const list = (heads, make, note) => `<p>${note}</p>${table(heads, rows(20, make))}`;
  const ago = (i) => day(1100 + i);
  const site = await judge([
    // Published and filed say when something began, not when it was last worked on.
    ["Jobs", "/jobs", list(["Job", "Published"], (i) => [`J${i}`, ago(i)], "20 jobs"), "unknown"],
    ["Cases", "/cases", list(["Case", "Filed"], (i) => [`C${i}`, ago(i)], "20 cases"), "unknown"],
    // Hours are no dates, but a time of day can be one of today, so nothing is proven.
    ["Timesheets", "/timesheets", list(["No", "Created", "Billed"], (i) => [`T${i}`, ago(i), "7:30"], "20 timesheets"), "unknown"],
    ["Visits", "/visits", list(["No", "Created", "Invoiced"], (i) => [`V${i}`, ago(i), "3h"], "20 visits"), "unknown"],
    ["Invoices", "/invoices", list(["No", "Created", "Paid"], (i) => [`I${i}`, ago(i), i % 3 ? ago(i) : "Unpaid"], "20 invoices"), "idle"],
    ["Bills", "/bills", list(["No", "Paid"], (i) => [`B${i}`, i % 3 ? ago(i) : "Unpaid"], "20 bills"), "unknown"],
    ["Orders", "/orders", list(["No", "Created", "Shipped"], (i) => [`O${i}`, day(i), i % 3 ? day(i) : ""], "1–20 of 4,512"), "used"],
    // A date in a title, or a birthday, says nothing about the list.
    ["Tickets", "/tickets", list(["No", "Subject"], (i) => [`K${i}`, i ? "Printer" : `Outage on ${ago(0)}`], "1–20 of 4,512"), "used"],
    ["Applicants", "/applicants", list(["No", "Born"], (i) => [`A${i}`, day(9000 + i)], "20 applicants"), "used"],
  ]);
  assert.equal(site.row("Orders").feature.usage, "daily");
});

test("each entry under a menu heading belongs to that part, however the menu is built", async () => {
  const parts = [["Sales", ["Quotes", "Orders", "Invoices"]], ["Marketing", ["Campaigns", "Emails"]]];
  const link = (name) => `<a href="/${name.toLowerCase()}">${name}</a>`;
  const flat = parts.map(([part, names]) => `<h4>${part}</h4>${names.map(link).join("")}`).join("");
  const wrapped = parts.map(([part, names]) => `<div><span>${part}</span>${names.map(link).join("")}</div>`).join("");
  const items = `<ul>${parts.map(([part, names]) => `<li class="title">${part}</li>${names.map((name) => `<li>${link(name)}</li>`).join("")}`).join("")}</ul>`;
  const want = Object.fromEntries(parts.flatMap(([part, names]) => names.map((name) => [name, part])));
  await Promise.all([flat, wrapped, items].map(async (inside) => {
    const nav = `<nav>${link("Home")}${inside}<hr>${link("Reports")}</nav>`;
    const site = await scanSite(Object.fromEntries(["Home", "Reports", ...Object.keys(want)].map((name) => [`/${name.toLowerCase()}`, `${nav}<h1>${name}</h1>`])));
    const got = Object.fromEntries(Object.values(site.scan.pages).map((p) => [p.name, p.group]));
    assert.deepEqual(got, { ...want, Home: "", Reports: "" }, inside);
  }));
});

test("an entry after a closed part, or under the app's own name, belongs to no part", async () => {
  const link = (name) => `<a href="/${name.toLowerCase()}">${name}</a>`;
  const list = (...names) => `<ul>${names.map((name) => `<li>${link(name)}</li>`).join("")}</ul>`;
  const menus = [
    `<h4>Sales</h4>${list("Quotes", "Orders")}${link("Reports")}${link("Visits")}`,
    `<div><h4>Sales</h4>${link("Quotes")}${link("Orders")}</div><div>${link("Reports")}</div><div>${link("Visits")}</div>`,
    `<div>127.0.0.1</div>${link("Reports")}${link("Visits")}<h4>Sales</h4>${link("Quotes")}${link("Orders")}`,
  ];
  await Promise.all(menus.map(async (inside) => {
    const site = await scanSite(Object.fromEntries(["Home", "Quotes", "Orders", "Reports", "Visits"].map((name) => [`/${name.toLowerCase()}`, `<nav>${inside}</nav><h1>${name}</h1>`])));
    const got = Object.fromEntries(Object.values(site.scan.pages).filter((p) => p.name !== "Home").map((p) => [p.name, p.group]));
    assert.deepEqual(got, { Quotes: "Sales", Orders: "Sales", Reports: "", Visits: "" }, inside);
  }));
});

test("a part is not offered for cancelling when a menu entry near it cannot be placed", async () => {
  const link = (name) => `<a href="/${name.toLowerCase()}">${name}</a>`;
  const li = (...names) => names.map((name) => `<li>${link(name)}</li>`).join("");
  const title = `<li class="title">Sales</li>`;
  const flat = `<h4>Sales</h4>${link("Quotes")}${link("Orders")}`;
  const used = ["Invoices", "Payments"];
  const menus = {
    "an entry with entries below it": `<ul>${title}${li("Quotes")}<li>${link("Orders")}<ul>${li("Bills")}</ul></li>${li("Payments")}</ul>`,
    "an entry with a second link": `<ul>${title}${li("Quotes")}<li>${link("Orders")}<a href="/orders/new">+</a></li>${li("Invoices")}</ul>`,
    "a divider": `<ul>${title}${li("Quotes", "Orders")}<li class="divider"></li>${li("Invoices")}</ul>`,
    "a fold of recent things": `<ul>${title}${li("Quotes", "Orders")}<li><button>Recent</button></li>${li("Invoices", "Payments")}</ul>`,
    "a counter": `${flat}<span class="badge">3</span>${link("Invoices")}`,
    "a badge with a word": `${flat}<span class="badge">New</span>${link("Invoices")}${link("Payments")}`,
    "an entry in a box": `${flat}<div>${link("Invoices")}<span>New</span></div>`,
    "a button between entries": `${flat}<button>Add order</button>${link("Invoices")}${link("Payments")}`,
    "an entry that is a plain button": `${flat}<button>Invoices</button>`,
    "a plain button before the first entry": `<h4>Sales</h4><button>Invoices</button>${link("Quotes")}${link("Orders")}`,
    "an entry with no address before the others": `<h4>Sales</h4><div role="menuitem">Invoices</div>${link("Quotes")}${link("Orders")}`,
    "a button that could be a heading or an entry": `<h4>Work</h4><ul>${li("Payments")}</ul><button>Sales</button>${link("Quotes")}${link("Orders")}`,
    "a closed menu before the first entry": `<h4>Sales</h4><button aria-expanded="false">Invoices</button>${link("Quotes")}${link("Orders")}`,
    "an entry beside one with a list of its own": `<h4>Sales</h4><div>${link("Quotes")}<ul>${li("Orders")}</ul></div><div>${link("Invoices")}</div>`,
    "a list beside an entry with a list of its own": `<h4>Sales</h4><div>${link("Quotes")}<ul>${li("Orders")}</ul></div><ul>${li("Invoices")}</ul>`,
    "a menu that opens with a click": `${flat}<button aria-haspopup="menu">Invoices</button>`,
    "a menu in a list that opens with a click": `<ul>${title}${li("Quotes", "Orders")}<li><button aria-haspopup="menu">Invoices</button></li></ul>`,
    "an entry with no address": `<ul>${title}${li("Quotes", "Orders")}<li><div role="menuitem">Invoices</div></li></ul>`,
  };
  const work = (name) => (used.includes(name) ? table(["No", "Created"], rows(20, (i) => [`N${i}`, day(i)])) : `<p>No ${name.toLowerCase()} yet</p>`);
  const scanMenu = (menu) => {
    const names = ["Quotes", "Orders", "Bills", ...used].filter((name) => menu.includes(`"/${name.toLowerCase()}"`));
    const nav = `<nav>${link("Home")}${menu}</nav>`;
    const answers = Object.fromEntries(names.filter((name) => !used.includes(name)).map((name) => [`/${name.toLowerCase()}`, "fine"]));
    return scanSite({ "/home": nav, ...Object.fromEntries(names.map((name) => [`/${name.toLowerCase()}`, `${nav}<main><h1>${name}</h1>${work(name)}</main>`])) }, { answers }).then((site) => ({ site, names }));
  };
  const offered = {};
  await Promise.all(Object.entries(menus).map(async ([what, menu]) => {
    const { site, names } = await scanMenu(menu);
    for (const name of names) assert.equal(site.row(name)?.bucket, used.includes(name) ? "used" : "idle", `${what}: ${name}`);
    offered[what] = site.audit.cancel.map((c) => c.what);
  }));
  assert.deepEqual(offered, Object.fromEntries(Object.keys(menus).map((what) => [what, []])));
  // The same part is offered when the menu leaves no doubt.
  for (const menu of [`<button aria-expanded="true">Sales</button><div>${link("Quotes")}${link("Orders")}</div>`, `<button>Sales</button><ul style="display:none">${li("Quotes", "Orders")}</ul>`, `${flat}<button>Add order</button>`, `<h4>Sales</h4><button>Add order</button>${link("Quotes")}${link("Orders")}`, `<div>${flat}</div>${link("Invoices")}`, `${flat}<h4>Money</h4>${link("Invoices")}`, `<ul>${title}${li("Quotes", "Orders")}<li class="title">Money</li>${li("Invoices")}</ul>`, `<h4>Sales</h4><ul>${li("Quotes", "Orders")}</ul>${link("Invoices")}`]) {
    assert.deepEqual((await scanMenu(menu)).site.audit.cancel.map((c) => c.what), ["Sales"], menu);
  }
});

test("a heading for recent things hides no other part of the menu", async () => {
  const li = (...names) => names.map((name) => `<li><a href="/${name.toLowerCase()}">${name}</a></li>`).join("");
  const menus = [
    `<ul>${li("Home", "Quotes")}<li><button aria-expanded="false">Favorites</button></li>${li("Orders", "Invoices")}</ul>`,
    `<ul>${li("Home", "Quotes")}<li><span>Favorites</span><p>None yet</p></li>${li("Orders", "Invoices")}</ul>`,
    `<ul>${li("Home", "Quotes")}</ul><h4>Recent</h4><ul><li><a href="/people/ottoline-vex">Ottoline Vex</a></li></ul><ul>${li("Orders", "Invoices")}</ul>`,
  ];
  await Promise.all(menus.map(async (inside) => {
    const site = await scanSite(Object.fromEntries(["Home", "Quotes", "Orders", "Invoices"].map((name) => [`/${name.toLowerCase()}`, `<nav>${inside}</nav><h1>${name}</h1>`])));
    assert.deepEqual(Object.values(site.scan.pages).map((p) => p.name).sort(), ["Home", "Invoices", "Orders", "Quotes"], inside);
  }));
});

test("people under a heading for recent things are not opened or written down", async () => {
  const site = await scanSite({ "/home": `<nav><a href="/home">Home</a><a href="/orders">Orders</a><h4>Recent</h4><a href="/people/ottoline-vex">Ottoline Vex</a><a href="/people/perpetua-quill">Perpetua Quill</a></nav>`, "/orders": "<h1>Orders</h1>" });
  assert.deepEqual(site.asked.filter((url) => url.includes("people")), []);
  assert.deepEqual(site.names, {});
  assert.equal(site.scan.recentLinks, 2, "the report says how many were left alone");
  assert.doesNotMatch(JSON.stringify(site.scan), /ottoline|perpetua/i);
});

test("ordinary empty pages are still recognised", () => judge([
  ["Invoices", "/invoices", `<p>No invoices yet</p><ul class="pager"><li class="active"><span>1</span></li></ul>`, "idle"],
  ["Quotes", "/quotes", `<div>14 days left in your trial</div><p>No quotes yet</p><p>Page 1 of 1</p>`, "idle"],
  ["Bills", "/bills", `<p>No bills found</p><div><span>Rows per page:</span><div role="combobox">25</div><span>0–0 of 0</span></div>`, "idle"],
  ["Payments", "/payments", `<p>No payments yet. Get paid 2 times faster.</p><button>Learn more</button>`, "idle"],
  ["Campaigns", "/campaigns", `<div>Your trial ends soon. <a href="#">Upgrade now</a></div><p>No campaigns yet</p>`, "idle"],
  ["Leads", "/leads", `<p>There are no leads.</p>`, "idle"],
  ["Expenses", "/expenses", `<p>Expenses help you see where money goes.</p><p>No expenses yet</p><div>Rows per page: 25</div>`, "idle"],
  ["Receipts", "/receipts", `<div><span>$0.00</span><span>outstanding</span></div>${table(["No", "Created"], [["No data available in table"]])}`, "idle"],
  ["Proposals", "/proposals", `<h2>Your proposals will show here</h2><button>Create proposal</button>`, "idle"],
  ["Deals", "/deals", `<p>No deals</p>`, "idle"],
  ["Refunds", "/refunds", `<div>0 refunds</div>`, "idle"],
  ["Projects", "/projects", `<p>No records to display.</p>`, "idle"],
  ["Vendors", "/vendors", `<h2>Add a vendor to get started</h2><p>Vendors you add will show up here.</p>`, "idle"],
  ["Orders", "/orders", `<div class="EmptyState"><h2>You don't have any orders yet</h2><p>Import</p><p>From a file</p></div>`, "idle"],
  // "All caught up" can mean that a busy team has cleared its queue.
  ["Cases", "/cases", `<div>0 cases</div><p>All caught up!</p>`, "unknown"],
]));

test("a page's own frame is not mistaken for its content", async () => {
  const side = ["Sales", "Money", "Setup"].map((g) => `<div class="grp"><span>${g} area</span></div>`).join("");
  await judge([["Invoices", "/invoices", "<p>No invoices yet</p>", "idle"], ["Quotes", "/quotes", "<p>No quotes yet</p>", "idle"], ["Bills", "/bills", "<p>No bills yet</p><p>Harbour site</p>", "unknown"], ["Orders", "/orders", table(["No", "Created"], rows(9, (i) => [`O${i}`, day(i)]), "9 orders"), "used"]],
    (n, b, nav) => `<div class="top"><button>Ottoline Vex</button></div>${nav}<div class="side">${side}</div><div id="content"><h1>${n}</h1>${b}</div><div class="foot">Release 41</div>`);
});

test("seats are counted the way the page says them", async () => {
  const cases = [["2 of 10 seats left · 8 used", 2], ["3 of 10 seats free, 7 used", 3], ["Not assigned: 3 of 20 licenses", 3], ["4 of 10 seats used", 6],
    ["View-only seats (free): 3 of 100 seats used. Paid seats: 10 of 10 seats used", 0], ["You are using 8 of 10 users on the Free plan", 0], ["Seats: 7 of 12 licenses assigned", 5], ["1–25 of 412 users", 0]];
  const nav = menu(["/home", "Home"], ["/settings/billing", "Billing"]);
  const found = await Promise.all(cases.map(async ([text]) => (await scanSite({ "/home": nav, "/settings/billing": `${nav}<main><h1>Billing</h1><p>${text}</p></main>` })).audit.cancel.map((c) => c.what)));
  assert.deepEqual(found, cases.map(([, n]) => (n ? [`${n} unused seats`] : [])));
});

test("a part of the app is offered for cancelling only when all of it was seen idle", async () => {
  const nav = `<nav><a href="/home">Home</a>${[["Payroll", [["/timesheets", "Timesheets"], ["/time-off", "Time off"], ["/payroll/run", "Run payroll"]]], ["Marketing", [["/campaigns", "Campaigns"], ["/landing-pages", "Landing pages"]]],
    ["Service", [["/tickets", "Tickets"], ["/cases", "Cases"]]]].map(([group, links]) => `<div><h3>${group}</h3><ul>${links.map(([href, text]) => `<li><a href="${href}">${text}</a></li>`).join("")}</ul></div>`).join("")}</nav>`;
  const empty = (name, extra = "") => `${nav}<main><h1>${name}</h1>${extra}<p>No ${name.toLowerCase()} yet</p></main>`;
  const pages = { "/home": nav, "/timesheets": empty("Timesheets"), "/time-off": empty("Time off"), "/campaigns": empty("Campaigns", `<a href="/campaigns/emails">Emails</a>`), "/landing-pages": empty("Landing pages"),
    "/campaigns/emails": `${nav}<main><h1>Emails</h1>${table(["Subject", "Sent"], rows(25, (i) => [`S${i}`, day(i)]), "1–25 of 1,204")}</main>`, "/tickets": empty("Tickets"), "/cases": empty("Cases") };
  const fine = Object.fromEntries(["/timesheets", "/time-off", "/campaigns", "/landing-pages", "/tickets", "/cases"].map((key) => [key, "fine"]));
  const usage = mergeUsage([{ code: "abcdefgh", role: "Other", from: "2026-12-01", to: "2026-12-20", screens: { "/tickets/board": { opens: 9, days: ["2026-12-01"], actions: {} } } }]);
  const swatches = Object.fromEntries(Object.entries(pages).map(([path, body]) => [path, body.replace("Cases</a></li>", `Cases</a></li><li><a href="/products/swatches">Swatches</a></li>`)]));
  const [site, answered, short, counted, inside, asked] = await Promise.all([
    scanSite(pages), scanSite(pages, { answers: fine }), scanSite(pages, { answers: fine, limits: { pages: 5 } }), scanSite(pages, { usage }),
    scanSite({ ...pages, "/tickets": empty("Tickets", `<a href="/tickets/merge">Merge</a>`) }), scanSite(swatches),
  ]);
  assert.equal(site.row("Timesheets").bucket, "idle");
  assert.equal(site.row("Campaigns").bucket, "idle");
  assert.equal(site.row("Emails").bucket, "used");
  assert.deepEqual(site.audit.confirm, ["Service"], "Payroll has a link the scan left closed, and Marketing has a used screen inside");
  assert.deepEqual(answered.audit.cancel.map((c) => c.what), ["Service"]);
  assert.deepEqual([short.scan.status, short.audit.cancel, short.audit.confirm], ["page-limit", [], []], "an unfinished scan offers nothing");
  assert.deepEqual(counted.audit.confirm, [], "staff use a screen below one of its pages");
  assert.deepEqual(inside.audit.confirm, [], "a page inside it has a link the scan left closed");
  assert.deepEqual([Object.keys(asked.names).length, asked.audit.confirm], [1, []], "a menu entry waits for the admin's word");
});

test("screens that differ only after a plain # stay apart, and page anchors do not", async () => {
  const lists = { quotes: `<h1>Quotes</h1><p>No quotes yet</p>`, invoices: `<h1>Invoices</h1>${table(["No", "Created"], rows(25, (i) => [`I${i}`, day(i)]), "1–25 of 1,204")}`, orders: `<h1>Orders</h1>${table(["No", "Created"], rows(25, (i) => [`O${i}`, day(i)]), "1–25 of 800")}` };
  const shell = `<nav><a href="/home">Home</a><a href="/app#invoices">Invoices</a><a href="/app#orders">Orders</a><a href="/app#quotes">Quotes</a><a href="/guide#one">Pay rates</a><a href="/guide#two">Bonus rates</a></nav><main id="m"></main>`;
  const app = `${shell}<script>const L=${JSON.stringify(lists)};const go=()=>{document.getElementById("m").innerHTML=L[location.hash.slice(1)]||L.quotes};addEventListener("hashchange",go);go()</script>`;
  const site = await scanSite({ "/home": shell, "/app": app, "/guide": shell });
  assert.deepEqual(["Invoices", "Orders", "Quotes"].map((n) => site.row(n)?.bucket), ["used", "used", "idle"]);
  assert.match(site.row("Orders").because, /800 records/);
  const menuOf = (names) => `<nav>${names.map((n, i) => `<a href="/web#menu_id=${100 + i}&action=${200 + i}">${n}</a>`).join("")}</nav>`;
  const odoo = await scanSite({ "/web": menuOf(["Sales", "Invoicing", "Inventory", "Purchase", "Employees"]) }, { start: "/web#menu_id=100&action=200" });
  assert.deepEqual(odoo.audit.rows.map((r) => r.name).sort(), ["Employees", "Inventory", "Invoicing", "Purchase", "Sales"]);
  const anchors = await scanSite({ "/home": `<nav><a href="/home#people">People list</a><a href="/home#money">Money list</a><a href="/bills">Bills</a></nav><main><h1>Home</h1><h2 id="people">People</h2><h2 id="money">Money</h2></main>`, "/bills": "<main><h1>Bills</h1></main>" });
  assert.deepEqual(Object.keys(anchors.scan.pages).sort(), ["/bills", "/home"]);
});

test("a number beside the page's name can count more than the rows below it", async () => {
  const old = (n) => rows(n, (i) => [`A-${i}`, day(800 + i)]);
  const nav = `<nav><a href="/home">Home</a><h3>Sales</h3><ul><li><a href="/orders">Orders</a></li><li><a href="/invoices">Invoices</a></li></ul><h3>Stock</h3><ul><li><a href="/items">Items</a></li></ul></nav>`;
  const list = (name) => `${nav}<main><h1>${name}</h1><div>${name} (640)</div><button aria-label="Filter"></button>${table(["Number", "Created"], old(3), "1–3 of 3")}</main>`;
  const pages = { "/home": `${nav}<h1>Home</h1>`, "/items": `${nav}<h1>Items</h1>`, "/orders": list("Orders"), "/invoices": list("Invoices") };
  const site = await scanSite(pages, { answers: { "/orders": "fine", "/invoices": "fine" } });
  assert.deepEqual([site.row("Orders").bucket, site.row("Invoices").bucket, site.audit.cancel, site.audit.confirm], ["unknown", "unknown", [], []], site.row("Orders").because);
});

test("a tab that is open on one page is still unopened on another", async () => {
  const nav = menu(["/home", "Home"], ["/orders", "Orders"], ["/customers", "Customers"]);
  const tabs = (names) => `<div role="tablist">${names.map((n, i) => `<button role="tab" aria-selected="${!i}">${n}</button>`).join("")}</div>`;
  const site = await scanSite({ "/home": `${nav}<h1>Home</h1>`, "/customers": `${nav}<main><h1>Customers</h1>${tabs(["Activity", "Contracts", "Invoices"])}</main>`, "/orders": `${nav}<main><h1>Orders</h1>${tabs(["Invoices", "Returns", "Activity"])}</main>` });
  for (const name of ["Activity", "Contracts", "Invoices", "Returns"]) assert.ok(site.scan.unopened.includes(name), `${name}: ${site.scan.unopened}`);
});

test("a date is read under its own heading when the heading of the checkboxes is hidden", async () => {
  const grid = (cells) => `<div role="grid"><div role="row"><div role="columnheader" aria-hidden="true"></div>${["Number", "Due date", "Created on", "Status"].map((h) => `<div role="columnheader">${h}</div>`).join("")}</div>${cells.map((r) => `<div role="row">${r.map((c) => `<div role="gridcell">${c}</div>`).join("")}</div>`).join("")}</div>`;
  const site = await judge([
    ["Orders", "/orders", grid(rows(4, (i) => [`<input type="checkbox" aria-label="Select row">`, `A-${i}`, day(5 * i + 5), day(900 + i), "Done"])) + "<p>1–4 of 4</p>", "unknown"],
    ["Invoices", "/invoices", grid(rows(4, (i) => [`A-${i}`, day(900 + i), day(5 * i + 5), "Done"])) + "<p>1–4 of 4</p>", "used"],
  ]);
  assert.equal(site.scan.pages["/orders"].tables[0].columns.find((c) => c.header === "Created on")?.newest, new Date(Date.now() - 900 * 864e5).toISOString().slice(0, 10));
});

test("a hidden heading over a pinned column, or a button that pins, never makes a list idle", async () => {
  const dates = [1, 2, 3, 4].map((n) => `<div>${day(n)}</div>`).join("");
  const grid = `<div role="grid"><div role="row"><div role="columnheader" aria-hidden="true">Updated</div>${["Number", "Partner", "Created"].map((h) => `<div role="columnheader">${h}</div>`).join("")}</div><div class="pinned">${dates}</div>${rows(4, (i) => [`A-${i}`, "Acme", day(800 + i)]).map((r) => `<div role="row">${r.map((c) => `<div role="gridcell">${c}</div>`).join("")}</div>`).join("")}</div>`;
  await judge([
    ["Invoices", "/invoices", grid + "<p>1–4 of 4</p>", "unknown"],
    ["Orders", "/orders", `<button>Pin view</button>${table(["Number", "Created"], rows(4, (i) => [`B-${i}`, day(800 + i)]), "1–4 of 4")}`, "unknown"],
  ]);
});

test("cells marked as layout still hold their dates, and an offer to go live is no list that waits", async () => {
  const cells = rows(4, (i) => [`A-${i}`, day(5 + i)]).map((r) => `<tr>${r.map((c) => `<td role="presentation">${c}</td>`).join("")}</tr>`).join("");
  const site = await judge([
    ["Orders", "/orders", `<table><thead><tr><th>Number</th><th>Created</th></tr></thead><tbody>${cells}</tbody></table><p>1–4 of 4</p>`, "used"],
    ["Invoices", "/invoices", `<p>No invoices yet</p><p>Need help? Click "Go live" when you are ready.</p>`, "idle"],
    ["Payments", "/payments", `<p>No payments found.</p><p>Set the filters and choose "Go".</p>`, "unknown"],
  ]);
  assert.match(site.row("Orders").because, /^4 records, newest /);
});

test("numbers of records after # are not kept, and such a record is no screen", async () => {
  const ids = ["a1b2c3d4-e5f6-4a3b-9c2d-112233445566", "b7c8d9e0-a1b2-4c3d-8e4f-223344556677", "c0ffee12-beef-4dad-9abc-334455667788"];
  const detail = `<h1>Invoice</h1>${table(["Payment", "Received"], [["P-1", day(900)]], "1–1 of 1")}`;
  const cards = (hashes) => `<div class="cards">${hashes.map((h, i) => `<div class="card"><a href="#${h}">Card ${i}</a></div>`).join("")}</div>`;
  const screens = { orders: `<h1>Orders</h1>${cards(ids)}`, invoices: `<h1>Invoices</h1>${cards([987651, 987652, 987653].map((n) => `invoice-detail?id=${n}`))}`, reports: "<h1>Reports</h1>", "invoice-detail": detail, ...Object.fromEntries(ids.map((id) => [id, detail])) };
  const app = `<nav><a href="#orders">Orders</a><a href="#invoices">Invoices</a><a href="#reports">Reports</a></nav><main id="m"></main><script>const s=${JSON.stringify(screens)};function go(){const k=location.hash.slice(1);document.getElementById("m").innerHTML=s[k]||s[k.split("?")[0]]||"<h1>Start</h1>"}addEventListener("hashchange",go);go()</script>`;
  const site = await scanSite({ "/app": app }, { start: "/app" });
  assert.doesNotMatch(JSON.stringify(site.scan), /98765\d|a1b2c3d4/);
  assert.deepEqual(site.audit.rows.filter((r) => r.type !== "home" && r.menu !== false).map((r) => r.name).filter((name) => /^Unnamed|^Invoice$/.test(name)), [], JSON.stringify(site.audit.rows.map((r) => [r.name, r.key])));
});
});
