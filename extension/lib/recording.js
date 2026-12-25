// Counting real use, with consent: the admin's setup file, what one person's
// browser keeps, the file they send back, and the merge.
import { inScope, isSignIn, listOf, onLaunchpad, scopeFor, screenKey } from "./routes.js";
import { safeLabel, safePath } from "./words.js";

export const ROLES = ["Sales", "Marketing", "Finance", "Operations", "Service", "People", "Management", "Admin", "Other"];
const MAX_DAYS = 90;
const DAY = 86400000;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]*[a-z0-9])?(:\d{1,5})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[a-z0-9]{8}$/;
const isDay = (value) => typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(value));

const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
// Days are the person's own days: an evening in California is not yet tomorrow.
export const localDay = (when = new Date()) => { const date = new Date(when); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
const whole = (value) => (Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), 1e6) : 0);

function parse(text, problem) {
  if (String(text).length > 5e6) throw new Error(problem);
  try {
    const value = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* reported below */ }
  throw new Error(problem);
}

export function makeSetup({ scan, days = 30, now = new Date().toISOString() }) {
  // A tile that did not load is still a tile, so what staff do there is not taken for another one.
  const screens = Object.values(scan.pages).filter((p) => p.status === "opened" || onLaunchpad(p.key, scan.params)).flatMap((p) => [p.key, p.alias]).filter(Boolean);
  return {
    type: "saas-rebuild/usage-setup", version: 1,
    app: { label: scan.scope.label, host: scan.scope.host, local: scan.scope.protocol === "http:" },
    from: localDay(now), until: addDays(localDay(now), Math.min(Math.max(1, days), MAX_DAYS)),
    accounts: scan.accounts, params: scan.params || {}, screens: [...new Set(screens)].slice(0, 500),
  };
}

export function readSetup(text, now = new Date().toISOString(), domainOf = () => null) {
  const problem = "This is not a setup file from the usage audit.";
  const file = parse(text, problem);
  if (file.type !== "saas-rebuild/usage-setup" || file.version !== 1 || !HOST.test(file.app?.host || "") || !isDay(file.until)) throw new Error(problem);
  if (file.until < localDay(now)) throw new Error("This count has already ended. Ask for a new setup file.");
  if (file.until > addDays(localDay(now), MAX_DAYS)) throw new Error("A count can run for at most 90 days.");
  // The address decides which site is asked for, never the file's own wording.
  const host = file.app.host;
  const scope = scopeFor(`${file.app.local === true ? "http" : "https"}://${host}/`, domainOf(host));
  if (!scope) throw new Error(problem);
  const strings = (list, test) => (Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.length < 200 && test(s)).slice(0, 500) : []);
  return {
    scope, until: file.until,
    accounts: strings(file.accounts, (s) => /^~[0-9a-f]{8}$/.test(s)),
    params: Object.fromEntries(Object.entries(file.params && typeof file.params === "object" ? file.params : {}).filter(([path]) => path.startsWith("/") && path.length < 200).slice(0, 200)
      .map(([path, names]) => [path, strings(names, (s) => /^(#|#app|~transaction|[a-z][\w.-]{0,39})$/.test(s))])),
    screens: strings(file.screens, (s) => s.startsWith("/")),
  };
}

/** Screens on the admin's list keep their address, also above a record; any other keeps listed words only. */
function keptKey(key, listed, app) {
  if (listed.has(key)) return key;
  // On a launchpad the same app can start with any filter, and it is still that app.
  if (app && listed.has(key.split("?")[0])) return key.split("?")[0];
  const list = listOf(key);
  const rest = key.slice(list.length);
  return listed.has(list) ? list + (/^[?&]:id$/.test(rest) ? rest : safePath(rest)) : safePath(key);
}

export function startLog(setup, { role, code, now = new Date().toISOString() }) {
  const { screens: listed, ...rest } = setup;
  return { ...rest, listed, role: ROLES.includes(role) ? role : "Other", code, from: localDay(now), counted: [{ from: localDay(now) }], paused: false, screens: {} };
}

const lastDay = (log, now) => { const today = localDay(now); return today < log.until ? today : log.until; };

/** Counting goes on or off. A day with it off from start to end is not one that the counts cover. */
export function turn(log, on, now = new Date()) {
  const runs = (log.counted ||= [{ from: log.from }]);
  if (on) runs.push({ from: lastDay(log, now) });
  else runs.at(-1).to ??= lastDay(log, now);
}

/** Runs of days, with those that touch made one, so a pause within a day does not show. */
function joined(runs) {
  const out = [];
  for (const { from, to } of runs) {
    const before = out.at(-1);
    if (before && from <= addDays(before.to, 1)) before.to = to > before.to ? to : before.to;
    else out.push({ from, to: to > from ? to : from });
  }
  return out;
}

/** Each day that a person's file covers. */
function daysOf(file) {
  const days = new Set();
  for (const { from, to } of file.counted || [file]) for (let day = from; day <= to; day = addDays(day, 1)) days.add(day);
  return days;
}

/** Add one opened screen or pressed button. Returns "ended" once the count is over. */
export function addEvent(log, { kind, url, label = "", at = new Date() }) {
  const day = localDay(at);
  if (day > log.until) return "ended";
  if (log.paused || !inScope(url, log.scope)) return "ignored";
  const exact = screenKey(url, log);
  if (isSignIn(exact)) return "ignored";
  const key = keptKey(exact, new Set(log.listed), onLaunchpad(exact, log.params));
  const screen = (log.screens[key] ||= { opens: 0, days: [], actions: {} });
  if (!screen.days.includes(day)) screen.days.push(day);
  if (kind === "open") screen.opens += 1;
  else {
    const name = safeLabel(label) || "Other button";
    if (screen.actions[name] || Object.keys(screen.actions).length < 60) screen.actions[name] = (screen.actions[name] || 0) + 1;
  }
  return "counted";
}

export function makeUsageFile(log, now = new Date().toISOString()) {
  const counted = joined((log.counted || [{ from: log.from }]).map(({ from, to }) => ({ from, to: to ?? lastDay(log, now) })));
  return { type: "saas-rebuild/usage-file", version: 1, app: log.scope.host, code: log.code, role: log.role, from: counted[0].from, to: counted.at(-1).to, counted, screens: log.screens };
}

/** Check a staff file and rebuild it from known shapes, so nothing else in it survives. */
export function readUsageFile(text, scan) {
  const problem = "This is not a usage file from the usage audit.";
  const file = parse(text, problem);
  if (file.type !== "saas-rebuild/usage-file" || file.version !== 1 || !CODE.test(file.code || "") || !isDay(file.from) || !isDay(file.to)
    || file.to < file.from || file.to > addDays(file.from, MAX_DAYS) || typeof file.screens !== "object" || !file.screens) throw new Error(problem);
  if (file.app !== scan.scope.host) throw new Error(`This file is for ${String(file.app).slice(0, 80)}, not ${scan.scope.host}.`);
  const counted = (Array.isArray(file.counted) ? file.counted : [file]).filter((r) => isDay(r?.from) && isDay(r?.to) && file.from <= r.from && r.from <= r.to && r.to <= file.to).slice(0, MAX_DAYS).map(({ from, to }) => ({ from, to }));
  if (!counted.length) throw new Error(problem);
  const covered = daysOf({ counted });
  const known = new Set(Object.values(scan.pages).flatMap((p) => [p.key, p.alias]).filter(Boolean));
  const screens = {};
  for (const [raw, value] of Object.entries(file.screens).slice(0, 2000)) {
    if (!raw.startsWith("/") || !value || typeof value !== "object") continue;
    const key = keptKey(raw, known);
    const target = (screens[key] ||= { opens: 0, days: [], actions: {} });
    target.opens += whole(value.opens);
    const days = Array.isArray(value.days) ? value.days.filter((d) => covered.has(d)) : [];
    target.days = [...new Set([...target.days, ...days])].sort();
    for (const [label, n] of Object.entries(value.actions || {}).slice(0, 100)) {
      const name = label === "Other button" ? label : safeLabel(label);
      if (name && whole(n)) target.actions[name] = (target.actions[name] || 0) + whole(n);
    }
  }
  return { type: file.type, version: 1, app: file.app, code: file.code, role: ROLES.includes(file.role) ? file.role : "Other", from: file.from, to: file.to, counted, screens };
}

const size = (file) => Object.values(file.screens).reduce((sum, { opens, actions }) => sum + opens + Object.values(actions).reduce((a, b) => a + b, 0), 0);
/** Counts only grow, so of two files saved on one day the fuller one is newer. */
const isNewer = (file, than) => file.to > than.to || (file.to === than.to && size(file) >= size(than));

export function mergeUsage(files) {
  const latest = new Map();
  for (const file of files) if (!latest.has(file.code) || isNewer(file, latest.get(file.code))) latest.set(file.code, file);
  const people = [...latest.values()];
  if (!people.length) return null;
  const from = people.map((f) => f.from).sort()[0];
  const to = people.map((f) => f.to).sort().at(-1);
  const screens = {};
  for (const file of people) {
    for (const [key, value] of Object.entries(file.screens)) {
      // Who and when, not how many: one screen can have several addresses, and nobody counts twice.
      const screen = (screens[key] ||= { opens: 0, people: [], days: [], actions: {} });
      screen.opens += value.opens;
      screen.people.push(file.code);
      screen.days = [...new Set([...screen.days, ...value.days])].sort();
      for (const [name, n] of Object.entries(value.actions)) screen.actions[name] = (screen.actions[name] || 0) + n;
    }
  }
  // How often a screen is used is measured against the days that somebody was being counted.
  const windowDays = new Set(people.flatMap((f) => [...daysOf(f)])).size;
  return { people: people.length, roles: [...new Set(people.map((f) => f.role))].sort(), from, to, windowDays, gaps: windowDays < daysOf({ from, to }).size, screens };
}
