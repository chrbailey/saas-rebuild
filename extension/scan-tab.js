// Opens and reads pages for the scan, in one tab of its own, with changes blocked.
import { extractPage, mergeFrames, readCarefully } from "./lib/extract.js";
import { inScope } from "./lib/routes.js";

const RULES = [7101, 7102, 7103];
const EDITS = ["put", "patch", "delete"];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const page = (url) => url.split("#")[0];

export const clearRules = () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: RULES });

export const readTab = (tabId, scope) => readCarefully(async () => {
  const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: extractPage, args: [{ now: Date.now(), locale: navigator.language }] });
  return mergeFrames(frames.map((frame) => frame.result), (url) => inScope(url, scope));
});

export async function openScanTab(scope, { patienceMs = 20000, tabId = null } = {}) {
  // After a sign-in, go on in the tab where the person signed in.
  const kept = tabId === null ? null : await chrome.tabs.update(tabId, { active: true }).catch(() => null);
  const tab = kept || await chrome.tabs.create({ url: "about:blank", active: true });
  try {
    // Staff counting may be on in this browser too. It leaves this tab out, also after the scan.
    await chrome.storage.session.set({ scanTab: tab.id });
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: RULES,
      addRules: [
        { id: RULES[0], action: { type: "block" }, condition: { tabIds: [tab.id], requestMethods: EDITS } },
        // Some apps send their requests through a background worker, which belongs to no tab.
        { id: RULES[2], action: { type: "block" }, condition: { tabIds: [chrome.tabs.TAB_ID_NONE], initiatorDomains: [scope.domain || scope.host.split(":")[0]], requestMethods: EDITS } },
        // A page that redirects to sign-out would end the admin's session.
        { id: RULES[1], action: { type: "block" }, condition: { tabIds: [tab.id], regexFilter: "[/_.?&=-](user)?(log|sign)[-_]?(out|off)([/?#&=.]|$)", isUrlFilterCaseSensitive: false, resourceTypes: ["main_frame", "sub_frame"] } },
      ],
    });
  } catch (error) {
    // No protection, no scan.
    await chrome.tabs.remove(tab.id).catch(() => {});
    throw error;
  }

  async function here() {
    try { return await chrome.tabs.get(tab.id); } catch { throw Object.assign(new Error("The scan tab was closed."), { fatal: true }); }
  }
  async function go(url) {
    await here();
    await chrome.tabs.update(tab.id, { url });
    const started = Date.now();
    while (Date.now() - started < 300 && (await here()).status !== "loading") await wait(20);
    while (Date.now() - started < patienceMs && (await here()).status !== "complete") await wait(50);
    return (await here()).url || "";
  }

  return {
    id: tab.id,
    async visit(url) {
      const facts = await this.look(url).catch(() => null);
      // A tab that is closed while it is read did not fail to load: the page still has to be read.
      if (!facts) await here();
      return facts;
    },
    async look(url) {
      // Two addresses that differ only after "#" would not reload, and the old
      // screen could be read as the new one.
      const before = (await here()).url || "";
      if (url.includes("#") && page(before) === page(url)) await go("about:blank");
      const open = await go(url);
      // Chrome hides the address of a site this extension may not see.
      if (!open) return { left: true };
      if (!inScope(open, scope)) return /^https?:/.test(open) ? { left: true } : null;
      return readTab(tab.id, scope);
    },
    async close() {
      // Some apps send a last request as the page goes away, so the block outlives the tab.
      await chrome.tabs.remove(tab.id).catch(() => {});
      await wait(500);
      await clearRules();
    },
  };
}
