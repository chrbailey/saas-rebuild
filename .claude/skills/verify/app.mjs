// "FieldHand", a fictional field-service tool. Every request goes to requests.log.
import https from "node:https"; import fs from "node:fs";
const DAY = 864e5, now = Date.now();
const d = (n) => new Date(now - n * DAY).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const PEOPLE = ["Henrietta Vosskuhler", "Tobias Quillfeather", "Marguerite Oyelaran", "Desmond Achterberg", "Priya Raghunathan"];
const log = (m) => fs.appendFileSync("requests.log", m + "\n");
let writes = []; const mode = () => { try { return fs.readFileSync("mode", "utf8"); } catch { return ""; } };
const style = `<style>body{font:15px system-ui;margin:0;display:flex;color:#1c2430}nav{width:210px;background:#12303b;min-height:100vh;padding:14px}nav a{display:block;color:#d9ebf0;padding:7px 10px;text-decoration:none;border-radius:6px}nav h4{color:#7fa8b5;font-size:11px;margin:14px 10px 4px;text-transform:uppercase}main{padding:22px 30px;flex:1}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #dde5e8;padding:7px 9px;text-align:left}.b{background:#0b7a8c;color:#fff;border:0;border-radius:6px;padding:8px 12px}</style>`;
const table = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const nav = (path) => { const flat = flatNav(path); if (!/div|ul/.test(mode())) return flat;
  return flat.replace(/<h4>([^<]*)<\/h4>([\s\S]*?)(?=<h4>|<\/nav>)/g, (_, h, links) => mode().includes("div") ? `<div class="sec"><h4>${h}</h4>${links}</div>` : `<h4>${h}</h4><ul>${links.replace(/<a [\s\S]*?<\/a>/g, (a) => `<li>${a}</li>`)}</ul>`); };
const flatNav = (path) => `<nav><a href="/home">Dashboard</a><h4>Work</h4><a href="/jobs">Jobs</a><a href="/schedule">Schedule</a><a href="/timesheets">Timesheets</a>
<h4>Sales</h4><a href="/customers">Customers</a><a href="/quotes">Quotes</a><a href="https://billing.example.com/invoices">Invoices</a><a href="/purchase-orders">Purchase orders</a>
<h4>Stock</h4><a href="/list?kind=parts">Parts</a>${path === "/home" ? "" : `<a href="/list?kind=suppliers">Suppliers</a>`}
<h4>Tools</h4><a href="/automations">Automations</a><a href="/reports">Reports</a><a href="/surveys">Surveys</a><a href="/loyalty">Loyalty points</a>${mode() ? `<h4>Marketing</h4><a href="/campaigns">Campaigns</a><a href="/landing-pages">Landing pages</a>` : ""}
<h4>Recent</h4><a href="/customers/90417">${PEOPLE[0]}</a><h4>Account</h4><a href="/settings/users">Users</a><a href="/settings/billing">Plan and billing</a><a href="/admin/clear-demo?all=1">Delete all demo data</a><a href="/logout">Sign out</a><a href="https://status.other-vendor.test/">System status</a></nav>`;
const page = (path, title, body) => `<!doctype html><html lang="en"><head><title>${title} - FieldHand</title>${style}</head><body>${nav(path)}<main><h1>${title}</h1>${body}</main></body></html>`;
const pages = {
  "/home": () => ["Dashboard", `<p>Good morning. 6 jobs today.</p><script>fetch("/api/seen",{method:"DELETE"}).catch(()=>{});fetch("/api/ping",{method:"POST"}).catch(()=>{})</script>`],
  "/jobs": () => ["Jobs", `<button class="b">New job</button><p>1–25 of 1,240</p>${table(["Job", "Customer", "Status", "Created"], Array.from({ length: 25 }, (_, i) => [`J-${4310 - i}`, PEOPLE[i % 5], "Done", d(Math.floor(i / 5))]))}<a href="/jobs?page=2">Next</a>`],
  "/schedule": () => ["Schedule", `<div id="s">Loading…</div><script>setTimeout(()=>{s.innerHTML=${JSON.stringify(table(["Visit", "Technician", "Date"], Array.from({ length: 8 }, (_, i) => [`Visit ${i + 1}`, PEOPLE[i % 5], d(i)])))}+"<p>8 visits</p>"},3000)</script>`],
  "/timesheets": () => ["Timesheets", `<p>12 timesheets</p>${table(["Technician", "Hours", "Created"], Array.from({ length: 12 }, (_, i) => [PEOPLE[i % 5], 8, d(500 + i * 7)]))}`],
  "/customers": () => ["Customers", `<input placeholder="Search customers"><p>5 customers</p>${table(["Name", "Email", "Created"], PEOPLE.map((p, i) => [`<a href="/customers/${90417 + i}">${p}</a>`, p.toLowerCase().replace(" ", ".") + "@example.net", d(40 * i + 3)]))}`],
  "/quotes": () => ["Quotes", `<button class="b">New quote</button><p>No quotes yet</p>`],
  "/purchase-orders": () => ["Purchase orders", `<p>0 purchase orders</p>${table(["Number", "Supplier", "Created"], [])}`],
  "/list?kind=parts": () => ["Parts", `<p>3 parts</p>${table(["Part", "In stock", "Updated"], [["Valve", 14, d(2)], ["Hose", 3, d(9)], ["Clamp", 70, d(30)]])}`],
  "/list?kind=suppliers": () => ["Suppliers", `<p>2 suppliers</p>${table(["Supplier", "Updated"], [["Pipeworks", d(12)], ["Tapco", d(80)]])}`],
  "/automations": () => ["Automations", `<p>4 automations</p>${table(["Name", "Last run"], [["Remind technician", "Never"], ["Thank customer", "Never"], ["Close old jobs", "Never"], ["Chase payment", "Never"]])}`],
  "/campaigns": () => ["Campaigns", `<p>No campaigns yet</p>`],
  "/landing-pages": () => ["Landing pages", `<p>No landing pages yet</p>`],
  "/reports": () => ["Reports", `<ul><li>Revenue by month</li><li>Jobs by technician</li></ul>`],
  "/loyalty": () => ["Loyalty points", `<p>Upgrade to Pro to use loyalty points.</p><button class="b">Upgrade now</button>`],
  "/customers/90417": () => [PEOPLE[0], `<p>14 Larkspur Mews</p>`],
  "/settings/users": () => ["Users", `<p>5 users</p>${table(["Name", "Email", "Last login"], PEOPLE.map((p, i) => [p, p.toLowerCase().replace(" ", ".") + "@example.net", [d(0), d(4), d(200), "Never", ""][i]]))}`],
  "/settings/billing": () => ["Plan and billing", `<p>FieldHand Team plan</p><p>5 of 20 seats used</p>`],
  "/admin/clear-demo?all=1": () => { writes.push("DEMO DATA CLEARED"); return ["Cleared", "Everything is gone."]; },
};
https.createServer({ key: fs.readFileSync("key.pem"), cert: fs.readFileSync("cert.pem") }, (q, r) => {
  const host = q.headers.host, path = q.url;
  if (path === "/favicon.ico") { r.writeHead(204); return r.end(); }
  log(`${q.method} ${host}${path}`);
  if (path === "/surveys") { r.writeHead(500, { "content-type": "text/html" }); return r.end("<h1>Something went wrong</h1>"); }
  if (q.method !== "GET" && path !== "/login") { r.writeHead(204); return r.end(); }
  const inside = /fh=1/.test(q.headers.cookie || "");
  if (path === "/login" && q.method === "POST") { r.writeHead(302, { "set-cookie": "fh=1; Domain=example.com; Path=/; Secure", location: "https://app.example.com/home" }); return r.end(); }
  if (path === "/logout") { r.writeHead(302, { "set-cookie": "fh=; Domain=example.com; Path=/; Max-Age=0", location: "/login" }); return r.end(); }
  r.setHeader("content-type", "text/html; charset=utf-8");
  if (!inside) return r.end(`<!doctype html><title>Sign in</title>${style}<main><h1>Sign in to FieldHand</h1><form method="post" action="/login"><input name="email" placeholder="Email"><input name="password" type="password" placeholder="Password"><button class="b" id="go">Sign in</button></form></main>`);
  if (host.startsWith("billing.") && path === "/invoices") return r.end(page(path, "Invoices", mode().includes("old") ? `<p>20 invoices</p>${table(["Invoice", "Customer", "Amount", "Issued"], Array.from({ length: 20 }, (_, i) => [`INV-${i}`, PEOPLE[i % 5], "$9", d(1100 + i)]))}` : `<button class="b">New invoice</button><p>1–20 of 318</p>${table(["Invoice", "Customer", "Amount", "Issued"], Array.from({ length: 20 }, (_, i) => [`INV-${880 - i}`, PEOPLE[i % 5], "$" + (120 + i), d(i * 2)]))}`).replaceAll('href="/', 'href="https://app.example.com/'));
  const found = pages[path] || (path === "/" ? pages["/home"] : null);
  if (!found) { r.statusCode = 404; return r.end("Not found"); }
  const [title, body] = found(); r.end(page(path.split("?")[0], title, body));
}).listen(443, "127.0.0.1", () => console.log("up"));
