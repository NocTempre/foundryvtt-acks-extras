// @ts-check
/**
 * A cast's rows of temporary hit points: a healing row of the kind `TEMPORARY`
 * leaves the bearer one record for the cast's duration, whose stacks are the
 * amount. Damage spends them before the real ones (`lib/temporary-hp.mjs`), and
 * the record's end takes what is left.
 */
import { STATUS_TEMPORARY } from "../lib/constants.mjs";
import { temporaryFlags } from "../lib/temporary-hp.mjs";
import { typedEntry } from "./cast-amount.mjs";
import { spellEffectOf } from "./spell-effect.mjs";

/** The kind of healing row (`HEAL_KINDS`) that gives temporary hit points. */
export const TEMPORARY = "temporary";

/** @typedef {import("./cast-amount.mjs").CardEntry} CardEntry */

/**
 * @typedef {object} TemporaryContext
 * @property {number} amount
 * @property {{actor: Actor.Implementation}} found
 * @property {{createRecords: (actor: object, datas: object[]) => Promise<string[]>, deleteRecords: (actor: object, ids: string[]) => Promise<unknown>, endRecords: (actor: object, ids: string[]) => Promise<unknown>, spell?: {uuid?: string}, by?: string | null}} deps
 * @property {() => Promise<object[]>} make  the row's records, before they hold their amount
 */

/**
 * Put the row on its bearer. An earlier record of the same spell is lifted in its favour, so a spell cast twice gives them once.
 * @param {TemporaryContext & {base: CardEntry}} ctx
 * @returns {Promise<CardEntry>}
 */
export async function applyTemporary({ amount, found, deps, base, make }) {
  const given = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (given === 0) return { ...base, state: "applied", applied: 0, recordIds: [] };
  const records = await make();
  for (const record of records) foundry.utils.mergeObject(record, { flags: temporaryFlags(given) });
  const old = found.actor.effects.filter((e) => e.statuses.has(STATUS_TEMPORARY) && spellEffectOf(e)?.spellUuid === deps.spell?.uuid);
  if (old.length > 0) await deps.endRecords(found.actor, old.map((e) => e.id));
  const recordIds = await deps.createRecords(found.actor, records);
  return { ...base, state: "applied", applied: given, recordIds, ...(old.length > 0 ? { lifted: old.map((e) => e.toObject()) } : {}) };
}

/**
 * An amount typed over the row: the record written before it is taken off and one of that amount stands in its place.
 * @param {TemporaryContext & {existing: CardEntry}} ctx
 * @returns {Promise<CardEntry>}
 */
export async function setTemporaryEntry({ existing, ...ctx }) {
  const entry = typedEntry(existing, { amount: ctx.amount, rolled: existing.rolled, by: ctx.deps.by ?? null });
  if (entry.recordIds?.length) await ctx.deps.deleteRecords(ctx.found.actor, entry.recordIds);
  const made = await applyTemporary({ ...ctx, base: entry });
  return existing["lifted"] ? { ...made, lifted: existing["lifted"] } : made;
}
