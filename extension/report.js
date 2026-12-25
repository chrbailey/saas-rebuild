// The report page: shows the result, takes the owner's answers, and saves copies.
import { buildAudit } from "./lib/evidence.js";
import { mergeUsage } from "./lib/recording.js";
import { fileName, makeBundle, toCsv } from "./lib/bundle.js";
import { renderReport, standalone } from "./lib/report-view.js";
import { SYSTEM, draftPlan, planInput } from "./lib/plan.js";
import { answersKey, download, filesKey, planKey, scanKey, update, write } from "./store.js";

const host = new URLSearchParams(location.search).get("app") || "";
const $ = (id) => document.getElementById(id);
const KEYS = [scanKey, filesKey, answersKey, planKey].map((key) => key(host));
let scan, usage, answers, audit, plan, offer;
let loads = 0;

async function load() {
  const mine = loads += 1;
  const saved = await chrome.storage.local.get(KEYS);
  if (mine !== loads) return; // something changed again meanwhile
  const [found, files = [], given = {}, draft = null] = KEYS.map((key) => saved[key]);
  scan = found;
  if (!scan) { $("report").textContent = "There is no scan for this app in this browser."; return; }
  usage = mergeUsage(files);
  answers = given;
  plan = draft;
  offer ??= await fetch("offer.json").then((r) => r.json()).catch(() => null);
  draw();
}

function view(interactive) {
  const stale = plan && plan.input !== planInput({ audit, scan, usage });
  return renderReport({ audit, scan, usage, plan: plan && { ...plan, stale }, offer, interactive });
}

function draw() {
  const focused = document.activeElement?.dataset?.answer;
  const top = scrollY;
  audit = buildAudit({ scan, usage, answers });
  $("report").innerHTML = view(true);
  $("input").textContent = planInput({ audit, scan, usage });
  $("save").hidden = false;
  $("plan").hidden = audit.launchpad;
  document.title = fileName("AUDIT", host, "pdf").replace(/\.pdf$/, "");
  if (focused) [...document.querySelectorAll("[data-answer]")].find((el) => el.dataset.answer === focused)?.focus({ preventScroll: true });
  scrollTo(0, top);
}

const actions = {
  async html() {
    const css = await fetch("ui.css").then((r) => r.text());
    await download(fileName("AUDIT", host, "html"), standalone(view(false), css, `${scan.scope.label} usage audit`), "text/html");
  },
  pdf() { print(); },
  async csv() { await download(fileName("AUDIT TABLE", host, "csv"), toCsv(audit), "text/csv"); },
  async audit() { await download(fileName("AUDIT FILE", host, "json"), JSON.stringify(makeBundle({ scan, usage, audit }), null, 1), "application/json"); },
  async copy() {
    await navigator.clipboard.writeText(`${SYSTEM}\n\nAnswer as a one-page plan in plain words.\n\n${$("input").textContent}`);
    $("said").textContent = "Copied. Paste it into Claude.";
  },
  async draft(button) {
    const key = $("key").value.trim();
    if (!key) throw new Error("Enter an API key first, or copy the text instead.");
    const input = $("input").textContent;
    button.disabled = true;
    $("said").textContent = "Claude is writing the plan. This can take a minute or two.";
    try {
      const drafted = await draftPlan({ key, input });
      if (!scan) throw new Error("This scan was deleted in another window.");
      await write(planKey(host), { at: new Date().toISOString(), input, plan: drafted });
      $("said").textContent = "The plan is on the report above.";
    } catch (error) {
      $("said").textContent = "";
      throw error;
    } finally {
      button.disabled = false;
      $("key").value = "";
    }
  },
};

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-do]");
  if (!button) return;
  $("problem").hidden = true;
  try { await actions[button.dataset.do](button); } catch (error) {
    $("problem").textContent = error?.message || String(error);
    $("problem").hidden = false;
    $("problem").scrollIntoView({ block: "center" });
  }
});

document.addEventListener("change", async (event) => {
  const key = event.target.dataset?.answer;
  if (!key) return;
  const { value } = event.target;
  await update(answersKey(host), {}, ({ [key]: before, ...others }) => (value ? { ...others, [key]: value } : others));
});

// Draws this report again after each change, also one made in another tab.
chrome.storage.local.onChanged.addListener((changes) => { if (KEYS.some((key) => key in changes)) load(); });
load();
