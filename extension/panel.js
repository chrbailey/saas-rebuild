// The side panel: scan this app, add staff counts, or count for someone else.
import { addPage, createScan, namesToFind, runScan, settleName } from "./lib/scanner.js";
import { inScope, scopeFor } from "./lib/routes.js";
import { ROLES, localDay, makeSetup, makeUsageFile, mergeUsage, readSetup, readUsageFile } from "./lib/recording.js";
import { fileName } from "./lib/bundle.js";
import { STATUS, esc } from "./lib/report-view.js";
import { clearRules, openScanTab, readTab } from "./scan-tab.js";
import { startCounting, stateOf } from "./counting.js";
import { LOG, download, filesKey, forgetScan, loadScan, pickFiles, read, registrable, remove, saveScan, scanKey, update } from "./store.js";

const PAGES = 150;
const YEAR = 366;
const view = document.getElementById("view");
let scope = null;      // the app in the tab that was clicked
let scan = null;       // its saved scan
let names = {};        // menu names that could be a person's, held in memory for the admin to check
let live = null;       // the scan running in this panel: { stop, name }
let signInTab = null;  // a scan tab left open for the person to sign in
let setup = null;      // a setup file waiting for this person's yes
let sure = "";         // a delete button that was pressed once
let note = "";
let problem = "";

const plural = (n, one, more = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
const day = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const button = (action, text, kind = "") => `<button type="button" data-do="${action}" class="${kind}">${text}</button>`;

const risky = (action, text, yes) => button(action, sure === action ? yes : text, "link");
const count = (type) => chrome.runtime.sendMessage({ type });

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

async function findApp() {
  if (live) return;
  const tab = await currentTab();
  const { target } = await chrome.storage.session.get("target");
  const url = /^https?:/.test(tab?.url || "") ? tab.url : target?.url || "";
  let host = "";
  try { host = new URL(url).host; } catch { /* no app yet */ }
  scope = host ? scopeFor(url, await registrable(host)) : null;
  ({ scan, names } = scope ? await loadScan(scope.host) : { scan: null, names: {} });
}

// ---- screens

function startScreen() {
  if (!scope) {
    return `<h1>SaaS Usage Audit</h1><section><p>Open the business app you want to check and sign in as an admin. Then click this extension's icon on that tab.</p></section>`;
  }
  return `<h1>Check ${esc(scope.host)}</h1>
  <section><h2>See what is used</h2>
    <p>The scan opens each page in the app's menus, in a new tab, and writes down feature names, counts and dates.</p>
    <p class="sub">It only follows links. It presses no buttons, and it blocks requests that edit or delete while it runs. Everything it writes down stays in this browser.</p>
    <label class="check"><input type="checkbox" id="allowed"><span>I am allowed to review this account</span></label>
    <label class="check"><input type="checkbox" id="longlived"><span>My company has used this app for more than a year</span></label>
    <div class="row">${button("scan", "Scan this app", "main")}</div></section>`;
}

function runningScreen() {
  const waiting = scan.queue.length;
  return `<h1>Scanning ${esc(scope.host)}</h1>
  <section><div class="live">${plural(scan.opened, "page")}</div><p class="sub">opened, ${waiting} waiting</p>
    <progress value="${scan.opened}" max="${Math.max(1, scan.opened + waiting)}" aria-label="Pages opened"></progress>
    <p>${live.name ? `Now reading: ${esc(live.name)}` : "Starting"}</p>
    <p class="sub">Keep this panel open and the scan tab in front. Some pages do not load in a background tab. Closing either one pauses the scan.</p>
    <p class="sub">Do not work in this app in another tab until the scan ends. Some of your changes could be blocked too.</p>
    <div class="row">${button("pause", live.stop ? "Pausing" : "Pause")}</div></section>`;
}

/** Menu names that were not kept, and that the admin has not looked at yet. */
const unnamed = () => Object.entries(names).filter(([key]) => !scan.checked.includes(key));

function namesSection() {
  const waiting = unnamed();
  if (!waiting.length) {
    // The names are not saved, so closing Chrome loses them.
    const gone = namesToFind(scan, names).length;
    return gone ? `<section><h2>Are these parts of the app?</h2><p>${plural(gone, "menu name")} could be a person's or a customer's. ${gone === 1 ? "It was" : "They were"} not saved, and went when Chrome was closed. The scan can open the menu again and ask you.</p><div class="row">${button("recall", "Find the names again")}</div></section>` : "";
  }
  return `<section><h2>Are these parts of the app?</h2><p>These menu names could be a person's or a customer's, so the scan did not keep them. Tick each one that is a feature. One that was not opened yet then joins the scan.</p>
    ${waiting.slice(0, 40).map(([key, { label }]) => `<label class="check"><input type="checkbox" data-name="${esc(key)}"><span>${esc(label)}</span></label>`).join("")}
    ${waiting.length > 40 ? `<p class="sub">${waiting.length - 40} more after these.</p>` : ""}<div class="row">${button("names", "Keep the ticked names")}</div></section>`;
}

function resultScreen(files) {
  const [message, more] = STATUS[scan.status] || STATUS.running;
  const usage = mergeUsage(files);
  const found = Object.keys(scan.pages).length;
  return `<h1>${esc(scope.host)}</h1>
  <section><div class="live">${plural(found, "screen")}</div><p>${esc(message)}</p>
    <div class="row">${button("report", "Open the report", "main")}${more || scan.queue.length ? button("continue", "Continue the scan") : ""}</div></section>
  ${namesSection()}
  <section><h2>Add a page the scan missed</h2><p>Open the page yourself in the app, then add it. If a menu is closed, open it first: its links are added too.</p>
    <div class="row">${button("add", "Add the page I'm on")}</div></section>
  <section><h2>Count real use</h2>
    <p>Lists show what was done, but not every feature leaves a list. A few people can count the screens and buttons they use for some weeks.</p>
    <ol><li>Tell the people you choose, and send them this extension and a setup file.</li><li>Each person agrees, then works as usual.</li><li>They send their file back, and you add it here.</li></ol>
    <label>How long to count<select id="days"><option value="14">2 weeks</option><option value="30" selected>30 days</option><option value="60">60 days</option><option value="90">90 days</option></select></label>
    <div class="row">${button("setup", "Save the setup file")}${button("files", "Add staff files")}</div>
    ${usage ? `<p>${plural(usage.people, "person", "people")} added, ${day(usage.from)} to ${day(usage.to)}.</p>${button("forget-files", "Remove staff files", "link")}` : ""}</section>
  <p>${risky("forget", "Delete this scan and start over", "Yes, delete the scan, answers and staff files")}</p>`;
}

function agreeScreen() {
  return `<h1>Count my use of ${esc(setup.scope.host)}</h1>
  <section><p>Your admin wants to know which parts of this app your company really uses. You decide whether to help.</p>
    <h3>Counted, until ${day(setup.until)}</h3><ul><li>Which screens of ${esc(setup.scope.label)} you open, and on which days</li><li>The days on which counting is on</li><li>Which buttons you press, by common names such as “Save”</li></ul>
    <h3>Not counted</h3><ul><li>Anything you type</li><li>Customer names, page text, or pictures of your screen</li><li>Any other website</li></ul>
    <p>A badge shows on every page while counting is on, with a pause button. The counts stay in this browser until you save the file and send it yourself. Your name is not in the file.</p>
    <label>Your team<select id="role">${ROLES.map((r) => `<option${r === "Other" ? " selected" : ""}>${r}</option>`).join("")}</select></label>
    <div class="row">${button("agree", "I agree, start counting", "main")}${button("decline", "No thanks")}</div></section>`;
}

function countingScreen(log) {
  const state = stateOf(log);
  const screens = Object.entries(log.screens);
  const title = { on: "Counting is on", paused: "Counting is paused", off: "Counting has ended" }[state];
  return `<section><h2>${title}</h2><p>${esc(log.scope.host)}, ${state === "off" ? `ended ${day(makeUsageFile(log).to)}` : `until ${day(log.until)}`}. ${plural(screens.length, "screen")} counted.</p>
    <div class="row">${button("save-count", "Save my file", "main")}${state === "off" ? "" : (state === "paused" ? button("resume-count", "Resume") : button("pause-count", "Pause")) + button("stop-count", "Stop counting")}</div>
    <p class="sub">Send the saved file to your admin.</p>
    <details><summary>See everything in the file</summary><pre>${esc(JSON.stringify(makeUsageFile(log), null, 1))}</pre></details>
    ${risky("forget-count", "Delete my counts", "Yes, stop counting and delete my counts")}</section>`;
}

async function draw() {
  // All reading comes first: the scan can be deleted in another window at any await.
  const log = await read(LOG);
  const files = scope ? await read(filesKey(scope.host), []) : [];
  let html = "";
  if (live) html = runningScreen();
  else if (setup) html = agreeScreen();
  else {
    html = scan ? resultScreen(files) : startScreen();
    if (log) html += countingScreen(log);
    else if (!scan) html += `<section><h2>Did your admin send you a setup file?</h2><p>Open it here to see what would be counted.</p><div class="row">${button("open-setup", "Open setup file")}</div></section>`;
  }
  view.innerHTML = `${problem ? `<p class="problem" role="alert">${esc(problem)}</p>` : ""}${note ? `<p role="status">${esc(note)}</p>` : ""}${html}`;
}

// ---- actions

/** Do this only while no other window scans, or one of the two would undo the other. */
async function alone(work) {
  const started = {};
  try {
    // The wait covers the moment in which a window or the background worker clears old rules.
    return await navigator.locks.request("scan", { signal: AbortSignal.timeout(2000) }, () => { started.yes = true; return work(); });
  } catch (error) {
    if (started.yes) throw error;
    throw new Error("A scan is running in another window. Pause it there, or wait until it ends.");
  }
}
/** The same, starting from what another window may have saved. */
const change = (work) => alone(async () => {
  ({ scan, names } = await loadScan(scope.host));
  if (!scan) throw new Error("This scan was deleted in another window.");
  return work();
});
const unsure = (key, entry) => { names[key] = entry; };
const moves = [];
const renamed = (from, to) => {
  if (from in names) { names[to] ??= names[from]; delete names[from]; }
  moves.push([from, to]);
};
const save = () => saveScan(scan, names, moves.splice(0));

async function scanNow(recall = []) {
  const limits = { pages: scan.opened + PAGES };
  live = { stop: false, name: "" };
  const from = await startUrl();
  let line;
  const connect = () => {
    line = chrome.runtime.connect({ name: "scan" });
    line.onDisconnect.addListener(() => { if (live) connect(); });
  };
  connect();
  // Chrome stops an idle background worker after 30 seconds, and the line with it.
  const beat = setInterval(() => line.postMessage("on"), 20000);
  await draw();
  await alone(async () => {
    let tab = null;
    try {
      tab = await openScanTab(scope, { tabId: signInTab });
      signInTab = null;
      await runScan(scan, tab, {
        limits, from, recall, shouldStop: () => live.stop,
        unsure, renamed,
        onProgress: async (_, item) => {
          live.name = item ? item.label : "";
          await save();
          await draw();
        },
      });
    } finally {
      // The scan tab stays open only when the person has to sign in there.
      if (tab && ["signed-out", "left-the-app", "challenged"].includes(scan.status)) { signInTab = tab.id; await clearRules(); } else await (tab ? tab.close() : clearRules());
    }
  }).finally(() => {
    live = null;
    clearInterval(beat);
    line.postMessage("done");
    line.disconnect();
  });
}

async function ask(origins) {
  if (!(await chrome.permissions.request({ origins }))) throw new Error("Chrome needs your permission for this site. Nothing was read.");
}

const actions = {
  async scan() {
    if (!document.getElementById("allowed").checked) throw new Error("Tick the first box to confirm that you may review this account.");
    const longLived = document.getElementById("longlived").checked;
    const url = await startUrl();
    await ask(scope.origins);
    names = {};
    scan = createScan({ startUrl: url, scope, since: longLived ? localDay(Date.now() - YEAR * 86400000) : null });
    await scanNow();
  },
  async continue() {
    await ask(scope.origins);
    await change(() => {});
    await scanNow();
  },
  async recall() {
    await ask(scope.origins);
    await change(() => {});
    await scanNow(namesToFind(scan, names));
  },
  pause() { live.stop = true; },
  async report() { await chrome.tabs.create({ url: `report.html?app=${encodeURIComponent(scope.host)}` }); },
  async add() {
    const tab = await currentTab();
    if (!inScope(tab?.url || "", scope)) throw new Error(`Open the page in ${scope.host} first.`);
    const facts = await readTab(tab.id, scope);
    if (!facts) throw new Error("This page could not be read.");
    const page = await change(async () => {
      const added = addPage(scan, facts, unsure, renamed);
      await save();
      return added;
    });
    note = page?.status === "opened" ? `Added “${page.name}”.${scan.queue.length ? ` ${plural(scan.queue.length, "new link")} found. Continue the scan to open ${scan.queue.length === 1 ? "it" : "them"}.` : ""}` : "That page is already in the scan.";
  },
  async names() {
    const ticked = new Set([...document.querySelectorAll("[data-name]:checked")].map((box) => box.dataset.name));
    const shown = [...document.querySelectorAll("[data-name]")].map((box) => box.dataset.name);
    await change(async () => {
      for (const key of shown) {
        settleName(scan, key, ticked.has(key) ? names[key] : {});
        delete names[key];
      }
      await save();
    });
    note = `${ticked.size ? `${plural(ticked.size, "name")} kept.` : "None kept. Screens without a name stay unnamed."}${scan.queue.length ? ` ${plural(scan.queue.length, "page")} waiting. Continue the scan to open ${scan.queue.length === 1 ? "it" : "them"}.` : ""}`;
  },
  async setup() {
    const file = makeSetup({ scan, days: Number(document.getElementById("days").value) });
    await download(fileName("SETUP", scope.host, "json"), JSON.stringify(file, null, 1), "application/json");
    note = "Saved. Send it to the people who agreed to help.";
  },
  async files() {
    const texts = await pickFiles({ multiple: true });
    if (!texts.length) return;
    const added = texts.map((text) => readUsageFile(text, scan));
    await update(filesKey(scope.host), [], (files) => [...files, ...added]);
    note = `${plural(added.length, "file")} added. The report now includes ${added.length === 1 ? "it" : "them"}.`;
  },
  async "forget-files"() { await remove(filesKey(scope.host)); },
  async forget() {
    await alone(() => forgetScan(scope.host));
    // This browser may still be counting its own person's use of the same app.
    const log = await read(LOG);
    if (stateOf(log) === "off" || !log.scope.origins.some((origin) => scope.origins.includes(origin))) await chrome.permissions.remove({ origins: scope.origins }).catch(() => {});
    scan = null;
    names = {};
  },
  async "open-setup"() {
    const [text] = await pickFiles();
    if (!text) return;
    let host = "";
    try { host = String(JSON.parse(text).app?.host || ""); } catch { /* readSetup says what is wrong */ }
    const domain = await registrable(host);
    setup = readSetup(text, new Date().toISOString(), () => domain);
  },
  async agree() {
    const role = document.getElementById("role").value;
    await ask(setup.scope.origins);
    await startCounting(setup, role);
    setup = null;
    note = "Counting has started. Work as usual.";
  },
  decline() { setup = null; },
  async "pause-count"() { await count("pause"); },
  async "resume-count"() { await count("resume"); },
  async "stop-count"() { await count("stop"); },
  async "save-count"() {
    const log = await read(LOG);
    await download(fileName("USAGE", `${log.scope.host} ${log.code}`, "json"), JSON.stringify(makeUsageFile(log), null, 1), "application/json");
  },
  async "forget-count"() {
    const log = await read(LOG);
    await count("forget");
    if (!scan) await chrome.permissions.remove({ origins: log.scope.origins }).catch(() => {});
  },
};

/** Start from the page the admin has open, or the front page if that one is gone. */
async function startUrl() {
  const tab = await currentTab();
  if (inScope(tab?.url || "", scope)) return tab.url;
  const { target } = await chrome.storage.session.get("target");
  return inScope(target?.url || "", scope) ? target.url : `${scope.protocol}//${scope.host}/`;
}

view.addEventListener("click", async (event) => {
  const name = event.target.closest("[data-do]")?.dataset.do;
  if (!name) return;
  problem = "";
  note = "";
  const first = name.startsWith("forget") && name !== "forget-files" && sure !== name;
  sure = first ? name : "";
  try { if (!first) await actions[name](); } catch (error) { problem = error?.message || String(error); }
  await draw();
  // The outcome is told at the top, and the button can be far below it.
  if (problem || note) scrollTo(0, 0);
});

async function refresh() {
  if (live || setup) return;
  await findApp();
  await draw();
}
chrome.storage.session.onChanged.addListener((changes) => { if ("target" in changes) refresh(); });
chrome.tabs.onActivated.addListener(refresh);
chrome.storage.local.onChanged.addListener((changes) => {
  if (live || setup) return;
  if (LOG in changes) draw();
  // Another window scanned, or deleted the scan.
  else if (scope && scanKey(scope.host) in changes) refresh();
});

// A panel that was closed mid-scan leaves its rules behind. Clear them, unless
// another window is still scanning.
navigator.locks.request("scan", { ifAvailable: true }, (lock) => (lock ? clearRules() : null));
refresh();
