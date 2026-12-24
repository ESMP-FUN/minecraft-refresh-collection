// Everything that reads, changes and writes a pack. No page code in here, so
// tools/test_editor.mjs can run it on its own.

const HISTORY_FILE = "loot-editor.json";
const NEW_STYLE = 121; // from this data format on, "functions" is called "modifier"

class PackError extends Error {}

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const shortId = (id) => String(id).replace(/^minecraft:/, "");

// ------------------------------------------------------------------- zip files

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function readZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new PackError("That file isn't a valid .zip or .jar pack (or the download was cut short).");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) {
      throw new PackError("This file looks corrupted. Try downloading a fresh copy of the pack.");
    }
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = view.getUint32(at + 20, true);
    files.set(name, {
      flags: view.getUint16(at + 8, true) & 0x0800,
      method: view.getUint16(at + 10, true),
      time: view.getUint32(at + 12, true),
      crc: view.getUint32(at + 16, true),
      size: view.getUint32(at + 24, true),
      mode: view.getUint32(at + 38, true),
      raw: bytes.subarray(start, start + packed),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

async function unpack(file) {
  if (file.method === 0) return file.raw;
  if (file.method === 8) return pipe(file.raw, new DecompressionStream("deflate-raw"));
  throw new PackError("This archive uses a compression format your browser can't read. Re-zip it as a normal .zip file and try again.");
}

async function pack(text) {
  const data = new TextEncoder().encode(text);
  return {
    flags: 0x0800, method: 8, time: 0x00210000, crc: crc32(data), size: data.length,
    mode: (0o100644 << 16) >>> 0, raw: await pipe(data, new CompressionStream("deflate-raw")),
  };
}

function writeZip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  const header = (length, fill) => {
    const view = new DataView(new ArrayBuffer(length));
    fill(view);
    return new Uint8Array(view.buffer);
  };
  for (const [path, file] of files) {
    const name = new TextEncoder().encode(path);
    const shared = (view, o) => {
      view.setUint16(o, 20, true);
      view.setUint16(o + 2, file.flags, true);
      view.setUint16(o + 4, file.method, true);
      view.setUint32(o + 6, file.time, true);
      view.setUint32(o + 10, file.crc, true);
      view.setUint32(o + 14, file.raw.length, true);
      view.setUint32(o + 18, file.size, true);
      view.setUint16(o + 22, name.length, true);
    };
    const start = at;
    const local = header(30, (v) => { v.setUint32(0, 0x04034b50, true); shared(v, 4); });
    index.push(header(46, (v) => {
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, 0x0314, true);
      shared(v, 6);
      v.setUint32(38, file.mode, true);
      v.setUint32(42, start, true);
    }), name);
    parts.push(local, name, file.raw);
    at += local.length + name.length + file.raw.length;
  }
  const indexSize = index.reduce((sum, part) => sum + part.length, 0);
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.size, true);
    v.setUint16(10, files.size, true);
    v.setUint32(12, indexSize, true);
    v.setUint32(16, at, true);
  });
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}

// ------------------------------------------------- reading a table into a model

const functionsOf = (entry) => [].concat(entry.functions ?? entry.modifier ?? []);
const functionId = (func) => shortId(func.function ?? func.type ?? "");
const conditionId = (cond) => shortId(cond.condition ?? cond.type ?? "");
const countFunction = (entry) =>
  functionsOf(entry).find((f) => functionId(f) === "set_count" && !f.add && !f.conditions);

// A number the way Minecraft writes it, as [lowest, highest], or null if it is something fancier.
function rangeOf(value) {
  if (typeof value === "number") return [value, value];
  if (value && typeof value === "object" && typeof value.min === "number" && typeof value.max === "number"
      && shortId(value.type ?? "uniform") === "uniform") return [value.min, value.max];
  return null;
}

const rangeValue = ([low, high]) => (low === high ? low : { type: "minecraft:uniform", min: low, max: high });

const chanceCondition = (pool) =>
  (pool.conditions ?? []).find((c) => conditionId(c) === "random_chance" && typeof c.chance === "number");

// Older versions may leave the type out of a range of numbers.
const spellOut = (value) => {
  if (Array.isArray(value)) return value.map(spellOut);
  if (!value || typeof value !== "object") return value;
  const keys = Object.keys(value).sort();
  const out = Object.fromEntries(keys.map((key) => [key, spellOut(value[key])]));
  return same(keys, ["max", "min"]) ? { ...out, type: "minecraft:uniform" } : out;
};

// What makes an entry recognisable, whatever its numbers are and whichever Minecraft it was written for.
function signature(entry) {
  const special = functionsOf(entry).filter((f) => functionId(f) !== "set_count").map((f) => {
    const { function: a, type: b, ...rest } = f;
    return [a ?? b, spellOut(rest)];
  });
  const target = typeof entry.value === "object" ? "inline" : entry.value;
  return JSON.stringify([shortId(entry.type), entry.name ?? target ?? null, special]);
}

let nextRow = 1;

// A pack can come from anyone, so nothing but real numbers is taken from it.
const isNumber = (value) => Number.isFinite(value) && value >= 0;
const isPair = (value) => Array.isArray(value) && value.length === 2 && value.every(isNumber);

function readRow(entry, index) {
  const kind = { item: "item", empty: "nothing", loot_table: "table" }[shortId(entry.type)] ?? "other";
  const func = countFunction(entry);
  const amount = kind !== "item" ? null : func ? rangeOf(func.count) : [1, 1];
  const row = {
    id: nextRow++, kind, index, signature: signature(entry),
    item: entry.name ?? null,
    table: typeof entry.value === "string" ? entry.value : null,
    functions: functionsOf(entry),
    rarity: isNumber(entry.weight) ? entry.weight : 1, amount,
    removed: false, nested: [],
  };
  row.before = { rarity: row.rarity, amount: clone(amount) };
  if (kind === "table" && entry.value && typeof entry.value === "object") {
    row.nested = (entry.value.pools ?? []).map(readPool);
  }
  return row;
}

function readPool(pool) {
  const rows = (pool.entries ?? []).map(readRow);
  const seen = {};
  for (const row of rows) row.copy = seen[row.signature] = (seen[row.signature] ?? 0) + 1;
  const draws = rangeOf(pool.rolls ?? 1);
  const chance = chanceCondition(pool)?.chance ?? null;
  return { rows, draws, chance, functions: functionsOf(pool), before: { draws: clone(draws), chance } };
}

const samePools = (a, b) =>
  a.length === b.length && a.every((pool, i) =>
    pool.rows.length === b[i].rows.length && pool.rows.every((row, j) =>
      row.signature === b[i].rows[j].signature && row.rarity === b[i].rows[j].rarity
      && same(row.amount, b[i].rows[j].amount) && samePools(row.nested, b[i].rows[j].nested)));

// ------------------------------------------------- writing the model to a table

function writeEntry(row, original, layer, limit) {
  const oldStyle = layer.format < NEW_STYLE;
  const listKey = oldStyle ? "functions" : "modifier";
  const typeKey = oldStyle ? "function" : "type";
  if (!original) {
    const entry = { type: "minecraft:item", name: row.item };
    if (row.rarity !== 1) entry.weight = row.rarity;
    const functions = row.extras.map(({ kind, ...rest }) => ({ [typeKey]: `minecraft:${kind}`, ...clone(rest) }));
    if (!same(row.amount, [1, 1])) functions.push({ [typeKey]: "minecraft:set_count", count: rangeValue(row.amount) });
    if (functions.length) entry[listKey] = functions;
    return entry;
  }
  const entry = clone(original);
  if (row.rarity !== row.before.rarity) entry.weight = row.rarity;
  if (!same(row.amount, row.before.amount)) {
    const func = countFunction(entry);
    if (func) func.count = rangeValue(row.amount);
    else entry[listKey] = [...functionsOf(entry), { [typeKey]: "minecraft:set_count", count: rangeValue(row.amount) }];
  }
  if (row.nested.length) entry.value.pools = writePools(row.nested, original.value.pools, layer, limit);
  return entry;
}

function writePools(pools, originals, layer, limit) {
  return pools.map((pool, i) => {
    const out = clone(originals[i]);
    if (!same(pool.draws, pool.before.draws)) out.rolls = rangeValue(pool.draws);
    if (pool.chance !== pool.before.chance) chanceCondition(out).chance = pool.chance;
    out.entries = pool.rows
      .filter((row) => !row.removed && (row.since ?? 0) <= limit)
      .map((row) => writeEntry(row, row.index === null ? null : originals[i].entries[row.index], layer, limit));
    if (!out.entries.length && originals[i].entries?.length) out.entries = [{ type: "minecraft:empty" }];
    return out;
  });
}

// ------------------------------------------------------------------------ pack

const formatNumber = (value) => (Array.isArray(value) ? value[0] : value);

class Pack {
  // versions: {"26.1": 101, ...}, oldest first. items and potions: {"diamond": ["26.1", "Diamond"], ...}
  constructor(files, fileName, { versions, items, potions }) {
    Object.assign(this, { files, fileName, versions, items, potions });
  }

  static async open(buffer, fileName, known) {
    const self = new Pack(readZip(buffer), fileName, known);
    if (!self.files.has("pack.mcmeta")) {
      throw new PackError("No Minecraft pack was found in this file. Pick the .zip or .jar straight as you downloaded it (do not unzip it).");
    }
    const texts = new Map();
    for (const [path, file] of self.files) {
      if (path === "pack.mcmeta" || path === HISTORY_FILE || /(^|\/)data\/[^/]+\/loot_table\/.+\.json$/.test(path)) {
        texts.set(path, new TextDecoder().decode(await unpack(file)));
      }
    }
    // A pack saved by this editor carries the original tables and the list of changes.
    let history = null;
    try {
      history = JSON.parse(texts.get(HISTORY_FILE) ?? "null");
    } catch { /* a damaged history only means there is nothing to undo */ }
    texts.delete(HISTORY_FILE);

    if (history?.originals && history.changes) {
      const original = new Map(texts);
      const files = new Map(self.files);
      for (const [path, text] of Object.entries(history.originals)) {
        if (text !== null) {
          original.set(path, text);
          continue;
        }
        original.delete(path);
        self.files.delete(path);
      }
      self.load(original);
      self.apply(history.changes);
      const { texts: result } = self.render();
      const untouched = texts.size === result.size && [...result].every(([path, text]) => texts.get(path) === text);
      // Somebody changed the files by hand since: what is in the pack now is what counts.
      if (!untouched) {
        self.files = files;
        self.load(texts);
      }
    } else {
      self.load(texts);
    }
    if (!self.tables.length) {
      throw new PackError("This pack has no loot in it. Resource packs only change textures or models, so pick a data pack or mod instead.");
    }
    return self;
  }

  load(texts) {
    this.texts = texts;
    let meta;
    try {
      meta = JSON.parse(texts.get("pack.mcmeta"));
    } catch {
      throw new PackError("This pack's pack.mcmeta file is broken. Try downloading the pack again.");
    }
    this.meta = meta;
    const lowest = formatNumber(meta.pack?.min_format ?? meta.pack?.pack_format ?? 0);
    this.layers = [{ folder: "", format: lowest }];
    for (const entry of meta.overlays?.entries ?? []) {
      this.layers.push({ folder: `${entry.directory}/`, format: formatNumber(entry.min_format ?? entry.formats?.min_inclusive ?? 0) });
    }
    // The Minecraft versions this pack is for. A pack for something older still counts as one version.
    const formats = Object.values(this.versions);
    this.formats = formats.filter((format, i) => format >= lowest || (formats[i + 1] ?? Infinity) > lowest);

    const keys = new Set();
    for (const path of texts.keys()) {
      const match = path.match(/(?:^|\/)data\/([^/]+)\/loot_table\/(.+)\.json$/);
      if (match) keys.add(`${match[1]}:${match[2]}`);
    }
    this.tables = [];
    this.damaged = [];
    for (const key of [...keys].sort()) this.loadTable(key);
  }

  loadTable(key) {
    const [namespace, name] = key.split(":");
    const copies = [];
    this.layers.forEach((layer, order) => {
      const path = `${layer.folder}data/${namespace}/loot_table/${name}.json`;
      if (!this.texts.has(path)) return;
      try {
        const json = JSON.parse(this.texts.get(path));
        copies.push({ path, layer, order, json, pools: (json.pools ?? []).map(readPool) });
      } catch {
        this.damaged.push(path);
      }
    });
    // Copies that say the same thing in the words of different Minecraft versions are edited as one.
    const groups = [];
    for (const copy of copies) {
      const last = groups[groups.length - 1];
      if (last && samePools(last.pools, copy.pools)) last.copies.push(copy);
      else groups.push({ key, pools: copy.pools, copies: [copy] });
    }
    groups.forEach((group, i) => {
      group.id = i ? `${key}@${group.copies[0].layer.format}` : key;
      group.from = i ? group.copies[0].layer.format : null;
      group.until = groups[i + 1]?.copies[0].layer.format ?? null;
      group.type = shortId(group.copies[0].json.type ?? "generic");
      this.tables.push(group);
    });
  }

  // ----------------------------------------------------------------- editing

  versionName(format) {
    return Object.keys(this.versions).find((name) => this.versions[name] === format);
  }

  // The first Minecraft version that knows an added item, or null if every version of this pack does.
  sinceOf(row) {
    return row.since && row.since > this.formats[0] ? this.versionName(row.since) : null;
  }

  // extras: what is done to the item, for example [{kind: "set_potion", id: "minecraft:healing"}]
  addRow(pool, item, extras = []) {
    const name = item.includes(":") ? item : `minecraft:${item}`;
    let since = this.versions[this.items[shortId(name)]?.[0]] ?? 0;
    const potion = extras.find((e) => e.kind === "set_potion");
    if (potion) since = Math.max(since, this.versions[this.potions[shortId(potion.id)]?.[0]] ?? 0);
    const normal = pool.rows.filter((r) => r.kind === "item" && !r.removed).map((r) => r.rarity).sort((a, b) => a - b);
    const row = {
      id: nextRow++, kind: "item", index: null, item: name, table: null, since,
      extras: clone(extras),
      rarity: normal[Math.floor(normal.length / 2)] ?? 1, amount: [1, 1], removed: false, nested: [],
    };
    pool.rows.push(row);
    return row;
  }

  // Puts another item in the place of a row. The weight and the amount stay as they are.
  replaceRow(pool, row, item, extras = []) {
    const fresh = this.addRow(pool, item, extras);
    pool.rows.pop();
    fresh.rarity = row.rarity;
    if (row.amount) fresh.amount = clone(row.amount);
    if (row.index === null) {
      fresh.replaces = row.replaces;
      pool.rows[pool.rows.indexOf(row)] = fresh;
    } else {
      fresh.replaces = { signature: row.signature, copy: row.copy };
      row.removed = true;
      pool.rows.push(fresh);
    }
    return fresh;
  }

  // The row of the pack that this one took the place of, if any.
  static replacedBy(pool, row) {
    return row.replaces && pool.rows.find((r) =>
      r.index !== null && r.removed && r.signature === row.replaces.signature && r.copy === row.replaces.copy);
  }

  // The rows as they are shown: the newest addition first, and a replacement where the original was.
  static shownRows(pool) {
    const inPlace = new Map();
    for (const row of pool.rows) {
      const original = Pack.replacedBy(pool, row);
      if (original && !inPlace.has(original)) inPlace.set(original, row);
    }
    const moved = new Set(inPlace.values());
    const added = pool.rows.filter((row) => row.index === null && !moved.has(row)).reverse();
    return [...added, ...pool.rows.filter((row) => row.index !== null).map((row) => inPlace.get(row) ?? row)];
  }

  static poolsOf(pools, path = []) {
    return pools.flatMap((pool, i) => [
      { pool, path: [...path, i] },
      ...pool.rows.flatMap((row, j) => (row.index === null || row.removed ? [] : Pack.poolsOf(row.nested, [...path, i, j]))),
    ]);
  }

  static isChanged(pool) {
    return !same(pool.draws, pool.before.draws) || pool.chance !== pool.before.chance
      || pool.rows.some((row) => Pack.rowChanged(row));
  }

  static rowChanged(row) {
    return row.index === null || row.removed || row.rarity !== row.before.rarity || !same(row.amount, row.before.amount);
  }

  tableChanged(table) {
    return Pack.poolsOf(table.pools).some(({ pool }) => Pack.isChanged(pool));
  }

  resetTable(table) {
    for (const { pool } of Pack.poolsOf(table.pools)) {
      pool.draws = clone(pool.before.draws);
      pool.chance = pool.before.chance;
      pool.rows = pool.rows.filter((row) => row.index !== null);
      for (const row of pool.rows) Object.assign(row, { removed: false }, clone(row.before));
    }
    // Rows that were removed may hide more changes inside them.
    if (this.tableChanged(table)) this.resetTable(table);
  }

  // Everything that was changed, in a form that also fits a newer version of the same pack.
  changes() {
    const out = {};
    for (const table of this.tables) {
      const list = [];
      for (const { pool, path } of Pack.poolsOf(table.pools)) {
        if (!Pack.isChanged(pool)) continue;
        const change = { path, rows: [], added: [] };
        if (!same(pool.draws, pool.before.draws)) change.draws = clone(pool.draws);
        if (pool.chance !== pool.before.chance) change.chance = pool.chance;
        for (const row of pool.rows.filter(Pack.rowChanged)) {
          if (row.index === null) {
            change.added.push(clone({
              item: row.item, extras: row.extras, since: row.since, rarity: row.rarity, amount: row.amount,
              ...(row.replaces && { replaces: row.replaces }),
            }));
            continue;
          }
          const entry = { signature: row.signature, copy: row.copy, name: row.item ?? row.table ?? row.kind };
          if (row.removed) entry.removed = true;
          if (row.rarity !== row.before.rarity) entry.rarity = row.rarity;
          if (!same(row.amount, row.before.amount)) entry.amount = clone(row.amount);
          change.rows.push(entry);
        }
        list.push(change);
      }
      if (list.length) out[table.id] = list;
    }
    return out;
  }

  // Repeats a list of changes on this pack. Returns how many fitted and which did not.
  apply(changes) {
    const missed = [];
    let done = 0;
    for (const [id, list] of Object.entries(changes)) {
      const table = this.tables.find((t) => t.id === id);
      // Inner parts first, so removing a row does not hide the ones inside it.
      for (const change of [...list].sort((a, b) => b.path.length - a.path.length)) {
        const pool = table && Pack.poolsOf(table.pools).find((p) => same(p.path, change.path))?.pool;
        if (!pool) {
          missed.push({ table: id, name: null });
          continue;
        }
        if (isPair(change.draws) && pool.draws) { pool.draws = clone(change.draws); done++; }
        if (isNumber(change.chance) && pool.chance !== null) { pool.chance = change.chance; done++; }
        for (const entry of change.rows) {
          const row = pool.rows.find((r) => r.signature === entry.signature && r.copy === entry.copy);
          if (!row) {
            missed.push({ table: id, name: entry.name });
            continue;
          }
          if (entry.removed) row.removed = true;
          if (isNumber(entry.rarity)) row.rarity = entry.rarity;
          if (isPair(entry.amount) && row.amount) row.amount = clone(entry.amount);
          done++;
        }
        for (const added of change.added) {
          if (typeof added.item !== "string" || !isNumber(added.rarity) || !isPair(added.amount)) {
            missed.push({ table: id, name: null });
            continue;
          }
          pool.rows.push({ ...clone(added), id: nextRow++, kind: "item", index: null, table: null, removed: false, nested: [] });
          done++;
        }
      }
    }
    return { done, missed };
  }

  // ------------------------------------------------------------------ saving

  // The loot tables and pack.mcmeta as they should be in the saved pack.
  render() {
    const texts = new Map(this.texts);
    const meta = clone(this.meta);
    const originals = {};
    const put = (path, value) => {
      if (!(path in originals)) originals[path] = this.texts.get(path) ?? null;
      texts.set(path, JSON.stringify(value, null, 2));
    };

    for (const table of this.tables.filter((t) => this.tableChanged(t))) {
      const all = this.tables.filter((t) => t.key === table.key).flatMap((t) => t.copies);
      // Which copy each Minecraft version reads: the last one in the list that it accepts.
      const readers = new Map(table.copies.map((copy) => [copy, []]));
      for (const format of this.formats) {
        const read = all.filter((c) => c.layer.format <= format || c.order === 0).pop();
        readers.get(read)?.push(format);
      }
      for (const [copy, formats] of readers) {
        const write = (layer, limit) =>
          ({ ...clone(copy.json), pools: writePools(table.pools, copy.json.pools, layer, limit) });
        const own = write(copy.layer, formats[0] ?? copy.layer.format);
        put(copy.path, own);
        // An item that only newer versions know would break the table on older ones,
        // so those versions get a table of their own.
        let previous = own;
        for (const format of formats.slice(1)) {
          const json = write(copy.layer, format);
          if (same(json, previous)) continue;
          previous = json;
          const [namespace, name] = table.key.split(":");
          put(`${this.overlayFor(meta, format)}/data/${namespace}/loot_table/${name}.json`, json);
        }
      }
    }
    if (!same(meta, this.meta)) put("pack.mcmeta", meta);
    return { texts, originals };
  }

  overlayFor(meta, format) {
    meta.overlays ??= { entries: [] };
    const entries = meta.overlays.entries;
    const found = entries.find((e) => formatNumber(e.min_format) === format);
    if (found) return found.directory;
    const taken = (name) => entries.some((e) => e.directory === name)
      || [...this.files.keys()].some((path) => path.startsWith(`${name}/`));
    let directory = `v${this.versionName(format).replace(/\./g, "_")}`;
    while (taken(directory)) directory = `loot_${directory}`;
    // Later entries win, so the list has to stay ordered from old to new.
    const place = entries.findIndex((e) => formatNumber(e.min_format) > format);
    entries.splice(place < 0 ? entries.length : place, 0, { directory, min_format: format, max_format: 999 });
    return directory;
  }

  async save() {
    const changes = this.changes();
    const { texts, originals } = this.render();
    const files = new Map(this.files);
    files.delete(HISTORY_FILE);
    for (const path of files.keys()) {
      if (/(^|\/)data\/[^/]+\/loot_table\/.+\.json$/.test(path) && !texts.has(path)) files.delete(path);
    }
    for (const [path, text] of texts) {
      const current = files.get(path);
      if (current && new TextDecoder().decode(await unpack(current)) === text) continue;
      files.set(path, await pack(text));
    }
    if (Object.keys(changes).length) {
      files.set(HISTORY_FILE, await pack(JSON.stringify({ note: "Made by the loot editor, so it can undo your changes.", changes, originals })));
    }
    return writeZip(files);
  }
}

// ---------------------------------------------------------------------- chances

// How often at least one of this row turns up, from 0 to 1. Null if it cannot be worked out.
function chanceOf(pool, row) {
  if (!pool.draws) return null;
  const total = pool.rows.filter((r) => !r.removed).reduce((sum, r) => sum + r.rarity, 0);
  if (!total || row.removed) return 0;
  const miss = 1 - row.rarity / total;
  const [low, high] = pool.draws.map(Math.round);
  let sum = 0;
  for (let n = low; n <= high; n++) sum += 1 - miss ** n;
  return (sum / (high - low + 1)) * (pool.chance ?? 1);
}
