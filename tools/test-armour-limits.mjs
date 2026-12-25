/**
 * The armour limits on abilities: the phrase parsing, the gate, the rows the
 * importer stamps and the actor-side read.
 *
 * Every skill name, rung combination and sentence here is INVENTED, shaped like
 * a table without being the printed one; no value is read off a book.
 */
import {
  ARMOUR_LIMIT_KIND, THIEF_LIMITS_TABLE, armourLimitSource, armourLimitsTableFigure, armourLimitedAbilities, ceilingBelow, ceilingOf, importedLimitRow,
  isArmourLimitRow, limitRowsFor, limitsSkill, parseArmourLimits, resolveArmourGate, withImportedLimit,
} from "../scripts/equipment/armour-limits.mjs";
import { gearRulesTableFigure } from "../scripts/equipment/gear-rules-figure.mjs";
import { armourCeiling } from "../scripts/equipment/proficiency.mjs";
import { acReadings, getLoadout, shieldACInForce, unarmouredACInForce } from "../scripts/equipment/loadout.mjs";
import { buildLoadoutChanges } from "../scripts/equipment/effects.mjs";
import { gateVerdict } from "../scripts/lib/typed-modifiers.mjs";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { BUILDER_DOC_ID } from "../scripts/classes/builder-logic.mjs";
import { judgeEdit } from "./judge-edit-mock.mjs";
import { passed as pass, same as eq } from "./suite.mjs";

/** A character carrying the gear stamp the tables hold now, as the figure keeper stores it. */
const holder = () => ({ type: "character", flags: { "acks-extras": { gearRules: gearRulesTableFigure() } } });

/** The class-builder document holding an invented `thiefLimits` table at one layer. */
const register = (table, priority = PRIORITY.WORLD, cites = { [THIEF_LIMITS_TABLE]: "XX p.1" }) =>
  registerTable({ id: BUILDER_DOC_ID, source: { pages: "XX 1-2" }, cites, tables: { [THIEF_LIMITS_TABLE]: table } }, { priority });

// An invented page: three skills, a suit of heavy or medium weight refused, a shield refused.
const INVENTED = { skills: "Gliding, Perching and Swooping", forbidden: "heavy or medium armour and not carry a shield", noShield: "a shield. the" };

/* ------------------------------ ceilingBelow ------------------------------ */

eq("the rung below the lowest word named, the lowest of several deciding", [ceilingBelow("heavy armour"), ceilingBelow("medium or heavy")], ["medium", "light"]);
eq("a two-word rung is not also its one-word suffix", ceilingBelow("very light or heavier"), "unarmored");
eq("nothing is below the lowest rung, under either spelling", [ceilingBelow("unarmoured"), ceilingBelow("unarmored or more")], [null, null]);
eq("a phrase naming no ladder word, or none, has no rung", [ceilingBelow("any armour at all"), ceilingBelow("")], [null, null]);

/* -------------------------------- ceilingOf -------------------------------- */

// The allowance reading: the heaviest word a clause names, from invented clauses.
eq("the heaviest word named is the rung allowed", ceilingOf("medium armour, very light armour or no armour"), "medium");
eq("the order the words are printed in does not matter", ceilingOf("no armour, or very light, or medium"), "medium");
eq("a two-word rung is not also its one-word suffix", ceilingOf("very light armour"), "veryLight");
eq("no armour alone is the lowest rung, under either spelling", [ceilingOf("no armour"), ceilingOf("no armor at all")], ["unarmored", "unarmored"]);
eq("a comparative, a phrase naming no ladder word, or none, has no rung", [ceilingOf("anything lighter"), ceilingOf("any armour at all"), ceilingOf("")], [null, null, null]);

/* ---------------------------- parseArmourLimits ---------------------------- */

eq("every part is read", parseArmourLimits(INVENTED), { names: ["Gliding", "Perching", "Swooping"], armourMax: "light", noShield: true });
eq("a shield window with no shield in it reads false", parseArmourLimits({ ...INVENTED, noShield: "a wand. the" }).noShield, false);
eq("a part that did not read leaves only itself unknown", parseArmourLimits({ skills: "Gliding" }), { names: ["Gliding"], armourMax: null, noShield: null });
eq("a placeholder or no table reads nothing", [parseArmourLimits({}), parseArmourLimits(null)], [null, null]);

/* ------------------------------ armourCeiling ------------------------------ */

const suit = (type) => ({ system: { type } });
const gate = { armourMax: "light", noShield: true };
eq("a suit over the rung breaks the limit", armourCeiling({ armor: suit("heavy") }, gate), true);
eq("a suit at the rung, or none, does not", [armourCeiling({ armor: suit("light") }, gate), armourCeiling({ armor: null }, gate)], [false, false]);
eq("a shield breaks a limit that refuses it", armourCeiling({ armor: suit("light"), shield: suit("shield") }, gate), true);
eq("a shield is allowed where the limit does not refuse it", armourCeiling({ armor: suit("light"), shield: suit("shield") }, { armourMax: "light", noShield: false }), false);
eq("a shield is allowed where the limit says nothing of it", armourCeiling({ armor: suit("light"), shield: suit("shield") }, { armourMax: "light" }), false);
eq("no rung, or an unknown one, answers null", [{ noShield: true }, { armourMax: "nonsense" }].map((g) => armourCeiling({ armor: suit("heavy") }, g)), [null, null]);

/* ----------------------- the table, an override, the source ----------------------- */

resetTables();
eq("nothing imported: no figure", resolveArmourGate({ kind: ARMOUR_LIMIT_KIND }, holder()), { armourMax: "", noShield: null });
eq("nothing imported: no source", armourLimitSource(holder()), null);
register(INVENTED);
eq("a row naming no figure takes the imported table's", resolveArmourGate({ kind: ARMOUR_LIMIT_KIND }, holder()), { armourMax: "light", noShield: true });
eq("a row stating its own rung ignores the table", resolveArmourGate({ kind: ARMOUR_LIMIT_KIND, armourMax: "heavy" }, holder()), { armourMax: "heavy", noShield: null });
eq("a row stating its own rung states its own shield rule", resolveArmourGate({ kind: ARMOUR_LIMIT_KIND, armourMax: "heavy", noShield: true }, holder()), { armourMax: "heavy", noShield: true });
eq("a shield rule alone is no figure, so the table answers", resolveArmourGate({ kind: ARMOUR_LIMIT_KIND, noShield: false }, holder()), { armourMax: "light", noShield: true });
eq("the import's page is the source", armourLimitSource(holder()), { cite: "XX p.1" });
judgeEdit({ id: BUILDER_DOC_ID, tables: { [THIEF_LIMITS_TABLE]: { skills: "Gliding", forbidden: "medium armour", noShield: "a cloak. the" } } });
eq("an override wins, and is the Judge's, not a page's", [resolveArmourGate({ kind: ARMOUR_LIMIT_KIND }, holder()), armourLimitSource(holder())], [{ armourMax: "light", noShield: false }, { judge: true }]);
eq("an override's skills are the limited ones", [limitsSkill("Gliding", armourLimitsTableFigure()), limitsSkill("Perching", armourLimitsTableFigure())], [true, false]);
resetTables();
register(INVENTED);

/* ------------------------------ stamped rows ------------------------------ */

eq("the imported row names no figure", importedLimitRow().gate, { kind: ARMOUR_LIMIT_KIND });
eq("it is an armour limit row", isArmourLimitRow(importedLimitRow()), true);
eq("a restricted skill is stamped on build", limitRowsFor("Gliding", "def.skill.gliding"), [importedLimitRow()]);
eq("a skill the table does not name is not, and only a skill's id is stamped", [limitRowsFor("Digging", "def.skill.digging"), limitRowsFor("Gliding", "def.power.gliding")], [[], []]);
eq("a pick suffix does not change the name", limitRowsFor("Gliding (north)", "def.skill.gliding"), [importedLimitRow()]);
const own = { type: "limitation", gate: { kind: ARMOUR_LIMIT_KIND, armourMax: "medium" } };
const other = { type: "modifier", target: "ac" };
eq("upserting adds the row once, and twice is the same list", [withImportedLimit([other], true), withImportedLimit(withImportedLimit([other], true), true)], [[other, importedLimitRow()], [other, importedLimitRow()]]);
eq("a row stamped before stays as stored, where it stands", withImportedLimit([{ ...importedLimitRow(), note: "" }, other], true), [{ ...importedLimitRow(), note: "" }, other]);
eq("a skill no longer named loses the imported row, and a Judge's own row is kept either way", [withImportedLimit([other, importedLimitRow()], false), withImportedLimit([own], false), withImportedLimit([own], true)], [[other], [own], [own, importedLimitRow()]]);
resetTables();
eq("no table, no stamp", limitRowsFor("Gliding", "def.skill.gliding"), []);
register(INVENTED);

/* ---------------------- the actor's abilities under a loadout ---------------------- */

const ability = (name, effects) => ({ type: "ability", name, flags: { "acks-extras": { extras: { effects } } } });
const actor = (...items) => ({ ...holder(), items });
const gliding = ability("Gliding", [importedLimitRow()]);
const perching = ability("Perching", [importedLimitRow()]);
const plain = ability("Digging", [other]);
const handmade = ability("Hovering", [{ type: "limitation", gate: { kind: ARMOUR_LIMIT_KIND, armourMax: "unarmored" } }]);
const none = { blocked: [], undecided: [] };

eq("within the limit: nothing blocked", armourLimitedAbilities(actor(gliding, plain), { armor: suit("light") }), none);
eq("over it: the limited abilities are named", armourLimitedAbilities(actor(gliding, perching, plain), { armor: suit("heavy") }), { blocked: ["Gliding", "Perching"], undecided: [] });
eq("a shield blocks where the table refuses one", armourLimitedAbilities(actor(gliding), { armor: suit("light"), shield: suit("shield") }), { blocked: ["Gliding"], undecided: [] });
eq("a Judge's own ability is judged by its own row", armourLimitedAbilities(actor(handmade, gliding), { armor: suit("veryLight") }), { blocked: ["Hovering"], undecided: [] });
eq("two copies of one ability are named once", armourLimitedAbilities(actor(gliding, gliding), { armor: suit("heavy") }), { blocked: ["Gliding"], undecided: [] });
resetTables();
eq("rows with no imported table are undecided, not blocked", armourLimitedAbilities(actor(gliding, handmade), { armor: suit("heavy") }), { blocked: ["Hovering"], undecided: ["Gliding"] });
register({ skills: "Gliding", forbidden: "any armour at all", noShield: "a shield. the" });
eq("a table naming no rung leaves its rows undecided", armourLimitedAbilities(actor(gliding), { armor: suit("heavy") }), { blocked: [], undecided: ["Gliding"] });
eq("an actor with no abilities has no limits", armourLimitedAbilities(actor(), { armor: suit("heavy") }), none);

/* ------------------------------ the registered gate ------------------------------ */

register(INVENTED);
const row = { kind: ARMOUR_LIMIT_KIND };
eq("the gate says the limit stands over the rung", gateVerdict(holder(), row, { loadout: { armor: suit("heavy") } }), true);
eq("the gate says it does not within the rung", gateVerdict(holder(), row, { loadout: { armor: suit("light") } }), false);
eq("the gate cannot say without a loadout", gateVerdict(holder(), row, {}), null);
resetTables();
eq("the gate cannot say without a rung", gateVerdict(holder(), row, { loadout: { armor: suit("heavy") } }), null);

// The armour class readings of a worn kit: an invented ability's bonus that does not stack with armour counts by how far it exceeds the body armour's own AC. A reading is [the shield's share, unarmoured, the bonus the loadout writes, the armour class], Dexterity 2.
Object.assign(globalThis, {
  game: { settings: { get: () => undefined }, i18n: { has: () => false, localize: (/** @type {string} */ k) => k, format: (/** @type {string} */ _k, /** @type {object} */ d) => JSON.stringify(d) } },
  CONST: { ACTIVE_EFFECT_CHANGE_TYPES: { add: 20, subtract: 20 }, ACTIVE_EFFECT_CHANGE_PHASES: ["initial", "final"] },
});
const { acTips, summedArmour } = await import("../scripts/character-sheet/tabs/stats.mjs");
/** @typedef {{key: string, type: string, value: string, phase?: string}} MockChange */
/** @typedef {{documentName: string, id: string, name: string, type: string, flags: object, getFlag: () => undefined, system: {equipped: boolean, type: string, ac: {value: number}}}} MockItem */
const piece = (/** @type {string} */ id, /** @type {string} */ type, /** @type {number} */ ac) => ({ documentName: "Item", id, name: id, type: "armor", getFlag: () => undefined, flags: {}, system: { equipped: true, type, ac: { value: ac } } });
const bonusOf = (/** @type {number} */ flat) => ({ ...piece("ab", "", 0), type: "ability", flags: { "acks-extras": { extras: { effectsFrom: "recipe", effects: [{ type: "modifier", target: "ac", mode: "add", gate: { kind: "exceedsArmour" }, value: { kind: "flat", flat } }] } } } });
const final = (/** @type {number} */ value, /** @type {string} */ owner = "") => ({ owner, changes: [{ key: "system.ac.value", type: "add", value: String(value), phase: "final" }] });
/** The wearer `readings` last built. */
let wearer = /** @type {{actor: Actor, system: object} | null} */ (null);
/** The shield's share and the unarmoured figure of a character (Dexterity 2) wearing `items`, under core's sum and the final-phase changes of `effects`. */
function readings(/** @type {MockItem[]} */ items, /** @type {{owner: string, changes: MockChange[]}[]} */ effects = [], /** @type {number} */ flat = 2) {
  /** @type {{type: string, id: string, items: object[], effects: object[], appliedEffects: object[], getFlag: () => undefined, flags: object, system: {scores: object, ac: object}}} */
  const me = { type: "character", id: "a", items: [], effects: [], appliedEffects: [], getFlag: () => undefined, flags: {}, system: { scores: { dex: { mod: 2 } }, ac: {} } };
  const mine = [...items, bonusOf(flat)].map((i) => ({ ...i, parent: me }));
  me.items = mine;
  /** @type {{disabled: boolean, parent: object, changes: MockChange[], getFlag: () => boolean}} */
  const loadoutEffect = { disabled: false, parent: me, changes: [], getFlag: () => true };
  me.effects = [loadoutEffect];
  me.appliedEffects = [loadoutEffect, ...effects.map((e) => ({ disabled: false, changes: e.changes, parent: mine.find((i) => i.id === e.owner) ?? me }))];
  const doc = /** @type {Actor} */ (/** @type {unknown} */ (me));
  const sum = (/** @type {string} */ key, /** @type {string} */ phase) => me.appliedEffects.flatMap((e) => /** @type {{changes: MockChange[]}} */ (e).changes).filter((c) => c.key === key && (c.phase ?? "initial") === phase).reduce((n, c) => n + Number(c.value), 0);
  const worn = (/** @type {boolean} */ shield) => mine.filter((i) => i.type === "armor" && (i.system.type === "shield") === shield).reduce((_n, i) => i.system.ac.value, 0);
  for (let round = 0; round < 2; round++) {
    loadoutEffect.changes = buildLoadoutChanges(doc, getLoadout(doc)).map((c) => ({ key: String(c.key), type: String(c.type), value: String(c.value) }));
    me.system.ac = { naked: 2, mod: sum("system.ac.mod", "initial"), shield: worn(true), value: worn(false) + 2 + worn(true) + sum("system.ac.mod", "initial") + sum("system.ac.value", "final") };
  }
  wearer = { actor: doc, system: me.system };
  return [shieldACInForce(doc), unarmouredACInForce(doc), Number(me.system.ac.mod), Number(me.system.ac.value)];
}
eq("a shield's share is its figure, a suit above the bonus leaves it nothing, a bonus of 4 under a suit of 2 gives 2, and a shield of 1 adds 1", [readings([piece("s", "shield", 1)]), readings([piece("c", "medium", 3)]), readings([piece("c", "light", 2)], [], 4), readings([piece("c", "light", 2), piece("s", "shield", 1)], [], 4)], [[1, 4, 2, 5], [0, 4, 0, 5], [0, 6, 2, 6], [1, 6, 2, 7]]);
/** @type {(text: string) => {value: string, dex: string, stored: string}} */
const parts = JSON.parse;
/** The "without the shield" tooltip of `wearer`: its figure and what its listed parts add up to. */
const noShieldTip = () => {
  const { actor: me, system } = /** @type {{actor: Actor, system: object}} */ (wearer);
  const r = acReadings(me);
  const [head, ...rest] = acTips(me, system, { ac: { mod: 0 } }, { listed: [] }, summedArmour(me), { share: r.shield, loadout: r.shieldless, shieldIds: r.shieldIds, unarmoured: r.unarmoured, unarmouredLoadout: r.bare }).armour.split(" · ").map((part) => parts(part));
  return [Number(head?.value), rest.reduce((n, part) => n + Number(part.value), Number(head?.dex) + Number(head?.stored))];
};
eq("a worn shield's own final-phase change is part of its share, and the tooltip without the shield lists none of it", [readings([piece("s", "shield", 1)], [final(2, "s")]), noShieldTip()], [[3, 4, 2, 7], [4, 4]]);
eq("a change that is no worn piece's stays unarmoured", readings([piece("c", "medium", 3)], [final(1), final(1, "c")]), [0, 5, 0, 7]);

console.log(`test-armour-limits: ${pass} checks passed.`);
