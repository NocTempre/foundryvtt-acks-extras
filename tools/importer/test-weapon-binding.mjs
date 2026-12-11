/**
 * The weapon binder writes the system's own fields: the size the type cell
 * prints, the special properties the "Special" cell names, a blank die where
 * the page prints none, and a count on every ammunition stack. Synthetic rows
 * in the extractor's own shape, so the check runs without the reference PDF;
 * the real page is `test-weapon-tables.mjs`. Every value here is invented.
 */
import assert from "node:assert";
import { WEAPON_TABLE, bindWeaponRow, bindAmmoRow, weaponRowsOf, ammoLoad, sizeOf, settleQualities } from "../../scripts/importer/weapon-tables.mjs";
import { gridRows, gridFit } from "../../scripts/importer/grid-press.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";

let pass = 0;
const check = (label, cond) => { assert.ok(cond, label); pass++; };

const row = (name, { melee = false, missile = false, size = null, damage = "", special = "", enc = "1/6", cost = "1gp", short = "", med = "", long = "" } = {}) =>
  ({ name, label: name, melee, missile, ammunition: false, size, cells: { damage, special, enc, cost, short, med, long } });

// --- the size printed before the use, through the page's abbreviations and a dropped first letter
check("a full size word", sizeOf("Thing Medium Melee") === "medium");
check("an abbreviated size", sizeOf("Thing Med. Melee/Missile") === "medium");
check("the small abbreviation", sizeOf("Thing Sm. Melee/Missile") === "small");
check("a small-caps drop of the first letter", sizeOf("Thing edium Melee") === "medium" && sizeOf("Thing iny Melee") === "tiny");
check("a size welded onto the name", sizeOf("SwordMedium Melee") === "medium" && sizeOf("daggeriny Melee/Missile") === "tiny" && sizeOf("JavelinSmall Melee/Missile") === "small");
check("large", sizeOf("Thing Large Melee") === "large");
check("a missile weapon prints no size", sizeOf("Thing Missile") === null);
check("ammunition prints no size", sizeOf("Case Ammunition") === null);

// --- the qualities land as the system's own properties
const q = settleQualities("Cleave 4, Handy, Slow");
check("a plain word lights its property", q.special.handy === true && q.special.slow === true);
check("a cleave word lights cleave with its limit", q.special.cleave === true && q.cleaveLimit.numeric === 4 && q.cleaveLimit.addStrMod === false);
const str = settleQualities("Cleave 5 + STR mod");
check("the Strength rider is read", str.special.cleave === true && str.cleaveLimit.numeric === 5 && str.cleaveLimit.addStrMod === true);
check("a bare cleave word carries no limit of its own", settleQualities("Cleave").cleaveLimit.numeric === undefined);
check("a dash is no quality", Object.keys(settleQualities("—").special).length === 0 && settleQualities("-").customTags.length === 0);
check("a word with no property is kept as a custom tag", settleQualities("Two Handed").customTags.join() === "Two Handed");

// --- a bound weapon
const dagger = bindWeaponRow(row("Dagger", { melee: true, missile: true, size: "tiny", damage: "1d3", special: "Thrown", short: "12'", med: "24'", long: "36'" }), "x", "y");
check("the size is the system's", dagger.system.size === "tiny");
check("thrown is the system's special property", dagger.system.special.thrown === true);
check("no legacy tags are written", dagger.system.tags === undefined);
check("melee and missile are the system's booleans", dagger.system.melee === true && dagger.system.missile === true);
check("the range lands", dagger.system.range.short === 12 && dagger.system.range.long === 36);

const sword = bindWeaponRow(row("Sword", { melee: true, size: "medium", damage: "1d5/1d9" }), "x", "y");
check("a versatile row writes the base and the alternate die", sword.system.damage.base.formula === "1d5" && sword.system.damage.alternate.formula === "1d9");
check("a row with no quality writes an empty special object", Object.keys(sword.system.special).length === 0 && sword.system.customTags === undefined);

const unsized = bindWeaponRow(row("Sling", { missile: true, damage: "1d3", special: "Handy" }), "x", "y");
check("a row that prints no size leaves the system's default", unsized.system.size === undefined);

const net = bindWeaponRow(row("Net", { melee: true, missile: true, size: "medium", damage: "—", special: "Entangling, Thrown" }), "x", "y");
check("a row that prints no die writes a blank formula, not the system's default die", net.system.damage.base.formula === "" && net.system.damage.alternate.formula === "");
check("and still lights its qualities", net.system.special.entangling === true && net.system.special.thrown === true);
check("and keeps its modes without a die", net.flags["acks-extras"].weapon.modes.every((m) => m.damage === null));

// --- the sub-header a row sits under, and what the import stamps it read
{
  // Runs in the extractor's own shape: a page of invented rows with the title, a
  // page-furniture line above it, a first sub-header sharing its line with the
  // column headers, a second sub-header alone, and rows under each.
  const run = (str, x, y) => ({ str, x, y, w: 10, h: 9 });
  const dataRow = (name, y) => [run(name, 49, y), run("Missile", 182, y), run("1d3", 225, y), run("1gp", 424, y), run("-", 534, y)];
  const page = [
    run("FURNITURE LINE", 45, 93),
    run("Thingamajigs", 45, 120),
    run("Alpha/beta", 50, 144), run("type", 184, 144), run("cost", 427, 144),
    ...dataRow("Zork", 162),
    ...dataRow("Blorp", 174),
    run("Gamma", 49, 190),
    ...dataRow("Quux", 210),
  ];
  // The recipe's title key is the key of an invented word, and the names are invented too.
  const recipe = { ...WEAPON_TABLE, titleKey: printKey("Thingamajigs") };
  const invented = ["Zork", "Blorp", "Quux"].map((name) => ({ name, re: new RegExp(name, "i") }));
  const readPage = (items) => weaponRowsOf(gridRows(items, recipe), recipe, invented);
  const got = readPage(page);
  check("every invented row is read", got.map((r) => r.label).join() === "Zork,Blorp,Quux");
  check("a row takes the sub-header above it, even one sharing the column-header line", got[0].block === "Alpha/beta" && got[1].block === "Alpha/beta");
  check("a later sub-header takes over", got[2].block === "Gamma");
  check("neither the title nor the line above it is a block", got.every((r) => r.block !== "Thingamajigs" && r.block !== "FURNITURE LINE"));
  const lone = readPage([run("Thingamajigs", 45, 120), ...dataRow("Zork", 162)]);
  check("a row under no sub-header carries none", lone.length === 1 && lone[0].block === null);
  check("a page that prints no title files its rows under the nearest sub-header", readPage([run("Alpha/beta", 50, 144), ...dataRow("Zork", 162)])[0].block === "Alpha/beta");
  check("the rotated side-tab left of the band is no label", gridRows([run("m", 10, 162), ...dataRow("Zork", 162)], recipe)[0].label === "Zork");

  const filed = bindWeaponRow({ ...row("Zork", { missile: true, damage: "1d3" }), block: "Alpha/beta" }, "x", "y");
  check("the bound document records the block", filed.flags["acks-extras"].weapon.block === "Alpha/beta");
  check("and a row with none writes null, so a repair clears a stale one", bindWeaponRow(row("Zork", { missile: true, damage: "1d3" }), "x", "y").flags["acks-extras"].weapon.block === null);
  const read = bindWeaponRow(row("Quux", { melee: true, size: "large", damage: "1d9/1d11", special: "Handy, Cleave 4 + STR mod", enc: "1", cost: "7gp" }), "x", "y").flags["acks-extras"].cookbook.read;
  check("the stamp holds the figures read", read.size === "large" && read.melee === true && read.missile === false && read.damage === "1d9" && read.alternate === "1d11" && read.weight6 === 6 && read.cost === 7);
  check("and the qualities and the cleave limit", read.special.join() === "cleave,handy" && read.cleaveLimit.numeric === 4 && read.cleaveLimit.addStrMod === true && read.range === null);
  check("and a printed range", bindWeaponRow(row("Zork", { missile: true, damage: "1d3", short: "10'", med: "20'", long: "30'" }), "x", "y").flags["acks-extras"].cookbook.read.range.long === 30);
}

// --- ammunition: a stack whose quantity is the printed count
const ammo = (name, enc) => ({ name, label: name, melee: false, missile: false, ammunition: true, size: null, cells: { damage: "—", enc, cost: "1gp" } });
const quiver = bindAmmoRow(ammo("Quiver, 7 Arrows", "1/6"), "x", "y", { device: true });
check("a loaded device counts its load as quantity", quiver.system.quantity === 7);
check("and carries the printed encumbrance whole", quiver.system.weight6 === 1);
check("and no load flag", quiver.flags["acks-extras"].ammo === undefined);
const stones = bindAmmoRow(ammo("9 Sling Stones", "1/6"), "x", "y", { device: false });
check("a bare stack counts its units", stones.system.quantity === 9);
check("and divides the printed weight across them", Math.abs(stones.system.quantity * stones.system.weight6 - 1) < 1e-9);
const noCount = bindAmmoRow(ammo("Quiver", "1/6"), "x", "y", { device: true });
check("a label that prints no count is one unit, never a stand-in figure", noCount.system.quantity === 1);

// --- a bundle row is named from the seat's own label, so its count is the reader's
const cell = (str, x, y) => ({ str, x, y });
const page = (label) => [cell(label, 60, 100), cell("Ammunition", 170, 100), cell("1/6", 280, 100), cell("1 gp", 424, 100)];
const named = (label, key) => weaponRowsOf(gridRows(page(label), WEAPON_TABLE), WEAPON_TABLE).find((w) => w.ammunition && key.test(w.label));
check("a bolt case takes its item name from the printed label, count included", named("case, 7 Bolts", /bolts/i)?.name === "Case, 7 Bolts");
check("a quiver takes its name from the label as the page prints it", named("quiver, 8 Arrows", /arrows/i)?.name === "Quiver, 8 Arrows");
check("the canonical locator never names the item", named("case, 7 Bolts", /bolts/i)?.name !== "Case");
check("the bundle count then reads off that name", ammoLoad(named("case, 7 Bolts", /bolts/i))?.count === 7);

// --- a page fits the grid by its columns alone: a die in the damage column, a figure in the encumbrance column and a digit in the cost column
{
  const at = (str, x, y) => ({ str, x, y });
  const fitting = (y) => [at("Zork", 49, y), at("1d3", 225, y), at("1/6", 280, y), at("2gp", 424, y)];
  const rows = gridRows([...fitting(100), ...fitting(112), at("Blorp", 49, 124), at("1d3", 225, 124), at("1/6", 280, 124), at("none", 424, 124), at("Quux", 49, 136), at("-", 225, 136), at("2gp", 424, 136)], WEAPON_TABLE);
  check("a row fits where its damage cell opens with a die, its encumbrance is a figure or a dash and its cost cell holds a digit", rows.length === 4 && gridFit(rows, WEAPON_TABLE) === 2);
  check("a recipe naming no fit fits nothing", gridFit(rows, { ...WEAPON_TABLE, fit: undefined }) === 0);
}

console.log(`test-weapon-binding: all ${pass} checks passed`);
