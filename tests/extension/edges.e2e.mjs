// Three things an ordinary scan does not meet: an app that sends its requests
// through its own background worker, a second window, and a browser restart.
import assert from "node:assert/strict";
import http from "node:http";
import { describe, test } from "node:test";
import { finished, opened, start, startScan, stored } from "./browser.mjs";

/** A small app. `body(path)` gives the main part of each page. */
async function smallApp(menu, body = () => "", { worker = "", script = "" } = {}) {
  const asked = [];
  const nav = `<nav>${menu.map((name) => `<a href="/${name}">${name}</a> `).join("")}</nav>`;
  const server = http.createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    const send = (type, text) => { response.writeHead(200, { "content-type": type }); response.end(text); };
    if (request.url === "/sw.js") send("text/javascript", worker);
    else if (request.url.startsWith("/api")) send("application/json", "{}");
    else send("text/html", `<!doctype html><html lang="en"><body>${nav}${body(request.url)}${script}`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const host = `127.0.0.1:${server.address().port}`;
  return { asked, host, url: `http://${host}`, async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); } };
}
const title = (path) => `<main><h1>${path.split("/").pop()}</h1></main>`;

describe("less common situations", { concurrency: 3 }, () => {
test("edits that an app sends through its own background worker are blocked too", async () => {
  const run = await start(await smallApp(["home", "orders", "invoices", "bills", "quotes"], title, {
    worker: `addEventListener("install",()=>skipWaiting());addEventListener("activate",(e)=>e.waitUntil(clients.claim()));addEventListener("fetch",(e)=>e.respondWith(fetch(e.request)));`,
    script: `<script>navigator.serviceWorker.register("/sw.js");navigator.serviceWorker.ready.then(()=>{fetch("/api/seen",{method:"PUT",body:"x"}).catch(()=>{});fetch("/api/draft",{method:"DELETE"}).catch(()=>{});fetch("/api/list").catch(()=>{})})</script>`,
  }));
  try {
    const panel = await run.openPanel();
    await startScan(panel);
    await finished(panel);
    assert.equal((await stored(panel, `scan:${run.app.host}`)).status, "done");
    assert.ok(run.app.asked.includes("GET /api/list"), "the app itself still works");
    assert.deepEqual(run.app.asked.filter((line) => /^(PUT|PATCH|DELETE)/.test(line)), []);
    assert.equal(await run.rules(), 0, "nothing stays blocked after the scan");
  } finally { await run.stop(); }
});

test("an edit sent while a page closes is blocked too", async () => {
  const run = await start(await smallApp(["home", "orders", "invoices", "bills"], title, {
    script: `<script>addEventListener("pagehide",()=>{fetch("/api/left",{method:"PUT",body:"x",keepalive:true}).catch(()=>{})});document.addEventListener("visibilitychange",()=>{if(document.hidden)fetch("/api/hidden",{method:"DELETE",keepalive:true}).catch(()=>{})});setInterval(()=>fetch("/api/beat",{method:"PUT",body:"x"}).catch(()=>{}),5)</script>`,
  }));
  try {
    const panel = await run.openPanel();
    await startScan(panel);
    await finished(panel);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal((await stored(panel, `scan:${run.app.host}`)).status, "done");
    assert.deepEqual(run.app.asked.filter((line) => /^(PUT|PATCH|DELETE)/.test(line)), []);
    assert.equal(await run.rules(), 0);
  } finally { await run.stop(); }
});

test("menu names that wait for the admin can be found again after a browser restart", async () => {
  const run = await start(await smallApp(["home", "orders", "products/gift-cards", "products/swatches", "kudos"], title));
  try {
    const key = `scan:${run.app.host}`;
    const labels = (page) => page.locator("label:has([data-name])").allTextContents();
    const before = await run.openPanel();
    await startScan(before);
    await finished(before);
    const names = await labels(before);
    assert.ok(names.length >= 2, String(names));
    await run.restart();
    const panel = await run.openPanel();
    await finished(panel);
    assert.deepEqual(await labels(panel), [], "the names were never saved");
    await panel.click('[data-do="recall"]');
    await panel.waitForSelector("progress");
    await finished(panel);
    assert.deepEqual((await labels(panel)).sort(), names.sort());
    assert.equal((await stored(panel, key)).status, "done");
    assert.equal(await panel.locator('[data-do="recall"]').count(), 0);
  } finally { await run.stop(); }
});

test("a second window cannot disturb a running scan", async () => {
  const names = "orders invoices bills quotes tickets leads deals tasks vendors reports".split(" ");
  const run = await start(await smallApp(["home", ...names], title));
  try {
    const first = await run.openPanel();
    await startScan(first);
    await opened(first, 2);
    const second = await run.openPanel();
    await finished(second);
    for (const action of ["continue", "forget"]) {
      await second.evaluate((name) => document.querySelector(`[data-do="${name}"]`).click(), action);
      if (action === "forget") {
        await second.waitForSelector("text=Yes, delete the scan");
        await second.evaluate(() => document.querySelector('[data-do="forget"]').click());
      }
      await second.waitForSelector(".problem:has-text('another window')");
    }
    await second.close();
    assert.equal(await run.rules(), 3, "edits stay blocked while the first window scans");
    await finished(first);
    const scan = await stored(first, `scan:${run.app.host}`);
    assert.equal(scan.status, "done");
    assert.equal(Object.keys(scan.pages).length, names.length + 1);
    assert.equal(await run.rules(), 0);
    assert.deepEqual(run.errors, []);
  } finally { await run.stop(); }
});

test("after a browser restart, links found deep in the app are found again", async () => {
  const inner = ["taxes", "branches", "approvals", "currencies", "users"];
  const run = await start(await smallApp(["home", "invoices", "settings", "reports"], (path) =>
    (path.startsWith("/settings") ? `<nav aria-label="Settings menu">${inner.map((name) => `<a href="/settings/${name}">${name}</a> `).join("")}</nav>` : "")
    + `<main><h1>${path.split("/").pop()}</h1>${path === "/invoices" ? `<a href="/invoices/recurring">Recurring invoices</a>` : ""}</main>`));
  try {
    const key = `scan:${run.app.host}`;
    const before = await run.openPanel();
    await startScan(before);
    await opened(before, 4);
    await run.restart();
    const panel = await run.openPanel();
    await finished(panel);
    await panel.click('[data-do="continue"]');
    await panel.waitForSelector("progress");
    await finished(panel);
    const scan = await stored(panel, key);
    assert.equal(scan.status, "done");
    const read = Object.values(scan.pages).filter((page) => page.status === "opened").map((page) => page.key).sort();
    assert.deepEqual(read, ["/home", "/invoices", "/invoices/recurring", "/reports", "/settings", ...inner.map((name) => `/settings/${name}`)].sort());
    assert.equal(scan.notOpened, 0);
  } finally { await run.stop(); }
});
});
