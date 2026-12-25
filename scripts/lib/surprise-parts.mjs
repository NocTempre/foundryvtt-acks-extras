// @ts-check
/**
 * The figures an opposing creature imposes on the Surprise Matrix's rolls: the
 * against-side half of a surprise roll, beside the figures a combatant's own
 * conditions give it (`conditions.mjs` `rollMath("surprise")`).
 *
 * Two things say what a creature imposes: the system's `surprise.surpriseothers`
 * field, which core reads itself, and a typed `modifier` row of an ability,
 * `{target: "surprise", appliesTo: "opponent", value}`. A character's rows are
 * already written to that field (`typed-modifiers.mjs` `OPPONENT_PATHS`), so only
 * a monster's or an animal's are read here. A row that resolves to no figure, or
 * to zero, adds nothing.
 *
 * The sides are the matrix's: hostile, neutral and secret combatants against
 * friendly ones (`patches/surprise-card.mjs`). One figure governs a side, the
 * smallest penalty any creature on it imposes, and a creature that imposes none
 * counts as none (RR 282, "Surprise"). Core takes the highest field of a side;
 * what this file answers is the difference the rows make to it. A row under a
 * gate or a free-text condition that nothing at the matrix can decide is not
 * applied: it comes back in `left` for the caller to tell. Foundry-free.
 */
import { OPPONENT_PATHS, consumedRows, gateVerdict } from "./typed-modifiers.mjs";
import { itemCite } from "./library.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */

/** @typedef {"adventurers" | "monsters"} Side a side of the matrix */

/** @typedef {(value: unknown, level: number, scales: unknown) => unknown} ResolveFn the value resolver `consumedRows` takes */

/** @typedef {{type?: string, name?: string | null, system?: unknown}} SurpriseActor the part of a creature this file reads */

/** @typedef {{source: string, cite: string, value: number}} SurprisePart one figure a creature imposes */

/** @typedef {{source: string, why: "gate" | "condition"}} SurpriseLeft a row that could not be decided here */

/** @typedef {{parts: SurprisePart[], left: SurpriseLeft[]}} SurpriseRead what `opposingSurpriseParts` reads from one creature */

/** @typedef {SurprisePart & {bearer: string}} BornePart a figure with the creature that imposes it */

/** @typedef {{bearer: string, field: number, part: SurprisePart | null, total: number}} Imposer one creature: its own field, the row beside it, and the two together */

/** @typedef {{parts: BornePart[], by: string, value: number}} SurpriseLifted rows a smaller figure on their own side set aside, and whose figure it is */

/** @typedef {(actor: SurpriseActor, options?: {resolve?: ResolveFn | undefined}) => SurpriseRead} SurpriseReader */

/** @typedef {{item: LibraryDoc | null | undefined, spec: {appliesTo?: unknown, gate?: {kind?: unknown} | null, condition?: unknown}, value: unknown}} ConsumedRow one row `consumedRows` answers */

/** @typedef {{name?: string | null, actor?: SurpriseActor | null} | null | undefined} PoolCombatant */

/** The `modifier` target the carrier names. */
export const SURPRISE_TARGET = "surprise";

/** @type {Readonly<Record<string, Side>>} The side of the matrix each pool of combatants rolls on. */
const SIDE_OF_POOL = Object.freeze({ friendly: "adventurers", hostile: "monsters", neutral: "monsters", secret: "monsters" });

/**
 * The one part of a single creature's rows that counts: the largest in magnitude, and where a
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
 * What each side of the matrix is imposed on, from the combatants of the pools.
 * `imposedOn.monsters` is what the adventurers' rows change of the figure core
 * reads for itself (a list of one, or none), `[{source, cite, value, bearer}]`,
 * and `imposedOn.adventurers` the monsters'. `lifted` holds the rows that do not
 * count because another creature of their side imposes less, and `left` what
 * `opposingSurpriseParts` could not decide, each with its `bearer`. A combatant
 * with no actor, and a key that is no pool, contribute nothing.
 *
 * @param {Record<string, PoolCombatant[] | null | undefined> | null | undefined} pools  the matrix's combatants by disposition
 * @param {{read?: SurpriseReader, resolve?: ResolveFn | undefined}} [options]  `read` replaces `opposingSurpriseParts`
 * @returns {{imposedOn: Record<Side, BornePart[]>, lifted: SurpriseLifted[], left: (SurpriseLeft & {bearer: string})[]}}
 */
export function surpriseAgainst(pools, { read = opposingSurpriseParts, resolve } = {}) {
  /** @type {Record<Side, Imposer[]>} */
  const imposers = { monsters: [], adventurers: [] };
  /** @type {(SurpriseLeft & {bearer: string})[]} */
  const left = [];
  for (const [pool, combatants] of Object.entries(pools ?? {})) {
    const side = sideOfPool(pool);
    if (!side) continue;
    for (const combatant of combatants ?? []) {
      if (!combatant?.actor) continue;
      const bearer = combatant.name ?? combatant.actor.name ?? "";
      const found = read(combatant.actor, { resolve });
      const part = mostAdverse(found.parts);
      const field = fieldOf(combatant.actor);
      imposers[side].push({ bearer, field, part, total: field + (part?.value ?? 0) });
      for (const note of found.left) left.push({ ...note, bearer });
    }
  }
  const from = { monsters: governing(imposers.monsters), adventurers: governing(imposers.adventurers) };
  return {
    imposedOn: { monsters: from[other("monsters")].parts, adventurers: from[other("adventurers")].parts },
    lifted: [from.monsters.lifted, from.adventurers.lifted].filter((l) => l !== null),
    left,
  };
}

/**
 * The figure the system's own field holds for what a creature imposes, zero where it holds none.
 * @param {SurpriseActor} actor
 * @returns {number}
 */
function fieldOf(actor) {
  const surprise = isRecord(actor.system) ? actor.system["surprise"] : null;
  const figure = Number(isRecord(surprise) ? surprise["surpriseothers"] : 0);
  return Number.isFinite(figure) ? figure : 0;
}

/**
 * The one figure that governs a side, the highest total any of its creatures
 * imposes (the smallest penalty), as the change it makes to the highest field,
 * which core adds by itself; and the rows it sets aside.
 * @param {Imposer[]} side
 * @returns {{parts: BornePart[], lifted: SurpriseLifted | null}}
 */
function governing(side) {
  const [first, ...rest] = side;
  if (!first) return { parts: [], lifted: null };
  const least = rest.reduce((a, b) => (b.total > a.total ? b : a), first);
  const change = least.total - Math.max(...side.map((c) => c.field));
  const own = least.part?.value === change ? least.part : null;
  const parts = change ? [{ source: own?.source ?? least.bearer, cite: own?.cite ?? "", value: change, bearer: least.bearer }] : [];
  const aside = side.flatMap((c) => (c.part && c.total < least.total ? [{ ...c.part, bearer: c.bearer }] : []));
  return { parts, lifted: aside.length ? { parts: aside, by: least.bearer, value: least.total } : null };
}

/**
 * The sum of the figures of a list of parts (the one governing part, as `surpriseAgainst` gives it).
 * @param {{value: number}[] | null | undefined} parts
 * @returns {number}
 */
export const sumOfParts = (parts) => (parts ?? []).reduce((sum, p) => sum + p.value, 0);
