#!/usr/bin/env python3
"""
Puts the loot editor together from tools/editor/ into one file, Loot-Editor.html.

    tools/build_editor.py           make the file
    tools/build_editor.py --check   only complain if the file is out of date
"""
import json, sys
from pathlib import Path

import build_pack

PARTS = Path(__file__).with_name("editor")
TARGET = build_pack.ROOT / "Loot-Editor.html"


def build():
    read = lambda name: (PARTS / name).read_text(encoding="utf-8")
    known = json.loads(Path(__file__).with_name("items.json").read_text(encoding="utf-8"))
    known["versions"] = build_pack.DATA_FORMATS
    page = read("page.html")
    for name, text in {
        "style.css": read("style.css"),
        "known": json.dumps(known, ensure_ascii=False, separators=(",", ":")),
        "core.js": read("core.js"),
        "page.js": read("page.js"),
    }.items():
        page = page.replace(f"{{{{{name}}}}}", text.strip())
    return page


def main(argv):
    page = build()
    if "--check" in argv:
        if not TARGET.is_file() or TARGET.read_text(encoding="utf-8") != page:
            sys.exit("Loot-Editor.html is out of date, run tools/build_editor.py")
        print("Loot-Editor.html is up to date.")
        return
    TARGET.write_text(page, encoding="utf-8")
    print(f"{TARGET.name}: {TARGET.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv)
