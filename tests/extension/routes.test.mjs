import assert from "node:assert/strict";
import test from "node:test";
import { accountIds, inScope, isRecordRoute, linkRisk, routeKey, scopeFor } from "../../extension/lib/routes.js";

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
  assert.deepEqual([...ids], ["24300011"]);
  assert.equal(routeKey(urls[0], ids), "/contacts/:account");
  assert.equal(isRecordRoute(routeKey(urls[0], ids)), false);
  assert.equal(routeKey(urls[6], ids), "/contacts/:account/objects/0-3/views/all/list");
  assert.equal(isRecordRoute(routeKey(urls[7], ids)), true);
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
    "/pricing": "not-in-plan", "/upgrade/pro": "not-in-plan", "/help/articles": "help",
  };
  for (const [path, reason] of Object.entries(risky)) assert.equal(linkRisk({ href: "https://app.example.com" + path, text: "x" }), reason, path);
  assert.equal(linkRisk({ href: "https://app.example.com/a", text: "Log out" }), "sign-out");
  assert.equal(linkRisk({ href: "https://app.example.com/a", text: "Delete account" }), "changes-data");
  assert.equal(linkRisk({ href: "https://help.example.com/a", text: "Guide" }), "help");
  assert.equal(linkRisk({ href: "javascript:void(0)", text: "Menu" }), "not-a-page");
  for (const path of ["/payments", "/subscriptions", "/email/sent", "/approvals", "/exports-report-list", "/workflows/runs", "/settings/users", "/app/accounting/transactions/vendpymt.nl", "/newsletters", "/news", "/helpdesk/tickets", "/cancellations", "/sendouts", "/pay-runs", "/close-tasks", "/process-map"])
    assert.equal(linkRisk({ href: "https://app.example.com" + path, text: "Pay Bills" }), null, path);
});
