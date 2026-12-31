/**
 * What a monster's natural attacks take from the Judge's import: the damage
 * type each natural weapon is listed against (`naturalWeaponDamage`) in the
 * `monsters` registry document.
 *
 * Foundry-free and book-free. Every figure, pairing and run below is invented:
 * a weapon is filed under a type the page does not file it under, so nothing
 * here reproduces a table. What this
 * pins is the procedure: the stat block's icon outranks the table, a weapon
 * the table does not list gets no type, and a Judge's override layer is read
 * like the import.
 * Run: node tools/importer/test-natural-weapon-damage.mjs
 */
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { readAttacks, readFormAttacks } from "../../scripts/importer/transforms/attack-records.mjs";
import { attackItems } from "../../scripts/importer/importing/monster.mjs";
import { naturalWeaponDamageMap, NATURAL_DOC } from "../../scripts/monsters/natural-weapons.mjs";
import { NATURAL_WEAPONS } from "../../scripts/lib/vocab.mjs";
import { PRIORITY, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { judgeEdit } from "../judge-edit-mock.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

const run = (str, x, y, w = str.length * 5) => ({ str, x, y, w, h: 9 });
const EXTRACTIONS = TABLE_EXTRACTIONS.monsters.tables;

/* --- the read, on invented runs ---------------------------------------------- */
{
  // A label split by a drop-cap, a cell split likewise, and a legend below the
  // grid that repeats a type word and must not be read.
  const extraction = EXTRACTIONS.naturalWeaponDamage;
  const runs = [
    run("damage type", 50, 368), run("natural weapon", 124, 368),
    run("c", 49, 381, 5), run("old", 55, 381), run("z", 124, 381, 5), run("ork, blip", 129, 381),
    run("Fire", 49, 392), run("Qux", 124, 392),
    run("Cold", 49, 440), run("legend cell", 124, 440),
  ];
  const out = extractTable(runs, extraction);
  check("a row is read for each type the page prints and no other", Object.keys(out).join() === "cold,fire");
  check("a cell is the list of words, a split initial rejoined", JSON.stringify(out.cold) === '{"weapons":["zork","blip"]}' && JSON.stringify(out.fire) === '{"weapons":["qux"]}');
  check("the legend below the grid is not read", !JSON.stringify(out).includes("legend"));
}

/* --- the consumer ------------------------------------------------------------- */
resetTables();
check("nothing imported: no damage map", naturalWeaponDamageMap() === null);

registerTable(
  { id: NATURAL_DOC, tables: { naturalWeaponDamage: { cold: { weapons: ["Bite", "zork"] }, fire: { weapons: ["bite", "claw"] }, notAType: { weapons: ["tail"] }, slashing: { weapons: "claw" } } } },
  { priority: PRIORITY.WORLD },
);
check("a weapon word maps to its listed type, the first row's winning", naturalWeaponDamageMap().bite === "cold" && naturalWeaponDamageMap().claw === "fire");
check("a row that is no damage type, or holds no list, adds nothing", !("tail" in naturalWeaponDamageMap()));

judgeEdit({ id: NATURAL_DOC, tables: { naturalWeaponDamage: { fire: { weapons: ["claw"] } } } });
check("a Judge's override is read in place of the import", naturalWeaponDamageMap().claw === "fire" && naturalWeaponDamageMap().bite === undefined);
resetTables();

const flagsOf = (item) => item.flags["acks-extras"];
/** The system's own damage fields, where the type is written. */
const baseOf = (item) => item.system.damage.base;

/** @type {(table: object|null, types?: ({key?: string}|null)[]) => object[]} The weapons an import writes for a routine and its damage cell, with the imported damage table `table` registered (none when null). */
const routineItems = (table, types = []) => {
  resetTables();
  if (table) registerTable({ id: NATURAL_DOC, tables: { naturalWeaponDamage: table } }, { priority: PRIORITY.WORLD });
  /** @type {import("../../scripts/importer/transforms/attack-records.mjs").FormMode["strikes"]} */
  const strikes = [{ name: [0, 4], as: "bite", slot: 0, type: 0 }, { name: [6, 10], as: "claw", slot: 1, type: 1 }];
  return attackItems(readFormAttacks([{ strikes }], "bite, claw", "1d6 / 1d4", types)).items;
};
{
  const items = routineItems({ cold: { weapons: ["bite"] } });
  check("a listed weapon takes the imported type", Array.from(baseOf(items[0]).types).join() === "cold" && flagsOf(items[0]).naturalWeapon === "bite");
  check("a weapon the table does not list carries no type", !("types" in baseOf(items[1])) && flagsOf(items[1]).naturalWeapon === "claw");
  check("the die is the base formula", baseOf(items[0]).formula === "1d6" && baseOf(items[1]).formula === "1d4");
}
{
  // A hit the page says deals nothing, and one whose damage it gives by the case.
  const read = (/** @type {object} */ how) => attackItems(readAttacks([{ strikes: [{ name: [2, 7], ...how }] }], { attacks: "1 zorks", damage: "other" }).modes).items[0].system.damage.base.formula;
  check("a hit that deals no damage says so, and one the page gives by the case stays blank to be asked", read({ none: true }) === "0" && read({}) === "");
}
{
  const items = routineItems({ cold: { weapons: ["bite", "claw"] } }, [{ key: "fire" }, null]);
  check("the stat block's own icon outranks the table", baseOf(items[0]).types.join() === "fire" && baseOf(items[1]).types.join() === "cold");
}
{
  const items = routineItems(null);
  check("with no table imported no natural weapon carries a type", items.every((i) => !("types" in baseOf(i))));
  resetTables();
}

/* --- the vocabulary ------------------------------------------------------------ */
check("no natural weapon in the vocabulary states a damage type", Object.values(NATURAL_WEAPONS).every((w) => Object.keys(w).join() === "label"));

console.log(`test-natural-weapon-damage: ${pass} passed`);
