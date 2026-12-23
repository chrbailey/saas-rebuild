#!/usr/bin/env python3
"""Build a byte-reproducible zip of the Chrome extension.

    python scripts/package_extension.py <output.zip>

manifest.json sits at the top of the archive, which is what both "Load
unpacked" (after unzipping) and the Chrome Web Store expect. Only git-tracked
files go in, and the README stays out.
"""

from __future__ import annotations

import io
from pathlib import Path
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))

from package_skills import ROOT, ZIP_TIMESTAMP, source_files

EXTENSION = ROOT / "extension"


def extension_bytes() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as archive:
        for path in source_files(EXTENSION):
            name = path.relative_to(EXTENSION).as_posix()
            if name == "README.md":
                continue
            info = zipfile.ZipInfo(name, ZIP_TIMESTAMP)
            info.create_system = 3
            info.external_attr = 0o644 << 16
            archive.writestr(info, path.read_bytes())
    return buffer.getvalue()


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].endswith(".zip"):
        print("usage: python scripts/package_extension.py <output.zip>", file=sys.stderr)
        return 2
    target = Path(sys.argv[1]).expanduser()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(extension_bytes())
    print(target)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
