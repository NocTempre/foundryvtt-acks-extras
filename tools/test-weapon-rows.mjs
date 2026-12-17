/**
 * The weapon rows the library's minted weapons state: how a row is keyed and
 * what it carries.
 *
 * Library items here carry INVENTED core fields (a tiny sword, a die no page
 * prints) and invented mint ids, so each assertion is against what the item
 * says, never a constant, and the keying is shown to need no table of names.
 */
import assert from "node:assert";
import "./debounce-mock.mjs";

globalThis.acksExtras ??= {};
globalThis.game = { settings: { get: () => undefined }, i18n: { has: () => false, localize: (x) => x, format: (k) => k }, modules: { get: () => ({ active: false }) } };

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};

const rows = await import("../scripts/equipment/weapon-rows.mjs");

const minted = (id, name, tail, sys = {}, extra = {}) => ({
  id,
  name,
  type: "weapon",
  flags: { "acks-extras": { cookbook: { id: `def.weapon.${tail}`, cite: "Invented p. 4" }, ...extra } },
  system: {
    melee: true,
    missile: false,
    size: "tiny",
    special: { cleave: false, handy: true, thrown: false },
    cleaveLimit: { numeric: 2, addStrMod: false },
    damage: { base: { formula: "9d3", types: new Set(["zap", "ache"]) }, alternate: { formula: "" } },
    ...sys,
  },
});

const zorgle = minted("w1", "Zorgle", "zorgle", {}, { weapon: { block: "  Invented Block " } });
const axe = minted("w2", "Battle Axe", "battleAxe", {
  size: "large",
  special: { cleave: true, handy: false, thrown: true },
  cleaveLimit: { numeric: 5, addStrMod: true },
  damage: { base: { formula: "7d2", types: ["b", "a"] }, alternate: { formula: "6d4" } },
});
game.items = [zorgle, axe];

// --- keying: the tail of the mint id, folded; no table of names ------------------
const grid = () => rows.weaponRows(game.items);
check("a weapon no list names is keyed by its mint id's tail", Object.keys(grid()).sort().join() === "battleaxe,zorgle");
check("a camelCase tail folds to lowercase letters", grid().battleaxe.name === "Battle Axe");
check("the key is not the item's name: a renamed item keeps its row", (() => {
  zorgle.name = "Renamed";
  const ok = grid().zorgle?.name === "Renamed" && grid().renamed === undefined;
  zorgle.name = "Zorgle";
  return ok;
})());

// --- what a row carries -------------------------------------------------------------
check("a row carries the item's own name", grid().zorgle.name === "Zorgle");
check("and the sub-header the importer filed it under, trimmed", grid().zorgle.block === "Invented Block");
check("a row filed under none carries null", grid().battleaxe.block === null);
check("an item that states no types carries an empty list", (() => {
  const bare = minted("w3", "Bare", "bare", { damage: { base: { formula: "1d1" }, alternate: { formula: "" } } });
  game.items = [bare];
  const ok = Array.isArray(grid().bare.types) && grid().bare.types.length === 0;
  game.items = [zorgle, axe];
  return ok;
})());
check("a row carries the item's own size, grips, dice and qualities", grid().zorgle.size === "tiny" && grid().zorgle.damage === "9d3" && grid().zorgle.damage2h === "" && grid().zorgle.handy === true && grid().zorgle.thrown === false && grid().zorgle.melee === true && grid().zorgle.missile === false);
check("the alternate die and the thrown quality read off the item", grid().battleaxe.damage2h === "6d4" && grid().battleaxe.thrown === true && grid().battleaxe.special.join() === "cleave,thrown");
check("a cleaving weapon carries its limit, and one that does not carries none", grid().battleaxe.cleaveLimit.numeric === 5 && grid().battleaxe.cleaveLimit.addStrMod === true && grid().zorgle.cleaveLimit === null);
check("a row's citation is the item's stored one", grid().zorgle.cite === "Invented p. 4");
check("the block reads through getFlag where flags are not plain data", (() => {
  const viaGetter = { ...minted("w9", "Via", "via"), flags: undefined, getFlag: (m, k) => (m === "acks-extras" && k === "weapon" ? { block: "Getter Block" } : k === "cookbook" ? { id: "def.weapon.via", cite: "Invented p. 4" } : undefined) };
  return rows.rowOf(viaGetter)?.block === "Getter Block";
})());

// --- items that carry no core fields give no row ---------------------------------------
const oldImport = minted("w12", "Mace", "mace", {});
oldImport.system = { damage: "1d4", melee: true }; // before the structured weapon fields
const noSpecial = minted("w13", "Mace", "mace", {});
delete noSpecial.system.special;
const noDie = minted("w14", "Mace", "mace", {});
noDie.system.damage = { base: {} };
game.items = [zorgle, oldImport, noSpecial, noDie];
check("an item without the structured weapon fields gives no row rather than a guessed one", grid().mace === undefined && grid().zorgle != null);

// A melee weapon whose size is the system's `na` still gives its row, with no size.
const unsized = minted("w15", "Mace", "mace", { melee: true, missile: false, size: "na", special: {}, customTags: ["A tag no property names"] });
game.items = [zorgle, unsized];
check("an unsized melee weapon gives its row with no size, and a custom tag changes nothing", grid().mace?.melee === true && grid().mace.size === null);

// --- identity -----------------------------------------------------------------------------
const handMade = { ...minted("w19", "Dagger", "dagger"), flags: {} };
const twin = minted("w20", "Zorgle", "zorgle", { damage: { base: { formula: "5d5" }, alternate: { formula: "" } } });
const other = minted("w21", "Zorgle", "homebrew", { damage: { base: { formula: "4d4" }, alternate: { formula: "" } } });
game.items = [zorgle, twin, other, handMade];
check("an item the importer did not mint has no row", grid().dagger === undefined);
check("two items under one mint id: the first in library order wins", grid().zorgle.damage === "9d3");
check("two items of one name under different mint ids are two rows", grid().homebrew.damage === "4d4" && Object.keys(grid()).sort().join() === "homebrew,zorgle");
game.items = [twin, zorgle];
check("and the order decides which", grid().zorgle.damage === "5d5");

delete game.items;
console.log(`test-weapon-rows: ${pass} checks passed`);
