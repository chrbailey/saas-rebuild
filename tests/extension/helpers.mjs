// Small builders for a saved scan, shared by the unit tests.
import { classifyRoute } from "../../extension/lib/classify.js";

export const NOW = "2026-12-23T10:00:00Z";
const SCOPE = { label: "example.com", host: "app.example.com", domain: "example.com", protocol: "https:", origins: ["https://*.example.com/*"] };

export function page(name, key, extra = {}) {
  return { key, name, group: "", ...classifyRoute(name, key), status: "opened", alias: null, title: "", actions: [], fields: 0, switches: 0, rowLinks: 0,
    empty: false, filtered: null, seats: [], hidden: false, settled: true, tables: [], ...extra };
}
export const list = (total, rows, ...columns) => ({ rows, samples: 0, total: total === null ? null : { value: total, atLeast: false }, headers: [], columns });
export const dates = (newest, oldest, days, extra = {}) => ({ header: "Created", use: "activity", counted: days, saidNever: 0, undated: 0, unread: 0, newest, oldest, days, stale90: 0, newestFirst: true, ...extra });
export const lastRun = (counted, saidNever, newest, extra = {}) => ({ header: "Last run", use: "last-used", counted, saidNever, undated: 0, unread: 0, newest, oldest: newest, days: counted ? 1 : 0, stale90: 0, newestFirst: false, ...extra });
export function scanOf(pages, extra = {}) {
  return { version: 1, scope: SCOPE, since: "2021-03-01", startedAt: NOW, finishedAt: NOW, status: "done", accounts: [], queue: [], pages: Object.fromEntries(pages.map((p) => [p.key, p])),
    seen: [], checked: [], children: {}, skipped: {}, unopened: [], recordLinks: 0, notOpened: 0, opened: pages.length, ...extra };
}
