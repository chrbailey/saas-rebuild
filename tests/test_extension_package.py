"""What the extension may do, and what its zip holds."""

import io
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "extension"
MANIFEST = json.loads((EXTENSION / "manifest.json").read_text(encoding="utf-8"))
SOURCES = {p.relative_to(EXTENSION).as_posix(): p.read_text(encoding="utf-8") for p in EXTENSION.rglob("*.js")}


def test_permissions_stay_narrow():
    """Adding one is a decision for a person, not a side effect."""
    assert sorted(MANIFEST["permissions"]) == [
        "activeTab", "declarativeNetRequestWithHostAccess", "publicSuffix", "scripting", "sidePanel", "storage",
    ]
    assert MANIFEST["optional_host_permissions"] == ["https://*/*"]
    assert "host_permissions" not in MANIFEST and "content_scripts" not in MANIFEST


def test_pages_can_reach_only_anthropic():
    policy = dict(part.strip().split(" ", 1) for part in MANIFEST["content_security_policy"]["extension_pages"].split(";"))
    assert policy["default-src"] == "'none'"
    assert policy["script-src"] == "'self'"
    assert policy["connect-src"] == "'self' https://api.anthropic.com"
    for name, text in SOURCES.items():
        hosts = set(re.findall(r"https://([a-z0-9.-]+)", text)) - {"api.anthropic.com", "x.invalid"}  # .invalid never resolves
        assert not hosts, f"{name}: {hosts}"


def test_page_code_never_reads_typing_or_stored_secrets():
    listeners = set(re.findall(r'addEventListener\("(\w+)"', SOURCES["content/recorder.js"]))
    assert listeners == {"click", "currententrychange", "visibilitychange", "load"}
    for name in ("content/recorder.js", "lib/extract.js"):
        assert not re.search(r"document\.cookie|localStorage|sessionStorage|indexedDB|clipboard", SOURCES[name]), name


def test_no_code_is_built_from_text():
    for name, text in SOURCES.items():
        assert not re.search(r"\beval\(|new Function|import\(", text), name


def test_each_button_of_the_panel_has_one_action_of_its_own():
    # Two actions with one name are valid JavaScript, and the second silently replaces the first.
    source = SOURCES["panel.js"]
    body = source[source.index("const actions = {"):]
    actions = re.findall(r'^  (?:async )?"?([\w-]+)"?\(', body[:body.index("\n};\n")], re.M)
    assert len(actions) == len(set(actions))
    assert set(actions) == set(re.findall(r'(?:button|risky)\("([\w-]+)"', source))


def test_nothing_that_ships_asks_for_money():
    shipped = [p for folder in (EXTENSION, ROOT / "skills/saas-rebuild") for p in folder.rglob("*") if p.suffix in {".js", ".html", ".json", ".md", ".py"}]
    assert len(shipped) > 50
    asks = [str(p.relative_to(ROOT)) for p in shipped if p.name == "offer.json" or re.search(r"buy\.stripe\.com|Book the review", p.read_text(encoding="utf-8"))]
    assert asks == []


def test_zip_is_reproducible_and_complete(tmp_path):
    built = []
    for name in ("one.zip", "two.zip"):
        subprocess.run([sys.executable, "scripts/package_extension.py", str(tmp_path / name)], cwd=ROOT, check=True, capture_output=True)
        built.append((tmp_path / name).read_bytes())
    assert built[0] == built[1]
    names = zipfile.ZipFile(io.BytesIO(built[0])).namelist()
    assert "manifest.json" in names and "README.md" not in names
    for wanted in [MANIFEST["background"]["service_worker"], MANIFEST["side_panel"]["default_path"], *MANIFEST["icons"].values()]:
        assert wanted in names
