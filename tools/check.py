#!/usr/bin/env python3
"""
Looks for mistakes in the packs before they ship. Prints every problem found and
stops with an error if there are any.

    tools/check.py                         check everything
    tools/check.py --archives              also check that the committed .zip and
                                           .jar files match the sources
"""
import json, re, sys, tempfile, zipfile
from pathlib import Path

import build_pack, convert_26_3

ITEMS = json.loads((Path(__file__).parent / "items.json").read_text(encoding="utf-8"))["items"]
# The oldest Minecraft each part of a pack is read by.
FIRST_VERSION = {"data": "26.1", "v26_3": "26.3", "v26_4": "26.4"}
ORDER = list(build_pack.DATA_FORMATS)

problems = []


def problem(where, text):
    problems.append(f"{where}: {text}")


def load_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        problem(path.relative_to(build_pack.ROOT), f"not valid JSON ({error})")
        return None


def item_names(obj):
    """Every item a loot table hands out, however deep it is nested."""
    if isinstance(obj, list):
        for value in obj:
            yield from item_names(value)
    elif isinstance(obj, dict):
        if obj.get("type") == "minecraft:item" and "name" in obj:
            yield obj["name"]
        for value in obj.values():
            yield from item_names(value)


def check_json(pack_dir):
    for path in sorted(pack_dir.rglob("*")):
        if path.suffix in (".json", ".jem", ".jpm", ".mcmeta"):
            data = load_json(path)
            if data is not None and "/loot_table/" in path.as_posix():
                check_items(path, path.relative_to(pack_dir).parts[0], data)


def check_items(path, part, data):
    oldest = FIRST_VERSION.get(part)
    where = path.relative_to(build_pack.ROOT)
    if oldest is None:
        problem(where, f"tools/check.py does not know which version {part} is for")
        return
    for name in sorted(set(item_names(data))):
        namespace, _, short = name.rpartition(":")
        if namespace not in ("", "minecraft"):
            continue
        if short not in ITEMS:
            problem(where, f"{name} is not a Minecraft item")
            continue
        since = ITEMS[short][0]
        if ORDER.index(since) > ORDER.index(oldest):
            problem(where, f"{name} only exists since {since}, but {oldest} reads this file too")


def check_overlay(slug, pack_dir):
    """The v26_3 folder has to be exactly what the converter makes of the base."""
    folder = pack_dir / convert_26_3.OVERLAY

    def snapshot():
        return {p: p.read_bytes() for p in folder.rglob("*.json")}

    before = snapshot()
    convert_26_3.generate(pack_dir)
    if snapshot() != before:
        problem(f"src/{slug}/{convert_26_3.OVERLAY}", "was out of date and has been rebuilt, commit it")


def check_overlay_list(slug, pack_dir):
    meta = load_json(pack_dir / "pack.mcmeta") or {}
    listed = [e["directory"] for e in meta.get("overlays", {}).get("entries", [])]
    present = sorted(p.name for p in pack_dir.glob("v26_*") if any(p.rglob("*.json")))
    if sorted(listed) != present:
        problem(f"src/{slug}/pack.mcmeta", f"lists the overlays {listed}, but the folders are {present}")


def picture_missing(assets, ref):
    path = assets / ref
    return not (path if path.suffix else path.with_suffix(".png")).is_file()


def check_models(assets):
    """Every picture and model that a rule or a model asks for has to be there."""
    where = lambda path: path.relative_to(build_pack.ROOT)
    for path in sorted(assets.glob("optifine/cem/*.jem")):
        model = load_json(path) or {}
        for ref in [model.get("texture")] + [m.get("texture") for m in model.get("models", [])]:
            if ref and picture_missing(assets, ref):
                problem(where(path), f"uses the picture {ref}, which is missing")

    for path in sorted(assets.glob("optifine/**/*.properties")):
        rules = re.findall(r"^(models|skins|textures)\.\d+=(.+)$", path.read_text(encoding="utf-8"), re.M)
        for kind, value in rules:
            suffix = ".jem" if kind == "models" else ".png"
            for number in value.split():
                target = path.with_name(f"{path.stem}{number}{suffix}")
                if number == "1" or target.is_file():
                    continue
                if path.stem == "slime_outer" and kind == "skins":
                    continue  # the outer layer is drawn with slime.png, so these are never asked for
                problem(where(path), f"asks for {target.name}, which is missing")

    # A numbered model that no rule picks never shows up in the game.
    for path in sorted(assets.glob("optifine/cem/*.properties")):
        used = set(" ".join(re.findall(r"^models\.\d+=(.+)$", path.read_text(encoding="utf-8"), re.M)).split())
        for model in sorted(path.parent.glob(f"{path.stem}*.jem")):
            number = model.stem[len(path.stem):]
            if number.isdigit() and number not in used:
                problem(where(model), "is in the pack, but no rule ever uses it")


def check_changelog(slug, meta):
    path = build_pack.ROOT / meta["folder"] / "CHANGELOG.md"
    heading = next((l for l in path.read_text(encoding="utf-8").splitlines() if l.startswith("## ")), "")
    if not re.match(rf"## v{re.escape(meta['version'])}(\s|$)", heading):
        problem(path.relative_to(build_pack.ROOT),
                f"starts with \"{heading}\", but src/{slug}/pack.json says {meta['version']}")


def check_meta(slug, meta):
    needed = ["slug", "folder", "name", "description", "version", "modrinth_id", "kind"]
    if meta.get("kind") != "resource":
        needed.append("mod_id")
    for key in needed:
        if not meta.get(key):
            problem(f"src/{slug}/pack.json", f"has no \"{key}\"")
    if meta.get("slug") != slug:
        problem(f"src/{slug}/pack.json", "has a slug that is not the name of its folder")


def check_shared_keys():
    """Strongholds and Woodland Mansions replace the same two files, so they must agree."""
    for name in ("trial_key.json", "ominous_trial_key.json"):
        files = [build_pack.SRC / slug / "assets/minecraft/items" / name
                 for slug in ("strongholds", "woodland-mansions")]
        if files[0].read_bytes() != files[1].read_bytes():
            problem(name, "differs between strongholds and woodland-mansions, "
                          "so one pack would hide the other's keys")


def archive_contents(path):
    with zipfile.ZipFile(path) as zf:
        return {name: zf.read(name) for name in zf.namelist()}


def check_archives(slug):
    with tempfile.TemporaryDirectory() as temp:
        for fresh in build_pack.build(slug, Path(temp)):
            committed = build_pack.ROOT / fresh.relative_to(temp)
            if not committed.is_file():
                problem(fresh.name, "has not been built, run tools/build_pack.py")
            elif archive_contents(committed) != archive_contents(fresh):
                problem(fresh.name, "is out of date, run tools/build_pack.py")


def main(argv):
    archives = "--archives" in argv
    for slug in build_pack.slugs():
        pack_dir = build_pack.SRC / slug
        meta = build_pack.read_meta(slug)
        check_meta(slug, meta)
        check_json(pack_dir)
        if (pack_dir / "data").is_dir():
            check_overlay(slug, pack_dir)
            check_overlay_list(slug, pack_dir)
        if (pack_dir / "assets/minecraft").is_dir():
            check_models(pack_dir / "assets/minecraft")
        check_changelog(slug, meta)
        if archives:
            check_archives(slug)
    check_shared_keys()

    for text in problems:
        print(f"- {text}")
    print(f"{len(problems)} problem(s) found." if problems else "All packs look good.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
