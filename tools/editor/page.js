const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KNOWN = JSON.parse($("known").textContent);

const THEME_KEY = "loot-editor-theme";
const TIP_KEY = "loot-editor-tip-dismissed";

let packNow = null;
let shown = null; // the id of the open table, or null for search results
let query = "";
let navFilter = "all"; // "all" | "edited"
let undoList = [];
let savedState = "{}";
let pickFor = null;
let picked = null;
let tipDismissed = false;
let lastSample = new Map(); // table.id -> array of rolled chips

try {
  tipDismissed = localStorage.getItem(TIP_KEY) === "1";
} catch { /* ignore storage errors on restricted file:// contexts */ }

// ---------------------------------------------------------------------- icons

const svg = (body, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS = {
  chest: svg(`<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 11h18"/><path d="M10 11v3h4v-3"/>`),
  barrel: svg(`<ellipse cx="12" cy="5" rx="7" ry="2.5"/><path d="M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5"/><path d="M5 10c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/><path d="M5 15c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>`),
  pot: svg(`<path d="M9 3h6v3l2.5 3.5a6.5 6.5 0 1 1-11 0L9 6z"/><path d="M8 3h8"/>`),
  vault: svg(`<rect x="4" y="4" width="16" height="16" rx="2.5"/><circle cx="12" cy="12" r="3"/><path d="M12 9v-2M12 17v-2M9 12H7M17 12h-2"/>`),
  spawner: svg(`<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 4v16M15 4v16M4 9h16M4 15h16"/>`),
  mob: svg(`<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z"/>`),
  link: svg(`<path d="M10 13a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 5"/><path d="M14 11a5 5 0 0 0-7.1 0l-2.4 2.4a5 5 0 0 0 7.1 7.1L13 19"/>`),
  search: svg(`<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>`),
  undo: svg(`<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>`),
  import: svg(`<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 19h14"/>`),
  save: svg(`<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>`),
  plus: svg(`<path d="M12 5v14M5 12h14"/>`),
  trash: svg(`<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>`),
  restore: svg(`<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>`),
  reset: svg(`<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>`),
  dice: svg(`<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1" fill="currentColor"/>`),
  sun: svg(`<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`),
  moon: svg(`<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>`),
  upload: svg(`<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>`, 28),
  close: svg(`<path d="M18 6L6 18M6 6l12 12"/>`),
  check: svg(`<path d="M20 6L9 17l-5-5"/>`),
  info: svg(`<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/>`),
  chevron: svg(`<path d="M6 9l6 6 6-6"/>`, 14),
  external: svg(`<path d="M14 5h5v5"/><path d="M10 14L19 5"/><path d="M19 14v5H5V5h5"/>`, 13),
};

// ---------------------------------------------------------------------- theme

function currentTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  const icon = next === "dark" ? ICONS.sun : ICONS.moon;
  const label = next === "dark" ? "Switch to light mode" : "Switch to dark mode";
  for (const id of ["theme-start", "theme"]) {
    const btn = $(id);
    if (!btn) continue;
    btn.innerHTML = icon;
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch { /* ignore storage errors */ }
}

function initStaticIcons() {
  $("drop-icon").innerHTML = ICONS.upload;
  $("brand-icon").innerHTML = ICONS.chest;
  $("search-icon").innerHTML = ICONS.search;
  $("search-clear").innerHTML = ICONS.close;
  $("undo").innerHTML = `${ICONS.undo}<span>Undo</span>`;
  $("carry").innerHTML = `${ICONS.import}<span>Import Old Edits</span>`;
  $("save").innerHTML = `${ICONS.save}<span>Save Pack</span>`;
  for (const btn of document.querySelectorAll(".dialog-close")) btn.innerHTML = ICONS.close;
  let savedTheme = "dark";
  try {
    savedTheme = localStorage.getItem(THEME_KEY) || "dark";
  } catch { /* default dark */ }
  applyTheme(savedTheme);
}

initStaticIcons();
for (const id of ["theme-start", "theme"]) {
  $(id).addEventListener("click", () => applyTheme(currentTheme() === "dark" ? "light" : "dark"));
}

// ----------------------------------------------------------- friendly metadata

const GROUPS = [
  "Chests",
  "Barrels",
  "Decorated Pots",
  "Vaults & Boss Loot",
  "Trial Spawners",
  "Mob Gear",
];

const GROUP_ICONS = {
  Chests: ICONS.chest,
  Barrels: ICONS.barrel,
  "Decorated Pots": ICONS.pot,
  "Vaults & Boss Loot": ICONS.vault,
  "Trial Spawners": ICONS.spawner,
  "Mob Gear": ICONS.mob,
};

const TABLE_INFO = {
  // Ancient Cities
  "minecraft:chests/ancient_city": {
    name: "City Chests",
    desc: "Main chests scattered around Ancient City ruins and platforms.",
    group: "Chests",
    order: 10,
  },
  "ancient_cities:ancient_city_cache": {
    name: "City Center Caches",
    desc: "Special stash chests hidden around the central structures.",
    group: "Chests",
    order: 11,
  },
  "minecraft:chests/ancient_city_ice_box": {
    name: "Ice Box Chest",
    desc: "Cold food chests tucked inside the Ancient City ice box rooms.",
    group: "Chests",
    order: 12,
  },
  "ancient_cities:ancient_city_barrel": {
    name: "City Barrels",
    desc: "Supply barrels placed around Ancient City hallways and houses.",
    group: "Barrels",
    order: 10,
  },
  "ancient_cities:ancient_city_pot": {
    name: "City Pots",
    desc: "Breakable decorated pots scattered through the Ancient City.",
    group: "Decorated Pots",
    order: 10,
  },
  "ancient_cities:newer_blocks": {
    name: "Extra City Blocks",
    desc: "Bonus block drop pulled into Ancient City chests (uses newer blocks on MC 26.4+).",
    group: "Chests",
    order: 90,
  },

  // Crazy Chambers
  "minecraft:chests/trial_chambers/corridor": {
    name: "Corridor Chests",
    desc: "Chests you find along the halls between Trial Chamber rooms.",
    group: "Chests",
    order: 10,
  },
  "minecraft:chests/trial_chambers/intersection_barrel": {
    name: "Supply Barrels",
    desc: "Barrels sitting at chamber intersections for quick refills.",
    group: "Barrels",
    order: 10,
  },
  "crazy_chambers:boss_reward": {
    name: "Boss Reward (Normal)",
    desc: "Drops when you finish a regular Trial Chamber boss encounter.",
    group: "Vaults & Boss Loot",
    order: 10,
  },
  "crazy_chambers:boss_reward_ominous": {
    name: "Boss Reward (Ominous)",
    desc: "Drops when you beat a boss under an Ominous Trial.",
    group: "Vaults & Boss Loot",
    order: 11,
  },
  "minecraft:chests/trial_chambers/reward": {
    name: "Normal Vault (Mix)",
    desc: "Controls how often a normal Vault pulls from Common, Rare, or Unique pools.",
    group: "Vaults & Boss Loot",
    order: 20,
  },
  "minecraft:chests/trial_chambers/reward_common": {
    name: "Normal Vault: Common",
    desc: "Everyday loot pulled by normal Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 21,
  },
  "minecraft:chests/trial_chambers/reward_rare": {
    name: "Normal Vault: Rare",
    desc: "Better loot pulled by normal Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 22,
  },
  "minecraft:chests/trial_chambers/reward_unique": {
    name: "Normal Vault: Unique",
    desc: "Special jackpot items from normal Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 23,
  },
  "minecraft:chests/trial_chambers/reward_ominous": {
    name: "Ominous Vault (Mix)",
    desc: "Controls how often an Ominous Vault pulls from Common, Rare, or Unique pools.",
    group: "Vaults & Boss Loot",
    order: 30,
  },
  "minecraft:chests/trial_chambers/reward_ominous_common": {
    name: "Ominous Vault: Common",
    desc: "Everyday loot pulled by Ominous Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 31,
  },
  "minecraft:chests/trial_chambers/reward_ominous_rare": {
    name: "Ominous Vault: Rare",
    desc: "Strong gear and rare loot from Ominous Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 32,
  },
  "minecraft:chests/trial_chambers/reward_ominous_unique": {
    name: "Ominous Vault: Unique",
    desc: "Top-tier jackpot items from Ominous Trial Chamber Vaults.",
    group: "Vaults & Boss Loot",
    order: 33,
  },
  "minecraft:spawners/trial_chamber/consumables": {
    name: "Spawner Drops (Normal)",
    desc: "Extra supplies ejected by normal Trial Spawners after a wave.",
    group: "Trial Spawners",
    order: 10,
  },
  "minecraft:spawners/ominous/trial_chamber/consumables": {
    name: "Spawner Drops (Ominous)",
    desc: "Extra supplies ejected by Ominous Trial Spawners after a wave.",
    group: "Trial Spawners",
    order: 11,
  },
  "minecraft:equipment/trial_chamber": {
    name: "Chamber Mob Gear",
    desc: "Armor sets spawned onto Trial Chamber mobs. Each mob picks one loadout below.",
    group: "Mob Gear",
    order: 10,
  },

  // Grand Capitals
  "revampedvillages:treasure": {
    name: "Village Treasure",
    desc: "High-value treasure chests tucked inside Grand Capitals villages.",
    group: "Chests",
    order: 10,
  },
  "minecraft:chests/pillager_outpost": {
    name: "Pillager Outpost",
    desc: "Chests at the top of Pillager Outposts and tower loot rooms.",
    group: "Chests",
    order: 11,
  },
  "minecraft:chests/village/village_armorer": {
    name: "Armorer",
    desc: "Chests inside village armorer workshops.",
    group: "Chests",
    order: 20,
  },
  "minecraft:chests/village/village_butcher": {
    name: "Butcher",
    desc: "Chests inside village butcher shops.",
    group: "Chests",
    order: 21,
  },
  "minecraft:chests/village/village_cartographer": {
    name: "Cartographer",
    desc: "Chests inside village cartographer and librarian buildings.",
    group: "Chests",
    order: 22,
  },
  "minecraft:chests/village/village_fisher": {
    name: "Fisherman",
    desc: "Chests inside village docks and fisher huts.",
    group: "Chests",
    order: 23,
  },
  "minecraft:chests/village/village_fletcher": {
    name: "Fletcher",
    desc: "Chests inside village fletcher workshops.",
    group: "Chests",
    order: 24,
  },
  "minecraft:chests/village/village_mason": {
    name: "Mason",
    desc: "Chests inside village stone mason buildings.",
    group: "Chests",
    order: 25,
  },
  "minecraft:chests/village/village_shepherd": {
    name: "Shepherd",
    desc: "Chests inside village shepherd cottages and wool shops.",
    group: "Chests",
    order: 26,
  },
  "minecraft:chests/village/village_tannery": {
    name: "Tannery",
    desc: "Chests inside village leatherworker buildings.",
    group: "Chests",
    order: 27,
  },
  "minecraft:chests/village/village_toolsmith": {
    name: "Toolsmith",
    desc: "Chests inside village toolsmith workshops.",
    group: "Chests",
    order: 28,
  },
  "minecraft:chests/village/village_weaponsmith": {
    name: "Weaponsmith",
    desc: "Chests inside village blacksmith and weaponsmith forges.",
    group: "Chests",
    order: 29,
  },
  "minecraft:chests/village/village_plains_house": {
    name: "Plains House",
    desc: "Everyday loot found in regular Plains village houses.",
    group: "Chests",
    order: 40,
  },
  "minecraft:chests/village/village_desert_house": {
    name: "Desert House",
    desc: "Everyday loot found in regular Desert village houses.",
    group: "Chests",
    order: 41,
  },
  "minecraft:chests/village/village_savanna_house": {
    name: "Savanna House",
    desc: "Everyday loot found in regular Savanna village houses.",
    group: "Chests",
    order: 42,
  },
  "minecraft:chests/village/village_snowy_house": {
    name: "Snowy House",
    desc: "Everyday loot found in regular Snowy village houses.",
    group: "Chests",
    order: 43,
  },
  "minecraft:chests/village/village_taiga_house": {
    name: "Taiga House",
    desc: "Everyday loot found in regular Taiga village houses.",
    group: "Chests",
    order: 44,
  },

  // Strongholds
  "minecraft:chests/stronghold_corridor": {
    name: "Corridor Chests",
    desc: "Chests tucked along Stronghold hallways and side alcoves.",
    group: "Chests",
    order: 10,
  },
  "minecraft:chests/stronghold_crossing": {
    name: "Storeroom & Crossing Chests",
    desc: "Chests found in Stronghold storerooms and big intersections.",
    group: "Chests",
    order: 11,
  },
  "strongholds:stronghold_treasure": {
    name: "Treasure Chests",
    desc: "High-tier treasure chests in guarded Stronghold rooms.",
    group: "Chests",
    order: 12,
  },
  "strongholds:crypt": {
    name: "Crypt Chests",
    desc: "Chests hidden inside Stronghold crypt rooms.",
    group: "Chests",
    order: 13,
  },
  "strongholds:stronghold_barrrel": {
    name: "Stronghold Barrels",
    desc: "Supply barrels placed around Stronghold rooms.",
    group: "Barrels",
    order: 10,
  },
  "strongholds:stronghold_pot": {
    name: "Stronghold Pots",
    desc: "Breakable decorated pots scattered through Strongholds.",
    group: "Decorated Pots",
    order: 10,
  },
  "strongholds:vault/reward": {
    name: "Normal Vault (Mix)",
    desc: "Controls how often a normal Stronghold Vault pulls Common, Rare, or Unique loot.",
    group: "Vaults & Boss Loot",
    order: 20,
  },
  "strongholds:vault/reward_common": {
    name: "Normal Vault: Common",
    desc: "Everyday loot from normal Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 21,
  },
  "strongholds:vault/reward_rare": {
    name: "Normal Vault: Rare",
    desc: "Rare loot from normal Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 22,
  },
  "strongholds:vault/reward_unique": {
    name: "Normal Vault: Unique",
    desc: "Jackpot items from normal Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 23,
  },
  "strongholds:vault/reward_ominous": {
    name: "Ominous Vault (Mix)",
    desc: "Controls how often an Ominous Stronghold Vault pulls Common, Rare, or Unique loot.",
    group: "Vaults & Boss Loot",
    order: 30,
  },
  "strongholds:vault/reward_ominous_common": {
    name: "Ominous Vault: Common",
    desc: "Everyday loot from Ominous Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 31,
  },
  "strongholds:vault/reward_ominous_rare": {
    name: "Ominous Vault: Rare",
    desc: "Strong gear and rare loot from Ominous Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 32,
  },
  "strongholds:vault/reward_ominous_unique": {
    name: "Ominous Vault: Unique",
    desc: "Top-tier jackpot items from Ominous Stronghold Vaults.",
    group: "Vaults & Boss Loot",
    order: 33,
  },
  "strongholds:stronghold_spawner_eject": {
    name: "Spawner Reward (Normal)",
    desc: "Reward popped out when clearing a normal Stronghold spawner.",
    group: "Trial Spawners",
    order: 10,
  },
  "strongholds:stronghold_spawner_eject_ominous": {
    name: "Spawner Reward (Ominous)",
    desc: "Reward popped out when clearing an Ominous Stronghold spawner (including Dragon Keys).",
    group: "Trial Spawners",
    order: 11,
  },
  "strongholds:stronghold_ominous_items": {
    name: "Ominous Spawner Traps",
    desc: "Hazards dropped from above during Ominous Stronghold spawner fights.",
    group: "Trial Spawners",
    order: 12,
  },
  "strongholds:stronghold_equipment": {
    name: "Melee Mobs (Normal)",
    desc: "Armor and sword chance for normal Stronghold melee mobs.",
    group: "Mob Gear",
    order: 10,
  },
  "strongholds:stronghold_equipment_ominous": {
    name: "Melee Mobs (Ominous)",
    desc: "Armor, sword, and shield chance for Ominous Stronghold melee mobs.",
    group: "Mob Gear",
    order: 11,
  },
  "strongholds:stronghold_equipment_ranged": {
    name: "Ranged Mobs (Normal)",
    desc: "Armor and bow chance for normal Stronghold archers.",
    group: "Mob Gear",
    order: 12,
  },
  "strongholds:stronghold_equipment_ranged_ominous": {
    name: "Ranged Mobs (Ominous)",
    desc: "Armor and bow chance for Ominous Stronghold archers.",
    group: "Mob Gear",
    order: 13,
  },

  // Woodland Mansions
  "minecraft:chests/woodland_mansion": {
    name: "Mansion Chests",
    desc: "Standard chests found throughout Woodland Mansion rooms.",
    group: "Chests",
    order: 10,
  },
  "mansions:mansion_treasure": {
    name: "Treasure Chests",
    desc: "High-tier treasure chests containing Mansion Keys, Ravager Keys, and valuables.",
    group: "Chests",
    order: 11,
  },
  "mansions:mansion_healing": {
    name: "Healing Supplies",
    desc: "Chests stocked with food and healing items inside Mansions.",
    group: "Chests",
    order: 12,
  },
  "mansions:mansion_junk": {
    name: "Attic & Junk Containers",
    desc: "Storage containers filled with odds and ends across the Mansion.",
    group: "Chests",
    order: 13,
  },
  "mansions:barrel_armory": {
    name: "Armory Barrels",
    desc: "Barrels inside Mansion armory rooms with arrows and gear.",
    group: "Barrels",
    order: 10,
  },
  "mansions:barrel_library": {
    name: "Library Barrels",
    desc: "Barrels inside Mansion libraries with books and supplies.",
    group: "Barrels",
    order: 11,
  },
  "mansions:barrel_pantry": {
    name: "Pantry Barrels",
    desc: "Barrels inside Mansion kitchens and pantries.",
    group: "Barrels",
    order: 12,
  },
  "mansions:barrel_storage": {
    name: "Storage Barrels",
    desc: "General storage barrels tucked into Mansion backrooms.",
    group: "Barrels",
    order: 13,
  },
  "mansions:barrel_workshop": {
    name: "Workshop Barrels",
    desc: "Crafting supply barrels in Mansion workshops.",
    group: "Barrels",
    order: 14,
  },
  "mansions:vault/reward": {
    name: "Normal Vault (Mix)",
    desc: "Controls how often a normal Mansion Vault pulls Common, Rare, or Unique loot.",
    group: "Vaults & Boss Loot",
    order: 20,
  },
  "mansions:vault/reward_common": {
    name: "Normal Vault: Common",
    desc: "Everyday loot from normal Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 21,
  },
  "mansions:vault/reward_rare": {
    name: "Normal Vault: Rare",
    desc: "Rare loot from normal Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 22,
  },
  "mansions:vault/reward_unique": {
    name: "Normal Vault: Unique",
    desc: "Jackpot items from normal Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 23,
  },
  "mansions:vault/reward_ominous": {
    name: "Ominous Vault (Mix)",
    desc: "Controls how often an Ominous Mansion Vault pulls Common, Rare, or Unique loot.",
    group: "Vaults & Boss Loot",
    order: 30,
  },
  "mansions:vault/reward_ominous_common": {
    name: "Ominous Vault: Common",
    desc: "Everyday loot from Ominous Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 31,
  },
  "mansions:vault/reward_ominous_rare": {
    name: "Ominous Vault: Rare",
    desc: "Strong gear and rare loot from Ominous Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 32,
  },
  "mansions:vault/reward_ominous_unique": {
    name: "Ominous Vault: Unique",
    desc: "Top-tier jackpot items from Ominous Mansion Vaults.",
    group: "Vaults & Boss Loot",
    order: 33,
  },
  "mansions:mansion_spawner_eject": {
    name: "Spawner Reward (Normal)",
    desc: "Reward popped out when clearing a normal Mansion spawner.",
    group: "Trial Spawners",
    order: 10,
  },
  "mansions:mansion_spawner_eject_ominous": {
    name: "Spawner Reward (Ominous)",
    desc: "Reward popped out when clearing an Ominous Mansion spawner (including Ravager Keys).",
    group: "Trial Spawners",
    order: 11,
  },
  "mansions:ominous_eject": {
    name: "Ominous Spawner Traps",
    desc: "Lingering potions dropped during Ominous Mansion spawner fights.",
    group: "Trial Spawners",
    order: 12,
  },
  "mansions:pillager_equipment": {
    name: "Pillagers",
    desc: "Armor and crossbow chance for Mansion Pillagers.",
    group: "Mob Gear",
    order: 10,
  },
  "mansions:vindicator_equipment": {
    name: "Vindicators",
    desc: "Armor and axe chance for Mansion Vindicators.",
    group: "Mob Gear",
    order: 11,
  },
};

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, " ");

function tableName(key) {
  if (TABLE_INFO[key]) return TABLE_INFO[key].name;
  const parts = key.split(":")[1].split("/");
  const last = parts[parts.length - 1];
  if (last.startsWith("barrel_")) return `${sentence(last.slice(7))} Barrels`;
  if (last.startsWith("village_")) return sentence(last.slice(8));
  if (last.includes("spawner_eject")) return last.endsWith("ominous") ? "Spawner Reward (Ominous)" : "Spawner Reward (Normal)";
  if (parts.includes("spawners")) return `${sentence(last)}${parts.includes("ominous") ? " (Ominous)" : ""}`;
  return sentence(last);
}

function tableDesc(table) {
  const info = TABLE_INFO[table.key];
  if (info?.desc) return info.desc;
  if (isPureInPackRedirect(table)) {
    const target = table.pools[0].rows[0].table;
    return `Shortcut that simply loads ${tableName(target)}. Edit the target list directly instead.`;
  }
  const g = groupOf(table);
  if (g === "Barrels") return "Loot that spawns inside these barrels.";
  if (g === "Decorated Pots") return "Items that drop when you break these decorated pots.";
  if (g === "Vaults & Boss Loot") return "Rewards dropped from this vault or boss encounter.";
  if (g === "Trial Spawners") return "Items dropped by these trial spawners.";
  if (g === "Mob Gear") return "Gear mobs can spawn wearing or holding.";
  return "Loot that spawns inside these chests.";
}

function tableOrder(table) {
  return TABLE_INFO[table.key]?.order ?? 50;
}

function versionNote(table) {
  if (table.from) return `MC ${packNow.versionName(table.from) ?? "newer"}+`;
  if (table.until) return `before MC ${packNow.versionName(table.until) ?? "newest"}`;
  return "";
}

function groupOf(table) {
  if (TABLE_INFO[table.key]) return TABLE_INFO[table.key].group;
  const name = table.key.split(":")[1];
  if (table.type === "equipment" || /equipment/.test(name)) return "Mob Gear";
  if (/spawner|eject|ominous_items/.test(name)) return "Trial Spawners";
  if (/vault|reward/.test(name)) return "Vaults & Boss Loot";
  if (/barr+el/.test(name)) return "Barrels";
  if (/(^|[_/])pots?($|[_/])/.test(name)) return "Decorated Pots";
  return "Chests";
}

function isPureInPackRedirect(table) {
  if (table.pools.length !== 1) return false;
  const pool = table.pools[0];
  if (pool.rows.length !== 1 || !pool.rows[0].table) return false;
  if (pool.chance !== null || !same(pool.draws, [1, 1])) return false;
  if (packNow.tableChanged(table)) return false;
  return packNow.tables.some((t) => t.key === pool.rows[0].table);
}

function containerWord(table) {
  return {
    Barrels: "barrel",
    "Decorated Pots": "pot",
    "Vaults & Boss Loot": "vault",
    "Trial Spawners": "spawner",
    "Mob Gear": "mob",
  }[groupOf(table)] ?? "chest";
}

function previewText(table) {
  return {
    Barrels: ["What a player could find in one barrel", "Open Another Barrel"],
    "Decorated Pots": ["What could drop from one pot", "Break Another Pot"],
    "Vaults & Boss Loot": ["What one reward could be", "Roll Another Reward"],
    "Trial Spawners": ["What one spawner could drop", "Roll Another Drop"],
    "Mob Gear": ["What one mob could spawn with", "Spawn Another Mob"],
  }[groupOf(table)] ?? ["What a player could find in one chest", "Open Another Chest"];
}

const itemName = (id) => KNOWN.items[shortId(id)]?.[1] ?? id;

const MATERIALS = ["netherite", "diamond", "iron", "chainmail", "golden", "copper", "leather"];

function slotWordOfItem(itemId) {
  const short = shortId(itemId || "");
  if (short.includes("helmet") || short.includes("cap")) return "Helmet";
  if (short.includes("chestplate") || short.includes("tunic")) return "Chestplate";
  if (short.includes("leggings") || short.includes("pants")) return "Leggings";
  if (short.includes("boots")) return "Boots";
  if (short === "shield") return "Shield";
  if (/(sword|axe|bow|crossbow|trident|mace|spear)$/.test(short)) return "Weapon";
  return sentence(short);
}

function loadoutName(row, index) {
  const items = row.nested.flatMap((p) => p.rows).filter((r) => r.kind === "item" && r.item).map((r) => shortId(r.item));
  const mat = MATERIALS.find((m) => items.some((id) => id.startsWith(`${m}_`)));
  const pieces = [...new Set(items.map(slotWordOfItem))];
  const title = mat ? `${sentence(mat)} Loadout` : `Gear Set ${index + 1}`;
  return { title, summary: pieces.join(", ") };
}

function describe(row, pool = null) {
  if (row.kind === "nothing") {
    return {
      name: "Empty Slot (No Drop)",
      tags: [{ text: "Blank pick", tone: "info" }],
      note: "Leaves a pick empty so containers aren't always packed. Lower or remove for fuller loot.",
      isMagic: false,
      isSpecial: false,
    };
  }
  if (row.kind === "table") {
    if (row.table) {
      return {
        name: tableName(row.table),
        tags: [{ text: "Loot pool link", tone: "info" }],
        note: "",
        isMagic: false,
        isSpecial: false,
      };
    }
    const info = loadoutName(row, 0);
    return {
      name: info.title,
      tags: info.summary ? [{ text: info.summary, tone: "info" }] : [{ text: "Gear set", tone: "info" }],
      note: "",
      isMagic: false,
      isSpecial: false,
    };
  }
  if (row.kind === "other") {
    return {
      name: "Special Pack Entry",
      tags: [{ text: "Kept as-is", tone: "info" }],
      note: "",
      isMagic: false,
      isSpecial: false,
    };
  }

  let name = itemName(row.item);
  const tags = [];
  let isMagic = false;
  let isSpecial = false;

  const rowFuncs = row.index === null
    ? row.extras.map(({ kind, ...rest }) => ({ function: kind, ...rest }))
    : row.functions;
  const funcs = [...rowFuncs, ...(pool?.functions ?? [])];

  for (const func of funcs) {
    const id = functionId(func);
    if (id === "set_potion") {
      const potion = KNOWN.potions[shortId(func.id)]?.[1] ?? shortId(func.id);
      name = shortId(row.item) === "potion"
        ? potion
        : `${name}: ${potion.replace(/^Potion of (the )?/, "")}`;
      tags.push({ text: "Potion", tone: "potion" });
    } else if (id === "enchant_randomly" || id === "enchant_with_levels") {
      if (shortId(row.item) === "book") name = "Enchanted Book";
      const list = [].concat(func.options ?? []).filter((o) => !String(o).startsWith("#")).map((o) => sentence(shortId(o)));
      tags.push({ text: list.length && list.length < 6 ? list.join(" / ") : "Random enchant", tone: "magic" });
      isMagic = true;
    } else if (id === "set_enchantments") {
      if (shortId(row.item) === "book") name = "Enchanted Book";
      for (const [e, level] of Object.entries(func.enchantments ?? {})) {
        tags.push({ text: `${sentence(shortId(e))}${typeof level === "number" ? ` ${level}` : ""}`, tone: "magic" });
      }
      isMagic = true;
    } else if (id === "set_components") {
      const title = func.components?.["minecraft:item_name"] ?? func.components?.["minecraft:custom_name"];
      const customText = typeof title === "string"
        ? title
        : title && typeof title === "object" && typeof title.text === "string"
          ? title.text
          : null;
      if (customText) {
        name = customText;
        tags.push({ text: "Custom item", tone: "trim" });
        isSpecial = true;
      }
      if (func.components?.["minecraft:trim"]) {
        tags.push({ text: "Armor trim", tone: "trim" });
        isSpecial = true;
      } else if (!customText) {
        tags.push({ text: "Custom data", tone: "trim" });
        isSpecial = true;
      }
    } else if (id === "set_damage") {
      tags.push({ text: "Worn durability", tone: "worn" });
    } else if (id === "set_stew_effect") {
      tags.push({ text: "Effect stew", tone: "potion" });
    } else if (id === "set_instrument") {
      tags.push({ text: "Random horn sound", tone: "trim" });
    } else if (id === "set_ominous_bottle_amplifier") {
      tags.push({ text: "Random level", tone: "potion" });
    } else if (id !== "set_count") {
      tags.push({ text: "Special", tone: "info" });
    }
  }

  // Deduplicate tags by text
  const seen = new Set();
  const uniqueTags = tags.filter((t) => {
    if (seen.has(t.text)) return false;
    seen.add(t.text);
    return true;
  });

  return { name, tags: uniqueTags, note: "", isMagic, isSpecial };
}

// ------------------------------------------------------------ sample simulator

const randInt = (low, high) => {
  const a = Math.round(Math.min(low, high));
  const b = Math.round(Math.max(low, high));
  return a + Math.floor(Math.random() * (b - a + 1));
};

function pickWeighted(rows) {
  const active = rows.filter((r) => !r.removed && r.rarity > 0);
  const total = active.reduce((sum, r) => sum + r.rarity, 0);
  if (!total) return null;
  let roll = Math.random() * total;
  for (const row of active) {
    roll -= row.rarity;
    if (roll <= 0) return row;
  }
  return active[active.length - 1] ?? null;
}

function findTargetTable(key) {
  const matches = packNow.tables.filter((t) => t.key === key);
  return matches[matches.length - 1] ?? null;
}

function rollPool(pool, depth, out) {
  if (depth > 6) return;
  if (pool.chance !== null && Math.random() >= pool.chance) return;
  const rolls = pool.draws ? randInt(pool.draws[0], pool.draws[1]) : 1;
  for (let i = 0; i < rolls; i++) {
    const row = pickWeighted(pool.rows);
    if (!row || row.kind === "nothing") continue;
    if (row.kind === "table") {
      if (row.table) {
        const target = findTargetTable(row.table);
        if (target) rollTable(target, depth + 1, out);
      } else if (row.nested.length) {
        for (const sub of row.nested) rollPool(sub, depth + 1, out);
      }
      continue;
    }
    if (row.kind !== "item") continue;
    const count = row.amount ? randInt(row.amount[0], row.amount[1]) : 1;
    if (count <= 0) continue;
    const info = describe(row, pool);
    const plain = !info.isMagic && !info.isSpecial && info.tags.length === 0;
    const key = plain ? `plain:${info.name}` : `unique:${row.id}:${Math.random()}`;
    out.push({ key, name: info.name, count, isMagic: info.isMagic, isSpecial: info.isSpecial, tags: info.tags });
  }
}

function rollTable(table, depth, out) {
  if (depth > 6) return;
  for (const pool of table.pools) rollPool(pool, depth, out);
}

function rollTableSample(table) {
  const raw = [];
  rollTable(table, 0, raw);
  const grouped = new Map();
  for (const entry of raw) {
    if (entry.key.startsWith("plain:") && grouped.has(entry.key)) {
      grouped.get(entry.key).count += entry.count;
    } else {
      grouped.set(entry.key, { ...entry });
    }
  }
  const list = [...grouped.values()];
  lastSample.set(table.id, list);
  return list;
}

function sampleChipsHtml(items) {
  if (!items.length) {
    return `<span class="loot-chip is-empty">Empty roll (nothing dropped this time)</span>`;
  }
  return items.map((item) => {
    const cls = item.isMagic ? " is-magic" : item.isSpecial ? " is-special" : "";
    const qty = item.count > 1 ? `<span class="qty">${item.count}x</span>` : "";
    const extra = item.tags.length && item.tags[0].tone === "magic" && item.name !== "Enchanted Book"
      ? ` <span class="quiet">(${esc(item.tags[0].text)})</span>` : "";
    return `<span class="loot-chip${cls}">${qty}<span>${esc(item.name)}${extra}</span></span>`;
  }).join("");
}

// --------------------------------------------------------------- view helpers

function percent(chance) {
  if (chance === null) return "varies";
  const value = chance * 100;
  if (value === 0) return "0%";
  if (value < 0.1) return "< 0.1%";
  return `${value < 10 ? Math.round(value * 10) / 10 : value > 99 && value < 100 ? "> 99" : Math.round(value)}%`;
}

function barClass(chance, isEmpty) {
  if (isEmpty) return "bar-empty";
  if (chance === null) return "bar-mid";
  if (chance >= 0.3) return "bar-high";
  if (chance >= 0.1) return "bar-mid";
  return "bar-low";
}

function rollSummaryText(pool, table) {
  const word = containerWord(table);
  if (!pool.draws) return `Pack controls how many times this picks`;
  const [rawLow, rawHigh] = pool.draws;
  const low = Math.round(rawLow);
  const high = Math.round(rawHigh);
  if (low === 0 && high === 0) return `Disabled (0 picks)`;
  if (low === 1 && high === 1) {
    return groupOf(table) === "Mob Gear" ? `Picks 1 item per mob` : `Picks once per ${word}`;
  }
  if (low === high) return `Picks ${low} times per ${word}`;
  return `Picks ${low} to ${high} times per ${word}`;
}

function isVaultMixTable(table) {
  return groupOf(table) === "Vaults & Boss Loot"
    && table.pools.every((p) => p.rows.every((r) => r.kind === "table"));
}

function poolTitle(table, pool, index, total, options = {}) {
  if (options.slotMode) {
    const items = pool.rows.filter((r) => r.kind === "item" && r.item);
    if (items.length) {
      const slot = slotWordOfItem(items[0].item);
      if (slot === "Shield") return "Offhand / Shield Slot";
      return `${slot} Slot`;
    }
    return `Gear Slot ${index + 1}`;
  }
  if (pool.rows.some((r) => r.nested.length > 0)) {
    return "Loadout Picker (picks 1 set per mob)";
  }
  if (isVaultMixTable(table)) {
    if (pool.chance !== null) return "Bonus Unique Jackpot";
    const names = pool.rows.map((r) => (r.table ? tableName(r.table) : "")).join(" ");
    if (/common/i.test(names) && /rare/i.test(names)) return "Guaranteed Drop (Common or Rare)";
    if (/common/i.test(names)) return "Extra Common Drops";
    if (/unique/i.test(names)) return "Bonus Unique Jackpot";
    return `Reward Tier ${index + 1}`;
  }
  if (total === 1) return "Loot List";
  const active = pool.rows.filter((r) => !r.removed);
  const real = active.filter((r) => r.kind === "item");
  const hasEmpty = active.some((r) => r.kind === "nothing");
  if (real.length === 1 && hasEmpty) {
    return `Bonus Drop: ${describe(real[0], pool).name}`;
  }
  if (real.length === 1 && !hasEmpty && pool.draws && pool.draws[0] === 0) {
    return `Optional Drop: ${describe(real[0], pool).name}`;
  }
  if (index === 0) return "Main Loot";
  const totalW = active.reduce((s, r) => s + r.rarity, 0);
  const emptyW = active.filter((r) => r.kind === "nothing").reduce((s, r) => s + r.rarity, 0);
  if (totalW > 0 && emptyW / totalW >= 0.5) return "Bonus Treasure Roll";
  return `Extra Loot Group ${index + 1}`;
}

const numberBox = (id, label, value, low, high, step = "1") =>
  `<span class="num"><input type="number" inputmode="numeric" id="${esc(id)}" aria-label="${esc(label)}" value="${esc(value)}" min="${esc(low)}" max="${esc(high)}" step="${esc(step)}"></span>`;

const pairBoxes = (id, label, [low, high], least, most) =>
  `<span class="pair">${numberBox(`${id}-low`, `${label}, min`, low, least, most)}<span>-</span>${numberBox(`${id}-high`, `${label}, max`, high, least, most)}</span>`;

function rowHtml(row, pool, table, where = false) {
  const info = describe(row, pool);
  const id = `row-${row.id}`;
  const since = packNow.sinceOf(row);
  const activeCount = pool.rows.filter((r) => !r.removed).length;
  const changed = Pack.rowChanged(row);

  if (row.removed) {
    return `<div class="row changed removed">
      <div class="name">
        <span class="item-title">${esc(info.name)}</span>
        ${where ? whereHtml(table) : ""}
      </div>
      <div></div><div></div>
      <div class="quiet">Removed</div>
      <div class="row-actions">
        <button type="button" class="restore-btn" id="${id}-back">${ICONS.restore}<span>Restore</span></button>
      </div>
    </div>`;
  }

  const isEmpty = row.kind === "nothing";
  let chance;
  let chanceText;
  if (isEmpty) {
    const total = pool.rows.filter((r) => !r.removed).reduce((sum, r) => sum + r.rarity, 0);
    chance = total ? row.rarity / total : 0;
    chanceText = `${percent(chance)} / pick`;
  } else {
    chance = chanceOf(pool, row);
    chanceText = percent(chance);
  }

  const link = row.table && packNow.tables.find((t) => t.key === row.table);
  const titleHtml = link
    ? `<button type="button" class="link item-title" data-open="${esc(link.id)}">${esc(info.name)} ${ICONS.external}</button>`
    : row.kind === "item"
      ? `<button type="button" class="item-title swap-btn" id="${id}-swap" aria-haspopup="listbox" title="Click to swap this for another item"><span>${esc(info.name)}</span>${ICONS.chevron}</button>`
      : `<span class="item-title">${esc(info.name)}</span>`;
  const original = Pack.replacedBy(pool, row);
  const note = original ? `Was ${describe(original, pool).name}` : info.note;

  const tagsHtml = [
    ...info.tags.map((t) => `<span class="tag ${esc(t.tone)}">${esc(t.text)}</span>`),
    since ? `<span class="tag version" title="Players on an older Minecraft version just won't see this item.">MC ${esc(since)}+</span>` : "",
  ].filter(Boolean).join("");

  const weightCell = activeCount <= 1
    ? `<span class="only-item" title="Only entry in this pool">Only item</span>`
    : `<div class="step-inner">
        <button type="button" id="${id}-less" title="Lower by ${stepFor(row.rarity - 1)}" aria-label="Lower weight for ${esc(info.name)}">-</button>
        ${numberBox(`${id}-rarity`, `Weight for ${info.name}`, row.rarity, 1, 100000)}
        <button type="button" id="${id}-more" title="Raise by ${stepFor(row.rarity)}" aria-label="Raise weight for ${esc(info.name)}">+</button>
      </div>`;

  const amountCell = row.kind !== "item"
    ? `<span class="quiet"></span>`
    : row.amount
      ? pairBoxes(`${id}-amount`, `Stack size for ${info.name}`, row.amount, 0, 999)
      : `<span class="quiet">Fixed by pack</span>`;

  const resetBtn = original || (row.index !== null && changed)
    ? `<button type="button" class="icon-btn ghost" id="${id}-reset" aria-label="Reset ${esc(info.name)}" title="Reset this item">${ICONS.reset}</button>`
    : "";

  const rowCls = ["row", changed ? "changed" : "", isEmpty ? "is-empty" : ""].filter(Boolean).join(" ");

  return `<div class="${rowCls}">
    <div class="name">
      ${titleHtml}
      ${tagsHtml ? `<div class="tags">${tagsHtml}</div>` : ""}
      ${note ? `<span class="row-note">${esc(note)}</span>` : ""}
      ${where ? whereHtml(table) : ""}
    </div>
    <div class="cell step" data-title="Weight">${weightCell}</div>
    <div class="cell" data-title="Stack">${amountCell}</div>
    <div class="cell chance" data-title="${isEmpty ? "Blank / pick" : "Drop chance"}">
      <div class="chance-inner">
        <span class="chance-track"><i class="chance-fill ${barClass(chance, isEmpty)}" style="--part:${Math.min(100, Math.max(0, (chance ?? 0) * 100))}%"></i></span>
        <span>${esc(chanceText)}</span>
      </div>
    </div>
    <div class="row-actions">
      ${resetBtn}
      <button type="button" class="danger-btn" id="${id}-remove" aria-label="Remove ${esc(info.name)}" title="Remove">${ICONS.trash}<span>Remove</span></button>
    </div>
  </div>`;
}

const whereHtml = (table) =>
  `<span class="where-line">in <button type="button" class="link" data-open="${esc(table.id)}">${esc(tableName(table.key))}</button>${versionNote(table) ? ` (${esc(versionNote(table))})` : ""}</span>`;

const titlesHtml = (word) =>
  `<div class="row titles">
    <div>Item</div>
    <div title="Higher weight means more common compared to other items in this list">Weight</div>
    <div>Stack (min - max)</div>
    <div title="Chance to get at least one per ${esc(word)}">Drop chance</div>
    <div></div>
  </div>`;

function poolHtml(table, pool, path, index, total, options = {}) {
  const word = containerWord(table);
  const id = `pool-${path.join("-")}`;
  const title = poolTitle(table, pool, index, total, options);
  const summary = rollSummaryText(pool, table);
  const isGear = groupOf(table) === "Mob Gear";

  const rollsControl = pool.draws
    ? `<span class="control-group"><span>Picks</span>${pairBoxes(`${id}-draws`, "Picks", pool.draws, 0, 200)}</span>`
    : "";
  const chanceLabel = isGear ? "Equip chance" : "Trigger chance";
  const chanceControl = pool.chance === null
    ? ""
    : `<span class="control-group"><span>${chanceLabel}</span>${numberBox(`${id}-chance`, chanceLabel, Math.round(pool.chance * 1000) / 10, 0, 100, "any")}<span>%</span></span>`;

  const canAdd = !options.noAdd && !pool.rows.every((r) => r.kind === "table");
  const rowsBody = pool.rows.length
    ? Pack.shownRows(pool).map((row) => rowHtml(row, pool, table)).join("")
    : `<p class="pool-empty-state">Nothing in this list yet.</p>`;

  return `<section class="pool-card">
    <div class="pool-head">
      <div class="pool-head-left">
        <h3>${esc(title)}</h3>
        <p class="pool-summary">${esc(summary)}</p>
      </div>
      <div class="pool-controls">${rollsControl}${chanceControl}${canAdd ? `<button type="button" id="${id}-add-top">${ICONS.plus}<span>Add Item</span></button>` : ""}</div>
    </div>
    ${pool.rows.length ? titlesHtml(word) : ""}
    ${rowsBody}
    ${canAdd ? `<div class="pool-footer"><button type="button" id="${id}-add">${ICONS.plus}<span>Add Item</span></button></div>` : ""}
  </section>`;
}

function renderTipBar() {
  if (tipDismissed) return "";
  return `<div class="tip-bar" id="tip-bar">
    <span class="tip-text">${ICONS.info}<span><strong>Weight</strong> compares items inside the same list (a weight of 6 shows up twice as often as 3). The bar shows the real drop chance.</span></span>
    <button type="button" class="tip-close" id="tip-close" aria-label="Dismiss tip">${ICONS.close}</button>
  </div>`;
}

function tableHtml(table) {
  const sample = lastSample.has(table.id) ? lastSample.get(table.id) : rollTableSample(table);
  const [previewTitle, previewButton] = previewText(table);
  const vNote = versionNote(table);
  const changed = packNow.tableChanged(table);

  // Check if this is a clean single-loadout Mob Gear table (e.g. Strongholds / Mansions equipment)
  const singleLoadout = table.pools.length === 1
    && table.pools[0].rows.length === 1
    && table.pools[0].rows[0].nested.length > 0
    && !table.pools[0].rows[0].removed
    && !Pack.isChanged(table.pools[0])
    && table.pools[0].chance === null
    && same(table.pools[0].draws, [1, 1]);

  // Check if this is a multi-loadout Mob Gear table (e.g. Trial Chamber equipment)
  const multiLoadout = !singleLoadout
    && table.pools.length === 1
    && table.pools[0].rows.some((r) => r.nested.length > 0);

  let bodyHtml = "";
  if (!table.pools.length) {
    bodyHtml = `<section class="pool-card"><p class="pool-empty-state">This container is empty in the pack.</p></section>`;
  } else if (singleLoadout) {
    const nested = table.pools[0].rows[0].nested;
    bodyHtml = nested.map((pool, i) => poolHtml(table, pool, [0, 0, i], i, nested.length, { slotMode: true })).join("");
  } else if (multiLoadout) {
    const topPool = table.pools[0];
    const pickerCard = poolHtml(table, topPool, [0], 0, 1, { noAdd: true });
    const groups = topPool.rows.map((row, rowIndex) => {
      if (row.removed || !row.nested.length) return "";
      const info = loadoutName(row, rowIndex);
      const pct = percent(chanceOf(topPool, row));
      const slots = row.nested.map((sub, si) => poolHtml(table, sub, [0, rowIndex, si], si, row.nested.length, { slotMode: true })).join("");
      return `<section class="loadout-group">
        <div class="loadout-head">
          <div class="loadout-title">${ICONS.mob}<h3>${esc(info.title)}</h3><span class="pill">${esc(pct)} pick rate</span></div>
          <span class="quiet">${esc(info.summary)}</span>
        </div>
        <div class="loadout-slots">${slots}</div>
      </section>`;
    }).join("");
    bodyHtml = pickerCard + groups;
  } else {
    const allPools = Pack.poolsOf(table.pools);
    bodyHtml = allPools.map(({ pool, path }, i) => poolHtml(table, pool, path, i, allPools.length)).join("");
  }

  return `<div class="view-inner">
    <div class="view-head">
      <div class="view-head-text">
        <div class="view-title-row">
          <h2>${esc(tableName(table.key))}</h2>
          ${vNote ? `<span class="pill offline-pill">${esc(vNote)}</span>` : ""}
        </div>
        <p class="view-desc">${esc(tableDesc(table))}</p>
      </div>
      <div class="view-actions">
        <button type="button" id="reset"${changed ? "" : " disabled"}>${ICONS.reset}<span>Reset This List</span></button>
      </div>
    </div>

    <section class="preview-card" aria-label="Random example">
      <div class="preview-head">
        <div>
          <span class="preview-title">${ICONS.dice}<span>${esc(previewTitle)}</span></span>
          <span class="preview-sub">Just a random example, made with your numbers below. It does not change your pack.</span>
        </div>
        <button type="button" id="roll-sample">${ICONS.dice}<span>${esc(previewButton)}</span></button>
      </div>
      <div class="loot-chips" id="sample-output">${sampleChipsHtml(sample)}</div>
    </section>

    ${renderTipBar()}
    ${bodyHtml}
  </div>`;
}

const matches = (text) => text.toLowerCase().includes(query);

function hits(table) {
  const fits = (row, pool) => matches(describe(row, pool).name) || matches(shortId(row.item)) || matches(itemName(row.item));
  return Pack.poolsOf(table.pools).flatMap(({ pool, path }) => Pack.shownRows(pool)
    .filter((row) => row.kind === "item" && [row, Pack.replacedBy(pool, row)].some((r) => r && fits(r, pool)))
    .map((row) => ({ row, pool, path, table })));
}

function searchHtml() {
  const found = packNow.tables.flatMap(hits);
  if (!found.length) {
    return `<div class="view-inner">
      <div class="view-head">
        <div class="view-head-text">
          <h2>No matches for "${esc(query)}"</h2>
          <p class="view-desc">Pick any chest, barrel, or vault on the left and click <strong>Add Item</strong> to put it in.</p>
        </div>
      </div>
    </div>`;
  }
  const shownHits = found.slice(0, 150);
  const more = found.length > 150
    ? `<p class="quiet">Showing the first 150 matches. Type a bit more to narrow it down.</p>`
    : "";
  return `<div class="view-inner">
    <div class="view-head">
      <div class="view-head-text">
        <h2>"${esc(query)}" appears in ${found.length} ${found.length === 1 ? "place" : "places"}</h2>
        <p class="view-desc">Edit it right here, or click a container name to open the full list.</p>
      </div>
    </div>
    ${renderTipBar()}
    <section class="pool-card">
      ${titlesHtml("container")}
      ${shownHits.map((h) => rowHtml(h.row, h.pool, h.table, true)).join("")}
    </section>
    ${more}
  </div>`;
}

function navButtonHtml(t) {
  const v = versionNote(t);
  const changed = packNow.tableChanged(t);
  return `<button type="button" data-open="${esc(t.id)}" aria-current="${t.id === shown}">
    <span class="nav-label">${esc(tableName(t.key))}${v ? ` <small>(${esc(v)})</small>` : ""}</span>
    ${changed ? `<span class="nav-dot" title="Edited"></span>` : ""}
  </button>`;
}

function listHtml() {
  const filtered = packNow.tables.filter((t) => {
    if (navFilter === "edited" && !packNow.tableChanged(t)) return false;
    if (!query) return true;
    return matches(tableName(t.key)) || matches(t.key) || hits(t).length > 0;
  });

  const redirects = filtered.filter((t) => isPureInPackRedirect(t) && t.id !== shown);
  const visible = filtered.filter((t) => !isPureInPackRedirect(t) || t.id === shown);

  const mainGroups = GROUPS.map((group) => {
    const inside = visible
      .filter((t) => groupOf(t) === group)
      .sort((a, b) => tableOrder(a) - tableOrder(b) || tableName(a.key).localeCompare(tableName(b.key)));
    if (!inside.length) return "";
    return `<div class="nav-group-title">${GROUP_ICONS[group]}<span>${esc(group)}</span></div>${inside.map(navButtonHtml).join("")}`;
  }).join("");

  const redirectSection = redirects.length && !query && navFilter === "all"
    ? `<details class="redirects">
        <summary>Internal shortcuts (${redirects.length})</summary>
        <div class="redirect-list">${redirects.map(navButtonHtml).join("")}</div>
      </details>`
    : "";

  if (!mainGroups && !redirectSection) {
    return navFilter === "edited"
      ? `<p class="nav-empty">No edited lists yet. Change any item to see it here.</p>`
      : `<p class="nav-empty">Nothing matched your search.</p>`;
  }
  return mainGroups + redirectSection;
}

function render() {
  const focused = document.activeElement?.id;
  const table = packNow.tables.find((t) => t.id === shown);
  const editedCount = packNow.tables.filter((t) => packNow.tableChanged(t)).length;

  $("tables").innerHTML = listHtml();
  $("view").innerHTML = table ? tableHtml(table) : searchHtml();

  $("edited-count").textContent = String(editedCount);
  $("edited-count").classList.toggle("has-edits", editedCount > 0);
  $("filter-all").setAttribute("aria-pressed", String(navFilter === "all"));
  $("filter-edited").setAttribute("aria-pressed", String(navFilter === "edited"));
  $("search-clear").hidden = !query;

  const status = $("status");
  if (!editedCount) {
    status.textContent = "No edits yet";
    status.className = "status-pill";
  } else if (isSaved()) {
    status.textContent = `${editedCount} ${editedCount === 1 ? "list" : "lists"} edited (saved)`;
    status.className = "status-pill is-saved";
  } else {
    status.textContent = `${editedCount} ${editedCount === 1 ? "list" : "lists"} edited (unsaved)`;
    status.className = "status-pill is-unsaved";
  }

  $("undo").disabled = !undoList.length;
  $("save").disabled = isSaved();
  if (focused) $(focused)?.focus({ preventScroll: true });
}

const stateNow = () => JSON.stringify(packNow.changes());
const isSaved = () => stateNow() === savedState;

function openTable(id) {
  shown = id;
  render();
  $("view").scrollTop = 0;
}

const firstTable = () => {
  for (const g of GROUPS) {
    const inside = packNow.tables
      .filter((t) => groupOf(t) === g && !isPureInPackRedirect(t))
      .sort((a, b) => tableOrder(a) - tableOrder(b) || tableName(a.key).localeCompare(tableName(b.key)));
    if (inside.length) return inside[0].id;
  }
  return packNow.tables[0].id;
};

// -------------------------------------------------------------------- editing

function edit(change) {
  const before = stateNow();
  change();
  if (stateNow() !== before) undoList.push(before);
  // Wait until the browser has moved focus to the next input so we can restore it.
  setTimeout(render);
}

function findRow(id) {
  for (const table of packNow.tables) {
    for (const { pool } of Pack.poolsOf(table.pools)) {
      const row = pool.rows.find((r) => r.id === id);
      if (row) return { row, pool, table };
    }
  }
  return null;
}

function findPool(path) {
  const table = packNow.tables.find((t) => t.id === shown);
  return Pack.poolsOf(table.pools).find((p) => p.path.join("-") === path).pool;
}

function setPair(pair, end, value) {
  if (end === "low") return [value, Math.max(value, pair[1])];
  return [Math.min(value, pair[0]), value];
}

// Larger weights step by larger amounts so adjusting 500 does not take forever.
const stepFor = (rarity) => 10 ** Math.max(0, Math.floor(Math.log10(Math.max(rarity, 1))) - 1);

$("view").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.open) return openTable(button.dataset.open);
  if (button.id === "roll-sample") {
    const table = packNow.tables.find((t) => t.id === shown);
    if (table) $("sample-output").innerHTML = sampleChipsHtml(rollTableSample(table));
    return;
  }
  if (button.id === "tip-close") {
    tipDismissed = true;
    try {
      localStorage.setItem(TIP_KEY, "1");
    } catch { /* ignore */ }
    $("tip-bar")?.remove();
    return;
  }
  if (button.id === "reset") {
    const table = packNow.tables.find((t) => t.id === shown);
    return edit(() => {
      packNow.resetTable(table);
      lastSample.delete(table.id);
    });
  }
  const poolMatch = button.id.match(/^pool-([\d-]+?)-add(-top)?$/);
  if (poolMatch) return openPicker(findPool(poolMatch[1]));

  const match = button.id.match(/^row-(\d+)-(less|more|remove|back|reset|swap)$/);
  const found = match && findRow(Number(match[1]));
  if (!found) return;
  const { row, pool, table } = found;
  if (match[2] === "swap") return openSwap(row, pool, table);
  edit(() => {
    if (match[2] === "less") row.rarity = Math.max(1, row.rarity - stepFor(row.rarity - 1));
    if (match[2] === "more") row.rarity += stepFor(row.rarity);
    if (match[2] === "back") row.removed = false;
    if (match[2] === "reset") {
      const own = Pack.replacedBy(pool, row) ?? row;
      if (own !== row) pool.rows.splice(pool.rows.indexOf(row), 1);
      Object.assign(own, { removed: false }, clone(own.before));
    }
    if (match[2] === "remove") {
      if (row.index === null) pool.rows.splice(pool.rows.indexOf(row), 1);
      else row.removed = true;
    }
    lastSample.delete(table.id);
  });
});

$("view").addEventListener("change", (event) => {
  const box = event.target;
  const low = Number(box.min);
  const high = Number(box.max);
  const typed = Number(box.value);
  if (box.value.trim() === "" || !Number.isFinite(typed)) return setTimeout(render);
  const limited = Math.min(high, Math.max(low, typed));
  const value = box.step === "any" ? limited : Math.round(limited);

  const ofPool = box.id.match(/^pool-([\d-]+)-(draws-low|draws-high|chance)$/);
  if (ofPool) {
    const table = packNow.tables.find((t) => t.id === shown);
    const pool = findPool(ofPool[1]);
    return edit(() => {
      if (ofPool[2] === "chance") pool.chance = Math.round(value * 10) / 1000;
      else pool.draws = setPair(pool.draws, ofPool[2].slice(6), value);
      lastSample.delete(table.id);
    });
  }

  const ofRow = box.id.match(/^row-(\d+)-(rarity|amount-low|amount-high)$/);
  if (ofRow) {
    const { row, table } = findRow(Number(ofRow[1]));
    edit(() => {
      if (ofRow[2] === "rarity") row.rarity = value;
      else row.amount = setPair(row.amount, ofRow[2].slice(7), value);
      lastSample.delete(table.id);
    });
  }
});

$("tables").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button?.dataset.open) openTable(button.dataset.open);
});

$("search").addEventListener("input", () => {
  query = $("search").value.trim().toLowerCase();
  if (query) shown = null;
  else shown ??= firstTable();
  render();
});

$("search-clear").addEventListener("click", () => {
  $("search").value = "";
  query = "";
  shown ??= firstTable();
  render();
  $("search").focus();
});

$("filter-all").addEventListener("click", () => {
  navFilter = "all";
  render();
});
$("filter-edited").addEventListener("click", () => {
  navFilter = "edited";
  render();
});

function undo() {
  if (!undoList.length) return;
  const state = JSON.parse(undoList.pop());
  packNow.tables.forEach((table) => packNow.resetTable(table));
  packNow.apply(state);
  lastSample.clear();
  render();
}
$("undo").addEventListener("click", undo);
document.addEventListener("keydown", (event) => {
  const typing = event.target.matches?.("input[type=search]") || document.querySelector("dialog[open]");
  if (packNow && !typing && (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
    event.preventDefault();
    undo();
  }
});

// ------------------------------------------------------------- add item modal

const POTIONS = ["potion", "splash_potion", "lingering_potion", "tipped_arrow"];
const ENCHANTABLE = /_(sword|pickaxe|axe|shovel|hoe|spear|helmet|chestplate|leggings|boots)$|^(bow|crossbow|trident|mace|fishing_rod|elytra|shield|shears)$/;
const ENCHANTED = { kind: "enchant_randomly", options: "#minecraft:on_random_loot" };
const QUICK_ITEMS = [
  "diamond",
  "emerald",
  "netherite_scrap",
  "golden_apple",
  "enchanted_golden_apple",
  "enchanted_book",
  "totem_of_undying",
  "ender_pearl",
  "experience_bottle",
  "potion",
  "mace",
  "heavy_core",
];

function openPicker(pool) {
  pickFor = pool;
  picked = null;
  $("pick-search").value = "";
  pickerList();
  $("picker").showModal();
  $("pick-search").focus();
}

function renderQuickPicks() {
  const box = $("pick-quick");
  if ($("pick-search").value.trim()) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const chips = QUICK_ITEMS.filter((id) => KNOWN.items[id]);
  box.hidden = !chips.length;
  box.innerHTML = chips.map((id) =>
    `<button type="button" data-quick="${esc(id)}" aria-pressed="${picked === id}">${esc(KNOWN.items[id][1])}</button>`
  ).join("");
}

// entries: [[id, [since, name]], ...]. A full ID of a modded item comes first, with nothing for "since".
function searchItems(entries, text) {
  const wanted = text.replace(/^minecraft:/, "");
  const tokens = wanted.split(/\s+/).filter(Boolean);
  const score = (id, name) => (name === wanted || id === wanted ? 0 : name.startsWith(wanted) ? 1 : 2);
  const found = entries
    .filter(([id, [, name]]) => {
      if (id === "air") return false;
      if (!tokens.length) return true;
      const lname = name.toLowerCase();
      return tokens.every((tok) => lname.includes(tok) || id.includes(tok));
    })
    .sort(([a, [, x]], [b, [, y]]) => score(a, x.toLowerCase()) - score(b, y.toLowerCase()) || x.localeCompare(y));
  const custom = /^(?!minecraft:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(text) ? [[text, [null, text]]] : [];
  return [...custom, ...found].slice(0, 80);
}

const itemHint = (since) => (since === null ? "Modded item" : KNOWN.versions[since] > packNow.formats[0] ? `MC ${since}+` : "");

function pickerList() {
  const text = $("pick-search").value.trim().toLowerCase();
  $("pick-list").innerHTML = searchItems(Object.entries(KNOWN.items), text).map(([id, [since, name]]) =>
    `<button type="button" role="option" data-item="${esc(id)}" aria-selected="${id === picked}"><span>${esc(name)}</span>
     <small>${esc(itemHint(since))}</small></button>`
  ).join("") || `<p class="quiet">No matching item found. Check the spelling or enter a modded ID like <code>mod:item</code>.</p>`;
  renderQuickPicks();
  pickerOptions();
}

function pickerOptions() {
  const id = picked;
  $("pick-add").disabled = !id;
  if (!id) {
    $("pick-options").innerHTML = "";
    return;
  }
  const since = KNOWN.items[id]?.[0];
  const parts = [];
  if (POTIONS.includes(id)) {
    const effects = Object.entries(KNOWN.potions)
      .filter(([p]) => !["water", "mundane", "thick", "awkward"].includes(p))
      .sort((a, b) => a[1][1].localeCompare(b[1][1]));
    parts.push(`<label for="pick-potion">Potion effect <select id="pick-potion">${effects.map(([p, [from, name]]) =>
      `<option value="${p}">${esc(name)}${KNOWN.versions[from] > packNow.formats[0] ? ` (MC ${from}+)` : ""}</option>`
    ).join("")}</select></label>`);
  }
  if (id === "enchanted_book") {
    parts.push(`<div class="callout">Gets a random enchantment automatically when it drops.</div>`);
  }
  if (ENCHANTABLE.test(id)) {
    parts.push(`<label><input type="checkbox" id="pick-enchant"> Give it a random enchantment</label>`);
  }
  if (since && KNOWN.versions[since] > packNow.formats[0]) {
    parts.push(`<div class="callout">New in Minecraft ${esc(since)}. Older Minecraft versions automatically skip this item so the rest of the loot keeps working.</div>`);
  }
  if (id.includes(":")) {
    parts.push(`<div class="callout warn">Only add this if the mod is installed on your world/server. If the mod is missing, Minecraft drops the whole loot list.</div>`);
  }
  $("pick-options").innerHTML = parts.join("");
}

function pickerAdd() {
  if (!picked) return;
  const extras = [];
  let item = picked;
  if (item === "enchanted_book") {
    item = "book";
    extras.push(ENCHANTED);
  }
  if ($("pick-potion")) extras.push({ kind: "set_potion", id: `minecraft:${$("pick-potion").value}` });
  if ($("pick-enchant")?.checked) extras.push(ENCHANTED);
  $("picker").close();
  let row;
  edit(() => {
    row = packNow.addRow(pickFor, item, extras);
    if (shown) lastSample.delete(shown);
  });
  setTimeout(() => {
    const box = $(`row-${row.id}-rarity`);
    box?.scrollIntoView({ block: "center" });
    box?.focus();
    box?.select();
  }, 20);
}

$("pick-search").addEventListener("input", () => { picked = null; pickerList(); });
$("pick-search").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const first = $("pick-list").querySelector("button");
  if (picked) pickerAdd();
  else if (first) { picked = first.dataset.item; pickerList(); }
});
$("pick-quick").addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-quick]");
  if (!btn) return;
  picked = btn.dataset.quick;
  pickerList();
});
$("pick-list").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  picked = button.dataset.item;
  for (const other of $("pick-list").children) other.setAttribute("aria-selected", String(other === button));
  renderQuickPicks();
  pickerOptions();
});
$("pick-list").addEventListener("dblclick", pickerAdd);
$("pick-add").addEventListener("click", pickerAdd);

// ------------------------------------------------- swapping an item in its row

// Every item, with each potion as a choice of its own ("potion|healing").
const SWAP_ITEMS = [
  ...Object.entries(KNOWN.items).filter(([id]) => !POTIONS.includes(id)),
  ...POTIONS.filter((id) => KNOWN.items[id]).flatMap((id) => Object.entries(KNOWN.potions)
    .filter(([p]) => !["water", "mundane", "thick", "awkward"].includes(p))
    .map(([p, [since, name]]) => [`${id}|${p}`,
      [since, id === "potion" ? name : `${KNOWN.items[id][1]}: ${name.replace(/^Potion of (the )?/, "")}`]])),
];
const GEAR_EXTRAS = ["enchant_randomly", "enchant_with_levels", "set_damage"];
let swapFor = null;

function openSwap(row, pool, table) {
  swapFor = { row, pool, table };
  $("swap-search").value = "";
  $("swap-search").placeholder = `Swap ${describe(row, pool).name} for...`;
  $("swap").hidden = false;
  swapList();
  $("swap-search").focus({ preventScroll: true });
}

function closeSwap() {
  swapFor = null;
  $("swap").hidden = true;
}

function placeSwap() {
  const at = swapFor && $(`row-${swapFor.row.id}-swap`)?.getBoundingClientRect();
  if (!at) return closeSwap();
  const box = $("swap");
  const { offsetWidth: width, offsetHeight: height } = box;
  box.style.left = `${Math.max(8, Math.min(at.left - 8, innerWidth - width - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(at.top - 8, innerHeight - height - 8))}px`;
}

function swapList() {
  const text = $("swap-search").value.trim().toLowerCase();
  const popular = SWAP_ITEMS.filter(([id]) => QUICK_ITEMS.includes(id));
  const found = text ? searchItems(SWAP_ITEMS, text) : popular;
  $("swap-list").innerHTML = found.map(([id, [since, name]], i) =>
    `<button type="button" role="option" tabindex="-1" id="swap-${i}" data-item="${esc(id)}"><span>${esc(name)}</span><small>${esc(itemHint(since))}</small></button>`
  ).join("") || `<p class="quiet">No matching item found.</p>`;
  $("swap-list").scrollTop = 0;
  markSwap(text ? 0 : -1);
  placeSwap();
}

function markSwap(index) {
  const options = [...$("swap-list").querySelectorAll("button")];
  options.forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
  if (options[index]) $("swap-search").setAttribute("aria-activedescendant", options[index].id);
  else $("swap-search").removeAttribute("aria-activedescendant");
  options[index]?.scrollIntoView({ block: "nearest" });
}

function swapTo(choice) {
  const { row, pool, table } = swapFor;
  let [item, potion] = choice.split("|");
  const extras = [];
  if (potion) extras.push({ kind: "set_potion", id: `minecraft:${potion}` });
  if (item === "enchanted_book") {
    item = "book";
    extras.push(ENCHANTED);
  }
  const fullId = item.includes(":") ? item : `minecraft:${item}`;
  closeSwap();
  let now = row;
  edit(() => {
    if (!extras.length && fullId === row.item) return;
    const original = Pack.replacedBy(pool, row);
    if (original && !extras.length && fullId === original.item) {
      pool.rows.splice(pool.rows.indexOf(row), 1);
      Object.assign(original, { removed: false, rarity: row.rarity }, original.amount && { amount: clone(row.amount) });
      now = original;
    } else {
      // Swapping gear for other gear keeps its random enchantment and wear.
      if (ENCHANTABLE.test(shortId(row.item)) && ENCHANTABLE.test(item)) {
        extras.push(...(row.index === null ? row.extras : row.functions
          .filter((f) => !f.conditions)
          .map(({ function: a, type: b, ...rest }) => ({ kind: shortId(a ?? b), ...spellOut(rest) })))
          .filter((extra) => GEAR_EXTRAS.includes(extra.kind)));
      }
      now = packNow.replaceRow(pool, row, item, extras);
    }
    lastSample.delete(table.id);
  });
  setTimeout(() => $(`row-${now.id}-swap`)?.focus({ preventScroll: true }), 20);
}

$("swap-search").addEventListener("input", swapList);
$("swap-search").addEventListener("keydown", (event) => {
  const options = [...$("swap-list").querySelectorAll("button")];
  const marked = options.findIndex((option) => option.getAttribute("aria-selected") === "true");
  if (event.key === "ArrowDown") markSwap(Math.min(options.length - 1, marked + 1));
  else if (event.key === "ArrowUp") markSwap(Math.max(0, marked - 1));
  else if (event.key === "Enter") options[marked] && swapTo(options[marked].dataset.item);
  else if (event.key === "Escape") {
    const id = `row-${swapFor.row.id}-swap`;
    closeSwap();
    $(id)?.focus({ preventScroll: true });
  } else if (event.key === "Tab") return closeSwap();
  else return;
  event.preventDefault();
});
$("swap-list").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) swapTo(button.dataset.item);
});
addEventListener("pointerdown", (event) => { if (swapFor && !event.target.closest("#swap")) closeSwap(); });
addEventListener("resize", () => swapFor && placeSwap());
addEventListener("scroll", (event) => { if (swapFor && event.target !== $("swap-list")) placeSwap(); }, true);

// --------------------------------------------------------- opening and saving

function tell(title, html, okLabel = "Got it") {
  $("message-title").textContent = title;
  $("message-text").innerHTML = html;
  $("message-ok").textContent = okLabel;
  $("message").showModal();
}

const problemText = (error) => (error instanceof PackError
  ? error.message
  : "Something went wrong while reading that file. Try downloading the pack again.");

function chooseFile(then) {
  $("file").value = "";
  $("file").onchange = () => $("file").files[0] && then($("file").files[0]);
  $("file").click();
}

const mayLeave = () => !packNow || isSaved() || confirm("You have unsaved edits. Switch packs anyway?");

async function openPack(file) {
  if (!mayLeave()) return;
  $("start-error").hidden = true;
  try {
    const opened = await Pack.open(await file.arrayBuffer(), file.name, KNOWN);
    packNow = opened;
    undoList = [];
    lastSample.clear();
    navFilter = "all";
    savedState = stateNow();
    query = $("search").value = "";
    $("pack-name").textContent = file.name;
    $("pack-kind").textContent = file.name.toLowerCase().endsWith(".jar") ? "Mod (.jar)" : "Data Pack (.zip)";
    document.title = `${file.name} - Minecraft Loot Editor`;
    $("start").hidden = true;
    $("editor").hidden = false;
    openTable(firstTable());
    if (opened.damaged.length) {
      tell(
        "Some files were skipped",
        `<p>These loot files inside the pack couldn't be read, so they aren't listed:</p><ul>${opened.damaged.map((d) => `<li><code>${esc(d)}</code></li>`).join("")}</ul>`
      );
    }
  } catch (error) {
    console.error(error);
    if (packNow) return tell("Couldn't open that file", `<p>${esc(problemText(error))}</p>`);
    $("start-error").textContent = problemText(error);
    $("start-error").hidden = false;
  }
}

async function carryOver(file) {
  try {
    const old = await Pack.open(await file.arrayBuffer(), file.name, KNOWN);
    const changes = old.changes();
    if (!Object.keys(changes).length) {
      return tell("No saved edits found", `<p><strong>${esc(file.name)}</strong> doesn't have any edits saved by this loot editor.</p>`);
    }
    let result;
    edit(() => {
      result = packNow.apply(changes);
      lastSample.clear();
    });
    const missed = result.missed.map(({ table, name }) =>
      `<li>${name ? `${esc(itemName(name))} in ` : ""}${esc(tableName(table.split("@")[0]))}</li>`
    ).join("");
    tell(
      "Edits imported",
      `<p>Copied <strong>${result.done}</strong> ${result.done === 1 ? "edit" : "edits"} from <strong>${esc(file.name)}</strong>. Double-check them, then hit <strong>Save Pack</strong>.</p>
      ${missed ? `<div class="callout warn"><p>These couldn't be matched because the new pack version changed them:</p><ul>${missed}</ul></div>` : ""}`
    );
  } catch (error) {
    console.error(error);
    tell("Couldn't open that file", `<p>${esc(problemText(error))}</p>`);
  }
}

// Returns "picked", "downloaded", or false if cancelled.
async function writeFile(blob, name) {
  if (window.showSaveFilePicker) {
    try {
      const jar = name.endsWith(".jar");
      const target = await showSaveFilePicker({
        suggestedName: name,
        types: [{ description: "Minecraft pack", accept: jar ? { "application/java-archive": [".jar"] } : { "application/zip": [".zip"] } }],
      });
      const stream = await target.createWritable();
      await stream.write(blob);
      await stream.close();
      return "picked";
    } catch (error) {
      if (error.name === "AbortError") return false;
      console.warn(error);
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return "downloaded";
}

$("save").addEventListener("click", async () => {
  $("save").disabled = true;
  try {
    const state = stateNow();
    const how = await writeFile(await packNow.save(), packNow.fileName);
    if (!how) return;
    savedState = state;
    const isJar = packNow.fileName.toLowerCase().endsWith(".jar");
    const folder = isJar ? `<code>mods</code> folder` : `world's <code>datapacks</code> folder`;
    const step1 = how === "picked"
      ? `Make sure <strong>${esc(packNow.fileName)}</strong> replaced the old copy in your ${folder} (don't keep both copies).`
      : `Move <strong>${esc(packNow.fileName)}</strong> from your Downloads folder into your ${folder}, replacing the old file.`;
    tell(
      "Pack saved!",
      `<ol>
        <li>${step1}</li>
        <li>Restart your world or server${isJar ? "" : " (or run <code>/reload</code>)"}.</li>
      </ol>
      <p>Containers nobody has opened yet will roll your new loot. Already-opened chests keep what's inside.</p>
      <div class="callout">Keep this saved file around. When the pack gets an update later, open the new version here and click <strong>Import Old Edits</strong> to copy your tweaks right over.</div>`
    );
  } catch (error) {
    console.error(error);
    tell("Save failed", `<p>${esc(error.message)}</p>`);
  } finally {
    render();
  }
});

$("drop").addEventListener("click", () => chooseFile(openPack));
$("open").addEventListener("click", () => chooseFile(openPack));
$("carry").addEventListener("click", () => tell(
  "Import Old Edits",
  `<p>Updating to a newer version of this pack? Pick the older version you already edited here and we'll copy your loot tweaks over automatically.</p>
   <div><button type="button" class="main" id="carry-choose">${ICONS.import}<span>Choose Old Pack</span></button></div>`,
  "Close"
));
$("message-text").addEventListener("click", (event) => {
  if (!event.target.closest("#carry-choose")) return;
  $("message").close();
  chooseFile(carryOver);
});

let dragging = 0;
addEventListener("dragenter", () => { dragging++; $("start").classList.add("over"); });
addEventListener("dragleave", () => { if (--dragging <= 0) $("start").classList.remove("over"); });
addEventListener("dragover", (event) => event.preventDefault());
addEventListener("drop", (event) => {
  event.preventDefault();
  dragging = 0;
  $("start").classList.remove("over");
  const file = event.dataTransfer.files[0];
  if (file && !document.querySelector("dialog[open]")) openPack(file);
});
addEventListener("beforeunload", (event) => { if (packNow && !isSaved()) event.preventDefault(); });

try {
  new DecompressionStream("deflate-raw");
} catch {
  $("drop").disabled = true;
  $("start-error").textContent = "Your browser is too old for this tool. Update it or open this file in Chrome, Edge, Firefox, or Safari.";
  $("start-error").hidden = false;
}
