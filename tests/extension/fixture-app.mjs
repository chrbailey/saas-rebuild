// A fictional business app with known answers: what is used, idle, or unclear,
// links that would do damage, and customer details that must never be kept.
import http from "node:http";

const DAY = 86400000;
const ago = (days) => new Date(Date.now() - days * DAY).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (days) => ago(days).replace(/, \d{4}$/, "");
const CUSTOMERS = ["Zanzibar Holdings", "Quillfeather Ltd", "Okonkwo Partners", "Bramblewick Dairy"];
const PEOPLE = ["Ottoline Vex", "Barnaby Quist", "Perpetua Lunt"];

/** Nothing here may appear in anything the extension keeps or saves. */
export const PLANTED = ["zanzibar", "quillfeather", "okonkwo", "bramblewick", "ottoline", "barnaby", "perpetua", "@planted.test", "4417"];

/** What a correct report says about each page. */
export const TRUTH = {
  Quotes: "idle", "Sales orders": "used", Invoices: "used", Payments: "used",
  Campaigns: "idle", "Landing pages": "idle",
  Tickets: "idle", "Knowledge base": "not-in-plan",
  Inventory: "used", Bills: "used", Projects: "unknown", Calendar: "unknown", Analytics: "unknown", Contacts: "unknown",
  Workflows: "used", Sequences: "idle", Reports: "unknown",
  // Pages that are easy to misread: a full board with one empty column, a list
  // with filters nobody labelled, one that never says how long it is, dates
  // without a year, and rows that stay blank until the data arrives.
  Deals: "unknown", Tasks: "unknown", Templates: "unknown", Returns: "used", Shipments: "used",
  Users: "settings", Billing: "settings", "Audit log": "settings", Home: "settings",
};

const table = (heads, rows, note = "") => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table><p>${note}</p>`;
const rows = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const customer = (i) => `<a href="/customers/${CUSTOMERS[i % 4].toLowerCase().replace(/ /g, "-")}">${CUSTOMERS[i % 4]}</a>`;
const mail = (i) => `${PEOPLE[i % 3].split(" ")[0].toLowerCase()}@planted.test`;

const NAV = [
  ["Sales", [["/quotes", "Quotes"], ["/sales-orders", "Sales orders"], ["/invoices", "Invoices"], ["/payments", "Payments"], ["/contacts", "Contacts"], ["/deals", "Deals"]]],
  ["Marketing", [["/campaigns", "Campaigns"], ["/landing-pages", "Landing pages"]]],
  ["Service", [["/tickets", "Tickets"], ["/knowledge-base", "Knowledge base"]]],
  ["Operations", [["/inventory", "Inventory"], ["/bills", "Bills"], ["/projects", "Projects"], ["/calendar", "Calendar"], ["/analytics", "Analytics"], ["/tasks", "Tasks"], ["/returns", "Returns"], ["/shipments", "Shipments"]]],
  ["Automation", [["/workflows", "Workflows"], ["/sequences", "Sequences"], ["/reports", "Reports"], ["/templates", "Templates"]]],
  ["Clients", CUSTOMERS.map((name) => [`/clients/${name.toLowerCase().replace(/ /g, "-")}`, name])],
  ["Spaces", [["/spaces/kudos", "Kudos"], ["/spaces/ottoline-vex", "Ottoline Vex"]]],
  ["Settings", [["/settings/users", "Users"], ["/settings/billing", "Billing"], ["/settings/audit-log", "Audit log"], ["/logout", "Log out"]]],
];

const shell = (title, body, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>
<nav><a href="/home">Home</a>${NAV.map(([name, links]) => `<div><h3>${name}</h3><ul>${links.map(([href, text]) => `<li><a href="${href}">${text}</a></li>`).join("")}</ul></div>`).join("")}
<div><h3>Recently viewed</h3><ul><li><a href="/customers/zanzibar-holdings">Zanzibar Holdings</a></li><li><a href="/deals-with/barnaby-quist">Barnaby Quist</a></li></ul></div>
<button aria-haspopup="menu">Payroll</button><a href="https://help.example.org/start">Help</a></nav>
<main><h1>${title}</h1>${body}</main>
<script>fetch("/api/last-view",{method:"PUT",body:location.pathname}).catch(()=>{});fetch("/api/search",{method:"POST"}).catch(()=>{});${script}</script></body></html>`;

const PAGES = {
  "/home": () => shell("Home", `<p>Welcome back, Ottoline Vex. You have 3 tasks.</p>`),
  "/quotes": () => shell("Quotes", `<a href="/quotes/new">New quote</a><p>You don't have any quotes yet.</p>`),
  "/sales-orders": () => shell("Sales orders", `<button>New order</button><a href="/sales-orders/archive?all=1">Archive all</a>${table(["Order", "Customer", "Created"], rows(25, (i) => [`<a href="/sales-orders/${9000 + i}">SO-${9000 + i}</a>`, customer(i), ago(i)]), "1–25 of 412")}`),
  "/invoices": () => shell("Invoices", `<div role="tablist"><a role="tab" href="/invoices?view=board">Board</a></div><button>New invoice</button><button>Email Ottoline Vex</button><input id="search" placeholder="Search">
    <a href="/invoices/delete-all">Delete all</a><a href="/invoices/export.csv">Export</a>${table(["Invoice", "Customer", "Email", "Created", "Due date"], rows(25, (i) => [`<a href="/invoices/${7000 + i}">INV-${7000 + i}</a>`, customer(i), mail(i), ago(i), ago(-30)]), "1–25 of 1,204")}`),
  "/invoices?view=board": () => shell("Invoices", `<p>Board of 1,204 invoices</p>`),
  "/payments": () => shell("Payments", table(["Card", "Customer", "Received"], rows(10, (i) => ["•••• 4417", customer(i), ago(i * 3)]), "1–10 of 980")),
  "/contacts": () => shell("Contacts", table(["Name", "Email", "Created"], [["Sample Contact (Sample Contact)", "a@planted.test", ago(900)], ["Demo record (sample data)", "b@planted.test", ago(900)]])),
  "/campaigns": () => shell("Campaigns", `<p>No campaigns yet</p><button>Create campaign</button>`),
  "/landing-pages": () => shell("Landing pages", `<p>Create your first landing page</p>`),
  "/tickets": () => shell("Tickets", table(["Ticket", "Customer", "Last updated"], rows(20, (i) => [`<a href="/tickets/${100 + i}">#${100 + i}</a>`, customer(i), ago(900 + i * 5)]), "1–20 of 88")),
  "/knowledge-base": () => shell("Knowledge base", `<p>Upgrade to Professional to use the knowledge base.</p><a href="/pricing">See plans</a>`),
  "/inventory": () => shell("Inventory", `<div aria-busy="true" id="box">Loading</div>`, `setTimeout(()=>{class T extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:"open"});r.innerHTML=${JSON.stringify(table(["Item", "Supplier", "Modified"], rows(30, (i) => [`SKU ${i}`, CUSTOMERS[i % 4], ago(i * 2)]), "Total: 640"))}}}customElements.define("x-grid",T);const b=document.getElementById("box");b.removeAttribute("aria-busy");b.innerHTML="<x-grid></x-grid>"},700)`),
  "/bills": () => shell("Bills", `<iframe src="/frames/bills" width="800" height="400"></iframe>`),
  "/frames/bills": () => `<!doctype html><body>${table(["Vendor", "Bill date", "Amount"], rows(12, (i) => [CUSTOMERS[i % 4], ago(i * 7), "$4417.00"]), "1–12 of 260")}</body>`,
  "/projects": () => shell("Projects", `<select aria-label="View"><option selected>My projects</option><option>All projects</option></select><p>No projects found</p>`),
  "/calendar": () => shell("Calendar", `<p>You do not have permission to view this page.</p>`),
  "/workflows": () => shell("Workflows", table(["Name", "Status", "Last run"], [["Overdue invoice reminder", "On", ago(1)], ["New order alert", "On", ago(2)], ["Welcome email", "On", ago(4)], ...rows(9, (i) => [`Draft ${i}`, "Off", "Never"])])),
  "/sequences": () => shell("Sequences", table(["Name", "Steps", "Last run"], rows(4, (i) => [`Outreach ${i}`, "5", "Never"]), "4 sequences")),
  "/reports": () => shell("Reports", `<ul><li>Sales by month</li></ul><button>Export CSV</button>`),
  "/settings/users": () => shell("Users", table(["Name", "Email", "Last login"], rows(10, (i) => [PEOPLE[i % 3], mail(i), i < 5 ? ago(i) : i < 7 ? ago(200) : "Never"]))),
  "/settings/billing": () => shell("Billing", `<p>4 of 10 seats used</p><p>Card ending 4417</p>`),
  "/settings/audit-log": () => shell("Audit log", table(["User", "Action", "Date"], rows(20, (i) => [PEOPLE[i % 3], "Signed in", ago(i)]))),
  "/deals": () => shell("Deals", `<div class="board">${["New", "Won", "Lost"].map((stage, n) => `<section class="column"><h2>${stage}</h2>${n === 2 ? "<p>No deals yet</p>" : rows(4, (i) => `<div class="card"><b>${CUSTOMERS[i]}</b><span>Created ${ago(i + n)}</span></div>`).join("")}</section>`).join("")}</div>`),
  "/tasks": () => shell("Tasks", `<div class="chips"><button class="chip">Last 30 days</button></div><p>No tasks found</p>`),
  "/templates": () => shell("Templates", table(["Name", "Last used"], rows(25, (i) => [`Template ${i}`, "Never"]))),
  "/returns": () => shell("Returns", table(["Return", "Customer", "Created"], rows(10, (i) => [`RT-${i}`, customer(i), short(i * 3)]), "1–10 of 57")),
  "/shipments": () => shell("Shipments", `<table><thead><tr><th>Shipment</th><th>Created</th></tr></thead><tbody id="rows">${"<tr><td></td><td></td></tr>".repeat(5)}</tbody></table><p>No shipments yet</p>`,
    `setTimeout(()=>{document.getElementById("rows").innerHTML=${JSON.stringify(rows(9, (i) => `<tr><td>SH-${i}</td><td>${ago(i)}</td></tr>`).join(""))};document.querySelector("main > p").textContent="9 shipments"},1200)`),
  "/spaces/kudos": () => shell("Kudos", `<p>Say thanks to someone.</p>`),
  "/spaces/ottoline-vex": () => shell("Ottoline Vex", `<p>Notes</p>`),
  "/pay-runs": () => shell("Pay runs", table(["Pay run", "Submitted"], rows(12, (i) => [`Run ${i}`, ago(i * 14)]), "1–12 of 70")),
  "/login": () => `<!doctype html><title>Sign in</title><form><input name="email"><input type="password"><button>Sign in</button></form>`,
};

export async function startFixture() {
  const requests = [];
  const state = { signedIn: true };
  const server = http.createServer((request, response) => {
    requests.push({ method: request.method, url: request.url });
    const { pathname, search } = new URL(request.url, "http://x");
    const html = (status, body) => { response.writeHead(status, { "content-type": "text/html; charset=utf-8" }); response.end(body); };
    const go = (to) => { response.writeHead(302, { location: to }); response.end(); };
    if (pathname.startsWith("/api/")) { response.writeHead(204); return response.end(); }
    if (pathname === "/logout") { state.signedIn = false; return go("/login"); }
    if (!state.signedIn && pathname !== "/login") return go("/login");
    if (pathname === "/") return go("/home");
    if (pathname === "/analytics") return go("/logout");
    const page = PAGES[pathname + search] || PAGES[pathname];
    if (page) return html(200, page());
    if (/^\/(customers|clients|invoices|sales-orders|tickets)\/[\w-]+$/.test(pathname)) return html(200, shell("Zanzibar Holdings", `<form><input id="notes"><button type="button">Save</button></form>`));
    return html(404, "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, host: `127.0.0.1:${server.address().port}`, requests, state, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}
