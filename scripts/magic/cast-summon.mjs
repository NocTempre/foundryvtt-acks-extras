/* global fromUuidSync */
/**
 * What a summoning spell's rows say to a cast. The cast itself is the spell
 * cast's (`cast-spell.mjs`, which claims every summoning spell, a rowless one
 * too): it asks for the creature and the count, has the seat click where each
 * stands, spends, and only then has the GM's client make the tokens
 * (`lib/summons.mjs`). This file holds the rows' reading and the two feature
 * rules that ride lib's registries and read the summoner's spell item on the
 * seat and on the GM's client alike: a POLICY that refuses a creature the rows
 * do not name and, for a Player, a count over the ceiling the rows state at the
 * cast's caster level. A Player seat's summon must come through a summoning
 * spell, so the policy also refuses a spell that is none.
 */
import { MODULE_ID } from "./constants.mjs";
import { isSummonSpell, summonOptionsOf, libraryTwin } from "./summon-spell.mjs";
import { flattenAt } from "./cast-rows.mjs";
import { modifierFigure } from "./cast-mods.mjs";
import { hdOf } from "./cast-gates.mjs";
import { creatureKinds } from "../lib/actor-read.mjs";
import { formulaBounds } from "../lib/dice-bounds.mjs";
import { rowInInvocationRange } from "../lib/vocab.mjs";
import { byCookbookId, cookbookId } from "../lib/library.mjs";
import { variantKeyOf } from "../lib/template-variants.mjs";
import { normalizeRef, offerRows, registerSummonPolicy, bareSummonAllowed, controlEndOf, creatureOpens, packIdOfUuid } from "../lib/summons-logic.mjs";

/** The world lookups the rows and the twin need, as the live world gives them. */
const worldLookups = () => ({ byCookbookId, fromUuidSync: (uuid) => fromUuidSync(uuid) });

/** The live compendium a uuid is in, from the world's pack registry; null with no registry or no such pack. */
export const worldPackOf = (uuid) => globalThis.game?.packs?.get?.(packIdOfUuid(uuid)) ?? null;

/** The `summonFormat` of a row whose creature is called from where it stands, so no range bounds its place (a key of `SUMMON_FORMATS`). */
export const CALLING_FORMAT = "calling";

/**
 * A summoning spell's rows: its own, else its library twin's. The twin is
 * looked for only when the spell has none of its own.
 * @param {object} spell
 * @param {{byCookbookId: Function, fromUuidSync: Function}} lookups
 */
export function summonRowsOf(spell, lookups = worldLookups()) {
  const own = summonOptionsOf(spell);
  return own.length ? own : summonOptionsOf(spell, { twin: libraryTwin(spell, lookups) });
}

/**
 * Does a row's ref name this creature? A creature in hand is named by its uuid,
 * its importer cookbook id or its own name, and a creature made from a family
 * also by the family's uuid or importer id, and a family by a variant's; one the seat could not open
 * (`source` null) is named by the ref the request carries, compared as written.
 */
function rowNames(rowRef, { source, sourceRef }) {
  const ref = normalizeRef(rowRef);
  if (!ref) return false;
  if (source) {
    const family = source.flags?.[MODULE_ID]?.generated ?? null;
    return ref === source.uuid || ref === cookbookId(source) || ref.toLowerCase() === String(source.name ?? "").trim().toLowerCase() || (Boolean(family) && (ref === family.templateUuid || ref === family.templateRef)) || variantKeyOf(source, ref) !== "";
  }
  return ref === normalizeRef(sourceRef);
}

/**
 * The rows that stand at an invocation level and under the caster's picks: every row where neither is known.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{invocationLevel?: number|null, picks?: Record<string, string>|null}|null} [at]
 */
export const summonRowsAt = (rows, at = null) =>
  rows.filter((row) => (!Number.isInteger(at?.invocationLevel) || rowInInvocationRange(row, at.invocationLevel)) && (!row.pick || !at?.picks?.[row.pick] || at.picks[row.pick] === row.option));

/**
 * The roll that says how many of a creature come, off the first row that fits it and states one; "" where none does.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string}} creature
 * @param {{invocationLevel?: number|null}|null} [at]
 * @returns {string}
 */
export const summonRoll = (rows, creature, at = null) => (summonFitting(summonRowsAt(rows, at), creature).find((row) => row.roll)?.roll ?? "").trim();

/**
 * Is this creature within the Hit Dice and of the types a row allows? What cannot be read of it is no bar.
 * @param {import("./summon-spell.mjs").SummonOption} row
 * @param {{source: Parameters<typeof hdOf>[0] | null, level?: number|null}} creature
 * @returns {boolean}
 */
function rowAllows({ hdCap, vsKinds = [] }, { source, level = null }) {
  if (!source) return true;
  const cap = modifierFigure({ value: hdCap }, level);
  if (cap !== null && (hdOf(source) ?? 0) > cap) return false;
  const kinds = creatureKinds(source);
  return vsKinds.length === 0 || kinds.size === 0 || vsKinds.some((kind) => kinds.has(kind.toLowerCase()));
}

/**
 * The rows that fit a creature: those that name it and those with no ref (an
 * open pick), where its Hit Dice and type are ones the row allows.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string, level?: number|null}} creature  the creature in hand, or the ref a seat that could not open it names it by
 */
export const summonFitting = (rows, creature) => rows.filter((row) => (!row.ref || rowNames(row.ref, creature)) && rowAllows(row, creature));

/**
 * The most creatures one row lets a cast call: the most its `roll` can give where
 * it states one, else its `max` at the caster level
 * where it states one, else its `amount`; null where it states neither, or its
 * `max` cannot be read yet (no caster level). The row is read at the
 * invocation level `at` carries first (`flattenAt`), so a `max` keyed on it
 * resolves before the caster level reads it. A `max` in Hit Dice is as many
 * creatures as fit in it whole, none where one alone is past it, and null for a
 * creature whose Hit Dice cannot be read.
 * @param {{amount?: number, max?: *, maxHd?: boolean, roll?: string}} row  one of `summonRowsOf`'s
 * @param {{level?: number|null, at?: {invocationLevel?: number|null}|null, source?: object|null}} [from]
 * @returns {number|null}
 */
export function summonCeiling(row, { level = null, at = null, source = null } = {}) {
  if (row.roll) return formulaBounds(row.roll)?.max ?? null;
  // A row that states a max states its ceiling by it alone: a max that reads null here (no level, below a ladder's first rung) is a blank, and the amount does not stand in.
  if (row.max != null) {
    const figure = modifierFigure({ value: flattenAt(row, at).max }, level);
    if (!Number.isFinite(figure) || figure <= 0) return null;
    if (row.maxHd !== true) return figure;
    const hd = source ? hdOf(source) : null;
    return hd === null ? null : Math.floor(figure / hd);
  }
  return Number(row.amount) > 0 ? Number(row.amount) : null;
}

/**
 * The most creatures a cast of this spell may call of this creature: the
 * greatest ceiling among the rows that fit it, and null as soon as one fitting
 * row states none (it sets no limit), or none fits.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string, level?: number|null, at?: object|null}} from
 * @returns {number|null}
 */
export function summonCeilingFor(rows, { source = null, sourceRef = "", level = null, at = null } = {}) {
  const fitting = summonFitting(summonRowsAt(rows, at), { source, sourceRef, level });
  if (!fitting.length) return null;
  const ceilings = fitting.map((row) => summonCeiling(row, { level, at, source }));
  return ceilings.every((c) => c !== null) ? Math.max(...ceilings) : null;
}

/**
 * Is this creature called from where it stands? True when every row that fits
 * it names the calling format; false with no fitting row.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string}} creature
 */
export function summonIsCalling(rows, creature) {
  const fitting = summonFitting(rows, creature);
  return fitting.length > 0 && fitting.every((row) => row.summonFormat === CALLING_FORMAT);
}

/** The `summonFormat` of a row whose creature is held by its caster's concentration for as long as the printed duration allows (a key of `SUMMON_FORMATS`). */
export const CONJURATION_FORMAT = "conjuration";

/**
 * Is this creature conjured? True when every row that fits it names the
 * conjuration format; false with no fitting row. A conjured creature serves
 * while its caster holds the cast, so the cast is held (`heldByConjuration`).
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string}} creature
 */
export function summonIsConjuration(rows, creature) {
  const fitting = summonFitting(rows, creature);
  return fitting.length > 0 && fitting.every((row) => row.summonFormat === CONJURATION_FORMAT);
}

/**
 * What becomes of a creature when its control ends: the `controlEnd` of the
 * first row that fits it and states one. A creature no row names (a
 * rowless spell's, or a ref the rows do not read) takes the one end every row
 * states when they all agree, else `stays`; so does a blank or unknown key.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{source: object|null, sourceRef?: string}} creature
 * @returns {"stays"|"gone"|"hostile"}
 */
export function controlEndFor(rows, creature) {
  const stated = summonFitting(rows, creature).find((row) => row.controlEnd);
  if (stated) return controlEndOf(stated.controlEnd);
  const all = new Set(rows.map((row) => controlEndOf(row.controlEnd)));
  return all.size === 1 ? [...all][0] : "stays";
}

/**
 * The creatures the cast dialog's Summon band offers: each row's creature as
 * lib's `offerRows` reads it (the seat's own resolution, else the ref passed
 * through under the row's imported name), each with the document it resolved
 * to (`source`, null where the seat could not open it). A spell with no
 * offerable row offers the shelves the seat can open instead, since the policy
 * refuses a creature the rows do not name only where a row names one. Each
 * creature carries `opens`: whether `user`, the seat's own, can open it
 * (`creatureOpens`), and `rungs`: each of its rows' count and the invocation
 * levels it stands at. A creature the seat could not resolve opens for a Judge
 * alone, and every creature opens for none with no `user`.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{resolveRef?: (ref: string) => Promise<object|null>, shelves?: () => Promise<object[]>|object[], user?: object|null, packOf?: (uuid: string) => object|null}} deps  `packOf` is the compendium an index entry's uuid is in, the world's pack registry by default
 * @returns {Promise<{creatures: {value: string, name: string, amount: number, passed: boolean, source: object|null, opens: boolean, rungs: {invocationFrom: number|null, invocationTo: number|null, amount: number}[]}[], shelves: {label: string, entries: {uuid: string, name: string}[]}[]}>}
 */
export async function summonOffer(rows, { resolveRef, shelves, user = null, packOf = worldPackOf } = {}) {
  const resolved = [];
  for (const row of rows) {
    const { ref } = row;
    resolved.push(ref && resolveRef ? await Promise.resolve(resolveRef(ref)).catch(() => null) : null);
  }
  const creatures = offerRows(rows, resolved).map((offer) => {
    const source = offer.passed ? null : (resolved.find((doc) => doc?.uuid === offer.value) ?? null);
    const rungs = rows
      .filter((row, i) => row.ref && (resolved[i]?.uuid ?? row.ref) === offer.value)
      .map((row) => ({ invocationFrom: row.invocationFrom ?? null, invocationTo: row.invocationTo ?? null, amount: (row.roll ? summonCeiling(row) : null) ?? row.amount }));
    return { ...offer, source, opens: creatureOpens(source, user, { packOf }), rungs };
  });
  return { creatures, shelves: creatures.length ? [] : ((await shelves?.()) ?? []) };
}

/**
 * A pick weighed against the rows: its count, the ceiling the rows that fit
 * the creature state at the caster level (and invocation level), whether the
 * creature is called from where it stands, and the refusal handed in. The one
 * reading the dialog's footer and the cast's confirm both take, so the two
 * cannot drift.
 * @param {import("./summon-spell.mjs").SummonOption[]} rows  `summonRowsOf`'s
 * @param {{ref: string, count: number}} pick
 * @param {{source?: object|null, level?: number|null, at?: object|null, refused?: {reason: string, notice: string}|null}} [from]
 * @returns {{count: number, ceiling: number|null, calling: boolean, refused: {reason: string, notice: string}|null}}
 */
export function judgeSummon(rows, pick, { source = null, level = null, at = null, refused = null } = {}) {
  const creature = { source, sourceRef: pick.ref };
  return { count: pick.count, ceiling: summonCeilingFor(rows, { ...creature, level, at }), calling: summonIsCalling(rows, creature), refused };
}

/**
 * The refusal this feature adds to a placement, or null.
 * - `badSpell`: a seat that may not summon bare names a spell that is no
 *   summoning spell;
 * - `notNamed`: none of the spell's rows at the request's invocation level names this creature and allows its Hit Dice and type;
 * - `badCount`: more creatures than the ceiling every row that fits states at
 *   the request's caster level (`cast`, where the request names one; a `max`
 *   with no level states none yet). A Judge's count is not refused: the cast's
 *   verdict warns a Judge, and a refusal here would make that warning false.
 * A row with no ref is an open pick and fits any creature it allows; a row stating no
 * ceiling sets no limit; a spell with no rows asks nothing.
 * @param {{spell?: object|null, count: number, user?: {isGM?: boolean}|null, source: object|null, cast?: {casterLevel?: number|null, invocationLevel?: number|null}|null}} req  `registerSummonPolicy`'s request
 * @param {{byCookbookId: Function, fromUuidSync: Function}} [lookups]
 * @returns {string|null}
 */
export function summonRefusal(req, lookups = worldLookups()) {
  const { spell, count, user } = req;
  if (!spell) return null;
  if (!bareSummonAllowed(user) && !isSummonSpell(spell)) return "badSpell";
  const all = summonRowsOf(spell, lookups);
  if (!all.length) return null;
  const rows = summonRowsAt(all, req.cast);
  if (!summonFitting(rows, { source: req.source, level: req.cast?.casterLevel ?? null }).length) return "notNamed";
  const ceiling = summonCeilingFor(rows, { source: req.source, level: req.cast?.casterLevel ?? null, at: { invocationLevel: req.cast?.invocationLevel ?? null } });
  if (user?.isGM !== true && ceiling !== null && count > ceiling) return "badCount";
  return null;
}

/**
 * Cast a summoning spell and wait for it. The system's `use()` does not await
 * `_useSpell`, so a caller that must wait for the placement calls the wrapped
 * method itself, which settles when the claimant's cast does.
 * @param {Item} spell
 * @param {object} [options]
 */
export async function castSummon(spell, options = {}) {
  await spell._useSpell(options);
}

let unregister = null;

/**
 * Register the policy. Once, at `init`; a second call replaces the first
 * rather than doubling it.
 * @returns {() => void} removes it
 */
export function registerCastSummon() {
  unregister?.();
  const offPolicy = registerSummonPolicy((req) => summonRefusal(req));
  let done = false;
  const off = () => {
    // A registration that was replaced or already removed does nothing, so a stale handle never takes the live one down.
    if (done) return;
    done = true;
    offPolicy();
    if (unregister === off) unregister = null;
  };
  unregister = off;
  return off;
}
