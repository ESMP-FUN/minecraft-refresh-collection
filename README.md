# Minecraft Refresh Collection

Data packs and resource packs that were abandoned by their author, fixed up and
kept working on current Minecraft. Every download works on 26.2, 26.3, 26.4 and
26.4.1.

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

## Resource packs

These change how mobs look. Put the `.zip` in your `resourcepacks` folder and
turn it on in **Options > Resource Packs**.

| Pack | What you get | Needs |
|---|---|---|
| [Boss Refreshed](./boss%20refreshed) | New Ender Dragon, Wither, Warden and Elder Guardian | Nothing, but the new body shapes only show with EMF or OptiFine |
| [Mobs Refreshed](./mobs%20refreshed) | New looks for the hostile mobs | EMF or OptiFine |
| [Golems Refreshed](./golems%20refreshed) | 27 Iron and Snow Golems, by biome and by name tag | EMF with ETF, or OptiFine |

EMF is Entity Model Features and ETF is Entity Texture Features, both for Fabric
and NeoForge. Without them (or OptiFine), many of the mobs and golems look
scrambled, because their skins are drawn for a different body.

Mobs Refreshed has two downloads:

* `mobs-refreshed-v...zip` if you use the Fresh Animations pack. Put Mobs
  Refreshed above it in the list.
* `mobs-refreshed-no-fa-v...zip` if you don't.

## Change the loot

You can change what's in every chest, barrel, pot and vault without editing
JSON. Each data pack has a text file in [`loot/`](./loot) with three things to
set:

* `rarity`: how common an item is
* `amount`: how many you get
* `draws`: how full the container is

You can add and remove items too. When you're done, double-click
`Build-Loot.exe`. It checks your item names first, then rebuilds the `.zip` and
the `.jar`. On Linux and Mac, run [`tools/build_loot.py`](./tools/build_loot.py).

`Build-Loot.exe` doesn't know the items added in 26.4 yet. To use those, run
`tools/build_loot.py` on Windows as well.

The full guide is in [HOW TO CHANGE LOOT.txt](./loot/HOW%20TO%20CHANGE%20LOOT.txt).

## Change how often villages appear

Grand Capitals villages are a lot bigger than normal ones, so they're also
further apart. To change that, make a small data pack of your own:

1. Make a folder, for example `my-village-spacing`.
2. Put a file called `pack.mcmeta` in it with this inside:
   `{"pack": {"description": "Village spacing", "min_format": 107, "max_format": 999}}`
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

## Releasing a pack

1. Raise `version` in `src/<pack>/pack.json`. For a data pack, also raise it in
   the files in `src/<pack>/.loader`.
2. Add a `## v<version> - <date>` section at the top of the pack's `CHANGELOG.md`.
3. Commit and push.
4. Push a tag with the pack's name and version:

   ```
   git tag ancient-cities-v1.7
   git push origin ancient-cities-v1.7
   ```

GitHub builds the pack, makes the release and uploads it to Modrinth. If the tag
and `pack.json` have different versions, it stops before uploading anything. Put
`alpha`, `beta` or `rc` in the version to release it as an alpha or beta.

The names to use are `ancient-cities`, `crazy-chambers`, `strongholds`,
`woodland-mansions`, `grand-capitals`, `mobs-refreshed`, `boss-refreshed` and
`golems-refreshed`.

The repository needs a `MODRINTH_TOKEN` secret that's allowed to create versions.
For a new Minecraft version, add it to `MC_VERSIONS` in
`.github/workflows/release.yml`.

## License

The original works are © [lukidonu](https://modrinth.com/user/lukidonu), All
Rights Reserved. My changes and additions are ©
[darkstarworks](https://modrinth.com/user/darkstarworks), under the same terms.
