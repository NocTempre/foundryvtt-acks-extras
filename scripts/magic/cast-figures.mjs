// @ts-check
/**
 * What a cast is worked out from: the caster's figures for a spell, its duration, its save
 * and its rows, and the throws made on them.
 */
import { proportionalHeal } from "./proportional-heal.mjs";
import { MODULE_ID, FLAG_SPELL } from "./constants.mjs";
import { rowNeedsThrow, flattenAt, readsInvocation, CAST_MODES } from "./cast-rows.mjs";
import { cappedDuration, castDuration } from "./cast-duration.mjs";
import { instanceRow, thrownRow } from "./cast-instances.mjs";
import { noSaveResist } from "./cast-gates.mjs";
import { cookbookId } from "../lib/library.mjs";
import { spellCarrier, magicDamageSpec } from "../lib/patches/attack-throw.mjs";
import { saveThrow } from "../lib/saves.mjs";
import { defenseCite } from "../lib/defenses.mjs";
import { spellLevelCap, spellTypeCap } from "../lib/vocab.mjs";
import { powerLimits } from "./item-spell.mjs";
import { spanSeconds } from "../lib/world-time.mjs";

/** The raw spell flag of an item. */
const flagOf = (/** @type {*} */ item) => item?.flags?.[MODULE_ID]?.[FLAG_SPELL] ?? {};

/**
 * The duration of a cast: the spell's own duration object, else its twin's, with the
 * resolved level. In the reversed mode the reverse's own duration (`reversedDuration`,
 * the copy's else its twin's) stands where it prints a shape, and the plain duration
 * where it does not.
 * @param {*} spell
 * @param {*} lookups
 * @param {*} level
 * @param {*} roll
 */
export function castDurationOf(spell, lookups, level, roll, mode = CAST_MODES.normal) {
  const printed = durationShapeOf(spell, lookups, mode);
  // An item's power is held to the item's own longest times.
  return cappedDuration(castDuration(printed, { casterLevel: level, roll }), { ...powerLimits(spell), shape: printed?.shape, roll, secondsOf: spanSeconds });
}

/**
 * The duration object a cast reads (the spell's own, else its twin's; the reverse's in the reversed mode where it prints one): the imported shape, not yet resolved at a level.
 * @param {*} spell
 * @param {*} lookups
 */
export function durationShapeOf(spell, lookups, mode = CAST_MODES.normal) {
  const own = flagOf(spell);
  const id = spell.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = id ? lookups?.byCookbookId?.("Item", id) : null;
  if (/** @type {*} */ (mode) === CAST_MODES.reversed) {
    const reverse = own.reversedDuration?.shape ? own.reversedDuration : flagOf(twin).reversedDuration;
    if (reverse?.shape) return reverse;
  }
  return own.duration?.shape ? own.duration : (flagOf(twin).duration ?? own.duration);
}

/**
 * The roll spec of one row, as the cast and its relay both read it: a damage row
 * through lib's magic question, a heal row its own dice. A row with no throw
 * rolls once for all its instances, so its roll is scaled by its count at the
 * card's caster level (`cast-instances.mjs`), here, where both clients read it,
 * so the roll and its bounds are one formula. A row with a throw is the spec of
 * one instance.
 * @param {*} caster
 * @param {*} spell
 * @param {*} card
 * @param {*} keyed
 */
export async function rowSpecOf(caster, spell, card, keyed) {
  const row = (rowNeedsThrow(keyed.row) ? thrownRow : instanceRow)(keyed.row, card.casterLevel?.value);
  const { key } = keyed;
  if (row.type === "heal") return row.roll ? { formula: (await proportionalHeal({ spell, targets: card.targets })) ?? String(row.roll), data: caster.getRollData?.() ?? {} } : null;
  if (row.type !== "damage") return null;
  const carrier = spellCarrier(caster, row, { spell, castId: card.castId, rowKey: key });
  return magicDamageSpec(caster, carrier);
}

/**
 * The figures of `castFiguresOf` as the spell prints them, before the invocation scale is read.
 * @param {*} spell
 * @param {*} lookups
 */
export function rawFiguresOf(spell, lookups) {
  const own = flagOf(spell);
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = (!own.range?.shape || !own.target?.model) && id ? flagOf(lookups?.byCookbookId?.("Item", id)) : {};
  return {
    range: own.range?.shape ? own.range : (twin.range ?? own.range ?? null),
    target: own.target?.model ? own.target : (twin.target ?? own.target ?? null),
    // The page reference of whichever copy the range is read from.
    cite: (own.range?.shape ? own.cite : (twin.cite || own.cite)) ?? "",
  };
}

/**
 * The save a cast of this spell reads: the copy's own where it names a category, else
 * its library twin's, as the rows and the figures are read. A copy made before the
 * twin's save was imported holds none of its own.
 * @param {*} spell
 * @param {*} lookups
 */
export function saveOf(spell, lookups) {
  const own = flagOf(spell).save;
  if (own?.category) return own;
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  return (id ? flagOf(lookups?.byCookbookId?.("Item", id)).save : null) ?? own ?? null;
}

/**
 * The spell's range and target figures: the copy's own, else its library
 * twin's where the copy prints none (the twin is read as the duration's is).
 * A figure keyed on the invocation level is read at `at` (`flattenAt`): null
 * below its first rung and with no level set. The spell's own range is a
 * distance and never follows the level; the target's own (`target.range`) may.
 * `reads` says, per figure, whether the raw one was keyed on the invocation
 * level, which the flatten leaves no sign of (`targetCount`, `targetRangeFeet`).
 *
 * @param {*} spell
 * @param {*} lookups
 * @param {{invocationLevel?: number|null}|null} [at]
 * @returns {{range: object|null, target: object|null, cite: string, reads: {count: boolean, range: boolean}}}
 */
export function castFiguresOf(spell, lookups, at = null) {
  const raw = rawFiguresOf(spell, lookups);
  const { range, target, cite } = raw;
  return { ...flattenAt({ range, target }, at), cite, reads: { count: readsInvocation([target?.count, target?.countStep]), range: readsInvocation(target?.range) } };
}

/**
 * The figures the target gates read (`cast-gates.mjs`): the Hit Dice cap from the
 * target figures (the copy's own, else its twin's, as `castFiguresOf` reads
 * them) and the Hit Dice below which no save is made from the copy's own save.
 * The cast, the card's presses and the relay's GM client all read them here, so
 * a gate is the same on each. `spell` is the spell as a record's immunity names
 * it (`{id, provides}`: the definition id the record stacks as, and its kinds), null for a spell with neither.
 * The figures are read at `at`, the invocation level (`castFiguresOf`), and
 * `reads` is that function's, for the count (`targetCount`).
 *
 * @param {{invocationLevel?: number|null}|null} [at]
 */
export function castGateExtrasOf(/** @type {Parameters<typeof spellKindsOf>[0]} */ spell, /** @type {Parameters<typeof spellKindsOf>[1]} */ lookups, at = null) {
  const id = cookbookId(spell) || null;
  const figures = castFiguresOf(spell, lookups, at);
  const provides = spellKindsOf(spell, lookups);
  return { target: figures.target, reads: figures.reads, save: flattenAt(saveOf(spell, lookups), at), spell: id || provides.length ? { id, provides } : null };
}

/** The schools a spell item stores. */
const schoolsOf = (/** @type {object | null | undefined} */ item) => Array.from(/** @type {{schools?: string[]}} */ (flagOf(item)).schools ?? []);

/**
 * The kinds of spell the stat line prints (its schools) and its level, each as the `kw:spell-` capability a
 * record's immunity names it by; the kinds are the copy's own, else its library twin's.
 * @param {{system?: {lvl?: number}, flags?: Record<string, {cookbook?: {id?: string}}>}|null} spell
 * @param {{byCookbookId?: (type: string, id: string) => object|null}|null} [lookups]
 * @returns {string[]}
 */
function spellKindsOf(spell, lookups) {
  const id = spell?.flags?.[MODULE_ID]?.cookbook?.id;
  const twin = id ? lookups?.byCookbookId?.("Item", id) : null;
  const kinds = [spell, twin].map((/** @type {object | null | undefined} */ item) => schoolsOf(item)).find((list) => list.length) ?? [];
  const level = Number(spell?.system?.lvl);
  return [...kinds.map(spellTypeCap), ...(level > 0 ? [spellLevelCap(level)] : [])];
}

/**
 * The Roll of one non-thrown row, with the figures the card shows.
 * @param {*} caster
 * @param {*} spell
 * @param {*} card
 * @param {*} keyed
 */
export async function rollRow(caster, spell, card, keyed) {
  const spec = await rowSpecOf(caster, spell, card, keyed);
  if (!spec) return { total: null, formula: "", detail: "", roll: null };
  const roll = await new Roll(spec.formula, spec.data).evaluate();
  return { total: roll.total, formula: spec.formula, detail: String(roll.result ?? roll.total), roll };
}

/**
 * A save's resist, as the card keeps it, or null where the creature has no
 * stored target. `against` is the caster and its token, what the throw is made
 * against, and `bearerToken` the saver's own; the relay recomputes the target
 * with the same two, so a scoped figure never reads as a forged one.
 *
 * `damage` is what the save resists (`cast-rows.mjs` `resistedDamage`): the
 * target's defenses against it join the throw (`lib/saves.mjs`). A target immune
 * to all of it passes with no roll, and its resist is `{success: true, total:
 * null, auto: {label, source, types, cite}}`. A defense case the module does not
 * price is listed as `defensePending` and changes nothing in the throw.
 *
 * `gate` is the spell-wide gate of this target (`cast-gates.mjs`): a target it
 * leaves unaffected rolls nothing and keeps no resist, and a target below the Hit
 * Dice that save rolls nothing and keeps a failed save marked as no save
 * (`noSaveResist`).
 *
 * `parts` are the caster's abilities' parts on the throw (`castSaveParts`): the
 * relay and every press that rolls a cast's save pass the same ones.
 *
 * `ownRows` are the spell's own save rows (`ownSaveRows`): each is tested for this
 * saver by lib, a row that holds is a part of the throw, and one that cannot be
 * told yet is kept on the resist as `pendingParts`, never added to the number.
 *
 * The resist keeps the die's first face as `natural` beside the `total`: `success` is the
 * save reader's (`saveSucceeds`) on both, and the relay recomputes it from the same two.
 * @param {*} actor
 * @param {*} save
 * @param {*} situational
 */
export async function rollResist(actor, save, situational, /** @type {*} */ { against = null, bearerToken = null, damage = null, gate = null, parts = [], ownRows = [] } = {}) {
  if (/** @type {*} */ (gate)?.affected === false) return { resist: null, roll: null };
  if (/** @type {*} */ (gate)?.noSave === true) return { resist: noSaveResist(save, /** @type {*} */ (gate).why), roll: null };
  const made = await saveThrow(actor, save.category, { situational, against, bearerToken, damage, parts, ownRows });
  const auto = made.auto ?? null;
  if (!auto && (made.target == null || made.total == null)) return { resist: null, roll: null };
  const { roll, ...kept } = made;
  const pending = (kept.pending ?? []).filter((p) => p.when === "defense").map((/** @type {*} */ { label, why }) => ({ label, ...(why ? { why } : {}) }));
  const undecided = (kept.pending ?? []).filter((/** @type {*} */ p) => p.label && p.when !== "defense").map((/** @type {*} */ { label, value, when }) => ({ label, value, when }));
  const resist = {
    kind: "save",
    category: save.category,
    formula: kept.formula,
    total: auto ? null : kept.total,
    natural: auto ? null : kept.natural,
    target: kept.target,
    baseTarget: kept.baseTarget,
    success: kept.success,
    ...(auto ? { auto: { label: auto.label, source: auto.source, types: [...auto.types], cite: defenseCite(actor) } } : {}),
    parts: kept.parts.map(({ key, label, value }) => ({ key, label, value })),
    ...(pending.length ? { defensePending: pending } : {}),
    ...(undecided.length ? { pendingParts: undecided } : {}),
  };
  return { resist, roll };
}
