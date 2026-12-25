// Turns a scan, staff counts, and the admin's answers into cited features.
// Every claim names where it came from; the rules in rules.js decide the rest.
import { cadence, decide, deriveUsage } from "./rules.js";
import { NO_NAME, nameFromKey, classifyRoute, kindOf, isCleared, isQueue, recordsWork } from "./classify.js";
import { buildJobs, cancelCandidates } from "./jobs.js";
import { listOf, onLaunchpad, sawLaunchpad } from "./routes.js";
import { safePath } from "./words.js";

export const SCHEMA_VERSION = "0.13.0";
const DAY = 86400000;
// Thirteen months, so a job done once a year is not mistaken for an idle one.
const QUIET_DAYS = 395;
const YEAR_DAYS = 365;
// A page named for part of a list cannot show that the whole list was never used.
const PART_NAME = /^(my|mine|overdue|open|closed|recent|recently|unpaid|paid|late|pending|active|inactive|archived|deleted|new|drafts?|due|today|this (week|month|quarter|year)|upcoming|assigned|unassigned|starred|favou?rites?|flagged|unread|completed|cancelled)\b/i;
const ADMIN_TYPES = new Set(["settings", "people", "billing", "log", "home"]);
export const ANSWERS = {
  stops: { label: "Work stops", criticality: "critical", text: "Work stops without it." },
  slows: { label: "Work slows", criticality: "important", text: "Work slows without it but does not stop." },
  fine: { label: "Fine without it", criticality: "none", text: "Nobody needs it." },
};

const slug = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "screen";
const age = (day, now) => Math.floor((Date.parse(now) - Date.parse(day)) / DAY);
const many = (n, one, more = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
const pretty = (day) => new Date(day + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function mainTable(page) {
  return [...page.tables].sort((a, b) => (b.total?.value ?? b.rows) - (a.total?.value ?? a.rows))[0] || null;
}

const listLength = (table) => Math.max(table.total?.value ?? 0, table.rows);
// The page has to say how many there are. A list without a total may go on.
const isWhole = (table) => Boolean(table.total) && table.rows >= table.total.value && !table.total.atLeast && !table.total.about && !table.more;

/**
 * Codes of text, controls, and refused usage counters that at least half of the app's pages show.
 * They belong to the frame around the pages, such as a side menu, not to one screen.
 */
function frameOf(pages) {
  const seen = new Map();
  const read = pages.filter((p) => ["opened", "locked"].includes(p.status));
  for (const page of read) for (const code of new Set([...(page.blocks || []), ...(page.controls || []), ...(page.background || []), page.lock].filter(Boolean))) seen.set(code, (seen.get(code) || 0) + 1);
  return new Set([...seen].filter(([, n]) => n >= Math.max(3, read.length / 2)).map(([code]) => code));
}

/** Why the page cannot speak for the whole list, or null when it can. */
function limitOn(page, frame) {
  if (page.failed || (page.background || []).some((code) => !frame.has(code))) return "part of the page did not load";
  if (page.filtered) return page.filtered;
  if (PART_NAME.test(page.name)) return "its name says it shows part of a list";
  if (isQueue(page.name, page.key)) return "a queue can be quiet because the work in it is done";
  if ((page.controls || []).some((code) => !frame.has(code))) return "the page has a control that may narrow it, and the scan cannot tell what it does";
  return null;
}

/**
 * What the page's own numbers prove. measure === null means they prove nothing
 * about use. "never" and "quiet" need proof: the whole list was in view, and
 * nothing on the page is left unexplained. Anything less is "unknown".
 */
function readUse(page, { now, longLived, frame }) {
  const none = (because, extra = {}) => ({ state: "unknown", because, measure: null, ...extra });
  if (page.status === "denied") return none("Your sign-in cannot open this page");
  if (page.status === "error") return none("The page did not load during the scan");
  if (page.status === "queued") return none("The scan stopped before opening this page");
  if (page.status === "unread") return none("The page kept showing a sign-in or a robot check, so it was not read");
  if (page.status === "elsewhere") return none(page.opens === NO_NAME ? "Opening this menu entry ended on another screen, not one of its own" : `Opening this menu entry ended on “${page.opens}”, not on a screen of its own`);
  if (ADMIN_TYPES.has(page.type)) return none("A settings screen: written down, not judged");
  const limit = limitOn(page, frame);
  const other = page.content || (page.blocks || []).some((code) => !frame.has(code));
  const tables = page.tables.filter((t) => listLength(t) > 0);

  if (tables.length) {
    const table = mainTable(page);
    const total = listLength(table);
    const dated = (use) => tables.flatMap((t) => t.columns.filter((c) => use.includes(c.use) && c.newest).map((c) => ({ ...c, table: t }))).sort((a, b) => (a.newest < b.newest ? 1 : -1));
    const recent = (day) => age(day, now) <= QUIET_DAYS;
    const unread = tables.some((t) => t.columns.some((c) => c.unread));
    // Every list on the page was seen to its end, or runs from new to old, dates every row, and holds no recent date anywhere.
    const settled = page.settled !== false && !limit && !other && !unread;
    const allOld = (use) => settled && tables.every((t) => !t.live && !(t.freshest && recent(t.freshest)) && t.columns.some((c) => use.includes(c.use) && c.newest && !c.undated && !recent(c.latest || c.newest) && (isWhole(t) || c.newestFirst)));
    const whyNot = (newest) => {
      const ends = `${many(total, "record")}${!table.total || table.total.atLeast ? " or more" : ""}, and the part shown ends at ${pretty(newest)}. The rest could be newer`;
      // The oldest rows on top say least of all.
      if (table.total?.value > table.rows && table.columns.some((c) => c.newest === newest) && !table.columns.some((c) => c.newestFirst)) return ends;
      if (unread) return `Some dates in this list could not be read; the newest that could is ${pretty(newest)}`;
      if (limit) return `The newest date shown is ${pretty(newest)}, but ${limit}`;
      if (other) return `The newest date in this list is ${pretty(newest)}, but the page shows more than this list`;
      if (tables.some((t) => t.live)) return `Nothing new since ${pretty(newest)}, but some of the list is marked as active or open`;
      if (tables.some((t) => t.freshest && recent(t.freshest))) return `Nothing new since ${pretty(newest)}, but the list also shows a recent or coming date`;
      const gap = tables.flatMap((t) => t.columns.map((c) => ({ ...c, rows: t.rows }))).find((c) => c.undated && c.newest === newest);
      if (gap) return `Nothing new since ${pretty(newest)}, but ${gap.undated} of the ${many(gap.rows, "row")} shown ${gap.undated === 1 ? "has" : "have"} no date`;
      return ends;
    };

    if (page.type !== "data") {
      const base = `${total.toLocaleString("en-US")} ${page.type === "people" ? "listed" : "set up"}`;
      const run = dated(["last-used"])[0];
      const never = tables.flatMap((t) => t.columns.filter((c) => c.use === "last-used").map((c) => ({ ...c, table: t })));
      if (run) {
        const shown = run.table.rows;
        const found = { records: total, newest: run.newest, oldest: isWhole(run.table) ? run.oldest : null, claim: `${run.counted} of the ${many(shown, "item")} shown have a last-used date; the newest is ${run.newest}.` };
        if (recent(run.newest)) return { state: "used", because: `${base}, last used ${pretty(run.newest)}${run.saidNever ? `; ${run.saidNever} of ${shown} never ran` : ""}`, cadence: "rare", plane: "telemetry", coverage: { kind: "all-time", notes: "The app's own last-used column." }, measure: { metric: "execution-count", value: run.counted, unit: "items with a last-used date" }, ...found };
        if (allOld(["last-used"])) return { state: "quiet", because: `${base}, nothing run since ${pretty(run.newest)}`, measure: null, ...found };
        return none(whyNot(run.newest), found);
      }
      const tally = tables.flatMap((t) => t.columns.filter((c) => c.use === "tally")).sort((a, b) => b.sum - a.sum)[0];
      if (tally?.sum > 0) return { state: "used", because: `${base}, ${many(tally.sum, "use")} counted by the app`, cadence: "rare", plane: "telemetry", coverage: { kind: "point-in-time" }, measure: { metric: "execution-count", value: tally.sum, unit: "uses in the app's own column" }, records: total, claim: `The "${tally.header}" column adds up to ${tally.sum} on the rows shown.` };
      if (never.length && settled && tables.every((t) => isWhole(t) && t.columns.some((c) => c.use === "last-used" && c.saidNever === t.rows))) {
        return { state: "never", because: `${base}, and the app says none was ever used`, plane: "telemetry", coverage: { kind: "all-time", notes: "The app's own last-used column says never for every item." }, measure: { metric: "execution-count", value: 0, unit: "items with a last-used date" }, records: total, claim: `The last-used column says "never" for all ${many(table.rows, "item")}.` };
      }
      const activity = dated(["activity"])[0];
      if (page.type !== "other" || !activity || activity.days < 3) return none(`${base}. That shows it was configured, not that it is used`, { records: total });
      if (!recent(activity.newest)) return none(whyNot(activity.newest), { records: total, newest: activity.newest });
    }
    if (table.samples && table.samples >= total) return none("Only the vendor's sample records are here", { records: 0 });
    const real = Math.max(1, total - table.samples);
    const base = `${table.total?.about ? "about " : ""}${many(real, "record")}${!table.total || table.total.atLeast ? " or more" : ""}`;
    const counted = { cadence: "rare", plane: "transactional", coverage: { kind: "point-in-time" }, measure: { metric: "record-count", value: real, unit: "records" }, records: real };
    const column = dated(["activity", "last-used"])[0];
    if (!column) {
      const newest = tables.map((t) => t.otherDate).filter(Boolean).sort().at(-1);
      // Every date is old, but the scan does not know what they are the dates of.
      if (newest && !tables.some((t) => t.freshest && recent(t.freshest)) && recordsWork(page.name, page.key)) return none(`${base}. The newest date in this list is ${pretty(newest)}, and the scan cannot tell what that date stands for`, { records: real });
      return { state: "used", because: base, claim: `The list shows ${base}.`, ...counted };
    }
    const found = { records: real, newest: column.newest, oldest: isWhole(column.table) ? column.oldest : null };
    if (!recent(column.newest)) {
      // An old hire date or purchase date is normal on a list of people or things.
      // Only the date of their last use would show that nobody needs them.
      const works = recordsWork(page.name, page.key);
      if (allOld(works ? ["activity", "last-used"] : ["last-used"])) return { state: "quiet", because: `${base}, nothing new since ${pretty(column.newest)}`, measure: null, claim: `The list shows ${base}; the newest date is ${column.newest}.`, ...found };
      if (works || column.use === "last-used") return none(whyNot(column.newest), found);
      return { state: "used", because: `${base}. Old dates are normal on a list like this`, claim: `The list shows ${base}; the newest date is ${column.newest}.`, ...counted, ...found };
    }
    const span = Math.round((Date.parse(column.newest) - Date.parse(column.oldest)) / DAY) + 1;
    const often = column.newestFirst && age(column.newest, now) <= 30 ? cadence(column.days, span) : "rare";
    const pace = often === "rare" ? "" : `, on ${column.days} of the last ${span} days shown`;
    return { state: "used", because: `${base}, newest ${pretty(column.newest)}${pace}`, claim: `The list shows ${base}; the newest date is ${column.newest}${pace}.`, ...counted, cadence: often, ...found };
  }

  if (page.empty) {
    if (page.settled === false) return none("The page was still loading when it was read");
    if (page.hidden) return none("Empty, but the scan tab was in the background, where some pages do not load fully");
    if (limit) return none(`Empty, but ${limit}`);
    if (other) return none("The page says a list is empty, and shows other content as well");
    if (!page.ever && isCleared(page.name, page.key)) return none("Empty now. That can also mean that everything in it is done");
    if (page.type === "other") return none("Empty so far", { empty: true });
    if (!longLived) return none("Empty so far. The account's age is not confirmed as a year or more", { empty: true });
    return { state: "never", because: "The whole list is empty", plane: "transactional", coverage: { kind: "all-time", notes: "Unfiltered list; the admin confirms the company has used the app for over a year." }, measure: { metric: "record-count", value: 0, unit: "records" }, records: 0, empty: true, claim: "The unfiltered list holds no records." };
  }
  // Many SAP lists stay empty until someone chooses "Go".
  if (page.tables.length && limit) return none(`The list showed no rows, but ${limit}`);
  if (other) return none("The page has content, but no list with a count or dates that the scan can read");
  return none("No count, date, or log on this page shows whether it is used");
}

// "/deals?view=board" is another look at "/deals", not a second feature.
const VIEW = /\?(view|tab|section)=[^&]*$/;
/** The screen that an address staff opened belongs to. On a launchpad each tile is one. */
function screenOf(key, params) {
  const list = listOf(key);
  if (onLaunchpad(key, params)) return list;
  const path = list.split("?")[0];
  return VIEW.test(list) && classifyRoute("", path).type === "data" ? path : list;
}

/** What staff did on this screen, its records, and its other views, unless those have a row of their `own`. */
function recordedFor(page, usage, claimed, own, params) {
  if (!usage) return null;
  const names = [page.key, page.alias].filter(Boolean);
  const mine = Object.keys(usage.screens).filter((key) => !claimed.has(key) && (names.includes(key) || (!own.has(key) && names.includes(screenOf(key, params)))));
  if (!mine.length) return null;
  const parts = mine.map((key) => { claimed.add(key); return usage.screens[key]; });
  const actions = {};
  for (const part of parts) for (const [name, n] of Object.entries(part.actions)) actions[name] = (actions[name] || 0) + n;
  return {
    opens: parts.reduce((n, p) => n + p.opens, 0),
    presses: Object.values(actions).reduce((a, b) => a + b, 0),
    people: new Set(parts.flatMap((p) => p.people)).size, days: new Set(parts.flatMap((p) => p.days)).size,
    actions: Object.entries(actions).filter(([name]) => name !== "Other button").sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}

export function buildAudit({ scan, usage = null, answers = {} }) {
  // A page is judged by the day it was read. Judged by today, a list in use would
  // turn idle in a saved report, although nobody has looked at it again.
  const readAt = (page) => page.readAt || scan.finishedAt || scan.startedAt;
  const second = (at) => at.replace(/\.\d+Z$/, "Z");
  const longLived = (now) => Boolean(scan.since) && age(scan.since, now) >= YEAR_DAYS;
  const pages = Object.values(scan.pages);
  const keys = new Set(pages.map((p) => p.key));
  // "/admin.php?page=orders" and "/admin.php?page=coupons" are two features.
  const listed = pages.filter((p) => !(p.type === "data" && VIEW.test(p.key) && !onLaunchpad(p.key, scan.params) && keys.has(p.key.split("?")[0])));
  for (const item of scan.queue) {
    if (item.area !== "nav" || !item.key || keys.has(item.key)) continue;
    listed.push({ key: item.key, name: item.label || nameFromKey(item.key), group: item.group, ...kindOf(item.label === NO_NAME ? "" : item.label, item.key, scan.params), status: "queued", tables: [], actions: [], seats: [] });
  }
  const frame = frameOf(pages);
  const sap = sawLaunchpad(scan.params);
  const claimed = new Set();
  const own = new Set(listed.map((p) => p.key));
  const interviews = [];
  const ids = new Set();
  const rows = [];

  const add = (page, use, recorded) => {
    let id = slug(page.name);
    for (let n = 2; ids.has(id); n += 1) id = `${slug(page.name)}-${n}`;
    ids.add(id);
    const source = `Usage audit of ${scan.scope.host}, ${safePath(page.key)}`;
    const cite = (part, fields) => ({ evidence_id: `${id}-${part}`, source, observed_at: second(readAt(page)), confidence: "high", sensitivity: "internal", ...fields });
    const evidence = [];
    let usageValue = "unknown";
    let bucket = "unknown";
    let because = use.because;
    const structure = cite("seen", {
      evidence_class: "structure", plane: "ui-walk", claim: use.state === "quiet" ? use.claim : page.status === "recorded" ? "Staff opened this screen; the scan did not reach it." : page.status === "opened" ? "The screen opened and was read during the scan." : use.because + ".",
      coverage: { kind: "point-in-time" }, supports: ["verdict"],
    });
    if (use.measure) {
      evidence.push(cite("count", { evidence_class: "runtime", plane: use.plane, claim: use.claim, coverage: use.coverage, supports: ["usage"], measure: use.measure }));
      usageValue = use.state === "never" ? "never" : use.cadence;
      bucket = use.state === "never" ? "idle" : "used";
    } else if (use.state === "quiet") bucket = "idle";
    if (recorded) {
      const often = cadence(recorded.days, usage.windowDays) || "rare";
      const rank = { rare: 0, weekly: 1, daily: 2 };
      evidence.push(cite("recorded", {
        evidence_class: "runtime", plane: "telemetry", source: `Usage audit counts from ${many(usage.people, "person", "people")}, ${safePath(page.key)}`,
        claim: `Opened ${many(recorded.opens, "time")} on ${many(recorded.days, "day")} by ${recorded.people} of ${many(usage.people, "person", "people")} counted.`,
        coverage: { kind: "window-bounded", start: usage.from, end: usage.to, notes: `Only the people who agreed to be counted. Counting was on for ${many(usage.windowDays, "day")}.` }, supports: ["usage"],
        measure: { metric: "event-count", value: Math.max(1, recorded.opens + recorded.presses), unit: "screens opened and buttons pressed", window_start: usage.from, window_end: usage.to },
      }));
      usageValue = usageValue in rank && rank[usageValue] >= rank[often] ? usageValue : often;
      because = `Used by ${recorded.people} of ${usage.people} people on ${many(recorded.days, "day")}${use.measure || use.state === "quiet" ? `. ${use.because}` : ""}`;
      bucket = "used";
    } else if (usage && bucket === "unknown" && page.status === "opened") {
      because = `${use.because.replace(/\.$/, "")}. Not opened by the ${many(usage.people, "person", "people")} counted, which does not prove it is unused`;
    }
    if (page.status === "locked") {
      // A colleague can have a seat that the admin lacks.
      if (recorded) because += ". Your own sign-in was asked to upgrade";
      else { bucket = "not-in-plan"; because = "Not part of your plan"; }
    }
    else if (ADMIN_TYPES.has(page.type)) bucket = "settings";

    const answer = ANSWERS[answers[page.key]] ? answers[page.key] : null;
    const feature = {
      schema_version: SCHEMA_VERSION, id, nav_path: page.group ? `${page.group} > ${page.name}` : page.name, name: page.name, kind: page.kind,
      ...(page.type === "data" ? { data_entities: [slug(page.name)] } : {}),
      ...(page.actions?.length ? { actions: page.actions } : {}),
      observed_signals: { record_count: use.records ?? null, newest_record: use.newest ?? null, oldest_record: use.oldest ?? null, empty_state: use.empty === true, notes: because },
      usage: usageValue,
    };
    if (answer) {
      const { criticality, text } = ANSWERS[answer];
      const statement = `st-${id}`;
      interviews.push({
        schema_version: SCHEMA_VERSION, statement_id: statement, session: { session_id: "usage-audit", channel: "live", collected_at: second(readAt(page)), collected_by: "administrator" },
        respondent: { respondent_id: "r-01", role: "administrator", user_group: "administrators" }, consent: { recorded: true, scopes: ["teardown"] },
        topic: "keep", text, verbatim: false, sensitivity: "internal", feature_id: id, linked_by: "analyst",
      });
      evidence.push(cite("answer", { evidence_class: "human-framing", plane: "interview", source: "Administrator's answer in the usage audit", claim: text, coverage: { kind: "point-in-time" }, confidence: "medium", supports: ["criticality"], statement_ids: [statement] }));
      feature.criticality = criticality;
      if (criticality === "critical") feature.business_processes = [slug(page.group || page.name)];
    }
    if (usageValue === "never") feature.unused_reason = answer === "fine" ? "never-needed" : "unknown";
    feature.evidence = evidence;
    const decision = decide(feature);
    // A drop also needs a person to say nobody needs it. "Work slows" is a need.
    if (decision.verdict && !(decision.verdict === "DROP" && answer !== "fine") && !["settings", "not-in-plan"].includes(bucket)) {
      feature.verdict = decision.verdict;
      feature.why = `${because}. ${{ KEEP: "Keep what it does.", DROP: "Leave it out of the replacement.", DEFER: "Not enough evidence to decide.", SIMPLIFY: "Simplify it." }[decision.verdict]}`.replace(/\.\. /g, ". ");
      const cited = evidence.filter((c) => decision.evidence_ids.includes(c.evidence_id) && c.evidence_class !== "human-framing");
      if (cited.length) cited.forEach((c) => c.supports.push("verdict"));
      else evidence.push(structure);
    }
    if (!evidence.length) evidence.push(structure);
    if (deriveUsage(feature) !== feature.usage) throw new Error(`Usage for ${page.name} is not supported by its evidence.`);
    rows.push({ key: page.key, name: page.name, group: page.group || "", type: page.type, bucket, because: because.replace(/\.$/, ""), answer, recorded, feature });
  };

  for (const found of listed) {
    // "Upgrade now" on every page is an advertisement, not a locked feature.
    const page = found.status === "locked" && found.lock && frame.has(found.lock) ? { ...found, status: "opened" } : { ...found };
    // A tile can also lead to a classic page of SAP, which leaves out rows in the same way.
    if (sap) page.filtered ||= "SAP can leave out rows that your sign-in may not see, without saying so";
    add(page, readUse(page, { now: readAt(page), longLived: longLived(readAt(page)), frame }), recordedFor(page, usage, claimed, own, scan.params));
  }
  // A link that was left closed still says what its screen is called, unless other screens can have the same masked address.
  const closed = new Map(Object.values(scan.skipped || {}).flat().filter((item) => !item.path.includes(":x") && /\S\s+\S/.test(item.label) && !item.label.includes("…") && item.label !== NO_NAME).map((item) => [item.path, item]));
  for (const key of Object.keys(usage?.screens || {})) {
    if (claimed.has(key)) continue;
    const base = screenOf(key, scan.params);
    const link = closed.get(base);
    const name = link?.label || twoPart(base) || (base.endsWith("#/:x") ? NO_NAME : nameFromKey(base));
    const page = { key: base, name, group: link?.group || "", ...kindOf(name, base, scan.params), status: "recorded", tables: [], actions: [], seats: [] };
    add(page, { state: "unknown", because: "The scan did not reach this screen", measure: null }, recordedFor(page, usage, claimed, own, scan.params));
  }

  const roster = pages.filter((p) => p.type === "people").map(mainTable).filter(Boolean)
    .map((t) => ({ t, c: t.columns.find((c) => c.use === "last-used") })).find(({ c }) => c);
  const people = roster ? { total: Math.max(roster.t.total?.value ?? 0, roster.t.rows), read: roster.t.rows, never: roster.c.saidNever, stale: roster.c.stale90, undated: (roster.c.undated || 0) + (roster.c.unread || 0) } : null;
  const seats = pages.filter((p) => p.type === "billing").flatMap((p) => p.seats || []).filter((s) => s.total >= s.used);
  const count = (bucket) => rows.filter((r) => r.bucket === bucket).length;
  return {
    // Tiles are parts of one large system, and their names alone cannot say what could stand in for one.
    rows, interviews, people, seats, launchpad: sap, jobs: sap ? [] : buildJobs(rows), ...cancelCandidates(rows, seats, scan),
    logs: pages.filter((p) => p.type === "log" && p.status === "opened").map((p) => p.name),
    counts: { used: count("used"), idle: count("idle"), unknown: count("unknown"), settings: count("settings"), notInPlan: count("not-in-plan") },
  };
}

/** "Sales orders" for "/sales/orders". What follows "#" names the screen by itself. Empty when fewer than two words are known. */
function twoPart(key) {
  if (key.split("?")[0].split("#").pop().split("/").filter((s) => s && !s.startsWith(":")).length < 2) return "";
  const [first, ...rest] = key.split("?")[0].split(/[/#]/).filter((s) => s && !/^[:~]/.test(s) && !/^(app|\d-\d+)$/.test(s)).slice(-2).map((s) => nameFromKey("/" + s));
  return [first, ...rest.map((s) => s.toLowerCase())].join(" ");
}
