#!/usr/bin/env python3
"""
Publishes a pack to GitHub and Modrinth. The Release workflow runs this; you
normally never have to.

    release.py publish <tag>            for example  ancient-cities-v1.7
    release.py publish <tag> --dry-run  build and show what would be sent
    release.py add-minecraft "26.4.2" [slug ...]
                                        list more Minecraft versions on the
                                        newest Modrinth version of each pack

Running "publish" again after something went wrong is safe: whatever is already
up is left alone and only the missing parts are sent.
"""
import hashlib, json, os, re, subprocess, sys, tempfile, time, uuid
import urllib.error, urllib.request
from pathlib import Path

import build_pack

API = os.environ.get("MODRINTH_API", "https://api.modrinth.com/v2")
AGENT = "ESMP-FUN/minecraft-refresh-collection release workflow"
EDITOR = build_pack.ROOT / "Loot-Editor.html"
MOD_LOADERS = ["fabric", "forge", "neoforge", "quilt"]
RETRY_WAITS = [2, 5, 15]


class ApiError(Exception):
    def __init__(self, code, text):
        super().__init__(f"Modrinth answered {code}: {text}")
        self.code = code


def request(method, path, body=None, content_type="application/json"):
    headers = {"User-Agent": AGENT, "Authorization": os.environ.get("MODRINTH_TOKEN", "")}
    if body is not None:
        headers["Content-Type"] = content_type
    for wait in RETRY_WAITS + [None]:
        try:
            call = urllib.request.Request(f"{API}{path}", data=body, headers=headers, method=method)
            with urllib.request.urlopen(call, timeout=120) as response:
                text = response.read()
                return json.loads(text) if text.strip() else None
        except urllib.error.HTTPError as error:
            failure = ApiError(error.code, error.read().decode("utf-8", "replace"))
            if error.code < 500 and error.code != 429:
                raise failure
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            failure = error
        # An upload may have arrived even though its answer got lost, so the
        # caller looks again before sending it a second time.
        if wait is None or method == "POST":
            raise failure
        time.sleep(wait)


def split_tag(tag):
    match = re.fullmatch(r"(.+?)-v(\d[\w.\-]*)", tag)
    if not match:
        sys.exit(f"'{tag}' is not a pack name followed by -v and a version")
    slug, version = match.groups()
    if slug not in build_pack.slugs():
        sys.exit(f"There is no pack called '{slug}'")
    meta = build_pack.read_meta(slug)
    if meta["version"] != version:
        sys.exit(f"Tag says {version}, but src/{slug}/pack.json says {meta['version']}")
    return slug, meta


def release_notes(meta):
    """The top section of the changelog, which has to be about this version."""
    text = (build_pack.ROOT / meta["folder"] / "CHANGELOG.md").read_text(encoding="utf-8")
    sections = re.split(r"^(?=## )", text, flags=re.M)[1:]
    if not sections or not re.match(rf"## v{re.escape(meta['version'])}(\s|$)", sections[0]):
        sys.exit(f"The top section of {meta['folder']}/CHANGELOG.md is not about v{meta['version']}")
    return sections[0].strip() + "\n"


def release_type(version):
    if "alpha" in version:
        return "alpha"
    return "beta" if "beta" in version or "rc" in version else "release"


def uploads(meta, files):
    """What goes to Modrinth, as (name, loaders, files) per version."""
    title = f"{meta['name']} {meta['version']}"
    if meta["kind"] == "resource":
        return [(title, ["minecraft"], files)]
    zips = [f for f in files if f.suffix == ".zip"]
    jars = [f for f in files if f.suffix == ".jar"]
    return [(f"{title} (Data Pack)", ["datapack"], zips), (f"{title} (Mod)", MOD_LOADERS, jars)]


def version_data(meta, name, loaders, files, notes):
    parts = [f"file{i}" for i in range(len(files))]
    return {
        "project_id": meta["modrinth_id"],
        "version_number": meta["version"],
        "name": name,
        "version_type": release_type(meta["version"]),
        "changelog": notes,
        "loaders": loaders,
        "game_versions": build_pack.GAME_VERSIONS,
        "dependencies": [{"project_id": project, "dependency_type": "optional"}
                         for project in meta.get("optional_dependencies", {}).values()],
        "featured": True,
        "status": "listed",
        "file_parts": parts,
        "primary_file": parts[0],
    }


def multipart(data, files):
    edge = uuid.uuid4().hex
    chunks = [f'--{edge}\r\nContent-Disposition: form-data; name="data"\r\n'
              f"Content-Type: application/json\r\n\r\n{json.dumps(data)}\r\n".encode("utf-8")]
    for part, path in zip(data["file_parts"], files):
        mime = "application/java-archive" if path.suffix == ".jar" else "application/zip"
        chunks += [f'--{edge}\r\nContent-Disposition: form-data; name="{part}"; '
                   f'filename="{path.name}"\r\nContent-Type: {mime}\r\n\r\n'.encode("utf-8"),
                   path.read_bytes(), b"\r\n"]
    chunks.append(f"--{edge}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={edge}"


def is_listed(meta, loaders):
    listed = request("GET", f"/project/{meta['modrinth_id']}/version")
    return any(v["version_number"] == meta["version"] and set(v["loaders"]) == set(loaders)
               for v in listed)


def upload_to_modrinth(meta, files, notes):
    for name, loaders, chosen in uploads(meta, files):
        body, content_type = multipart(version_data(meta, name, loaders, chosen, notes), chosen)
        for wait in RETRY_WAITS + [None]:
            if is_listed(meta, loaders):
                print(f"Modrinth: {name} is already up")
                break
            try:
                request("POST", "/version", body, content_type)
                print(f"Modrinth: uploaded {name}")
                break
            except (ApiError, OSError) as error:
                refused = isinstance(error, ApiError) and error.code < 500 and error.code != 429
                if refused or wait is None:
                    raise
                time.sleep(wait)


def git(*args):
    return subprocess.run(["git", *args], cwd=build_pack.ROOT, capture_output=True,
                          text=True, encoding="utf-8", check=True).stdout


def tidy(text):
    return text.replace("\r\n", "\n").strip()


def sync_page(meta):
    """Send modrinth-description.md, unless somebody edited the page on Modrinth itself."""
    path = f"{meta['folder']}/modrinth-description.md"
    text = (build_pack.ROOT / path).read_text(encoding="utf-8")
    live = tidy(request("GET", f"/project/{meta['modrinth_id']}")["body"])
    if live == tidy(text):
        print("Modrinth: the page is already the same")
        return
    earlier = (git("show", f"{commit}:{path}") for commit in git("log", "--format=%H", "--", path).split())
    if live and not any(tidy(old) == live for old in earlier):
        print(f"::warning::The Modrinth page of {meta['name']} was edited on Modrinth. It was left alone. "
              f"Copy those edits into '{path}' to keep the two the same.")
        return
    request("PATCH", f"/project/{meta['modrinth_id']}", json.dumps({"body": text}).encode("utf-8"))
    print("Modrinth: updated the page")


def publish_to_github(tag, meta, files, notes):
    with tempfile.TemporaryDirectory() as temp:
        sums = Path(temp) / "SHA256SUMS.txt"
        attached = files + ([EDITOR] if meta["kind"] != "resource" else [])
        sums.write_text("".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n" for f in attached))
        notes_file = Path(temp) / "notes.md"
        notes_file.write_text(notes, encoding="utf-8")
        names = [str(f) for f in attached + [sums]]
        exists = subprocess.run(["gh", "release", "view", tag], cwd=build_pack.ROOT, capture_output=True)
        if exists.returncode == 0:
            command = ["gh", "release", "upload", tag, *names, "--clobber"]
        else:
            command = ["gh", "release", "create", tag, *names,
                       "--title", f"{meta['name']} {meta['version']}", "--notes-file", str(notes_file)]
            # The loot editor's download link points at the latest release, so that
            # always has to be one that carries the editor.
            if EDITOR not in attached or release_type(meta["version"]) != "release":
                command.append("--latest=false")
        subprocess.run(command, cwd=build_pack.ROOT, check=True)


def publish(tag, dry_run):
    slug, meta = split_tag(tag)
    notes = release_notes(meta)
    files = build_pack.build(slug)
    if dry_run:
        print(notes)
        for name, loaders, chosen in uploads(meta, files):
            data = version_data(meta, name, loaders, chosen, "(the notes above)")
            print(json.dumps(data, indent=2), [f.name for f in chosen])
        return
    publish_to_github(tag, meta, files, notes)
    upload_to_modrinth(meta, files, notes)
    # The files are out by now, so a problem with the page is only worth a warning.
    try:
        sync_page(meta)
    except (ApiError, OSError) as error:
        print(f"::warning::Could not update the Modrinth page: {error}")


def add_minecraft(versions, chosen):
    unknown = set(chosen) - set(build_pack.slugs())
    if unknown:
        sys.exit(f"There is no pack called {', '.join(sorted(unknown))}")
    for slug in chosen or build_pack.slugs():
        meta = build_pack.read_meta(slug)
        listed = request("GET", f"/project/{meta['modrinth_id']}/version")
        newest = [v for v in listed if v["version_number"] == meta["version"]]
        if not newest:
            print(f"::warning::{meta['name']} {meta['version']} is not on Modrinth yet")
        for version in newest:
            missing = [v for v in versions if v not in version["game_versions"]]
            if missing:
                body = json.dumps({"game_versions": version["game_versions"] + missing})
                request("PATCH", f"/version/{version['id']}", body.encode("utf-8"))
            print(f"{version['name']}: {'added ' + ', '.join(missing) if missing else 'already listed'}")


def main(argv):
    if len(argv) >= 3 and argv[1] == "publish":
        publish(argv[2], "--dry-run" in argv)
    elif len(argv) >= 3 and argv[1] == "add-minecraft":
        add_minecraft(argv[2].replace(",", " ").split(), " ".join(argv[3:]).replace(",", " ").split())
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
