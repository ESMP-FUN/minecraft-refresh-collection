#!/usr/bin/env python3
"""
Pack builder for the refresh collection.

Turns each unpacked pack under  src/<slug>/  into the two files that ship:
  <folder>/<slug>-v<version>-mc<mcver>.zip   the plain data pack
  <folder>/<slug>-v<version>-mc<mcver>.jar   the same payload plus loader metadata
A pack can also list "variants" in pack.json: each one is a second .zip, named
<slug>-<variant>-v<version>-mc<mcver>.zip, made of the pack with the files in
src/<slug>/.variants/<variant>/ laid over it and the files in "drop" left out.

pack.json is the only place a version, name or description is written down. The
Fabric, Quilt, Forge and NeoForge files inside the .jar are made from it.

Run with no arguments to build everything, or name one or more slugs.
"""
import json, sys, zipfile
from pathlib import Path

import convert_26_3

# The newest Minecraft the packs are made for. It ends up in the file names.
MC_VERSION = "26.4"
# Every Minecraft version the packs run on, as listed on Modrinth.
GAME_VERSIONS = ["26.1", "26.1.1", "26.1.2", "26.2", "26.3", "26.4", "26.4.1"]

# The data pack format of each Minecraft version that added items or changed how
# packs are written. The newest one has to be last.
DATA_FORMATS = {"26.1": 101, "26.2": 107, "26.3": 121, "26.4": 129}

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"

# Never ends up inside a built archive.
EXCLUDE_NAMES = {".variants", "pack.json", ".gitkeep", ".DS_Store", "Thumbs.db"}
EXCLUDE_SUFFIXES = {".bbmodel"}  # working files, never part of a shipped pack


def slugs():
    return sorted(p.name for p in SRC.iterdir() if (p / "pack.json").is_file())


def read_meta(slug):
    return json.loads((SRC / slug / "pack.json").read_text(encoding="utf-8"))


def payload_files(pack_dir):
    """Every shippable file in the pack, as (absolute path, archive path)."""
    for path in sorted(pack_dir.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(pack_dir)
        if any(part in EXCLUDE_NAMES for part in rel.parts):
            continue
        if path.suffix in EXCLUDE_SUFFIXES:
            continue
        yield path, rel.as_posix()


def loader_files(meta):
    """The mod loader files for the .jar, as {archive path: text}."""
    page = f"https://modrinth.com/datapack/{meta['slug']}"
    updates = f"https://api.modrinth.com/updates/{meta['modrinth_id']}/forge_updates.json"
    licence = "LicenseRef-All-Rights-Reserved"

    fabric = {
        "schemaVersion": 1,
        "id": meta["mod_id"],
        "version": meta["version"],
        "name": meta["name"],
        "description": meta["description"],
        "authors": ["darkstarworks"],
        "contact": {"homepage": page},
        "license": licence,
        "icon": "pack.png",
        "environment": "*",
        "depends": {"fabric-resource-loader-v1": "*"},
    }
    # Quilt has no resource loader of its own on 26.x, so it uses Fabric API's.
    quilt = {
        "schema_version": 1,
        "quilt_loader": {
            "group": "com.modrinth",
            "id": meta["mod_id"],
            "version": meta["version"],
            "metadata": {
                "name": meta["name"],
                "description": meta["description"],
                "contributors": {"darkstarworks": "Owner"},
                "contact": {"homepage": page},
                "icon": "pack.png",
            },
            "intermediate_mappings": "net.fabricmc:intermediary",
            "depends": [{"id": "fabric-resource-loader-v1", "versions": "*"}],
        },
    }

    def toml(language, language_version, update_url):
        quote = lambda text: json.dumps(text, ensure_ascii=False)
        return "\n".join([
            f"modLoader = {quote(language)}",
            f"loaderVersion = {quote(language_version)}",
            f"license = {quote(licence)}",
            "showAsResourcePack = false",
            "",
            "[[mods]]",
            f"modId = {quote(meta['mod_id'])}",
            f"version = {quote(meta['version'])}",
            f"displayName = {quote(meta['name'])}",
            f"description = {quote(meta['description'])}",
            'logoFile = "pack.png"',
            f"updateJSONURL = {quote(update_url)}",
            'credits = "Original pack by lukidonu"',
            'authors = "darkstarworks"',
            f"displayURL = {quote(page)}",
            "",
        ])

    return {
        "fabric.mod.json": json.dumps(fabric, indent=2, ensure_ascii=False) + "\n",
        "quilt.mod.json": json.dumps(quilt, indent=2, ensure_ascii=False) + "\n",
        "META-INF/mods.toml": toml("lowcodefml", "[40,)", updates),
        # NeoForge dropped lowcodefml; its javafml also loads mods without code.
        "META-INF/neoforge.mods.toml": toml("javafml", "[1,)", updates + "?neoforge=only"),
    }


def write_archive(target, entries):
    """Write (path or text, archive path) pairs; the same input gives the same file."""
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for source, name in entries:
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            data = source.encode("utf-8") if isinstance(source, str) else source.read_bytes()
            zf.writestr(info, data, compresslevel=9)
    return target


def variant_files(pack_dir, slug, name, spec, payload):
    files = {arc: source for source, arc in payload}
    for arc in spec.get("drop", []):
        if files.pop(arc, None) is None:
            sys.exit(f"{slug} {name}: nothing to drop at {arc}")
    files.update({arc: source for source, arc in payload_files(pack_dir / ".variants" / name)})
    return [(source, arc) for arc, source in sorted(files.items())]


def build(slug, out_root=ROOT):
    """Build one pack. Returns the files made, the main one first."""
    pack_dir = SRC / slug
    meta = read_meta(slug)
    convert_26_3.generate(pack_dir)
    out_dir = out_root / meta["folder"]
    ending = f"v{meta['version']}-mc{MC_VERSION}"

    payload = list(payload_files(pack_dir))
    built = [write_archive(out_dir / f"{slug}-{ending}.zip", payload)]
    for name, spec in meta.get("variants", {}).items():
        files = variant_files(pack_dir, slug, name, spec, payload)
        built.append(write_archive(out_dir / f"{slug}-{name}-{ending}.zip", files))

    # A resource pack has no loader wrapper; the .zip is the whole product.
    if meta["kind"] != "resource":
        extra = [(text, name) for name, text in loader_files(meta).items()]
        built.append(write_archive(out_dir / f"{slug}-{ending}.jar", payload + extra))
    return built


def main(argv):
    for slug in argv[1:] or slugs():
        for path in build(slug):
            print(f"{slug}: {path.name} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv)
