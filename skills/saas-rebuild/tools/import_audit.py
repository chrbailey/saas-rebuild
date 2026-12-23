#!/usr/bin/env python3
"""Load a usage audit from the browser extension into a run directory.

Standard library only. The extension's verdicts are not taken on trust: every
usage and verdict is worked out again by tools/rules, and a file that disagrees
is refused. Files that already exist are never overwritten.

    python import_audit.py <audit.json> <run-dir>

Writes teardown.json, autopilot.json, feature-inventory.json, and, when the
administrator answered any questions, interviews.jsonl. render_status.py,
build_spec.py, and a full teardown can continue from there.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from rules.derive import derive_usage
from rules.matrix import decide

VERSION = "0.13.0"
ACTOR = "usage-audit-extension"
# The extension offers three answers and stores no other words with them.
ANSWERS = {
    "critical": "Work stops without it.",
    "important": "Work slows without it but does not stop.",
    "none": "Nobody needs it.",
}


class ImportRefused(ValueError):
    """The file is not an audit this tool can load."""


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "app"


def check_features(features: Any) -> list[dict[str, Any]]:
    if not isinstance(features, list) or not all(isinstance(f, dict) for f in features):
        raise ImportRefused("feature_inventory is not a list of features")
    for feature in features:
        name = feature.get("id", "?")
        if derive_usage(feature) != feature.get("usage"):
            raise ImportRefused(f"{name}: the evidence does not support usage {feature.get('usage')!r}")
        verdict = feature.get("verdict")
        if verdict and decide(feature).verdict != verdict:
            raise ImportRefused(f"{name}: the rules do not give verdict {verdict!r}")
    return features


def check_interviews(rows: Any, features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Accept only the statements the extension itself writes, one for each answered feature."""
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ImportRefused("interviews is not a list of answers")
    by_id = {feature.get("id"): feature for feature in features}
    for row in rows:
        feature = by_id.get(row.get("feature_id"), {})
        at = row.get("session", {}).get("collected_at") if isinstance(row.get("session"), dict) else None
        if not isinstance(at, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", at) or row != {
            "schema_version": VERSION, "statement_id": f"st-{feature.get('id')}",
            "session": {"session_id": "usage-audit", "channel": "live", "collected_at": at, "collected_by": "administrator"},
            "respondent": {"respondent_id": "r-01", "role": "administrator", "user_group": "administrators"},
            "consent": {"recorded": True, "scopes": ["teardown"]},
            "topic": "keep", "text": ANSWERS.get(feature.get("criticality")), "verbatim": False, "sensitivity": "internal",
            "feature_id": feature.get("id"), "linked_by": "analyst",
        }:
            raise ImportRefused(f"interviews: the answer for {row.get('feature_id')!r} does not match its feature")
    return rows


def run_files(audit: dict[str, Any]) -> dict[str, Any]:
    if audit.get("type") != "saas-rebuild/usage-audit" or audit.get("version") != 1:
        raise ImportRefused("this is not a usage audit file")
    if audit.get("schema_version") != VERSION:
        raise ImportRefused(f"this audit uses schema {audit.get('schema_version')}, not {VERSION}")
    features = check_features(audit.get("feature_inventory"))
    app, scan = audit["app"], audit["scan"]
    slug = slugify(app["name"])
    finished = scan["finished_at"]
    done = scan["status"] == "done"
    needs = [f"Say whether work would stop without {f['name']}." for f in features
             if f["usage"] not in ("unknown", "never") and f["kind"] != "setting" and not f.get("criticality")]
    needs += ["Check the vendor's terms and your contract dates before replacing or cancelling anything.",
              "Save a copy of the data before cancelling; the browser audit exports none."]
    if scan.get("menus_without_address"):
        needs.append(f"{len(scan['menus_without_address'])} menus have no address and were not opened.")
    teardown = {
        "schema_version": VERSION, "teardown_id": f"{slug}-usage-audit",
        "app": {"name": app["name"], "slug": slug, "url": f"https://{app['host']}", "methodology": "live-tenant"},
        "started_at": scan["started_at"], "updated_at": audit["created_at"], "phase": 1, "status": "in-progress",
        "data_boundary": {
            "model_boundary": "local", "connector_boundary": "local", "artifact_root": ".",
            "allowed_data_classes": ["public", "internal"], "approved_by": "administrator", "approved_at": scan["started_at"],
            "notes": "Read in the administrator's own browser. No model read the pages.",
        },
        "preflight": [
            {"id": "authorization", "status": "ready", "owner": "administrator", "evidence": "Confirmed in the extension before the scan."},
            {"id": "browser-automation", "status": "ready", "owner": "administrator", "evidence": "The administrator approved this site in the browser."},
            {"id": "vendor-terms", "status": "pending", "owner": "administrator"},
            {"id": "contracts", "status": "pending", "owner": "administrator"},
            {"id": "volatile-logs", "status": "pending", "owner": "administrator"},
        ],
        "artifacts": {"feature_inventory": "feature-inventory.json", "pairs": "pairs.jsonl"},
        "extraction": [], "decisions": [],
        "action_log": [{"at": scan["started_at"], "actor": ACTOR, "action": f"Opened {scan['pages_opened']} pages and read counts and dates.",
                        "target": app["host"], "effect": "remote-read"}],
    }
    autopilot = {
        "schema_version": VERSION, "mode": "autopilot", "updated_at": audit["created_at"], "access_level": "admin",
        "role": {"name": "administrator", "source": "Stated by the person who ran the audit.", "can": [], "cannot": []},
        "gates": {"login": "done", "data_boundary": "approved"},
        "steps": [
            {"id": "scan", "label": "Scan the app", "status": "done" if done else "blocked", "detail": f"{scan['pages_opened']} pages opened"},
            {"id": "count", "label": "Count real use", "status": "done" if audit.get("counted_people") else "skipped"},
            {"id": "export", "label": "Save the data", "status": "pending"},
        ],
        "now": "The browser audit is loaded." if done else "The browser audit is loaded, but its scan stopped early.",
        "needs_you": needs,
    }
    files = {"teardown.json": teardown, "autopilot.json": autopilot, "feature-inventory.json": features}
    if audit.get("interviews"):
        files["interviews.jsonl"] = check_interviews(audit["interviews"], features)
    return files


def write_run(audit: dict[str, Any], run_dir: Path) -> list[Path]:
    files = run_files(audit)
    taken = [name for name in files if (run_dir / name).exists()]
    if taken:
        raise ImportRefused(f"{run_dir} already holds {', '.join(taken)}")
    run_dir.mkdir(parents=True, exist_ok=True)
    for name, value in files.items():
        text = "".join(json.dumps(row) + "\n" for row in value) if name.endswith(".jsonl") else json.dumps(value, indent=1) + "\n"
        (run_dir / name).write_text(text, encoding="utf-8")
    return [run_dir / name for name in files]


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: python import_audit.py <audit.json> <run-dir>", file=sys.stderr)
        return 2
    try:
        audit = json.loads(Path(sys.argv[1]).expanduser().read_text(encoding="utf-8"))
        if not isinstance(audit, dict):
            raise ImportRefused("this is not a usage audit file")
        written = write_run(audit, Path(sys.argv[2]).expanduser())
    except (ImportRefused, OSError) as error:
        print(f"not loaded: {error}", file=sys.stderr)
        return 1
    except (AttributeError, KeyError, TypeError, ValueError) as error:
        # Not text, not JSON, or a part of it is missing or of the wrong shape.
        print(f"not loaded: this file is damaged or was changed ({type(error).__name__}: {error})", file=sys.stderr)
        return 1
    for path in written:
        print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
