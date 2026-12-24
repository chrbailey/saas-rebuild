// Starts a browser with the real extension in it, beside the fictional app.
// Used by the *.e2e.mjs files, which need Playwright and its Chromium.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLANTED, startFixture } from "./fixture-app.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = process.env.AUDIT_OUT; // keeps the saved files and pictures, when set

/** `hurry` shortens the second look at an empty page, for tests that are not about waiting. */
export async function start(app = null, { hurry = true } = {}) {
  app ??= await startFixture();
  const folder = await mkdtemp(path.join(tmpdir(), "usage-audit-"));
  const copy = path.join(folder, "extension");
  await cp(path.join(ROOT, "extension"), copy, { recursive: true });
  // No one can click Chrome's own permission prompt here, so the test copy is
  // granted the fictional app up front.
  const manifest = JSON.parse(await readFile(path.join(copy, "manifest.json"), "utf8"));
  await writeFile(path.join(copy, "manifest.json"), JSON.stringify({ ...manifest, host_permissions: ["http://127.0.0.1/*"] }));
  if (hurry) {
    const reader = path.join(copy, "lib/extract.js");
    const code = await readFile(reader, "utf8");
    assert.ok(code.includes("emptyMs = 6500"));
    await writeFile(reader, code.replace("emptyMs = 6500", "emptyMs = 1500"));
  }
  const errors = [];
  let context, extension;
  async function launch() {
    context = await chromium.launchPersistentContext(path.join(folder, "profile"), {
      channel: "chromium", headless: true, acceptDownloads: true, viewport: { width: 1200, height: 900 },
      args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    extension = worker.url().replace(/\/background\.js$/, "");
  }
  await launch();

  async function open(file) {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(`${extension}/${file}`);
    return page;
  }
  return {
    app, errors,
    get context() { return context; },
    worker: () => context.serviceWorkers().find((worker) => worker.url().startsWith(extension)),
    rules() { return this.worker().evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length); },
    async restart() { await context.close(); await launch(); },
    async openPanel() {
      const panel = await open("panel.html");
      await panel.setViewportSize({ width: 420, height: 900 });
      // What a click on the extension's icon does on the app's tab.
      await panel.evaluate((url) => chrome.storage.session.set({ target: { url, at: Date.now() } }), app.url + "/home");
      return panel;
    },
    async openReport() {
      const report = await open(`report.html?app=${encodeURIComponent(app.host)}`);
      await report.waitForSelector(".tiles");
      return report;
    },
    async stop() {
      await context.close();
      await app.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}

export const stored = (page, key) => page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
export const finished = (panel) => panel.waitForSelector('[data-do="report"]', { timeout: 90000 });

export async function save(page, button) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  const text = await readFile(await download.path(), "utf8");
  if (OUT) await writeFile(path.join(OUT, download.suggestedFilename()), text);
  return { name: download.suggestedFilename(), text };
}
export async function choose(page, button, texts) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click(button)]);
  await chooser.setFiles(texts.map((text, i) => ({ name: `file-${i}.json`, mimeType: "application/json", buffer: Buffer.from(text) })));
}
export const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: true }); };
export function assertNothingPlanted(text, what) {
  const low = text.toLowerCase();
  for (const secret of PLANTED) assert.ok(!low.includes(secret), `${what} holds "${secret}": …${low.slice(Math.max(0, low.indexOf(secret) - 60), low.indexOf(secret) + 40)}…`);
}
export async function startScan(panel) {
  await panel.waitForSelector("#allowed");
  await panel.check("#allowed");
  await panel.check("#longlived");
  await panel.click('[data-do="scan"]');
}
export const opened = (panel, n) => panel.waitForFunction((least) => parseInt(document.querySelector(".live")?.textContent || "", 10) >= least, n, { timeout: 40000 });
