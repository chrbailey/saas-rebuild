// Two jobs: open the panel for the tab that was clicked, and keep the staff counts.
import { addEvent, localDay, turn } from "./lib/recording.js";
import { attach, detach, stateOf, tell } from "./counting.js";
import { LOG, read, remove, write } from "./store.js";
import { clearRules } from "./scan-tab.js";

chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

chrome.action.onClicked.addListener((tab) => {
  // open() must run inside the click, before anything is awaited.
  chrome.sidePanel.open({ windowId: tab.windowId });
  chrome.storage.session.set({ target: { url: tab.url || "", at: Date.now() } });
});

// The panel holds a line open while it scans. If it closes before it says "done",
// the scan tab must stop blocking the person's own edits.
chrome.runtime.onConnect.addListener((line) => {
  if (line.name !== "scan") return;
  let done = false;
  line.onMessage.addListener((message) => { done = message === "done"; });
  line.onDisconnect.addListener(() => { if (!done) clearRules(); });
});

// The same, should Chrome have stopped this worker in the middle of a scan.
navigator.locks.request("scan", { ifAvailable: true }, (lock) => (lock ? clearRules() : null));

// Every change to the counts happens here, one at a time, so none is lost.
let queue = Promise.resolve();
const next = (work) => (queue = queue.then(work, work));

/** Counting is over, today or on its last day, however late anyone looks. */
async function finish(log) {
  await detach();
  turn(log, false);
  await write(LOG, { ...log, ended: true });
  await tell(log, "off");
}

async function handle(message, sender) {
  // The scan opens screens by itself, and that is nobody's use of them.
  if (sender.tab && sender.tab.id === (await chrome.storage.session.get("scanTab")).scanTab) return "off";
  const log = await read(LOG);
  const ours = sender.url?.startsWith(chrome.runtime.getURL(""));
  if (ours && message.type === "forget") {
    await detach();
    await remove(LOG);
    if (log) await tell(log, "off");
    return "off";
  }
  if (stateOf(log) === "off") return "off";
  if (log.until < localDay() || (ours && message.type === "stop")) { await finish(log); return "off"; }
  if (message.type === "pause" || message.type === "resume") {
    const paused = message.type === "pause";
    if (paused === log.paused) return stateOf(log);
    log.paused = paused;
    turn(log, !paused);
    await write(LOG, log);
    await tell(log, stateOf(log));
  } else if (message.type === "use") {
    // The page's words come this far and no further: addEvent keeps listed words only.
    // A button inside a frame belongs to the screen around it.
    const url = sender.frameId ? sender.tab?.url : message.url;
    if (addEvent(log, { kind: message.kind === "press" ? "press" : "open", url, label: message.label }) === "counted") await write(LOG, log);
  }
  return stateOf(log);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  next(() => handle(message, sender)).then(reply, () => reply("off"));
  return true;
});

async function showBadge(log) {
  const state = stateOf(log);
  await chrome.action.setBadgeBackgroundColor({ color: state === "paused" ? "#6b6862" : "#b3372f" });
  await chrome.action.setBadgeText({ text: { on: "ON", paused: "II", off: "" }[state] });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && LOG in changes) showBadge(changes[LOG].newValue);
});

// Chrome forgets the badge at restart, and the page script when the extension updates.
async function resume() {
  const log = await read(LOG);
  if (stateOf(log) !== "off") {
    if (log.until < localDay()) { await finish(log); return; }
    await attach(log.scope.origins);
  }
  await showBadge(log);
}
chrome.runtime.onStartup.addListener(() => next(resume));
chrome.runtime.onInstalled.addListener(() => next(resume));
