// @ts-check
/**
 * The figures an opposing creature imposes on the Surprise Matrix's rolls: the
 * against-side half of a surprise roll, beside the figures a combatant's own
 * conditions give it (`conditions.mjs` `rollMath("surprise")`).
 *
 * The carrier is a typed `modifier` row of an ability, `{target: "surprise",
 * appliesTo: "opponent", value}`: the row a character's loadout already writes
 * to `surprise.surpriseothers` (`typed-modifiers.mjs` `OPPONENT_PATHS`, which
 * core reads as the highest among a side's opponents). A creature whose type has
 * no such field, a monster, has no other reader, so this one reads it, and a
 * character's row is left to core and never counted twice. The figure is the
 * row's own, imported; a row that resolves to none, or to zero, adds nothing.
 *
 * The sides are the matrix's: hostile, neutral and secret combatants against
 * friendly ones (`patches/surprise-card.mjs`). Each combatant's roll gains ONE
 * part from the other side's combatants, the most adverse (`mostAdverse`), as
 * core takes one `surpriseothers` among a side's opponents: carriers do not
 * stack, and two with the same figure give it once. A row under a gate or a free-text
 * condition that nothing at the matrix can decide is not applied: it comes back
 * in `left` for the caller to tell. Foundry-free.
 */
import { OPPONENT_PATHS, consumedRows, gateVerdict } from "./typed-modifiers.mjs";
import { itemCite } from "./library.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */

/** @typedef {"adventurers" | "monsters"} Side a side of the matrix */

/** @typedef {(value: unknown, level: number, scales: unknown) => unknown} ResolveFn the value resolver `consumedRows` takes */

/** @typedef {{type?: string, name?: string | null}} SurpriseActor the part of a creature this file reads */

/** @typedef {{source: string, cite: string, value: number}} SurprisePart one figure a creature imposes */

/** @typedef {{source: string, why: "gate" | "condition"}} SurpriseLeft a row that could not be decided here */

/** @typedef {{parts: SurprisePart[], left: SurpriseLeft[]}} SurpriseRead what `opposingSurpriseParts` reads from one creature */

/** @typedef {SurprisePart & {bearer: string}} BornePart a figure with the creature that imposes it */

/** @typedef {BornePart & {others: number}} GoverningPart the part that governs, with the count of carriers it outweighs */

/** @typedef {(actor: SurpriseActor, options?: {resolve?: ResolveFn | undefined}) => SurpriseRead} SurpriseReader */

/** @typedef {{item: LibraryDoc | null | undefined, spec: {appliesTo?: unknown, gate?: {kind?: unknown} | null, condition?: unknown}, value: unknown}} ConsumedRow one row `consumedRows` answers */

/** @typedef {{name?: string | null, actor?: SurpriseActor | null} | null | undefined} PoolCombatant */

/** The `modifier` target the carrier names. */
export const SURPRISE_TARGET = "surprise";

/** @type {Readonly<Record<string, Side>>} The side of the matrix each pool of combatants rolls on. */
const SIDE_OF_POOL = Object.freeze({ friendly: "adventurers", hostile: "monsters", neutral: "monsters", secret: "monsters" });

/**
 * The one part of a list that governs: the largest in magnitude, and where a
 * penalty and a bonus of one size tie, the penalty (the figure that lowers the
 * roll). The first of equals wins. Null for no part.
 *
 * @template {{value: number}} T
 * @param {T[] | null | undefined} parts
 * @returns {T | null}
 */
export function mostAdverse(parts) {
  /** @type {T | null} */
  let best = null;
  for (const part of parts ?? []) {
    if (best === null || Math.abs(part.value) > Math.abs(best.value) || (Math.abs(part.value) === Math.abs(best.value) && part.value < best.value)) best = part;
  }
  return best;
}

/**
 * The side a matrix pool rolls on, or null for a key that is no pool.
 * @param {string} pool
 * @returns {Side | null}
 */
export const sideOfPool = (pool) => SIDE_OF_POOL[pool] ?? null;

/**
 * The other side of the matrix.
 * @param {Side} side
 * @returns {Side}
 */
const other = (side) => (side === "monsters" ? "adventurers" : "monsters");

/**
 * What one creature imposes on an opposing side's surprise rolls: `parts`,
 * `[{source, cite, value}]` (the ability's name, its page, the row's figure at
 * the creature's level), and `left`, `[{source, why}]` for a row that would
 * count if its gate or condition could be decided here (`why` is `gate` or
 * `condition`). A character's rows are core's own and read as none.
 *
 * @param {SurpriseActor | null | undefined} actor
 * @param {{resolve?: ResolveFn | undefined}} [options]  the value resolver, as `consumedRows` takes it
 * @returns {SurpriseRead}
 */
export function opposingSurpriseParts(actor, options = {}) {
  /** @type {SurpriseRead} */
  const out = { parts: [], left: [] };
  /** @type {Record<string, Record<string, unknown> | undefined>} */
  const ownFields = OPPONENT_PATHS;
  if (!actor || ownFields[actor.type ?? ""]?.[SURPRISE_TARGET]) return out;
  /** @type {unknown} */
  const consumed = consumedRows(actor, SURPRISE_TARGET, options.resolve === undefined ? {} : { resolve: options.resolve });
  for (const { item, spec, value } of /** @type {ConsumedRow[]} */ (consumed)) {
    if (spec.appliesTo !== "opponent" || typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
    const source = item?.name ?? "";
    if (spec.gate?.kind) {
      /** @type {unknown} */
      const verdict = gateVerdict(actor, spec.gate, {});
      if (verdict !== true) {
        if (verdict === null) out.left.push({ source, why: "gate" });
        continue;
      }
    }
    if (typeof spec.condition === "string" && spec.condition.trim()) {
      out.left.push({ source, why: "condition" });
      continue;
    }
    out.parts.push({ source, cite: itemCite(item), value });
  }
  return out;
}

/**
 * What each side of the matrix is imposed on, from the combatants of the pools:
 * `{imposedOn: {monsters, adventurers}, left}`. `imposedOn.monsters` is the most
 * adverse part an adventurer carries (a list of one, or none), `[{source, cite,
 * value, bearer, others}]` with `others` the count of other carriers it
 * outweighs, and the other side's the monsters'; `left` is what `opposingSurpriseParts` could not decide,
 * each with its `bearer`. A combatant with no actor, and a key that is no pool,
 * contribute nothing.
 *
 * @param {Record<string, PoolCombatant[] | null | undefined> | null | undefined} pools  the matrix's combatants by disposition
 * @param {{read?: SurpriseReader, resolve?: ResolveFn | undefined}} [options]  `read` replaces `opposingSurpriseParts`
 * @returns {{imposedOn: Record<Side, GoverningPart[]>, left: (SurpriseLeft & {bearer: string})[]}}
 */
export function surpriseAgainst(pools, { read = opposingSurpriseParts, resolve } = {}) {
  /** @type {Record<Side, BornePart[]>} */
  const carried = { monsters: [], adventurers: [] };
  /** @type {(SurpriseLeft & {bearer: string})[]} */
  const left = [];
  for (const [pool, combatants] of Object.entries(pools ?? {})) {
    const side = sideOfPool(pool);
    if (!side) continue;
    for (const combatant of combatants ?? []) {
      if (!combatant?.actor) continue;
      const bearer = combatant.name ?? combatant.actor.name ?? "";
      const found = read(combatant.actor, { resolve });
      for (const part of found.parts) carried[side].push({ ...part, bearer });
      for (const note of found.left) left.push({ ...note, bearer });
    }
  }
  return { imposedOn: { monsters: governing(carried[other("monsters")]), adventurers: governing(carried[other("adventurers")]) }, left };
}

/**
 * The one part that governs a side, as a list of one (with the count of carriers it outweighs), or none.
 * @param {BornePart[]} parts
 * @returns {GoverningPart[]}
 */
function governing(parts) {
  const best = mostAdverse(parts);
  return best ? [{ ...best, others: parts.length - 1 }] : [];
}

/**
 * The sum of the figures of a list of parts (the one governing part, as `surpriseAgainst` gives it).
 * @param {{value: number}[] | null | undefined} parts
 * @returns {number}
 */
export const sumOfParts = (parts) => (parts ?? []).reduce((sum, p) => sum + p.value, 0);
