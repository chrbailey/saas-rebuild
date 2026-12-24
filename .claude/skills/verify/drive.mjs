// A remote control for one visible Chrome with the packaged extension in it.
// Start: node drive.mjs <profile> <port>, in a folder that holds ext/ and shots/.
// Then post JavaScript to the port. It gets: context (Playwright), click, type, key, shot, wait, errors, state.
import { execFileSync } from "node:child_process";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const [profile, port] = process.argv.slice(2);
const scale = Number(process.env.SCALE || 2);
const ext = path.resolve("ext");
const context = await chromium.launchPersistentContext(path.resolve(`profile-${profile}`), {
  channel: "chromium", headless: false, viewport: null, acceptDownloads: true,
  ignoreHTTPSErrors: true, // only app.mjs, on this machine, is ever opened
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-proxy-server",
    "--host-resolver-rules=MAP *.example.com 127.0.0.1", `--force-device-scale-factor=${scale}`,
    "--window-size=1400,950", "--window-position=0,0"],
});
const errors = [];
const watch = (page) => {
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.stack}`));
  page.on("console", (line) => { if (line.type() === "error") errors.push(`${page.url()}: ${line.text()}`); });
};
context.pages().forEach(watch);
context.on("page", watch);

const x = (...args) => execFileSync("xdotool", args.map(String)).toString().trim();
const click = (left, top) => x("mousemove", left * scale, top * scale, "click", 1);
const type = (text) => x("type", "--delay", 8, text);
const key = (name) => x("key", name);
const shot = (name) => execFileSync("import", ["-window", "root", `shots/${name}.png`]);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const state = {};
const tools = { context, click, type, key, shot, wait, errors, state };
const AsyncFunction = (async () => {}).constructor;

const server = http.createServer(async (request, response) => {
  let code = "";
  for await (const chunk of request) code += chunk;
  try {
    const out = await new AsyncFunction(...Object.keys(tools), code)(...Object.values(tools));
    response.end(`${typeof out === "string" ? out : JSON.stringify(out, null, 1) ?? "ok"}\n`);
  } catch (error) { response.end(`ERR ${error.stack}\n`); }
}).listen(Number(port), "127.0.0.1", () => console.log("ready"));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, async () => { server.close(); await context.close().catch(() => {}); process.exit(0); });
