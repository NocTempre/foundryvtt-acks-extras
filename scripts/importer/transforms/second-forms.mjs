// @ts-check
/**
 * Stage 2 transform: the second sheet of a creature its page prints in two
 * forms (MM pp. 101, 212-216), from the first form's finished build. The build
 * is copied, what the entry's `otherForm` drops is left out, and the figures it
 * states are read at their characters of the staged cells. It opens no book,
 * matches no word and runs no reader of the page's prose again.
 */
import { cutCells } from "../creature-forms.mjs";
import { weaponPayload } from "../weapon-payload.mjs";
import { readAttacks } from "./attack-records.mjs";
import { blockFigures } from "./stat-block-figures.mjs";
import { statBlockExtras, statExtras, statScalars } from "./stat-block.mjs";

/** @type {Readonly<{[id: string]: string}>} Each second form's entry id, to the entry it is printed in. */
const FIRST_FORMS = Object.freeze({
  "mm.devilBoarHuman": "mm.devilBoar",
  "mm.lycanthropeHuman": "mm.lycanthrope",
  "mm.lycanthropeWerebearHuman": "mm.lycanthropeWerebear",
  "mm.lycanthropeWereboarHuman": "mm.lycanthropeWereboar",
  "mm.lycanthropeWereratHuman": "mm.lycanthropeWererat",
  "mm.lycanthropeWeretigerHuman": "mm.lycanthropeWeretiger",
  "mm.lycanthropeWerewolfHuman": "mm.lycanthropeWerewolf",
});

/** @type {(id: unknown) => string|null} The entry a second form is printed in; null for any other entry. */
export const firstFormOf = (id) => FIRST_FORMS[String(id)] ?? null;

/** The sheet fields each cell of the stat block fills. */
const SHEET_FIELDS = Object.freeze(new Map([
  ["size", ["size", "mass"]], ["normalLoad", ["load"]], ["vision", ["vision", "lightlessRange"]],
  ["otherSenses", ["otherSenses"]], ["defenses", ["defenses"]],
]));

/** @typedef {import("../creature-forms.mjs").OtherForm} OtherForm */
/** @typedef {{[key: string]: unknown}} Data */
/** @typedef {{attacks: object[], proficiencies: object[], effects: object[]}} Parts the items each part of the stat block became */
/** @typedef {{system: Data, items: object[], parts?: Parts, flags: object, prototypeToken?: object}} Bound */
/** @typedef {{node: {id: string, name: string, whole?: {stats?: Data, defenses?: object, attacks?: {cells?: {attacks: string, damage: string}}}}, bound: Bound, extras: Data, recipe: object[]}} Build */

/** @type {(form: OtherForm["form"], parts: Parts) => Set<object>} The first form's items the other does not carry. */
function itemsDropped({ drop = [], keep }, { attacks, proficiencies, effects }) {
  const kept = keep?.["proficiencies"];
  const trained = proficiencies.filter((_item, place) => drop.includes("proficiencies") || (kept && !kept.includes(place)));
  return new Set([...attacks, ...trained, ...(drop.includes("effects") ? effects : [])]);
}

/**
 * The second form's attack line, throw, weapons and damage modifier, read where the entry states them.
 * @param {OtherForm} other
 * @param {{attacks: string, damage: string}} cells
 */
function attacksOf({ modes: statement, line, types }, cells) {
  const { modes } = readAttacks(statement, cells);
  const strikes = modes.flatMap(({ segments }, attackMode) => segments.map((segment) => ({ ...segment, attackMode })));
  const mod = strikes.find((strike) => strike.mod !== undefined)?.mod;
  const hit = modes.find((mode) => mode.throw !== null)?.throw;
  return {
    items: strikes.map(({ name, damage, mod: added, naturalWeapon, attackMode }, place) =>
      weaponPayload(name ?? "", added === undefined ? damage : "By weapon", { naturalWeapon, attackMode, damageType: types[place] ?? null })),
    system: {
      attacks: [cells.attacks.slice(...line.attacks), cells.damage.slice(...line.damage)].map((part) => part.trim()).join(" — "),
      ...(hit === undefined || hit === null ? {} : { attack: { throw: hit } }),
      ...(mod === undefined ? {} : { damage: { mod: { melee: mod, missile: mod } } }),
    },
  };
}

/** @type {(data: Data, keys: string[]) => Data} The record without some of its keys. */
const without = (data, keys) => Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));

/** @type {(system: Data, form: OtherForm["form"]) => Data} The shared sheet data without the surprise and initiative figures the first form's prose gives, where the second drops what that prose gives. */
const withoutReactions = (system, { drop }) => (drop?.includes("effects") ? without(system, ["surprise", "initiative"]) : system);

/**
 * The second form's build, from the first form's.
 * @param {unknown} first a `Build`
 * @param {unknown} entry the first form's entry, which states the other
 * @returns {Build}
 */
export function secondForm(first, entry) {
  const { node, bound, extras, recipe } = /** @type {Build} */ (first);
  const { otherForm: other } = /** @type {{otherForm: OtherForm}} */ (entry);
  const { form } = other;
  const stats = cutCells(node.whole?.stats ?? {}, form);
  const { attacks: _line, damage: _mod, ...shared } = bound.system;
  const gone = itemsDropped(form, bound.parts ?? { attacks: [], proficiencies: [], effects: [] });
  const attacks = attacksOf(other, node.whole?.attacks?.cells ?? { attacks: "", damage: "" });
  const { ac, movement } = /** @type {Data} */ (statScalars(stats).system);
  const { speeds } = /** @type {Data} */ (blockFigures(stats).extras);
  const { secondary } = /** @type {{secondary?: {expeditionSpeed?: number}}} */ (statExtras(stats));
  const expeditionSpeed = secondary?.expeditionSpeed;
  const kept = without(extras, (form.drop ?? []).flatMap((cell) => SHEET_FIELDS.get(cell) ?? []));
  // The group page gives its defenses to the first form alone, so the second keeps those of its own page.
  const { defenses } = /** @type {Data} */ (statBlockExtras({ fields: { defenses: node.whole?.defenses } }));
  const guarded = form.drop?.includes("defenses") ? {} : { ...(defenses ? { defenses } : {}) };
  const sized = !form.drop?.includes("size") && bound.prototypeToken;
  return structuredClone({
    node: { ...node, id: other.id, name: other.name },
    bound: {
      system: { ...withoutReactions(shared, form), ...(ac ? { ac } : {}), ...(movement ? { movement } : {}), ...attacks.system },
      items: [...attacks.items, ...bound.items.filter((item) => !gone.has(item))],
      flags: bound.flags,
      ...(sized ? { prototypeToken: sized } : {}),
    },
    extras: {
      ...without(kept, ["defenses"]),
      ...guarded,
      ...(speeds ? { speeds } : {}),
      ...(expeditionSpeed === undefined ? {} : { secondary: { .../** @type {Data} */ (kept["secondary"]), expeditionSpeed } }),
    },
    recipe,
  });
}
