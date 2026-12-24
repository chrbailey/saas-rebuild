import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { knownWord, safeLabel, safePath } from "../../extension/lib/words.js";

test("labels are rebuilt from the fixed word list only", () => {
  const cases = {
    "Create invoice": "Create invoice", "  Save &  close ": "Save close", "Assign to Jane Smith": "Assign to …",
    "Email jane.q@acme.test": "Email …", "Pay $4,310.22 to Zanzibar Holdings": "Pay … to …", "Zanzibar Holdings": "",
    "View 14 orders": "View … orders", "": "", "Approve all": "Approve all", "+ New": "New", "Export CSV": "Export CSV",
    "Jane's reports": "… reports",
  };
  for (const [raw, want] of Object.entries(cases)) assert.equal(safeLabel(raw), want, raw);
  assert.ok(safeLabel("save ".repeat(400)).length < 80);
  assert.equal(safeLabel(undefined), "");
});

test("unknown addresses keep only listed words", () => {
  assert.equal(safePath("/reports/sales"), "/reports/sales");
  assert.equal(safePath("/accounts/zanzibar-holdings/invoices"), "/accounts/:x/invoices");
  assert.equal(safePath("/contacts/:account/objects/0-3/list"), "/contacts/:account/objects/0-3/list");
  assert.equal(safePath("/search?view=jane"), "/search");
  assert.equal(safePath("/app#/customers/:id"), "/app#/customers/:id");
});

test("every feature word the rules look for may be kept", () => {
  const missing = new Set();
  for (const file of ["classify", "jobs"]) {
    const source = readFileSync(new URL(`../../extension/lib/${file}.js`, import.meta.url), "utf8").replace(/\w+\\\\w\*/g, "");
    for (const [, words] of source.matchAll(/has\(((?:"[^"]*"\s*\+?\s*)+)\)/g)) for (const word of words.replace(/\[(\w)\w\]/g, "$1").match(/[a-z]+\??(?=[^a-z]|$)/g)) {
      const plain = word.replace(/.\?$/, "").length && word.endsWith("?") ? word.slice(0, -1) : word;
      if (plain.length > 2 && !knownWord(plain)) missing.add(plain);
    }
  }
  assert.deepEqual([...missing], []);
});
