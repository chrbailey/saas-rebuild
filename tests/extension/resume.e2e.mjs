// Signing out in the middle, going on, and adding a page by hand.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { choose, finished, opened, start, startScan, stored } from "./browser.mjs";
import { makeSetup } from "../../extension/lib/recording.js";
import { scopeFor } from "../../extension/lib/routes.js";
import { TRUTH } from "./fixture-app.mjs";
import { scanOf } from "./helpers.mjs";

const names = (scan) => [...new Set(Object.values(scan.pages).filter((p) => !p.key.includes("?")).map((p) => p.name))].sort();
const everything = [...Object.keys(TRUTH), "Unnamed screen"].sort();

/** Each test has a browser of its own, so they can run side by side. */
const inBrowser = (name, body) => test(name, async () => {
  const run = await start();
  try {
    await body(run, run.app);
    assert.deepEqual(run.errors, [], "no page of the extension reported an error");
  } finally { await run.stop(); }
});

describe("stopping and going on", { concurrency: 3 }, () => {
inBrowser("the scan's Pause button pauses the scan, and not this person's own count", async (run, app) => {
  const panel = await run.openPanel();
  const key = `scan:${app.host}`;
  await choose(panel, '[data-do="open-setup"]', [JSON.stringify(makeSetup({ scan: { ...scanOf([]), scope: scopeFor(app.url, null) }, days: 21 }))]);
  await panel.click('[data-do="agree"]');
  await panel.waitForSelector('[data-do="save-count"]');
  await startScan(panel);
  await opened(panel, 3);
  await panel.click('[data-do="pause"]');
  await finished(panel);
  const scan = await stored(panel, key);
  assert.equal(scan.status, "paused");
  assert.ok(scan.queue.length > 0, "there was more to open");
  assert.equal(await run.rules(), 0, "nothing is blocked while the scan is paused");
  assert.equal((await stored(panel, "log")).paused, false);
  await panel.click('[data-do="pause-count"]');
  await panel.waitForSelector("text=Counting is paused");
  assert.equal((await stored(panel, key)).status, "paused");
  await panel.close();
});

inBrowser("a scan stopped by a sign-out goes on after signing in", async (run, app) => {
  const panel = await run.openPanel();
  const key = `scan:${app.host}`;
  await startScan(panel);
  await opened(panel, 5);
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
  assert.deepEqual(names(scan), everything);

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

inBrowser("closing the scan tab while a page is being read loses no page", async (run, app) => {
  const panel = await run.openPanel();
  const key = `scan:${app.host}`;
  // An empty list is looked at twice, some time apart, so the tab closes in between.
  const reading = new Promise((resolve) => {
    run.context.on("page", (tab) => tab.on("load", () => { if (tab.url().endsWith("/quotes")) setTimeout(() => tab.close().then(resolve), 300); }));
  });
  await startScan(panel);
  await reading;
  await finished(panel);
  const stopped = await stored(panel, key);
  assert.equal(stopped.status, "tab-closed");
  assert.equal(stopped.pages["/quotes"], undefined, "the page did not fail, it was not read yet");
  assert.ok(stopped.queue.some((item) => item.key === "/quotes"));
  run.context.removeAllListeners("page");
  await panel.click('[data-do="continue"]');
  await panel.waitForSelector("progress");
  await finished(panel);
  const scan = await stored(panel, key);
  assert.equal(scan.status, "done");
  assert.equal(scan.pages["/quotes"].status, "opened");
  assert.deepEqual(names(scan), everything);
  await panel.close();
});

inBrowser("closing the panel in the middle loses no page and gives editing back", async (run, app) => {
  let panel = await run.openPanel();
  const key = `scan:${app.host}`;
  await startScan(panel);
  await opened(panel, 5);
  assert.equal(await run.rules(), 3);
  await panel.close();
  for (let n = 0; n < 50 && (await run.rules()); n += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await run.rules(), 0, "the scan tab no longer blocks edits");

  panel = await run.openPanel();
  await finished(panel);
  assert.equal((await stored(panel, key)).status, "running");
  await panel.click('[data-do="continue"]');
  await panel.waitForSelector("progress");
  await finished(panel);
  const scan = await stored(panel, key);
  assert.equal(scan.status, "done");
  assert.deepEqual(names(scan), everything);
  // Deleting the scan takes two clicks, and leaves nothing behind.
  await panel.click('[data-do="forget"]');
  await panel.click('[data-do="forget"]');
  await panel.waitForSelector("#allowed");
  assert.equal(await stored(panel, key), undefined);
  await panel.close();
});
});
