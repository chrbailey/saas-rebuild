// What leaves the browser: one audit file for the rest of the toolkit, and a CSV.
import { SCHEMA_VERSION } from "./evidence.js";
import { TARGETS } from "./jobs.js";
import { leftClosed } from "./scanner.js";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "SAAS - AUDIT - app.example.com - Dec 23.html" */
export function fileName(kind, subject, extension, now = new Date()) {
  const safe = String(subject).replace(/[^\w.-]+/g, " ").trim().slice(0, 60);
  return `SAAS - ${kind} - ${safe} - ${MONTHS[now.getMonth()]} ${String(now.getDate()).padStart(2, "0")}.${extension}`;
}

export function makeBundle({ scan, usage, audit, now = new Date().toISOString() }) {
  return {
    type: "saas-rebuild/usage-audit", version: 1, schema_version: SCHEMA_VERSION, created_at: now.replace(/\.\d+Z$/, "Z"),
    app: { name: scan.scope.label, host: scan.scope.host },
    scan: {
      started_at: scan.startedAt.replace(/\.\d+Z$/, "Z"), finished_at: (scan.finishedAt || scan.startedAt).replace(/\.\d+Z$/, "Z"), status: scan.status, pages_opened: scan.opened, used_since_at_least: scan.since,
      not_opened: Object.fromEntries(Object.entries(scan.skipped).map(([reason, items]) => [reason, leftClosed(items).length])), menus_without_address: scan.unopened,
    },
    counted_people: usage ? { people: usage.people, from: usage.from, to: usage.to, days: usage.windowDays } : null,
    feature_inventory: audit.rows.map((row) => row.feature),
    interviews: audit.interviews,
    jobs: audit.jobs.map(({ id, name, steps, recommendation, leaveOut, unneeded, needed, open, check, ready }) => ({
      id, name, recommendation, ready, leave_out: leaveOut, used_but_not_needed: unneeded, idle_but_needed: needed.map((n) => n.name), idle_not_answered: open, still_to_check: check,
      steps: steps.map((s) => ({ name: s.name, usage: s.usage, target: s.target })),
    })),
    could_cancel: audit.cancel, sign_ins: audit.people, logs_found: audit.logs,
  };
}

const BUCKET = { used: "Used", idle: "Idle", unknown: "Not yet known", settings: "Settings", "not-in-plan": "Not in your plan" };

export function toCsv(audit) {
  const target = new Map(audit.jobs.flatMap((job) => job.steps.map((s) => [s.key, [job.name, TARGETS[s.target]]])));
  // A leading =, +, -, or @ would run as a formula in a spreadsheet.
  const cell = (value) => {
    const text = String(value ?? "").replace(/^[=+\-@\t\r]/, "'$&");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [["Feature", "Part of the app", "Result", "Why", "Records", "Newest", "Job", "Replace with", "Would work stop?", "Verdict"]];
  for (const row of audit.rows) {
    const [job = "", replace = ""] = target.get(row.key) || [];
    const signals = row.feature.observed_signals;
    lines.push([row.name, row.group, BUCKET[row.bucket], row.because, signals.record_count ?? "", signals.newest_record ?? "", job, replace, { stops: "Yes", slows: "Slows", fine: "No" }[row.answer] || "", row.feature.verdict || ""]);
  }
  return "\ufeff" + lines.map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}
