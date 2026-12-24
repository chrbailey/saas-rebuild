"""The extension's rules must agree with tools/rules on every case, not just the usual ones."""

import itertools
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/saas-rebuild/tools"))

from rules.derive import derive_usage  # noqa: E402
from rules.matrix import decide  # noqa: E402

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

SCRIPT = """
import { deriveUsage, decide } from %s;
let raw = ""; for await (const chunk of process.stdin) raw += chunk;
console.log(JSON.stringify(JSON.parse(raw).map((f) => {
  const d = decide(f); return [deriveUsage(f), d.verdict, d.rule_id, d.evidence_ids];
})));
"""


def citation(number, evidence_class, plane, metric, value, coverage, supports):
    item = {"evidence_id": f"ev-{number}", "evidence_class": evidence_class, "plane": plane,
            "coverage": {"kind": coverage}, "supports": supports}
    if metric:
        item["measure"] = {"metric": metric, "value": value}
    return item


def cases():
    runtime = [None] + [
        citation(1, evidence_class, plane, metric, value, coverage, supports)
        for evidence_class, plane in (("runtime", "transactional"), ("runtime", "telemetry"),
                                      ("runtime", "ui-walk"), ("structure", "transactional"))
        for metric, value in ((None, None), ("record-count", 0), ("record-count", 7),
                              ("event-count", 0.0), ("seat-count", 9), ("record-count", True),
                              ("record-count", "7"))
        for coverage in ("all-time", "window-bounded", "point-in-time")
        for supports in (["usage"], ["verdict"])
    ]
    person = [None, citation(2, "human-framing", "interview", None, None, "point-in-time", ["criticality"])]
    second = [None, citation(3, "runtime", "telemetry", "event-count", 0, "window-bounded", ["usage"])]
    declared = [None, "daily", "rare", "never", "unknown", "workaround-external"]
    for a, b, c, usage, level in itertools.product(runtime, person, second, declared, [None, "critical", "none"]):
        feature = {"evidence": [item for item in (a, b, c) if item]}
        if usage:
            feature["usage"] = usage
        if level:
            feature["criticality"] = level
        yield feature


def test_rules_agree_with_python():
    features = list(cases())
    assert len(features) > 5000
    module = json.dumps((ROOT / "extension/lib/rules.js").as_uri())
    done = subprocess.run(["node", "--input-type=module", "-e", SCRIPT % module],
                          input=json.dumps(features), text=True, capture_output=True, check=True)
    theirs = json.loads(done.stdout)
    verdicts = set()
    for feature, got in zip(features, theirs, strict=True):
        want = decide(feature)
        assert got == [derive_usage(feature), want.verdict, want.rule_id, list(want.evidence_ids)], feature
        verdicts.add(want.verdict)
    assert verdicts == {"KEEP", "SIMPLIFY", "DROP", "DEFER", None}
