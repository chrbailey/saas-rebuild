// Turning the staff count on and off for one app.
import { startLog } from "./lib/recording.js";
import { LOG, write } from "./store.js";

const SCRIPT = "staff-count";
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "abcdefghijklmnopqrstuvwxyz234567"[n % 32]).join("");

export const stateOf = (log) => (!log || log.ended ? "off" : log.paused ? "paused" : "on");

export async function detach() {
  await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] }).catch(() => {});
}

export async function attach(origins) {
  await detach();
  await chrome.scripting.registerContentScripts([{ id: SCRIPT, matches: origins, js: ["content/recorder.js"], allFrames: true, runAt: "document_idle", persistAcrossSessions: true }]);
}

export async function startCounting(setup, role) {
  await attach(setup.scope.origins);
  const log = startLog(setup, { role, code: code() });
  await write(LOG, log);
  // Pages that are already open start counting too, without a reload.
  for (const tab of await chrome.tabs.query({ url: setup.scope.origins })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content/recorder.js"] }).catch(() => {});
  }
  return log;
}
