// @ts-check
/**
 * What a cast of a spell would do at a caster level, before anyone casts it:
 * whom it reaches, how long it lasts, and what each effect row comes to for a
 * target that fails the spell's save and for one that makes it. Every figure
 * is worked out by the parts the cast itself uses, so a spell built wrong
 * shows here first. It rolls and writes nothing. Foundry-free: the names, the
 * page's words and the area's text are the caller's lookups.
 */
import { effectHeading, joined, upper } from "./effect-heading.mjs";
import { displayDuration, displayRange } from "./spell-logic.mjs";
import { aimedAtSelf, damageBlank, rowNeedsThrow, savedAfterThrow, saveFractionOf, saveGoverns, spellSaves } from "./cast-rows.mjs";
import { instanceCount, instanceRow, thrownRow } from "./cast-instances.mjs";
import { isModRow, modifierFigure, modParts } from "./cast-mods.mjs";
import { modResisted } from "./cast-spared.mjs";
import { placeOf, rowResisted } from "./cast-kinds.mjs";
import { rangeFeet, targetCount } from "./cast-range.mjs";
import { effectRow } from "./apps/cast-dialog-model.mjs";
import { roundHalfEven } from "../lib/hp-logic.mjs";
import { formulaAverage } from "../lib/dice-bounds.mjs";
import { damageTypeIcon, damageTypeLabel } from "../lib/damage-type.mjs";
import { vocabLabel } from "../lib/magic-vocab.mjs";
import { EFFECT_TYPES, MODIFIER_TARGETS } from "../lib/vocab.mjs";

/** The figures of a row that may grow with the caster's level. */
const FIGURES = Object.freeze(["value", "max", "hdCap", "hdBelow", "rollBonus", "rollBonusMax"]);

/** @typedef {Record<string, unknown> & {type: string, roll?: string, value?: object | number | null, key?: string, damage?: Iterable<string>, saveEffect?: string, target?: string, pickOption?: string, reversed?: boolean, note?: string}} Row an effect row of a spell */
/** @typedef {{shape?: string, value?: number | null, unit?: string, plus?: {value?: number | null, unit?: string}}} Lasts */
/** @typedef {{model?: string, area?: Record<string, unknown> & {shape?: string}, filters?: Iterable<string>, hdPool?: unknown, hdCap?: unknown, hdBelow?: unknown}} Target */
/** @typedef {{effects?: Row[], target?: Target, range?: Record<string, unknown> & {shape?: string}, duration?: Lasts, save?: {category?: string, effect?: string, kind?: string}}} Spell */
/** @typedef {{main: string, sub: string, none?: boolean}} Cell what one target is left with */
/** @typedef {{what: string, icon: string, img: string, tag: string, failed: Cell, saved: Cell | null}} Line `saved` is null where no save changes the row */
/** @typedef {{level: number | null, facts: {label: string, value: string}[], saves: boolean, lines: Line[], byHand: string[], loose: number[], empty: boolean}} Preview */
/**
 * @typedef {object} Lookups
 * @property {(key: string, data?: object) => string} say the sheet's lang reader, `ACKS-MAGIC.<key>`
 * @property {(ref: string) => string | null} [nameOf] a summon row's creature
 * @property {(row: object) => string} [scopeText] whom a row's effect is held to
 * @property {(area: object) => string} [areaText] the extent of an area
 * @property {(id: string) => string | null} [statusImg] the image of a status
 */

/**
 * A figure settled at a caster level; one the level does not settle stays as it is written.
 * @param {unknown} figure
 * @param {number | null} level
 */
function settled(figure, level) {
  const flat = modifierFigure({ value: figure }, level);
  return flat === null ? figure : { kind: "flat", flat: Math.floor(flat) };
}

/** A row, or an area, with its figures settled at a caster level. */
const atLevel = (/** @type {Record<string, unknown>} */ held, /** @type {number | null} */ level, names = FIGURES) => ({ ...held, ...Object.fromEntries(names.filter((name) => held[name]).map((name) => [name, settled(held[name], level)])) });

/** An effect row with its figures settled at a caster level. */
const rowAt = (/** @type {Row} */ row, /** @type {number | null} */ level) => /** @type {Row} */ (atLevel(row, level));

/** The save a spell calls for, none where it names none. */
const spellCategory = (/** @type {Spell["save"]} */ save) => (["", undefined].includes(save?.category) ? "none" : String(save?.category));

/**
 * A duration as long as it is at a caster level.
 * @param {Lasts | undefined} duration
 * @param {number | null} level
 */
function lastsAt(duration, level) {
  if (!duration || level === null) return duration;
  const { shape, value, unit, plus } = duration;
  if (shape === "perLevel" && value) return { ...duration, shape: "fixed", value: value * level };
  if (shape === "basePlusPerLevel" && plus?.value && plus.unit === unit) return { ...duration, shape: "fixed", value: (value ?? 0) + plus.value * level };
  return duration;
}

/**
 * Whom a target model reaches, with how many where it counts them.
 * @param {string} model
 * @param {number | null} value
 * @param {{whom: string, say: Lookups["say"]}} words
 */
function counted(model, value, { whom, say }) {
  if (model === "area" || value === null) return whom;
  if (model === "hdPool") return say("preview.pool", { hd: value });
  return model === "creature" && value === 1 ? say("preview.one") : `${value} ${whom.toLocaleLowerCase()}`;
}

/**
 * Whom the spell reaches, in words.
 * @param {Target} target
 * @param {number | null} level
 * @param {Lookups} look
 */
function reaches(target, level, { areaText, say }) {
  const model = target.model ?? "";
  const kinds = [...(target.filters ?? [])].map((key) => vocabLabel("targetFilter", key).toLocaleLowerCase()).join(", ");
  const caps = [["mech.eachHd", target.hdCap], ["preview.fewerHd", target.hdBelow]].map(([key, figure]) => ({ key: String(key), hd: modifierFigure({ value: figure }, level) })).filter(({ hd }) => hd !== null).map(({ key, hd }) => say(key, { hd }));
  const { value } = model === "hdPool" ? { value: modifierFigure({ value: target.hdPool }, level) } : targetCount(/** @type {never} */ (target), level);
  const area = target.area ?? {};
  const whom = model === "area" ? [vocabLabel("areaShape", area.shape ?? ""), areaText?.(atLevel(area, level, ["size", "width"]))].filter(Boolean).join(", ") || vocabLabel("targetModel", model) : vocabLabel("targetModel", model);
  return [counted(model, value, { whom, say }), kinds, ...caps].filter(Boolean).join(", ");
}

/** A distance that grows with the caster's level, at that level; any other range as it is written. */
const rangeAt = (/** @type {Spell["range"]} */ range, /** @type {number | null} */ level) => {
  const feet = range?.shape === "distancePerLevel" ? rangeFeet(/** @type {never} */ (range), level) : null;
  return feet === null ? displayRange(range) : displayRange({ ...range, shape: "distance", value: feet.value, unit: "feet" });
};

/**
 * What an amount row rolls, and its average: one throw's where the row is thrown at its target.
 * @param {Row} row
 * @param {number | null} level
 * @param {Lookups} look
 * @returns {{roll: string, average: number | null, times: string}}
 */
function amountOf(row, level, { say }) {
  if (damageBlank(row)) return { roll: say("preview.asked"), average: null, times: "" };
  const thrown = rowNeedsThrow(row);
  const { roll = "" } = /** @type {{roll?: string}} */ (thrown ? thrownRow(row, level) : instanceRow(row, level));
  const count = thrown ? instanceCount(row, level).value : null;
  return { roll, average: /** @type {number | null} */ (formulaAverage(roll)), times: count === null ? "" : say(count === 1 ? "preview.throw" : "preview.throws", { count }) };
}

/**
 * What a fraction of a row leaves a target.
 * @param {number | null} fraction null where the page's words settle it
 * @param {Cell} whole
 * @param {number | null | undefined} average of the amount the row rolls: null where its dice are unread, undefined where the row rolls none
 * @param {Lookups} look
 * @returns {Cell}
 */
function leftOf(fraction, whole, average, { say }) {
  if (fraction === 1) return whole;
  if (fraction === 0) return { main: say("preview.nothing"), sub: "", none: true };
  // Part of an effect that is no amount is the Judge's to settle, as the cast leaves it.
  if (fraction === null || average === undefined) return { main: say("preview.table"), sub: "" };
  if (average === null) return { main: say("preview.half"), sub: "" };
  return { main: say("preview.half"), sub: upper(say("preview.average", { average: /** @type {number} */ (roundHalfEven(average * fraction)) })) };
}

/** Whether the spell's save changes what a row leaves its target. */
const resistedBy = (/** @type {Row} */ row, /** @type {Spell["save"]} */ save) =>
  Boolean(spellSaves(/** @type {never} */ (save)) && (isModRow(row) ? modResisted(row, /** @type {never} */ (save)) : !aimedAtSelf(row) && (row.type === "destroyItem" || rowResisted(row, null)) && saveGoverns(row, /** @type {never} */ (save)) && !(rowNeedsThrow(row) && !savedAfterThrow(row))));

/** What a row is, for the table's first column: the kind of its damage, the figure it changes, else its own kind. */
const whatOf = (/** @type {Row} */ row, /** @type {Lookups["say"]} */ say) => {
  const [kind] = [...(row.damage ?? [])];
  if (row.type === "damage" && kind) return damageTypeLabel(kind);
  if (row.type === "conditionGrant") return say("preview.condition");
  const changed = row.type === "modifier" && row.target ? /** @type {Record<string, {label: string} | undefined>} */ (MODIFIER_TARGETS)[row.target]?.label : "";
  if (changed) return changed;
  return (/** @type {Record<string, {label: string} | undefined>} */ (EFFECT_TYPES)[row.type]?.label ?? row.type);
};

/**
 * One row of the table.
 * @param {Row} row
 * @param {{level: number | null, save: Spell["save"], blank: boolean, look: Lookups}} at `blank`: the import left the row's figure unread
 * @returns {Line}
 */
function lineOf(row, { level, save, blank, look }) {
  const { say, statusImg } = look;
  const { name, line, extra } = effectHeading(rowAt(row, level), look);
  const amount = row.type === "damage" || row.type === "heal" ? amountOf(row, level, look) : null;
  const what = whatOf(row, say);
  // The first column has named the figure a modifier changes.
  const result = row.type === "modifier" && name.startsWith(`${what} `) ? name.slice(what.length + 1) : name;
  const main = amount ? amount.roll : result;
  const average = amount && amount.average !== null ? say("preview.average", { average: amount.average }) : "";
  /** @type {Cell} */
  const whole = { main: blank || !main ? "—" : main, sub: upper(joined([amount?.times, average, amount ? extra : line])) };
  const left = (/** @type {boolean} */ success) => leftOf(saveFractionOf(row, /** @type {never} */ (save), { success }).fraction, whole, amount?.average, look);
  const resisted = /** @type {boolean} */ (resistedBy(row, save));
  const { icon, img } = /** @type {{icon: string, img: string}} */ (effectRow(row, statusImg));
  const [kind] = [...(row.damage ?? [])];
  return {
    what,
    icon: row.type === "damage" && kind ? damageTypeIcon(kind) : icon,
    img,
    tag: joined([row.reversed === true ? say("preview.reversed") : "", row.pickOption]),
    failed: resisted ? left(false) : whole,
    saved: resisted ? left(true) : null,
  };
}

/** Whether the cast only writes a row's words on its card, or keeps a record of it, and the table carries it out. */
const told = (/** @type {Row} */ row) => !["damage", "heal", "summon"].includes(row.type) && !isModRow(row) && ["line", "null"].includes(String(placeOf(row)));

/**
 * What a cast of a spell does at a caster level.
 * @param {Spell} spell the spell's own data
 * @param {number | null} level
 * @param {Lookups} look
 * @returns {Preview}
 */
export function castPreview(spell, level, look) {
  const { effects = [], target = {}, save } = spell;
  const keyed = effects.map((row, i) => ({ row, key: String(i) }));
  const mods = modParts(keyed, { level, save: /** @type {never} */ (save), itemId: "any" });
  const loose = new Set([...mods.lines.map(({ key }) => key), ...keyed.filter(({ row }) => told(row)).map(({ key }) => key)]);
  const words = (/** @type {Row} */ row) => {
    const { name, extra } = effectHeading(rowAt(row, level), look);
    return joined([name, extra]);
  };
  const facts = [
    { label: look.say("preview.target"), value: target.model ? reaches(target, level, look) : "" },
    { label: look.say("preview.range"), value: rangeAt(spell.range, level) },
    { label: look.say("preview.lasts"), value: displayDuration(lastsAt(spell.duration, level)) },
    { label: look.say("preview.save"), value: vocabLabel("saveCategory", spellCategory(save)) },
  ];
  const lines = keyed.filter(({ key }) => !loose.has(key)).map(({ row, key }) => lineOf(row, { level, save, blank: mods.blank.includes(key), look }));
  const byHand = keyed.filter(({ key }) => loose.has(key)).map(({ row }) => words(row));
  return { level, facts: facts.map(({ label, value }) => ({ label, value: value ? upper(value) : "—" })), saves: lines.some(({ saved }) => saved !== null), lines, byHand, loose: [...loose].map(Number), empty: effects.length === 0 };
}
