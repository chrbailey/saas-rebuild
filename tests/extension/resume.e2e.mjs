// Signing out in the middle, going on, and adding a page by hand.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { finished, start, stored } from "./browser.mjs";
import { TRUTH } from "./fixture-app.mjs";

let run, app;
before(async () => { run = await start(); app = run.app; });
after(() => run?.stop());

test("a scan stopped by a sign-out goes on after signing in", async () => {
  const panel = await run.openPanel();
  const key = `scan:${app.host}`;
  await panel.waitForSelector('[data-do="scan"]');
  await panel.check("#allowed");
  await panel.check("#longlived");
  await panel.click('[data-do="scan"]');
  await panel.waitForFunction(() => /^[5-9] pages/.test(document.querySelector(".live")?.textContent || ""), null, { timeout: 30000 });
  app.state.signedIn = false;
  await finished(panel);
  assert.equal((await stored(panel, key)).status, "signed-out");
  app.state.signedIn = true;
  await panel.click('[data-do="continue"]');
  await panel.waitForSelector("progress");
  await finished(panel);
  const scan = await stored(panel, key);
  assert.equal(scan.status, "done");
  assert.equal(run.context.pages().filter((p) => p.url().startsWith(app.url)).length, 0, "the scan tab is closed again");
  assert.deepEqual(Object.values(scan.pages).filter((p) => !p.key.includes("?")).map((p) => p.name).sort(), Object.keys(TRUTH).sort());

  // A menu with no address: the admin opens the page and adds it.
  const page = await run.context.newPage();
  await page.goto(app.url + "/pay-runs");
  await page.bringToFront();
  await panel.evaluate(() => document.querySelector('[data-do="add"]').click());
  await panel.waitForSelector("[role=status]:text('Added')");
  assert.equal((await stored(panel, key)).pages["/pay-runs"].tables[0].total.value, 70);
  await page.close();
  await panel.close();
});

test("no page of the extension reported an error", () => assert.deepEqual(run.errors, []));
