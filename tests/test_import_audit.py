"""An audit from the extension must load into the existing tools, or be refused."""

import copy
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/saas-rebuild"
sys.path.insert(0, str(SKILL / "tools"))

import build_spec  # noqa: E402
import import_audit  # noqa: E402
import render_status  # noqa: E402

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")

MAKE = """
const base = %s;
const { buildAudit } = await import(base + "extension/lib/evidence.js");
const { makeBundle, toCsv } = await import(base + "extension/lib/bundle.js");
const { mergeUsage } = await import(base + "extension/lib/recording.js");
const { NOW, dates, lastRun, list, page, scanOf } = await import(base + "tests/extension/helpers.mjs");
const quotes = page("Quotes", "/quotes", { tables: [list(0, 0)], empty: true });
const scan = scanOf([
  page("Invoices", "/invoices", { group: "Sales", actions: ["Create invoice"], tables: [list(1204, 25, dates("2026-12-22", "2026-11-30", 18))] }), quotes,
  page("Old quotes", "/quotes/old", { tables: [list(40, 25, dates("2023-01-02", "2022-01-01", 20))] }),
  page("Workflows", "/workflows", { tables: [list(12, 12, lastRun(3, 9, "2026-12-20"))] }), page("Forecast", "/forecast", { status: "locked" }),
  page("Reports", "/reports"), page("Users", "/settings/users", { tables: [list(5, 5, lastRun(4, 1, "2026-12-20"))] }), page("=Tasks", "/tasks", { status: "denied" }),
]);
const usage = mergeUsage([{ code: "aaaaaaaa", role: "Finance", from: "2026-12-01", to: "2026-12-21", screens: { "/reports": { opens: 3, days: ["2026-12-02"], actions: {} } } }]);
const audit = buildAudit({ scan, usage, answers: { "/invoices": "stops", "/quotes": "fine", "/workflows": "slows" }, now: NOW });
console.log(JSON.stringify({ bundle: makeBundle({ scan, usage, audit, now: NOW }), csv: toCsv(audit) }));
"""


@pytest.fixture(scope="module")
def made():
    script = MAKE % json.dumps(ROOT.as_uri() + "/")
    done = subprocess.run(["node", "--input-type=module", "-e", script], text=True, capture_output=True)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def schema(name):
    return Draft202012Validator(json.loads((SKILL / "templates" / f"{name}.schema.json").read_text()))


def test_every_file_meets_its_contract_and_the_tools_run(made, tmp_path):
    import_audit.write_run(made["bundle"], tmp_path)
    features = json.loads((tmp_path / "feature-inventory.json").read_text())
    assert len(features) == 8
    for feature in features:
        schema("feature-inventory").validate(feature)
    schema("teardown-state").validate(json.loads((tmp_path / "teardown.json").read_text()))
    schema("autopilot-run").validate(json.loads((tmp_path / "autopilot.json").read_text()))
    statements = [json.loads(line) for line in (tmp_path / "interviews.jsonl").read_text().splitlines()]
    for statement in statements:
        schema("interviews").validate(statement)
    assert len(statements) == 3
    spec = build_spec.build(tmp_path)
    assert {b["name"]: b["decision"] for b in spec["build"]} == {"Invoices": "KEEP", "Workflows": "needs-owner", "Reports": "needs-owner"}
    assert [d["name"] for d in spec["do_not_build"]] == ["Quotes"]
    assert "Old quotes" in {u["name"] for u in spec["undecided"]}
    assert "Invoices" in render_status.render(tmp_path)


def test_evidence_ids_are_unique(made):
    ids = [c["evidence_id"] for f in made["bundle"]["feature_inventory"] for c in f["evidence"]]
    assert len(ids) == len(set(ids))


@pytest.mark.parametrize("change", [
    lambda b: b.update(type="something-else"),
    lambda b: b.update(schema_version="0.1.0"),
    lambda b: b["feature_inventory"][5].update(usage="never", unused_reason="unknown"),
    lambda b: b["feature_inventory"][2].update(verdict="DROP"),
    lambda b: b.update(interviews="Work stops without it."),
    lambda b: b["interviews"][0].update(text="Jane Smith says keep it."),
    lambda b: b["interviews"][0].update(feature_id="no-such-feature"),
    lambda b: b["interviews"][0]["session"].update(collected_by="Jane Smith"),
])
def test_a_changed_file_is_refused(made, tmp_path, change):
    bundle = copy.deepcopy(made["bundle"])
    change(bundle)
    with pytest.raises(import_audit.ImportRefused):
        import_audit.write_run(bundle, tmp_path / "run")
    assert not (tmp_path / "run").exists()


def test_an_existing_run_is_never_overwritten(made, tmp_path):
    (tmp_path / "teardown.json").write_text("{}")
    with pytest.raises(import_audit.ImportRefused):
        import_audit.write_run(made["bundle"], tmp_path)
    assert (tmp_path / "teardown.json").read_text() == "{}"


def test_csv_cells_cannot_run_as_formulas(made):
    lines = made["csv"].lstrip("\ufeff").splitlines()
    assert len(lines) == 9
    assert not any(line.startswith(("=", "+", "-", "@")) for line in lines)


@pytest.mark.parametrize("content", [
    b"\xff\xfe\x00not text", b"[1, 2]", b"{", b'{"type": "saas-rebuild/usage-audit", "version": 1, "schema_version": "0.13.0", "feature_inventory": []}',
    b'{"type": "saas-rebuild/usage-audit", "version": 1, "schema_version": "0.13.0", "feature_inventory": [{"id": "a", "evidence": "x"}]}',
])
def test_a_damaged_file_gets_a_plain_message(tmp_path, content):
    (tmp_path / "audit.json").write_bytes(content)
    done = subprocess.run([sys.executable, str(SKILL / "tools/import_audit.py"), str(tmp_path / "audit.json"), str(tmp_path / "run")], text=True, capture_output=True)
    assert done.returncode == 1
    assert done.stderr.startswith("not loaded: ") and "Traceback" not in done.stderr
    assert not (tmp_path / "run").exists()
