// Runs the loot editor's own code on the committed packs:  node tools/test_editor.mjs
// Give a folder as an argument to keep the edited packs there for a test in the game.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "Loot-Editor.html"), "utf8");
const part = (id) => html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`))[1];
const known = JSON.parse(part("known"));
const { Pack, PackError, readZip, unpack, crc32, chanceOf, readRow } =
  new Function(`${part("core")}; return { Pack, PackError, readZip, unpack, crc32, chanceOf, readRow };`)();

const packs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join(root, d.name)).map((f) => join(root, d.name, f)));
const find = (slug, ending) => {
  const version = JSON.parse(readFileSync(join(root, "src", slug, "pack.json"), "utf8")).version;
  return packs.find((p) => p.includes(`/${slug}-v${version}-mc`) && p.endsWith(ending));
};
const open = (data, name = "pack.zip") => Pack.open(data, name, known);
const buffer = async (blob) => new Uint8Array(await blob.arrayBuffer());
const texts = async (data) => {
  const out = new Map();
  for (const [path, file] of readZip(data)) {
    const bytes = await unpack(file);
    assert.equal(crc32(bytes), file.crc, `${path} has the wrong checksum`);
    out.set(path, Buffer.from(bytes).toString("latin1"));
  }
  return out;
};
const json = (map, path) => JSON.parse(Buffer.from(map.get(path), "latin1").toString("utf8"));
const table = (pack, id) => pack.tables.find((t) => t.id === id);
const row = (pool, item) => pool.rows.find((r) => r.item === `minecraft:${item}`);

const tests = {
  async "every pack opens, and saving without changes changes nothing"() {
    for (const slug of ["ancient-cities", "crazy-chambers", "grand-capitals", "strongholds", "woodland-mansions"]) {
      for (const ending of [".zip", ".jar"]) {
        const data = readFileSync(find(slug, ending));
        const pack = await open(data);
        assert.deepEqual(pack.damaged, []);
        // Only Ancient Cities has a table that is really different on a newer Minecraft.
        const split = pack.tables.filter((t) => t.from !== null).map((t) => t.id);
        assert.deepEqual(split, slug === "ancient-cities" ? ["ancient_cities:newer_blocks@129"] : [], slug);
        assert.deepEqual(await texts(await buffer(await pack.save())), await texts(data));
      }
    }
  },

  async "a change ends up in the version for every Minecraft"() {
    const pack = await open(readFileSync(find("strongholds", ".jar")));
    const pool = table(pack, "minecraft:chests/stronghold_corridor").pools[0];
    row(pool, "diamond").rarity = 50;
    row(pool, "coal").amount = [7, 9];
    pool.draws = [2, 4];
    const files = await texts(await buffer(await pack.save()));
    for (const folder of ["", "v26_3/"]) {
      const saved = json(files, `${folder}data/minecraft/loot_table/chests/stronghold_corridor.json`).pools[0];
      assert.deepEqual(saved.rolls, { type: "minecraft:uniform", min: 2, max: 4 });
      assert.equal(saved.entries.find((e) => e.name === "minecraft:diamond").weight, 50);
      const coal = saved.entries.find((e) => e.name === "minecraft:coal");
      const [count] = folder ? coal.modifier : coal.functions;
      assert.equal(folder ? count.type : count.function, "minecraft:set_count");
      assert.deepEqual(count.count, { type: "minecraft:uniform", min: 7, max: 9 });
    }
  },

  async "removing an item leaves the magic of the others alone"() {
    const data = readFileSync(find("ancient-cities", ".zip"));
    const path = "data/minecraft/loot_table/chests/ancient_city.json";
    const before = json(await texts(data), path).pools[0].entries;
    const pack = await open(data);
    table(pack, "minecraft:chests/ancient_city").pools[0].rows[0].removed = true;
    const after = json(await texts(await buffer(await pack.save())), path).pools[0].entries;
    assert.deepEqual(after, before.slice(1));
  },

  async "an item from a newer Minecraft stays out of the older ones"() {
    const pack = await open(readFileSync(find("crazy-chambers", ".zip")));
    const pool = table(pack, "minecraft:chests/trial_chambers/corridor").pools[0];
    assert.equal(pack.sinceOf(pack.addRow(pool, "ice_ball")), "26.4");
    assert.equal(pack.sinceOf(pack.addRow(pool, "poplar_log")), "26.3");
    assert.equal(pack.sinceOf(pack.addRow(pool, "cinnabar")), "26.2");
    assert.equal(pack.sinceOf(pack.addRow(pool, "dirt")), null);
    const data = await buffer(await pack.save());
    const files = await texts(data);
    assert.deepEqual(json(files, "pack.mcmeta").overlays.entries.map((e) => [e.directory, e.min_format]),
      [["v26_2", 107], ["v26_3", 121], ["v26_4", 129]]);
    const has = (folder) => {
      const names = json(files, `${folder}data/minecraft/loot_table/chests/trial_chambers/corridor.json`)
        .pools[0].entries.map((e) => e.name.split(":")[1]);
      return ["dirt", "cinnabar", "poplar_log", "ice_ball"].filter((n) => names.includes(n));
    };
    assert.deepEqual(has(""), ["dirt"]);
    assert.deepEqual(has("v26_2/"), ["dirt", "cinnabar"]);
    assert.deepEqual(has("v26_3/"), ["dirt", "cinnabar", "poplar_log"]);
    assert.deepEqual(has("v26_4/"), ["dirt", "cinnabar", "poplar_log", "ice_ball"]);
    const again = await open(data);
    assert.deepEqual(again.changes(), pack.changes());
  },

  async "a saved pack can be opened, changed back and saved as the original"() {
    const data = readFileSync(find("woodland-mansions", ".zip"));
    const pack = await open(data);
    const first = table(pack, "mansions:barrel_pantry");
    first.pools[0].rows[0].removed = true;
    first.pools[1].draws = [0, 3];
    pack.addRow(first.pools[0], "ice_ball", [{ kind: "enchant_randomly", options: "#minecraft:on_random_loot" }]);
    table(pack, "mansions:vault/reward").pools[2].chance = 0.9;
    const saved = await buffer(await pack.save());
    const again = await open(saved);
    assert.deepEqual(again.changes(), pack.changes());
    assert.deepEqual(await texts(await buffer(await again.save())), await texts(saved));
    again.tables.forEach((t) => again.resetTable(t));
    assert.deepEqual(await texts(await buffer(await again.save())), await texts(data));
  },

  async "changes carry over to another version of the pack"() {
    const data = readFileSync(find("grand-capitals", ".zip"));
    const old = await open(data);
    const id = "minecraft:chests/village/village_armorer";
    const [gone, changed] = table(old, id).pools[0].rows;
    gone.removed = true;
    changed.rarity = 77;
    old.addRow(table(old, id).pools[0], "potion", [{ kind: "set_potion", id: "minecraft:healing" }]);
    const newer = await open(data);
    const [first] = table(newer, id).pools[0].rows.splice(0, 1);
    assert.equal(first.signature, gone.signature);
    const result = newer.apply(old.changes());
    assert.equal(result.done, 2);
    assert.deepEqual(result.missed, [{ table: id, name: gone.item }]);
    assert.equal(table(newer, id).pools[0].rows.find((r) => r.signature === changed.signature).rarity, 77);
  },

  async "a set of equipment inside another table can be changed"() {
    const pack = await open(readFileSync(find("strongholds", ".zip")));
    const gear = table(pack, "strongholds:stronghold_equipment");
    const inner = Pack.poolsOf(gear.pools).filter((p) => p.path.length > 1);
    assert.equal(inner.length, 5);
    inner[0].pool.chance = 0.1;
    row(inner[4].pool, "iron_sword").rarity = 3;
    const files = await texts(await buffer(await pack.save()));
    for (const folder of ["", "v26_3/"]) {
      const saved = json(files, `${folder}data/strongholds/loot_table/stronghold_equipment.json`).pools[0].entries[0].value;
      assert.equal(saved.pools[0].conditions[0].chance, 0.1);
      assert.equal(saved.pools[4].entries[0].weight, 3);
    }
  },

  async "a pack edited by hand afterwards keeps those edits"() {
    const pack = await open(readFileSync(find("strongholds", ".zip")));
    const pool = table(pack, "strongholds:crypt").pools[0];
    pool.draws = [3, 3];
    pack.texts.set("data/strongholds/loot_table/crypt.json", pack.texts.get("data/strongholds/loot_table/crypt.json"));
    const files = readZip(await buffer(await pack.save()));
    const path = "data/strongholds/loot_table/crypt.json";
    const text = new TextDecoder().decode(await unpack(files.get(path))).replace('"rolls": 3', '"rolls": 8');
    const bytes = new TextEncoder().encode(text);
    files.set(path, { ...files.get(path), method: 0, raw: bytes, size: bytes.length, crc: crc32(bytes) });
    const { writeZip } = new Function(`${part("core")}; return { writeZip };`)();
    const again = await open(await buffer(writeZip(files)));
    assert.deepEqual(table(again, "strongholds:crypt").pools[0].draws, [8, 8]);
  },

  async "wrong files get a clear answer"() {
    await assert.rejects(open(new Uint8Array(100)), PackError);
    await assert.rejects(open(readFileSync(find("boss-refreshed", ".zip"))), /no loot in it/);
  },

  async "an item can be swapped for another in its place"() {
    const data = readFileSync(find("strongholds", ".zip"));
    const pack = await open(data);
    const pool = table(pack, "minecraft:chests/stronghold_corridor").pools[0];
    const place = pool.rows.indexOf(row(pool, "coal"));
    const { rarity, amount } = row(pool, "coal");
    const first = pack.replaceRow(pool, row(pool, "coal"), "bone");
    const fresh = pack.replaceRow(pool, first, "emerald");
    assert.deepEqual([fresh.rarity, fresh.amount], [rarity, amount]);
    assert.equal(Pack.shownRows(pool)[place], fresh);
    assert.equal(Pack.shownRows(pool).length, pool.rows.length - 1);

    const added = [pack.addRow(pool, "dirt"), pack.addRow(pool, "stick")];
    assert.deepEqual(Pack.shownRows(pool).slice(0, 2), added.reverse());
    assert.equal(Pack.shownRows(pool)[place + 2], fresh);
    pool.rows = pool.rows.filter((r) => !added.includes(r));

    const saved = await buffer(await pack.save());
    const files = await texts(saved);
    for (const folder of ["", "v26_3/"]) {
      const names = json(files, `${folder}data/minecraft/loot_table/chests/stronghold_corridor.json`).pools[0].entries.map((e) => e.name);
      assert.ok(names.includes("minecraft:emerald"));
      assert.ok(!names.includes("minecraft:coal") && !names.includes("minecraft:bone"));
    }
    const again = await open(saved);
    const reopened = table(again, "minecraft:chests/stronghold_corridor");
    assert.equal(Pack.shownRows(reopened.pools[0])[place].item, "minecraft:emerald");
    again.resetTable(reopened);
    assert.deepEqual(await texts(await buffer(await again.save())), await texts(data));
  },

  async "only real numbers are taken from a pack"() {
    const bad = '"><img src=x>';
    const pack = await open(readFileSync(find("strongholds", ".zip")));
    const table = pack.tables.find((t) => t.pools[0]?.rows[0]?.amount && t.pools[0].draws);
    const row = table.pools[0].rows[0];
    const { missed } = pack.apply({ [table.id]: [{
      path: [0], draws: [bad, 1], chance: bad,
      rows: [{ signature: row.signature, copy: row.copy, rarity: bad, amount: [1, bad] }],
      added: [{ item: "minecraft:dirt", extras: [], rarity: bad, amount: [1, 1] }],
    }] });
    assert.equal(missed.length, 1);
    assert.ok(!JSON.stringify(pack.tables).includes("<img"));
    assert.equal(readRow({ type: "minecraft:item", name: "minecraft:dirt", weight: bad }, 0).rarity, 1);
  },

  async "chances add up"() {
    const pool = (draws, ...rarities) => ({ draws, chance: null, rows: rarities.map((rarity) => ({ rarity, removed: false })) });
    const half = pool([1, 1], 1, 1);
    assert.equal(chanceOf(half, half.rows[0]), 0.5);
    const twice = pool([2, 2], 1, 1);
    assert.equal(chanceOf(twice, twice.rows[0]), 0.75);
    const maybe = pool([0, 1], 4);
    assert.equal(chanceOf(maybe, maybe.rows[0]), 0.5);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    await run();
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n${error.stack}`);
  }
}

// Heavily edited packs, to load on a real server.
if (process.argv[2]) {
  mkdirSync(process.argv[2], { recursive: true });
  for (const slug of ["ancient-cities", "crazy-chambers", "grand-capitals", "strongholds", "woodland-mansions"]) {
    const pack = await open(readFileSync(find(slug, ".zip")));
    for (const t of pack.tables) {
      for (const { pool } of Pack.poolsOf(t.pools)) {
        if (pool.rows.length > 1) pool.rows[0].removed = true;
        for (const r of pool.rows) { r.rarity += 1; if (r.amount) r.amount = [1, 3]; }
        if (pool.draws) pool.draws = [1, 5];
        for (const item of ["ice_ball", "poplar_log", "cinnabar", "dirt"]) pack.addRow(pool, item);
        pack.addRow(pool, "book", [{ kind: "enchant_randomly", options: "#minecraft:on_random_loot" }]);
        pack.addRow(pool, "potion", [{ kind: "set_potion", id: "minecraft:freezing" }]);
        pack.addRow(pool, "tipped_arrow", [{ kind: "set_potion", id: "minecraft:healing" }]).amount = [2, 6];
      }
    }
    writeFileSync(join(process.argv[2], `${slug}.zip`), await buffer(await pack.save()));
  }
}
process.exit(failed ? 1 : 0);
