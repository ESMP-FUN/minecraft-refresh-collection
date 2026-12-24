#!/usr/bin/env python3
"""
Adds the items of a new Minecraft version to items.json.

    tools/update_items.py 26.5 ~/.minecraft/versions/26.5/26.5.jar

Items that are already listed keep the version they first appeared in. Add the
new version to DATA_FORMATS in build_pack.py first, then run build_editor.py.
"""
import json, sys, zipfile
from collections import Counter
from pathlib import Path

import build_pack

LIST = Path(__file__).with_name("items.json")
ITEM_FOLDER = "assets/minecraft/items/"
POTION_NAME = "item.minecraft.potion.effect."


def title(item):
    return item.replace("_", " ").title()


def main(argv):
    if len(argv) != 3 or argv[1] not in build_pack.DATA_FORMATS:
        sys.exit(__doc__)
    version = argv[1]
    known = json.loads(LIST.read_text(encoding="utf-8"))
    with zipfile.ZipFile(argv[2]) as jar:
        lang = json.loads(jar.read("assets/minecraft/lang/en_us.json"))
        items = [n[len(ITEM_FOLDER):-5] for n in jar.namelist()
                 if n.startswith(ITEM_FOLDER) and n.endswith(".json")]

    names = {i: lang.get(f"item.minecraft.{i}") or lang.get(f"block.minecraft.{i}") or title(i) for i in items}
    shared = Counter(names.values())
    added = 0
    for item in items:
        added += item not in known["items"]
        since = known["items"].get(item, [version])[0]
        # All music discs are called "Music Disc" in the game, so tell them apart.
        known["items"][item] = [since, title(item) if shared[names[item]] > 1 else names[item]]
    for key, name in lang.items():
        potion = key[len(POTION_NAME):]
        if key.startswith(POTION_NAME) and potion != "empty":
            known["potions"].setdefault(potion, [version, name])

    known = {part: dict(sorted(entries.items())) for part, entries in known.items()}
    LIST.write_text(json.dumps(known, indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{added} new items, {len(known['items'])} in total")


if __name__ == "__main__":
    main(sys.argv)
