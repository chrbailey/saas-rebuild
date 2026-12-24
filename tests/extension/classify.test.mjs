import assert from "node:assert/strict";
import test from "node:test";
import { NO_NAME, classifyRoute, isQueue, nameFromKey, recordsWork, screenName } from "../../extension/lib/classify.js";

test("a set-up list is never mistaken for a list of work done", () => {
  const cases = [
    ["Invoices", "/invoices", "data", "screen"], ["Workflows", "/workflows", "setup", "automation"], ["Reports", "/reports", "report", "report"],
    ["Sales reports", "/reports/sales", "report", "report"], ["Email templates", "/email/templates", "setup", "setting"], ["Users", "/settings/users", "people", "setting"],
    ["Audit log", "/settings/audit", "log", "report"], ["Billing", "/settings/billing", "billing", "setting"], ["Integrations", "/integrations", "integration", "integration"],
    ["Forms", "/forms", "setup", "form"], ["Pay Bills", "/app/accounting/transactions/vendpymt.nl", "data", "screen"], ["Abstracts", "/abstracts", "other", "screen"],
    ["", "/purchase-orders", "data", "screen"], ["Security", "/settings/security", "settings", "setting"], ["Invoice templates", "/invoices/templates", "setup", "setting"],
  ];
  for (const [label, key, type, kind] of cases) assert.deepEqual(classifyRoute(label, key), { type, kind }, label || key);
});

test("a person's name in a menu does not become a screen name", () => {
  assert.equal(screenName("Jane Smith", "/settings/profile"), "Profile");
  assert.equal(screenName("jane.q@acme.test", "/me"), "Me");
  assert.equal(screenName("Zanzibar Holdings", "/zz9"), "Unnamed screen");
  assert.equal(screenName("Ottoline Vex", "/u/ottoline-vex"), "Unnamed screen", "an address can hold the same name");
  assert.equal(screenName("Zanzibar", "/projects/zanzibar"), "Unnamed screen");
  for (const name of ["Siobhan O'Connor", "Perpetua R. Lunt", "Vex & O’Neill", "Bill Frost", "Mark Vex"]) assert.equal(screenName(name, "/p/" + name.toLowerCase().replace(/\W+/g, "-")), "Unnamed screen", name);
  for (const name of ["Chart of accounts", "Today's sales", "Time & expenses", "Quotes / estimates", "Sales hub"]) assert.equal(screenName(name, "/zz9"), name);
  assert.equal(screenName("Inbox 12", "/inbox"), "Inbox");
  assert.equal(screenName("Lease abstracts", "/abstracts"), "Lease abstracts");
  assert.equal(nameFromKey("/contacts/:account/objects/0-3/list"), "Objects");
});

test("lists that grow with work are told apart from lists of people and things", () => {
  for (const name of ["Invoices", "Sales orders", "Tickets", "Campaigns", "Pay runs"]) assert.equal(recordsWork(name), true, name);
  for (const name of ["Employees", "Vendors", "Products", "Assets", "Leases", "Contracts", "Warehouses", "Kudos"]) assert.equal(recordsWork(name), false, name);
  assert.equal(recordsWork("Unnamed screen", "/ap/bills"), true);
});

test("the address of a sister site names a screen only when nothing else does", () => {
  assert.equal(nameFromKey("/@billing/reports"), "Reports");
  assert.equal(nameFromKey("/@billing"), "Billing");
  assert.equal(nameFromKey("/@~0123abcd"), NO_NAME);
  assert.equal(classifyRoute("", "/@billing/orders").type, "data", "orders kept at billing.example.com are still orders");
  assert.equal(isQueue("Orders", "/@approvals/orders"), true);
  assert.equal(isQueue("Orders", "/@billing/orders"), false);
});
