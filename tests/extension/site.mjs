// Serves a small made-up site, scans it with the real page reader in a real
// browser, and hands back the scan and its audit. Used by *.e2e.mjs files.
import http from "node:http";
import { buildAudit } from "../../extension/lib/evidence.js";
import { extractPage, mergeFrames, readCarefully } from "../../extension/lib/extract.js";
import { inScope, scopeFor } from "../../extension/lib/routes.js";
import { addPage, createScan, runScan } from "../../extension/lib/scanner.js";

/**
 * Scan a small site and return the finished scan, its audit, and what the server was asked for.
 * `byHand(page)` does what an admin does between two runs, and then the open page is added.
 */
export async function scanSite(browser, pages, { answers = {}, runs = 1, start = "/home", usage = null, limits = {}, serve = null, wait = { emptyMs: 1800 }, now = Date.now(), byHand = null } = {}) {
  const asked = [];
  const server = http.createServer((request, response) => {
    asked.push(request.url);
    if (serve?.(request, response)) return undefined;
    const { pathname } = new URL(request.url, "http://x");
    const found = pages[request.url] ?? pages[pathname];
    if (found?.to) { response.writeHead(302, { location: found.to }); return response.end(); }
    response.writeHead(found?.status || (found ? 200 : 404), { "content-type": "text/html; charset=utf-8" });
    return response.end(found ? `<!doctype html><html lang="en"><body>${found.body ?? found}` : "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const scope = scopeFor(base + "/", null);
  const page = await browser.newPage({ locale: "en-US" });
  const read = async () => {
    const frames = [];
    for (const frame of page.frames()) frames.push(await frame.evaluate(`(${extractPage})(${JSON.stringify({ now, locale: "en-US" })})`));
    return mergeFrames(frames, (url) => inScope(url, scope));
  };
  const scan = createScan({ startUrl: base + start, scope, since: "2021-01-01" });
  const names = {};
  const statuses = [];
  async function visit(url) {
    // As in the real scan tab: an address that differs only after "#" would not load anew.
    if (url.includes("#") && url.split("#")[0] === page.url().split("#")[0]) await page.goto("about:blank");
    await page.goto(url);
    return readCarefully(read, wait);
  }
  const note = (key, { label }) => { names[key] = label; };
  for (let n = 0; n < runs; n += 1) {
    await runScan(scan, { visit }, { limits: { pauseMs: 0, ...limits }, unsure: note });
    statuses.push(scan.status);
    if (byHand && n < runs - 1) { await byHand(page); addPage(scan, await readCarefully(read, wait), note); }
  }
  await page.close();
  server.closeAllConnections();
  server.close();
  const audit = buildAudit({ scan, answers, usage });
  return { scan, audit, asked, names, statuses, row: (name) => audit.rows.find((r) => r.name === name) };
}
