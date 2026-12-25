// @ts-check
/**
 * A monster's figures as `lib/creature-growth.mjs` changes them, read off its
 * sheet and written back to it, and the record of what an earlier press worked
 * from (`flags["acks-extras"].growth`): the creature as its entry prints it,
 * what was written, and what it has gained.
 */
import MonsterExtras from "./monster-extras.mjs";
import { FLAG_EXTRAS, MODULE_ID } from "./constants.mjs";
import { monsterSaveRow, saveTargetWrites } from "./save-progressions.mjs";
import { saveInitials, storedSaves } from "./stored-saves.mjs";
import { hdFormula, monsterHitDice } from "../lib/actor-read.mjs";
import { isNaturalAttack } from "../lib/item-model.mjs";
import { carriesAsHumanoid, loadRule } from "../lib/load-rule.mjs";

/** @typedef {import("../lib/creature-growth.mjs").Figures} Figures */
/** @typedef {import("../lib/creature-growth.mjs").Grown} Grown */
/** @typedef {import("../lib/creature-growth.mjs").Kind} Kind */
/** @typedef {{id: string, name: string, system?: {damage?: {base?: {formula?: string}}}}} Weapon */
/** @typedef {{hp?: {value?: number, max?: number}, ac?: {value?: number}, attack?: {throw?: number}, details?: {morale?: number}}} Sheet */
/** @typedef {Omit<Actor.Stored, "items"> & {items: {contents: Weapon[]}}} Creature */
/** @typedef {{types?: Iterable<string>, age?: string, size?: string, noncombatant?: boolean, hd?: {asterisks?: number, dieType?: number}, saveAs?: {class?: string, level?: number|null}, scores?: Record<string, number|null>, speeds?: (import("../lib/creature-growth.mjs").Speed & Record<string, unknown>)[], load?: {normal?: number|null, capacity?: number|null}, secondary?: {intelligence?: string, trainingModifier?: number|null, trainingMonths?: number|null, untrainable?: boolean}, spellcasting?: {class?: string}}} Entry */
/** @typedef {{base: Figures, gained: number[], byScores: boolean, grownYears: number|null}} WorkedFrom `grownYears` is how long an ageless creature has been grown. */
/** @typedef {[figure: string, value: string][]} ByRule the figures an erratum gave, each with what the written rule gives */
/** @typedef {WorkedFrom & {written: Partial<Figures>, byRule?: ByRule}} GrowthRecord */

/** @typedef {{record: WorkedFrom & {byRule: ByRule}, kept: string[], age: string, beyondHp: number}} Writing What a press writes beside the figures. */

/** The key of the record under the module's scope. */
const GROWTH_FLAG = "growth";
/** The figures a press may write, in the card's order. */
export const FIGURE_KEYS = Object.freeze(/** @type {const} */ (["rating", "hp", "throw", "saveLevel", "ac", "attacks", "speeds", "morale", "normal", "capacity", "size", "noncombatant", "scores"]));

/** The sheet's own record of a creature. */
export const entryOf = (/** @type {Creature} */ actor) => /** @type {Entry} */ (/** @type {unknown} */ (MonsterExtras.fromActor(actor)));

/** What an earlier press worked from, or null before the first. */
export const growthRecord = (/** @type {Creature} */ actor) => /** @type {GrowthRecord|null} */ (/** @type {{getFlag: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (actor)).getFlag(MODULE_ID, GROWTH_FLAG) ?? null);

const weaponsOf = (/** @type {Creature} */ actor) => actor.items.contents.filter((item) => isNaturalAttack(item));
const formulaOf = (/** @type {Weapon} */ item) => item.system?.damage?.base?.formula ?? "";

/** The figures as the sheet states them now; a most load left blank is read by the load rule. */
export function figuresOf(/** @type {Creature} */ actor) {
  const entry = entryOf(actor);
  const sheet = /** @type {Sheet} */ (/** @type {unknown} */ (actor.system));
  const normal = entry.load?.normal ?? null;
  const multiple = loadRule(actor).maxMultiple;
  /** @type {Figures} */
  const figures = {
    rating: monsterHitDice(actor),
    hp: sheet.hp?.max ?? 0,
    throw: sheet.attack?.throw ?? null,
    ac: sheet.ac?.value ?? null,
    morale: sheet.details?.morale ?? null,
    normal,
    capacity: entry.load?.capacity ?? (normal !== null && multiple !== null ? normal * multiple : null),
    saveLevel: entry.saveAs?.level ?? null,
    size: entry.size ?? "",
    noncombatant: entry.noncombatant === true,
    scores: { ...entry.scores },
    speeds: (entry.speeds ?? []).map(({ type, combat, run, expedition }) => ({ type, combat, run, expedition })),
    attacks: weaponsOf(actor).map((item) => ({ id: item.id, name: item.name, formula: formulaOf(item) })),
  };
  return figures;
}

/** What the creature is, which no press changes. */
export function kindOf(/** @type {Creature} */ actor) {
  const { types, secondary } = entryOf(actor);
  const intelligence = secondary?.intelligence ?? "";
  /** @type {Kind} */
  const kind = { types: [...(types ?? [])], mindless: intelligence === "mindless", sapient: intelligence === "sapient", humanoid: carriesAsHumanoid(actor) };
  return kind;
}

/** Whether two figures are the same one. */
export const sameFigure = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The figures changed by hand since the last press: a press leaves each as it is.
 * @param {Figures} now
 * @param {GrowthRecord|null} record
 */
export const handKept = (now, record) => (record ? FIGURE_KEYS.filter((key) => key !== "scores" && key in record.written && !sameFigure(now[key], record.written[key])) : []);

/**
 * The scores the creature has when grown: those it was given, one typed since
 * the last press taken as it stands.
 * @param {Figures} now
 * @param {GrowthRecord|null} record
 */
export function grownScores(now, record) {
  if (!record) return { ...now.scores };
  return Object.fromEntries(Object.entries(now.scores).map(([key, score]) => [key, score === (record.written.scores?.[key] ?? null) ? record.base.scores[key] ?? null : score]));
}

/** The figures of the entry's own record that changed, as its flag stores them. */
function entryChanges(/** @type {Entry} */ entry, /** @type {Figures} */ grown, /** @type {Set<string>} */ keys) {
  const has = (/** @type {string} */ key) => keys.has(key);
  return {
    ...(has("rating") ? { hd: { ...entry.hd, ...grown.rating } } : {}),
    ...(has("saveLevel") ? { saveAs: { ...entry.saveAs, level: grown.saveLevel } } : {}),
    ...(has("size") ? { size: grown.size } : {}),
    ...(has("noncombatant") ? { noncombatant: grown.noncombatant } : {}),
    ...(has("scores") ? { scores: grown.scores } : {}),
    ...(has("speeds") ? { speeds: (entry.speeds ?? []).map((speed, i) => ({ ...speed, ...grown.speeds[i] })) } : {}),
    ...(has("normal") || has("capacity") ? { load: { normal: has("normal") ? grown.normal : entry.load?.normal, capacity: has("capacity") ? grown.capacity : entry.load?.capacity } } : {}),
  };
}

/** The changes to the system's own fields. */
function sheetChanges(/** @type {Creature} */ actor, /** @type {Entry} */ entry, /** @type {Grown} */ grown, /** @type {Set<string>} */ keys, /** @type {number} */ beyondHp) {
  const sheet = /** @type {Sheet} */ (/** @type {unknown} */ (actor.system));
  const { rating, conHp, beyond } = grown;
  /** @type {Record<string, unknown>} */
  const changes = {};
  if (keys.has("hp")) {
    const lost = (sheet.hp?.max ?? 0) - (sheet.hp?.value ?? 0);
    changes["system.hp.max"] = grown.hp;
    changes["system.hp.value"] = Math.min(grown.hp, grown.hp - lost);
  }
  if (keys.has("hp") || keys.has("rating")) changes["system.hp.hd"] = hdFormula({ ...entry.hd, count: rating.count - beyond, bonus: rating.bonus + conHp + beyond * beyondHp });
  if (keys.has("ac")) changes["system.ac.value"] = grown.ac;
  if (keys.has("throw")) changes["system.attack.throw"] = grown.throw;
  if (keys.has("morale")) changes["system.details.morale"] = grown.morale;
  if (keys.has("saveLevel")) {
    const cls = entry.saveAs?.class ?? "";
    const rowAt = (/** @type {number|null|undefined} */ level) => (level === null || level === undefined ? null : monsterSaveRow({ class: cls, level }));
    const writes = saveTargetWrites({ held: storedSaves(actor), initials: saveInitials(actor), typed: {}, before: rowAt(entry.saveAs?.level), after: rowAt(grown.saveLevel) });
    for (const [key, value] of Object.entries(writes)) changes[`system.saves.${key}.value`] = value;
  }
  return changes;
}

/**
 * Write the figures a press worked out, but for the ones a hand changed, and the record it is taken up from.
 * @param {Creature} actor
 * @param {Grown} grown
 * @param {Writing} writing
 */
export async function writeFigures(actor, grown, { record, kept, age, beyondHp }) {
  const now = figuresOf(actor);
  const entry = entryOf(actor);
  const keys = new Set(FIGURE_KEYS.filter((key) => !kept.includes(key) && !sameFigure(now[key], grown[key])));
  const written = Object.fromEntries(FIGURE_KEYS.filter((key) => !kept.includes(key)).map((key) => [key, grown[key]]));
  const held = Object.fromEntries(Object.entries(growthRecord(actor)?.written ?? {}).filter(([key]) => kept.includes(key)));
  await actor.update(/** @type {never} */ ({
    ...sheetChanges(actor, entry, grown, keys, beyondHp),
    [`flags.${MODULE_ID}.${FLAG_EXTRAS}`]: { ...entryChanges(entry, grown, keys), age },
    [`flags.${MODULE_ID}.${GROWTH_FLAG}`]: { ...record, written: { ...held, ...written } },
  }));
  if (!keys.has("attacks")) return;
  const updates = grown.attacks.filter(({ id, formula }) => now.attacks.some((attack) => attack.id === id && attack.formula !== formula)).map(({ id, formula }) => ({ "_id": id, "system.damage.base.formula": formula }));
  if (updates.length > 0) await actor.updateEmbeddedDocuments("Item", /** @type {never} */ (updates));
}
