#!/usr/bin/env python3
"""Validate every XML part in generated DOCX/XLSX packages using stdlib readers."""
from __future__ import annotations

import sys
import zipfile
from pathlib import Path
from xml.dom import minidom


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: validate-canvas-xml.py FILE...", file=sys.stderr)
        return 2
    failed = False
    for raw in sys.argv[1:]:
        path = Path(raw)
        try:
            count = 0
            with zipfile.ZipFile(path) as package:
                for name in package.namelist():
                    if name.endswith((".xml", ".rels")):
                        minidom.parseString(package.read(name))
                        count += 1
            print(f"PASS python-xml {path.name}: {count} XML parts parsed")
        except Exception as error:  # validation tool must report the exact failed file
            failed = True
            print(f"FAIL python-xml {path.name}: {type(error).__name__}: {error}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
