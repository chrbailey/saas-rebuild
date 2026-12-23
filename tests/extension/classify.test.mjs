import assert from "node:assert/strict";
import test from "node:test";
import { classifyRoute, nameFromKey, screenName } from "../../extension/lib/classify.js";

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
  assert.equal(screenName("Inbox 12", "/inbox"), "Inbox");
  assert.equal(screenName("Lease abstracts", "/abstracts"), "Lease abstracts");
  assert.equal(nameFromKey("/contacts/:account/objects/0-3/list"), "Objects");
});
