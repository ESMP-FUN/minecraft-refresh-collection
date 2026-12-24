# Minecraft Refresh Collection

Data packs and resource packs that were abandoned by their author, fixed up and
kept working on current Minecraft. Every download works on 26.1
up to and including 26.4.1.

The originals were made by [lukidonu](https://modrinth.com/user/lukidonu), who
[stopped working on all of them](https://www.curseforge.com/members/lukidon/projects)
("Projects are discontinued #RIP"). I tried to get in touch and never heard back.
By now I've added more to these packs than was in them to begin with.

**Are you lukidonu?** Mail me at darkstarworks@gmail.com. I'll hand a project
back or take it down if you ask.

## Data packs

These change the structures in your world.

| Pack | What you get |
|---|---|
| [Crazy Chambers](./crazy%20chambers) | Bigger Trial Chambers with more variety |
| [Woodland Mansions](./woodland%20mansions) | Larger, rebuilt Woodland Mansions |
| [Grand Capitals](./grand%20capitals) | Rebuilt villages and illager structures |
| [Strongholds](./strongholds) | Bigger, more dangerous Strongholds |
| [Ancient Cities](./ancient%20cities) | New Ancient Cities to get lost in |

Each folder has the same pack in two forms:

* The `.zip` goes in your world's `datapacks` folder.
* The `.jar` goes in your `mods` folder, for Fabric, Forge, NeoForge or Quilt.
  There's no code in it, only the data pack.

Use one or the other, not both.

Strongholds and Woodland Mansions have their own keys. If you use the `.zip`, put
a second copy in your `resourcepacks` folder and turn it on in **Options >
Resource Packs**, or the keys will look like normal trial keys. The `.jar` has the
pictures built in.

## Resource packs

These change how mobs look. Put the `.zip` in your `resourcepacks` folder and
turn it on in **Options > Resource Packs**.

| Pack | What you get | Needs |
|---|---|---|
| [Boss Refreshed](./boss%20refreshed) | New Ender Dragon, Wither, Warden and Elder Guardian | Nothing, but the new body shapes only show with EMF or OptiFine |
| [Mobs Refreshed](./mobs%20refreshed) | New looks for the hostile mobs | EMF or OptiFine |
| [Golems Refreshed](./golems%20refreshed) | 30 Iron and Snow Golems, by biome and by name tag | EMF with ETF, or OptiFine |

EMF is Entity Model Features and ETF is Entity Texture Features, both for Fabric
and NeoForge. Without them (or OptiFine), many of the mobs and golems look
scrambled, because their skins are drawn for a different body.

Mobs Refreshed has two downloads:

* `mobs-refreshed-v...zip` if you use the Fresh Animations pack. Put Mobs
  Refreshed above it in the list.
* `mobs-refreshed-no-fa-v...zip` if you don't.

## Change the loot

Open the **[Loot Editor](https://esmp-fun.github.io/minecraft-refresh-collection/)**
in your browser, on Windows, Linux or Mac. There's nothing to install, and your
pack never leaves your computer.

Rather have it without internet? Download
[Loot-Editor.html](https://github.com/ESMP-FUN/minecraft-refresh-collection/releases/latest/download/Loot-Editor.html)
and double-click it.

1. Open the `.zip` or `.jar` of a data pack in it.
2. Pick a chest, barrel, pot or vault on the left.
3. Change how common an item is, how many you get, or how full the container is.
   Add items or take them out.
4. Save, and use the saved pack in place of the old one.

Keep the pack you saved. When a new version comes out, open that new version and
choose **Import Old Edits**.

Containers nobody has opened yet get the new loot. Ones that were already opened
stay as they are.

## Change how often villages appear

Grand Capitals villages are a lot bigger than normal ones, so they're also
further apart. To change that, make a small data pack of your own:

1. Make a folder, for example `my-village-spacing`.
2. Put a file called `pack.mcmeta` in it with this inside:
   `{"pack": {"description": "Village spacing", "min_format": 101, "max_format": 999}}`
3. Copy [villages.json from Grand Capitals](./src/grand-capitals/data/minecraft/worldgen/structure_set/villages.json)
   to `data/minecraft/worldgen/structure_set/villages.json` in your folder.
4. Change these two numbers. Both are in chunks, and a chunk is 16 blocks.
   * `spacing` is roughly how far apart villages are. Lower means more villages.
     Grand Capitals uses 40, plain Minecraft uses 34.
   * `separation` is the closest two villages can be. Keep it lower than
     `spacing`. Grand Capitals uses 12.
5. Put the folder in your world's `datapacks` folder.

Your pack has to load after Grand Capitals, so check that it comes later in
`/datapack list`. Only new parts of the world change. Villages you already have
stay where they are.

## Building the packs

The files to edit are in [`src/`](./src), one folder per pack. This turns them
into the `.zip` and `.jar` files:

```
python3 tools/build_pack.py
```

Don't edit the `v26_3` folders. 26.3 writes some files differently, and
`tools/convert_26_3.py` makes those folders for you on every build. The `v26_4`
folder in Ancient Cities is made by hand, for one block that's new in 26.4.

After changing something, this looks for mistakes such as a misspelled item, a
missing picture or a changelog you forgot:

```
python3 tools/check.py
```

The loot editor is made from the files in `tools/editor`. Run
`python3 tools/build_editor.py` after changing those. Pushing the result
to `main` also updates the page online.

## Releasing a pack

1. Raise `version` in `src/<pack>/pack.json`.
2. Add a `## v<version> - <date>` section at the top of the pack's `CHANGELOG.md`.
3. Run `python3 tools/build_pack.py`, then commit and push.
4. Push a tag with the pack's name and version:

   ```
   git tag ancient-cities-v1.7.1
   git push origin ancient-cities-v1.7.1
   ```

GitHub checks and builds the pack, makes the release, uploads it to Modrinth and
updates the Modrinth page from `modrinth-description.md`. If something is wrong it
stops before uploading anything. If it breaks off halfway, run it again: whatever
is already up is left alone. A page that was edited on Modrinth itself is never
overwritten, you get a warning instead.

Put `alpha`, `beta` or `rc` in the version to release it as an alpha or beta.

The names to use are `ancient-cities`, `crazy-chambers`, `strongholds`,
`woodland-mansions`, `grand-capitals`, `mobs-refreshed`, `boss-refreshed` and
`golems-refreshed`.

The repository needs a `MODRINTH_TOKEN` secret that's allowed to create, read and
edit versions, and to read and edit projects.

## When a new Minecraft version comes out

If the packs already work on it, go to **Actions > Add Minecraft version** on
GitHub and type the version. It's added to the newest version of every pack on
Modrinth, without a new release. Add it to `GAME_VERSIONS` in
`tools/build_pack.py` too, so the next release lists it.

If it has new items, run `python3 tools/update_items.py <version> <client.jar>` and
then `python3 tools/build_editor.py`, so the loot editor knows them.

## License

The original works are © [lukidonu](https://modrinth.com/user/lukidonu), All
Rights Reserved. My changes and additions are ©
[darkstarworks](https://modrinth.com/user/darkstarworks), under the same terms.
