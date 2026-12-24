import assert from "node:assert/strict";
import test from "node:test";
import { accountIds, asksForPart, inScope, isRecordRoute, isSignIn, learnParams, linkRisk, otherWorkspace, productOf, routeKey, scopeFor, screenKey } from "../../extension/lib/routes.js";
import { maskKey, safePath } from "../../extension/lib/words.js";

test("a page keeps one address key however it is reached", () => {
  const same = [
    ["https://app.example.com/invoices", "/invoices"],
    ["https://app.example.com/invoices/", "/invoices"],
    ["https://app.example.com/Invoices?page=3&sort=due", "/invoices"],
    ["https://app.example.com/invoices/48213", "/invoices/:id"],
    ["https://app.example.com/invoices/INV-1042/edit", "/invoices/:id/edit"],
    ["https://app.example.com/people/jane.q%40acme.test", "/people/:id"],
    ["https://app.example.com/customers/Acme%20Corp", "/customers/:id"],
    ["https://app.example.com/x/9f1c2d3e-1111-4222-8333-444455556666", "/x/:id"],
    ["https://x.lightning.force.com/lightning/r/Account/0015e00000AbCdEAAV/view", "/lightning/r/account/:id/view"],
    ["https://x.lightning.force.com/lightning/o/Account/list?filterName=Recent", "/lightning/o/account/list"],
    ["https://app.example.com/#/reports/sales", "/#/reports/sales"],
    ["https://app.example.com/app#!/deals/77", "/app#/deals/:id"],
    ["https://app.example.com/settings#billing", "/settings"],
    ["https://1.app.netsuite.com/app/common/custom/custrecordentrylist.nl?rectype=17&whence=", "/app/common/custom/custrecordentrylist.nl?rectype=17"],
    ["https://1.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=991&whence=", "/app/accounting/transactions/custinvc.nl?:id"],
    ["https://app.example.com/list?view=board", "/list?view=board"],
  ];
  for (const [url, key] of same) assert.equal(routeKey(url), key, url);
});

test("the account number in every address is not mistaken for a record", () => {
  const urls = ["contacts", "deals", "forms", "tasks", "email", "reports-list"].map((s) => `https://app.hubspot.com/${s}/24300011`);
  urls.push("https://app.hubspot.com/contacts/24300011/objects/0-3/views/all/list", "https://app.hubspot.com/contacts/24300011/record/0-3/998877");
  const ids = accountIds(urls);
  assert.equal(ids.size, 1);
  assert.doesNotMatch([...ids].join(), /24300011/, "only a code of it is kept");
  assert.equal(routeKey(urls[0], ids), "/contacts/:account");
  assert.equal(isRecordRoute(routeKey(urls[0], ids)), false);
  assert.equal(routeKey(urls[6], ids), "/contacts/:account/objects/0-3/views/all/list");
  assert.equal(isRecordRoute(routeKey(urls[7], ids)), true);
  const few = accountIds(["https://app.hubspot.com/home/24300011", "https://app.hubspot.com/contacts/24300011/lists", "https://app.hubspot.com/reports/24300011"]);
  assert.equal(routeKey("https://app.hubspot.com/reports/24300011", few), "/reports/:account", "three links are enough when all of them hold it");
  const named = accountIds(["boards", "projects", "tasks", "reports", "members"].map((s) => `https://app.example.com/ottoline-vex/${s}`));
  assert.doesNotMatch([...named].join(), /ottoline|vex/, "a workspace can be called after a person");
  assert.equal(routeKey("https://app.example.com/ottoline-vex/boards", named), "/:account/boards");
  assert.deepEqual([...accountIds(["https://a.test/customers/991/orders", "https://a.test/customers/991/notes", "https://a.test/customers/991/files"])], [], "one customer's pages");
  assert.deepEqual([...accountIds(["https://a.test/invoices/1", "https://a.test/invoices/2", "https://a.test/bills/3"])], []);
});

test("scope covers sister addresses but never a whole office suite", () => {
  const hub = scopeFor("https://app.hubspot.com/x", "hubspot.com");
  assert.deepEqual(hub.origins, ["https://*.hubspot.com/*"]);
  assert.equal(inScope("https://app-na2.hubspot.com/y", hub), true);
  assert.equal(inScope("https://hubspot.com.evil.test/y", hub), false);
  assert.equal(inScope("http://app.hubspot.com/y", hub), false);
  const google = scopeFor("https://admin.google.com/ac", "google.com");
  assert.deepEqual(google.origins, ["https://admin.google.com/*"]);
  assert.equal(inScope("https://mail.google.com/", google), false);
  assert.deepEqual(scopeFor("http://127.0.0.1:8123/a", null).origins, ["http://127.0.0.1/*"]);
  for (const bad of ["http://app.example.com/", "chrome://settings", "file:///etc/passwd", "nonsense"]) assert.equal(scopeFor(bad, null), null, bad);
});

test("addresses that act when opened are never opened", () => {
  const risky = {
    "/logout": "sign-out", "/session/sign_out": "sign-out", "/app/login/secure/changerole.nl?id=3": "sign-out",
    "/invoices/delete?id=4": "changes-data", "/invoices?action=delete&id=4": "changes-data", "/campaigns/9/send": "changes-data",
    "/integrations/slack/disconnect": "changes-data", "/bills/approve-all": "changes-data", "/jobs/run": "changes-data", "/payroll/run-now": "changes-data", "/orders?do=close": "changes-data", "/users/deleteUser.php": "changes-data",
    "/invoices/new": "opens-a-form", "/contacts/create": "opens-a-form", "/contacts/import": "opens-a-form",
    "/reports/export": "download", "/files/price-list.pdf": "download", "/invoices?format=csv": "download",
    "/index.php?module=Users&action=Logout": "sign-out", "/?logout=1": "sign-out", "/do/userLogout": "sign-out", "/#logout": "sign-out",
    "/invoices/bulk-delete": "changes-data", "/invoices/mass_delete": "changes-data", "/x?operation=delete": "changes-data", "/trash/empty-trash": "changes-data",
    "/notifications/mark_all_as_read": "changes-data", "/invoices/email-all": "changes-data", "/billing/downgrade": "changes-data", "/users/bulkDeactivate": "changes-data",
    "/x?cmd=remove_user&id=1": "changes-data", "/x?delete=17": "changes-data",
    "/payroll/run-payroll": "changes-data", "/account/close-account": "changes-data", "/books/close-period": "changes-data", "/books/closeYear": "changes-data",
    "/issue/vote?atl_token=x&vote=1": "changes-data", "/posts?_wpnonce=ab12": "changes-data", "/x?authenticity_token=q": "changes-data", "/jobs?runnow=T": "changes-data",
    "/notifications/read-all": "changes-data", "/lang/set/de": "changes-data", "/set-locale?locale=de": "changes-data", "/settings/theme?set=dark": "changes-data", "/jobs/start-import": "changes-data",
    "/clear-cache": "changes-data", "/rebuild-index": "changes-data", "/tour/dismiss": "changes-data", "/backup/now": "changes-data",
    "/leave-account": "sign-out", "/masquerade/5": "sign-out", "/login-as/5": "sign-out", "/admin/sudo/5": "sign-out", "/switch-workspace/4": "sign-out", "/#invoices/delete/5": "changes-data",
    "/ltng/switcher?destination=classic": "changes-data", "/settings/api-keys/rotate": "changes-data", "/account/suspend": "changes-data", "/locale/fr": "changes-data", "/change-language/fr": "changes-data",
    "/accept-invite": "changes-data", "/invitation/accept?x=1": "changes-data", "/integrations/google/unlink": "changes-data", "/integrations/slack/connect": "changes-data", "/contacts/synchronize": "changes-data",
    "/beta/opt-in": "changes-data", "/switch-to-classic": "changes-data", "/payroll/finalise": "changes-data", "/year-end/rollover": "changes-data", "/alerts/acknowledge": "changes-data", "/notifications?mark_all_read=1": "changes-data",
    "/notifications?archive=1": "changes-data", "/release-hold": "changes-data", "/demo-data/load": "changes-data", "/billing/change-plan?to=free": "changes-data", "/clock-in": "changes-data", "/time-clock/punch": "changes-data",
    "/invoices/batch-post": "changes-data", "/reports/schedule-now": "changes-data", "/app/session/extend": "sign-out", "/apply-updates": "changes-data", "/update-now": "changes-data", "/go-live": "changes-data", "/maintenance/on": "changes-data",
    "/renew-now": "changes-data", "/subscription/reactivate": "changes-data", "/end-trial": "changes-data", "/claim-offer": "changes-data", "/cache/flush": "changes-data", "/import/rollback": "changes-data", "/recalc": "changes-data",
    "/pricing": "not-in-plan", "/upgrade/pro": "not-in-plan", "/help/articles": "help",
  };
  for (const [path, reason] of Object.entries(risky)) assert.equal(linkRisk({ href: "https://app.example.com" + path, text: "x" }), reason, path);
  assert.equal(linkRisk({ href: "https://app.example.com/a", text: "Log out" }), "sign-out");
  assert.equal(linkRisk({ href: "https://app.example.com/a", text: "Delete account" }), "changes-data");
  for (const text of ["Log me out", "Sign Out", "Exit", "Quit", "Leave workspace", "Log in as this user"]) assert.equal(linkRisk({ href: "https://app.example.com/a", text }), "sign-out", text);
  for (const text of ["Email all customers", "Mark all as read", "Empty trash", "Downgrade", "Buy more", "Purchase now", "Close account", "Close period", "Clear cache", "Back up now", "Run payment batch", "Sync to Bank", "Save and Execute", "Re-index", "Connect", "Switch to classic view", "Unlink Google", "Rotate key", "Suspend account", "Clock in", "Opt out", "Go live", "End trial"]) assert.equal(linkRisk({ href: "https://app.example.com/a", text }), "changes-data", text);
  assert.equal(linkRisk({ href: "https://app.example.com/purchase", text: "Purchase", area: "nav" }), null, "the purchasing module");
  assert.equal(linkRisk({ href: "https://app.example.com/purchase", text: "Purchase", area: "main" }), "changes-data");
  assert.equal(linkRisk({ href: "https://help.example.com/a", text: "Guide" }), "help");
  assert.equal(linkRisk({ href: "https://support.example.com/a/tickets", text: "Tickets" }, "support.example.com"), null, "the app itself can live there");
  assert.equal(linkRisk({ href: "https://app.example.com/docs/api", text: "API docs" }), "help");
  assert.equal(linkRisk({ href: "javascript:void(0)", text: "Menu" }), "not-a-page");
  for (const path of ["/payments", "/subscriptions", "/email/sent", "/approvals", "/exports-report-list", "/workflows/runs", "/settings/users", "/app/accounting/transactions/vendpymt.nl", "/newsletters", "/news", "/helpdesk/tickets", "/cancellations", "/sendouts", "/pay-runs", "/close-tasks", "/process-map", "/deleted-items", "/view-all", "/all-invoices", "/batch-payments", "/trial-balance", "/reports/trial-balance", "/blog-outreach", "/invoices?view=all", "/orders?delete=0"])
    assert.equal(linkRisk({ href: "https://app.example.com" + path, text: "Pay Bills" }), null, path);
});

test("addresses that act on whatever comes next are never opened", () => {
  for (const path of ["/attendance/check-out", "/tickets/next", "/invoices/email-overdue", "/payments/capture", "/register/close-batch", "/tickets/assign-to-me", "/dialer/next", "/invoices/write-off", "/invoices/issue", "/drafts/issue-all", "/notifications/markallread",
    "/company/select?company=7", "/stores/select/harbour", "/integrations/xero?sync=1", "/jobs?run=true", "/theme/dark", "/admin/cache/flushall"]) assert.equal(linkRisk({ href: "https://app.example.com" + path, text: "x" }), "changes-data", path);
  for (const text of ["Next ticket", "Call next", "Assign to me", "Capture payments", "Close batch", "Email overdue customers", "Write off", "Check out"]) assert.equal(linkRisk({ href: "https://app.example.com/a", text }), "changes-data", text);
  for (const [path, text] of [["/issues", "Issues"], ["/tickets/assigned", "Assigned"], ["/check-ins", "Check-ins"], ["/email/campaigns", "Email campaigns"], ["/settings/email", "Email"], ["/next-steps", "Next steps"], ["/companies", "Companies"], ["/accounts/changes", "Changes"], ["/jobs?start=1", "Jobs"], ["/themes", "Themes"], ["/shifts", "Shifts"], ["/batches", "Batches"], ["/write-offs", "Write-offs"]])
    assert.equal(linkRisk({ href: "https://app.example.com" + path, text }), null, text);
});

test("the name of a customer's own workspace is not part of the product's name", () => {
  const name = (url, registrable) => productOf(scopeFor(url, registrable));
  assert.equal(name("https://zanzibar.myshopify.com/admin", "zanzibar.myshopify.com"), "myshopify.com");
  assert.equal(name("https://zanzibar.sharepoint.com/", "sharepoint.com"), "sharepoint.com");
  assert.equal(name("https://zanzibar.zendesk.com/agent", "zendesk.com"), "zendesk.com");
  assert.equal(name("https://app.example.co.uk/", "example.co.uk"), "example.co.uk");
  assert.equal(name("http://127.0.0.1:8080/", null), "127.0.0.1");
});

test("real menu entries are not mistaken for buttons", () => {
  for (const [path, text] of [["/po", "Purchase orders"], ["/docs/contracts", "Contracts"], ["/docs", "Documents"], ["/removals", "Removals"], ["/buyers", "Buyers"], ["/leave", "Leave"], ["/leave/requests", "Leave requests"], ["/exit-interviews", "Exit interviews"], ["/backups", "Backups"], ["/#overview", "Overview"], ["/closing", "Closing"], ["/run-history", "Run history"], ["/set-up", "Set up"], ["/settings", "Settings"], ["/integrations", "Connected apps"], ["/runs", "Runs"], ["/start-page", "Start page"], ["/new-hires", "New hires"], ["/import-history", "Import history"], ["/change-orders", "Change orders"], ["/punch-list", "Punch list"], ["/reports/1099", "1099 report"], ["/time/clock", "Time clock"], ["/online", "Online store"], ["/languages", "Languages"]])
    assert.equal(linkRisk({ href: "https://app.example.com" + path, text }), null, text);
});

test("a kept address holds no unlisted word", () => {
  const key = (path, more) => screenKey("https://app.example.com" + path, more);
  assert.equal(key("/invoices/overdue"), "/invoices/overdue");
  assert.match(key("/projects/zanzibar-holdings"), /^\/projects\/~[0-9a-f]{8}$/);
  assert.notEqual(key("/projects/zanzibar-holdings"), key("/projects/quillfeather"));
  assert.doesNotMatch(key("/reports?view=ottoline-vex"), /ottoline/);
  assert.equal(key("/admin.php"), "/admin.php");
  assert.match(key("/domains/jansen.nl"), /^\/domains\/~[0-9a-f]{8}$/, "a Dutch customer, not a NetSuite page");
  assert.equal(key("/app/accounting/transactions/vendpymt.nl"), "/app/accounting/transactions/vendpymt.nl");
});

test("a parameter that tells two menu entries apart is kept; paging, filters, and tokens are not", () => {
  const nav = (...items) => items.map(([path, text]) => ({ href: "https://app.example.com" + path, text, area: "nav" }));
  const params = learnParams(nav(["/list?kind=a&whence=1&token=x", "Bills"], ["/list?kind=b&whence=2&token=y", "Orders"], ["/t?status=open", "Open"], ["/t?status=closed", "Closed"], ["/p?page=1", "1"], ["/p?page=2", "Next"]), new Set());
  assert.deepEqual(params, { "/list": ["kind"] });
  assert.deepEqual(learnParams(nav(["/orders?open=1", "Zanzibar 1"], ["/orders?open=2", "Quillfeather"], ["/orders?open=3", "Ottoline Vex"]), new Set()), {}, "records in a side column");
  assert.deepEqual(learnParams(nav(["/app?nav=1", "Invoices"], ["/app?nav=2", "Orders"]), new Set()), { "/app": ["nav"] });
  assert.notEqual(screenKey("https://app.example.com/list?kind=a", { params }), screenKey("https://app.example.com/list?kind=b", { params }));
  assert.equal(screenKey("https://app.example.com/list?kind=a&page=4", { params }), screenKey("https://app.example.com/list?kind=a", { params }));
});

test("the same path at another address of the app is another screen", () => {
  const scope = scopeFor("https://app.example.com/home", "example.com");
  const key = (url, more = {}) => screenKey(url, { scope, ...more });
  assert.equal(key("https://app.example.com/reports"), "/reports");
  assert.equal(key("https://billing.example.com/reports"), "/@billing/reports");
  assert.equal(key("https://billing.example.com/"), "/@billing");
  assert.equal(key("https://billing.example.com/reports/48213?page=2"), "/@billing/reports/:id");
  assert.match(key("https://zanzibar.example.com/reports"), /^\/@~[0-9a-f]{8}\/reports$/, "a customer's name is not kept");
  assert.equal(maskKey(key("https://zanzibar.example.com/reports")), key("https://zanzibar.example.com/reports"));
  assert.equal(safePath(key("https://zanzibar.example.com/reports")), "/@x/reports");
  assert.equal(safePath("/@x/reports"), "/@x/reports");
  assert.equal(safePath("/@billing/reports"), "/@billing/reports");
  assert.match(key("https://app.example.com:8443/reports"), /^\/@~[0-9a-f]{8}\/reports$/);
  assert.notEqual(key("https://app.example.com:8443/reports"), key("https://app.example.com:9443/reports"));
  const bare = scopeFor("https://example.com/", "example.com");
  assert.equal(screenKey("https://www.example.com/reports", { scope: bare }), "/reports", "www is the same site");
  const params = learnParams(["a", "b"].map((kind) => ({ href: `https://billing.example.com/list?kind=${kind}`, text: { a: "Bills", b: "Orders" }[kind], area: "nav" })), new Set(), {}, scope);
  assert.deepEqual(params, { "/@billing/list": ["kind"] });
  assert.notEqual(key("https://billing.example.com/list?kind=a", { params }), key("https://billing.example.com/list?kind=b", { params }));
  assert.equal(asksForPart("https://billing.example.com/list?kind=a", { params, scope }), false);
  assert.equal(isSignIn(key("https://login.example.com/")), true);
});

test("another customer's workspace is told from another part of the app", () => {
  const other = (from, to) => otherWorkspace(`https://${to}/home`, scopeFor(`https://${from}/`, "example.com"));
  for (const [from, to] of [["zanzibar.example.com", "quillfeather.example.com"], ["zanzibar.app.example.com", "quillfeather.app.example.com"]]) assert.equal(other(from, to), true, to);
  for (const [from, to] of [["zanzibar.example.com", "zanzibar.example.com"], ["zanzibar.example.com", "billing.example.com"], ["app.example.com", "quillfeather.example.com"], ["zanzibar.app.example.com", "zanzibar.files.example.com"], ["zanzibar.example.com", "zanzibar-files.example.com"], ["zanzibar.example.com", "example.com"]]) assert.equal(other(from, to), false, `${from} to ${to}`);
});

test("the tax form 1099 is a feature, not a record number", () => {
  for (const path of ["/1099", "/1099-nec", "/reports/1099"]) assert.equal(isRecordRoute(screenKey("https://app.example.com" + path)), false, path);
});

test("a plain # address is a screen only where the menu uses it", () => {
  const nav = (...items) => items.map(([path, text, route = true]) => ({ href: "https://app.example.com" + path, text, area: "nav", route }));
  const params = learnParams(nav(["/app#invoices", "Invoices"], ["/app#orders", "Orders"], ["/web#menu_id=98&action=132", "Sales"], ["/web#menu_id=99&action=133", "Purchase"], ["/guide#one", "One", false], ["/guide#two", "Two", false]), new Set());
  const key = (path) => screenKey("https://app.example.com" + path, { params });
  assert.equal(key("/app#invoices"), "/app#/invoices");
  assert.notEqual(key("/web#menu_id=98&action=132"), key("/web#menu_id=99&action=133"));
  assert.equal(key("/web#menu_id=98&action=132&view_type=list"), key("/web#menu_id=98&action=132"));
  assert.equal(isRecordRoute(key("/web#menu_id=98&action=132")), false);
  assert.equal(isRecordRoute(key("/web#id=7&action=132")), true);
  assert.equal(key("/guide#one"), "/guide");
});

test("an address that asks for part of a list is recognised", () => {
  const part = (path, params) => asksForPart("https://app.example.com" + path, { params });
  for (const path of ["/issues?assignee=me", "/tickets?state=open", "/deals?stage=won", "/tasks?assigned_to=me", "/bills?region=west", "/lightning/o/Lead/list?filterName=Recent", "/deals?view=mine"]) assert.equal(part(path), true, path);
  for (const path of ["/quotes?sort=created&page=1&lang=en", "/deals?view=board", "/deals?status=all", "/x?portalId=77&whence=", "/leads"]) assert.equal(part(path), false, path);
  assert.equal(part("/list.nl?transaction_type=custinvc", { "/list.nl": ["transaction_type"] }), false, "this parameter names the screen");
  assert.equal(part("/deals?stage=won", { "/deals": ["stage"] }), true, "one stage is part of a list, also when the menu has an entry for it");
});
