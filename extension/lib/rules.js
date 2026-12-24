// A port of skills/saas-rebuild/tools/rules (derive.py, matrix.py). The Python
// is the authority; tests/test_extension_rules.py fails if the two disagree.

const RUNTIME_PLANES = new Set(["transactional", "telemetry", "integration-inventory"]);
const COUNT_METRICS = new Set(["execution-count", "event-count", "record-count", "run-count", "transaction-count"]);
const CADENCES = new Set(["daily", "weekly", "rare"]);

const runtimeCitations = (feature) => (feature.evidence || []).filter((c) =>
  c.evidence_class === "runtime" && RUNTIME_PLANES.has(c.plane) && (c.supports || []).includes("usage"));

const criticalityCitations = (feature) => (feature.evidence || []).filter((c) => (c.supports || []).includes("criticality"));

function horizon(citations) {
  const kinds = new Set(citations.map((c) => c.coverage?.kind));
  return ["all-time", "window-bounded", "point-in-time", "not-applicable"].find((kind) => kinds.has(kind)) ?? null;
}

function count(citation) {
  const { metric, value } = citation.measure || {};
  return COUNT_METRICS.has(metric) && typeof value === "number" ? value : null;
}

/** Positive counts prove use; zero proves "never" only across the account's whole life. */
export function deriveUsage(feature) {
  const measured = runtimeCitations(feature).map((c) => [c, count(c)]);
  if (measured.some(([, value]) => value !== null && value > 0)) return CADENCES.has(feature.usage) ? feature.usage : "rare";
  if (measured.some(([c, value]) => value === 0 && c.coverage?.kind === "all-time")) return "never";
  return "unknown";
}

export function decide(feature) {
  const runtime = runtimeCitations(feature);
  const people = criticalityCitations(feature);
  const critical = feature.criticality === "critical" && people.length > 0;
  const usage = deriveUsage(feature);
  const decision = (verdict, rule_id, citations) => ({
    verdict, rule_id, evidence_ids: [...new Set(citations.map((c) => c.evidence_id).filter(Boolean))].sort(),
  });
  if (runtime.length && /^workaround-(external|internal)$/.test(feature.usage || "")) return decision("SIMPLIFY", "MATRIX-RUNTIME-WORKAROUND", runtime);
  if (runtime.length && CADENCES.has(usage) && critical) return decision("KEEP", "MATRIX-RUNTIME-CRITICAL", [...runtime, ...people]);
  if (usage === "never" && horizon(runtime) === "all-time" && !critical) return decision("DROP", "MATRIX-NEVER-ALL-TIME-NONCRITICAL", runtime);
  if (usage === "unknown" || (critical && horizon(runtime) === "window-bounded")) return decision("DEFER", "MATRIX-UNKNOWN-OR-SHORT-WINDOW", [...runtime, ...people]);
  return decision(null, "MATRIX-UNDEFINED", runtime);
}

/** How often, from distinct days with activity. Under two weeks of data only proves "used". */
export function cadence(activeDays, windowDays) {
  if (!(activeDays > 0)) return null;
  if (windowDays < 14) return "rare";
  const perWeek = activeDays / (windowDays / 7);
  return perWeek >= 3 ? "daily" : perWeek >= 0.75 ? "weekly" : "rare";
}
