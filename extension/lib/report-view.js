// The report as HTML text, for the report page and for the saved copy.
// Every value goes through esc(); page text is never trusted as markup.
import { TARGETS } from "./jobs.js";
import { ANSWERS } from "./evidence.js";
import { NO_NAME } from "./classify.js";
import { leftClosed } from "./scanner.js";

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (iso) => new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(iso.length === 10 ? { timeZone: "UTC" } : {}) });
const plural = (n, one, more = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
const list = (items) => `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;

export const STATUS = {
  done: ["The scan is finished.", false],
  paused: ["The scan is paused.", true],
  "page-limit": ["The scan opened its limit of pages. Continue to open the rest.", true],
  "signed-out": ["The app asked you to sign in. Sign in, then continue.", true],
  "left-the-app": ["The app sent two pages in a row to another site, most likely to sign in. Sign in, then continue.", true],
  refused: ["The app refused two pages in a row, so the scan stopped. Wait a few minutes, then continue.", true],
  challenged: ["The app asked to check that you are a person. Do the check in the scan tab, then continue.", true],
  "too-fast": ["The app said the scan is opening pages too fast, so it stopped. Wait a few minutes, then continue.", true],
  "no-menu": ["The first page showed no menu links, so nothing else was opened. Go to a page of the app where you can see the menu, then continue.", true],
  "not-loading": ["Three pages in a row did not load. Check your connection, then continue.", true],
  "tab-closed": ["The scan tab was closed.", true],
  running: ["The scan was interrupted.", true],
  ready: ["The scan has not started.", true],
};

const SKIPPED = {
  "sign-out": ["sign-out link"], "changes-data": ["link that could change data", "links that could change data"], "opens-a-form": ["form for adding or importing", "forms for adding or importing"],
  download: ["download"], "not-in-plan": ["upgrade page"], help: ["help page"], "leaves-the-app": ["link that left the app", "links that left the app"],
};
const OFTEN = { daily: "Most days", weekly: "Most weeks", rare: "Used" };

function answerCell(row, interactive) {
  if (!interactive) return esc(row.answer ? ANSWERS[row.answer].label : "Not answered");
  const options = [["", "Choose"], ...Object.entries(ANSWERS).map(([value, { label }]) => [value, label])];
  return `<select data-answer="${esc(row.key)}" aria-label="Would work stop without ${esc(row.name)}?">${options.map(([value, label]) => `<option value="${value}"${(row.answer || "") === value ? " selected" : ""}>${label}</option>`).join("")}</select>`;
}

function table(rows, { question, interactive, often }) {
  return `<div class="scroll"><table><thead><tr><th>Feature</th>${often ? "<th>How often</th>" : ""}<th>What shows it</th>${question ? `<th>${question}</th>` : ""}</tr></thead><tbody>${rows.map((row) =>
    `<tr><td>${esc(row.name)}${row.group ? `<small>${esc(row.group)}</small>` : ""}</td>${often ? `<td>${OFTEN[row.feature.usage] || "Used"}</td>` : ""}<td>${esc(row.because)}${row.recorded?.actions.length ? `<small>Buttons pressed most: ${esc(row.recorded.actions.slice(0, 3).map(([name]) => name).join(", "))}</small>` : ""}</td>${question ? `<td>${answerCell(row, interactive)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function jobCard(job) {
  const state = job.ready ? `<span class="mark used">✓ Checked</span>` : `<span class="mark unknown">○ ${[
    job.unanswered ? `${plural(job.unanswered, "answer")} needed below` : "", job.needed.length ? `${plural(job.needed.length, "idle feature")} to settle` : "", job.check.length ? `${plural(job.check.length, "feature")} not yet known` : ""].filter(Boolean).join(", ")}</span>`;
  return `<div class="job"><h3>${esc(job.name)}</h3><p>${esc(job.recommendation)}</p>
    ${job.steps.length ? `<ol class="steps">${job.steps.map((s) => `<li>${esc(s.name)}<small>${TARGETS[s.target]}</small></li>`).join("")}</ol>` : ""}
    ${job.needed.length ? `<p class="sub">Idle, but you said that work needs it: ${esc(job.needed.map((n) => n.name).join(", "))}. Ask how that work is done now.</p>` : ""}
    ${job.open.length ? `<p class="sub">Idle, and not answered yet: ${esc(job.open.join(", "))}.</p>` : ""}
    ${job.leaveOut.length ? `<p class="sub">Leave out, because it is idle and you said that nobody needs it: ${esc(job.leaveOut.join(", "))}.</p>` : ""}
    ${job.unneeded.length ? `<p class="sub">Used, but you said that nobody needs it, so it is not in the steps: ${esc(job.unneeded.join(", "))}. Tell the people who use it.</p>` : ""}
    ${job.check.length ? `<p class="sub">Check first: ${esc(job.check.join(", "))}.</p>` : ""}<p>${state}</p></div>`;
}

function planCard(plan) {
  if (!plan) return "";
  const p = plan.plan;
  return `<section><h2>Replacement plan, drafted by Claude</h2><p class="sub">Drafted ${day(plan.at)}${plan.stale ? ", before the latest changes to this page" : ""}. It is a draft to check, not evidence.</p><p>${esc(p.summary)}</p>
    ${p.phases.map((phase, i) => `<div class="job"><h3>${i + 1}. ${esc(phase.title)}</h3><p>${esc(phase.build)}</p><p class="sub">Replaces: ${esc(phase.replaces.join(", ") || "nothing yet")}. Finished when: ${esc(phase.finished_when)}</p></div>`).join("")}
    ${p.risks.length ? `<h3>Risks</h3>${list(p.risks)}` : ""}${p.questions.length ? `<h3>Questions to answer first</h3>${list(p.questions)}` : ""}</section>`;
}

/** ": Payments, Campaigns and 3 more", from labels that hold only listed words. */
function named(items) {
  const labels = [...new Set(items.map((item) => item.label))].filter((label) => label && label !== NO_NAME && !label.includes("…"));
  return labels.length ? `: ${labels.slice(0, 12).join(", ")}${items.length > Math.min(12, labels.length) ? ` and ${items.length - Math.min(12, labels.length)} more` : ""}` : "";
}

function limits(audit, scan, usage) {
  const out = [];
  const some = (names) => `${names.slice(0, 12).join(", ")}${names.length > 12 ? ` and ${names.length - 12} more` : ""}`;
  const reasons = Object.entries(scan.skipped).filter(([reason, items]) => SKIPPED[reason] && items.length).map(([reason, items]) => plural(leftClosed(items).length, ...SKIPPED[reason]));
  if (scan.status !== "done") out.push(`The scan did not finish: ${STATUS[scan.status]?.[0] || scan.status}`);
  if (scan.unopened.length) out.push(`Some menus open only with a click, so the scan did not open them: ${some(scan.unopened)}. Open one yourself, then use “Add the page I'm on”.`);
  const over = Object.values(scan.over || {});
  if (over.length) out.push(`${plural(over.length, "more link")} ${over.length === 1 ? "was" : "were"} not opened, because ${over.length === 1 ? "its page has" : "their pages have"} too many${named(over)}. If one matters, open it yourself and use “Add the page I'm on”.`);
  const lost = Object.values(scan.lost || {});
  if (lost.length) out.push(`${plural(lost.length, "link")} found before Chrome was closed could not be found again${named(lost)}.`);
  const asked = Object.keys(scan.asked || {}).length;
  if (asked) out.push(`${plural(asked, "menu entry", "menu entries")} ${asked === 1 ? "was" : "were"} not opened, because the name could be a feature or a customer. Say which in the side panel. If it shows no names, press “Find the names again”.`);
  if (scan.recordLinks) out.push(`${plural(scan.recordLinks, "link")} to single records, such as one customer, ${scan.recordLinks === 1 ? "was" : "were"} not opened.`);
  if (scan.recentLinks) out.push(`${plural(scan.recentLinks, "link")} under a menu heading such as “Recent” or “Favorites” ${scan.recentLinks === 1 ? "was" : "were"} not opened. If one is a screen that is not in this report, open it yourself and use “Add the page I'm on”.`);
  const unnamed = audit.rows.filter((r) => r.name === NO_NAME).length;
  if (unnamed) out.push(`${plural(unnamed, "screen")} ${unnamed === 1 ? "has" : "have"} no name here, because the menu name could be a person's or a customer's. You can name ${unnamed === 1 ? "it" : "them"} in the side panel. If it shows no names, press “Find the names again”.`);
  if (reasons.length) out.push(`Left closed on purpose: ${reasons.join(", ")}.`);
  // A real feature can have a name like "Refund requests", so the admin gets to see them.
  const labels = (reason) => [...new Set((scan.skipped[reason] || []).map((item) => item.label))].filter((label) => label && label !== NO_NAME && !label.includes("…"));
  const forms = labels("opens-a-form");
  if (forms.length) out.push(`These open a form for adding or importing, so the scan left them closed: ${some(forms)}. Counting real use shows whether people open them.`);
  const acted = labels("changes-data");
  if (acted.length) out.push(`These links sound as if opening them would change something, so the scan did not: ${some(acted)}. If one is a normal screen, open it yourself and use “Add the page I'm on”.`);
  const twins = (scan.twins || []).filter((twin) => scan.pages[twin.key]).map((twin) => `“${twin.label}” opens “${scan.pages[twin.key].name}”`);
  if (twins.length) out.push(`These tiles open an app that is in this report under another name: ${some(twins)}.`);
  const away = labels("leaves-the-app");
  if (away.length) out.push(`These open on another site or workspace, which the scan did not follow: ${some(away)}.`);
  if (audit.counts.idle) out.push("“Idle” means that the scan looked at the whole list and saw no recent work. It cannot see why. Ask the people who would use a feature before you drop it.");
  if (audit.people?.undated) out.push(`The user list shows no sign-in date that could be read for ${plural(audit.people.undated, "user")}. That does not mean “never”, so ${audit.people.undated === 1 ? "that sign-in is" : "those sign-ins are"} not listed for review. Check ${audit.people.undated === 1 ? "it" : "them"} in the app.`);
  out.push("Each page is judged by the day it was read, so opening this report later changes nothing in it. Scan again to see what has changed since.");
  if (!scan.since) out.push("Nobody confirmed that the company has used the app for over a year, so an empty list is “not yet known” and never “never used”.");
  out.push(usage ? `The counts cover ${plural(usage.people, "person", "people")} from ${day(usage.from)} to ${day(usage.to)}${usage.gaps ? `, with counting on for ${plural(usage.windowDays, "day")} of that time` : ""}. Work done by others, or at other times of year, is missing.` : "Nobody's daily use was counted. Lists and dates show what was done, not who does it or how.");
  out.push("The scan saw what the signed-in account can see. Work done through an API or another system does not show here.");
  out.push("No data was exported. Save a copy, and read the contract, before you cancel anything.");
  return out;
}

export function renderReport({ audit, scan, usage = null, plan = null, offer = null, interactive = false }) {
  const { counts } = audit;
  const by = (bucket) => audit.rows.filter((r) => r.bucket === bucket);
  const tile = (kind, n, label, sub) => `<div class="tile ${kind}"><b>${n.toLocaleString("en-US")}</b>${label}<div class="sub">${sub}</div></div>`;
  const stopped = scan.status === "done" ? "" : `<p class="problem">${esc(STATUS[scan.status]?.[0] || "")} The numbers below cover the pages opened so far.</p>`;
  const people = audit.people;
  const [from, to] = [scan.startedAt, Object.values(scan.pages).map((p) => p.readAt || "").sort().at(-1) || scan.finishedAt || scan.startedAt].map(day);
  const away = people ? [people.never && `${people.never} never signed in`, people.stale && `${people.stale} ${people.stale === 1 ? "has" : "have"} not signed in for 90 days`].filter(Boolean) : [];
  const save = [
    ...audit.cancel.map((c) => `<li><b>${esc(c.what)}</b>. ${esc(c.basis)}</li>`),
    ...(away.length ? [`<li><b>${plural(people.never + people.stale, "sign-in")} to review</b>. Of ${people.read < people.total ? `the ${plural(people.read, "user")} on the page that was read (${people.total.toLocaleString("en-US")} in all)` : plural(people.total, "user")}, ${away.join(" and ")}.</li>`] : []),
    ...audit.confirm.map((group) => `<li><b>${esc(group)}, if you agree</b>. Every screen in it is idle. Answer for each one below, and it is listed here for good when nobody needs any of them.</li>`),
  ];
  return `<header><h1>${esc(scan.scope.label)}: what is used${audit.launchpad ? "" : ", and what could replace it"}</h1>
    <p class="sub">Scanned ${from}${to === from ? "" : ` to ${to}`}, ${plural(scan.opened, "page")} opened${usage ? `. ${plural(usage.people, "person", "people")} counted, ${day(usage.from)} to ${day(usage.to)}` : ""}.</p>${stopped}</header>
  <div class="tiles">${tile("used", counts.used, "Used", "evidence of real use")}${tile("idle", counts.idle, "Idle", "no use seen, or quiet for a year")}${tile("unknown", counts.unknown, "Not yet known", "no proof either way")}${audit.launchpad ? "" : tile("jobs", audit.jobs.length, audit.jobs.length === 1 ? "Whole job" : "Whole jobs", "to replace end to end")}</div>
  ${save.length ? `<section><h2>Could stop paying for</h2><ul>${save.join("")}</ul><p class="sub">Check your contract for notice periods first.</p></section>` : ""}
  ${audit.jobs.length ? `<section><h2>What should replace it</h2><p class="sub">Each card is one whole job, start to finish. Only what is used, or what you say work needs, is replaced.</p>${audit.jobs.map(jobCard).join("")}</section>` : ""}
  ${planCard(plan)}
  ${by("used").length ? `<section><h2><span class="mark used">✓</span> Used</h2><p class="sub">Say whether work would stop without each one.${audit.launchpad ? "" : " That decides what the replacement must do."}</p>${table(by("used"), { question: "Would work stop?", interactive, often: true })}</section>` : ""}
  ${by("idle").length ? `<section><h2><span class="mark idle">–</span> Idle</h2><p class="sub">The scan saw no use at all, or nothing new for the 13 months before. Ask someone who would know, then answer here.</p>${table(by("idle"), { question: "Would work stop?", interactive })}</section>` : ""}
  ${by("unknown").length ? `<section><h2><span class="mark unknown">?</span> Not yet known</h2><p class="sub">These are not called unused. Counting real use for a few weeks settles most of them.</p>${table(by("unknown"), {})}</section>` : ""}
  ${by("not-in-plan").length ? `<section><h2>Not in your plan</h2><p>${esc(by("not-in-plan").map((r) => r.name).join(", "))}</p></section>` : ""}
  ${by("settings").length ? `<section><h2>Settings screens found</h2><p>${esc([...new Set(by("settings").map((r) => r.name))].join(", "))}</p>${audit.logs.length ? `<p class="sub">Logs that could show more: ${esc(audit.logs.join(", "))}.</p>` : ""}</section>` : ""}
  <section><h2>What this does not show</h2>${list(limits(audit, scan, usage))}</section>
  ${offer?.url?.startsWith("https://") ? `<section class="offer"><p class="sub">${esc(offer.seller)}</p><h2>${esc(offer.name)}, ${esc(offer.price)}</h2><p>${esc(offer.promise)}</p>${offer.guarantee ? `<p class="sub">${esc(offer.guarantee)}</p>` : ""}<p><a class="button main" href="${esc(offer.url)}" target="_blank" rel="noopener">${esc(offer.button || "Book the review")}</a></p><p class="sub">Optional. This page is not sent anywhere unless you share it.</p></section>` : ""}
  <footer>Every result cites what was seen. Fixed rules decide the result, not a model.</footer>`;
}

export function standalone(body, css, title) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(title)}</title><style>${css}</style></head><body><main>${body}</main></body></html>`;
}
