// @ts-check
/* global game, fromUuid */
/**
 * The repair check for abilities a feature acts on and that carry no marker
 * saying so: hand-made ones, and copies of the system's own. It finds them as
 * the features do, by name or capability (`lib/ability-readers.mjs`); the Judge
 * ticks which to mark.
 */
import { MODULE_ID, FLAG_EXTRAS, ABILITY_TYPE } from "./constants.mjs";
import AbilityExtras from "./ability-extras.mjs";
import { missingReaders, readerNote } from "../lib/ability-readers.mjs";
import { definitionId } from "../lib/capabilities.mjs";
import { openPacks } from "../lib/library.mjs";
import { fixEach, registerRepairCheck, worldActors } from "../lib/repair.mjs";
import { isRecord, rowsOf } from "../lib/sheet-rows.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {import("../lib/capabilities.mjs").AbilityItem & {uuid: string, name: string, getFlag: (scope: string, key: string) => unknown, update: (changes: object) => Promise<unknown>}} Ability */
/** @typedef {{name: string, items: Iterable<Ability>}} Holder */
/** @typedef {{locked: boolean, metadata: {packageType: string}, getDocuments: (query?: {type: string}) => Promise<unknown[]>}} Pack */
/** @typedef {{ability: Ability, name: string, locked: boolean}} Found an ability, its name with its holder's, and whether its compendium is locked */

const CHECK_PREFIX = "ACKS-ABILITIES.repair.readers";
const loc = makeLoc(CHECK_PREFIX);

/**
 * The abilities an actor holds.
 * @param {unknown} actor
 * @param {boolean} [locked]
 * @returns {Found[]}
 */
function heldBy(actor, locked = false) {
  const { name, items } = /** @type {Holder} */ (actor);
  return [...items].filter((item) => item.type === ABILITY_TYPE).map((ability) => ({ ability, name: `${name} → ${ability.name}`, locked }));
}

/**
 * Every ability in the sidebar, on an actor or a token, and in the world's own compendiums.
 * @returns {Promise<Found[]>}
 */
async function worldAbilities() {
  /** @type {(docs: Iterable<unknown>, locked?: boolean) => Found[]} */
  const loose = (docs, locked = false) => /** @type {Ability[]} */ ([...docs]).filter((item) => item.type === ABILITY_TYPE).map((ability) => ({ ability, name: ability.name, locked }));
  const out = [...loose(game.items), ...worldActors().flatMap((actor) => heldBy(actor))];
  const ours = (/** @type {string} */ type) => /** @type {Pack[]} */ (/** @type {unknown} */ (openPacks(type))).filter((pack) => pack.metadata.packageType === "world");
  for (const pack of ours("Item")) out.push(...loose(await pack.getDocuments({ type: ABILITY_TYPE }), pack.locked));
  for (const pack of ours("Actor")) out.push(...(await pack.getDocuments()).flatMap((actor) => heldBy(actor, pack.locked)));
  return out;
}

/**
 * Why a finding cannot be marked here, or null. An imported ability takes its markers from its
 * book, and one written by hand would read as the Judge's edit of it.
 * @param {Found} found
 * @returns {string | null}
 */
function refusal({ ability, locked }) {
  if (definitionId(ability)) return loc("imported");
  return locked ? loc("locked") : null;
}

/** @returns {Promise<{key: string, uuid: string, name: string, detail: string, fixable: boolean, reason: string | null}[]>} */
async function findings() {
  return (await worldAbilities()).flatMap((found) => {
    const readers = missingReaders(found.ability).map(({ key }) => readerNote(key));
    if (readers.length === 0) return [];
    const reason = refusal(found);
    const { uuid } = found.ability;
    return [{ key: uuid, uuid, name: found.name, detail: readers.join(" "), fixable: reason === null, reason }];
  });
}

/**
 * Writes an ability the marker rows it lacks, and the capabilities its name stands for.
 * @param {Ability} ability
 */
async function mark(ability) {
  const missing = missingReaders(ability);
  const stored = ability.getFlag(MODULE_ID, FLAG_EXTRAS);
  const raw = isRecord(stored) ? stored : {};
  const effects = [...rowsOf(raw["effects"]), ...missing.map(({ key }) => ({ type: "capability", key, note: readerNote(key) }))];
  const provides = [...new Set([...rowsOf(raw["provides"]), ...missing.flatMap(({ tokens }) => tokens)])];
  await ability.update({ [`flags.${MODULE_ID}.${FLAG_EXTRAS}`]: AbilityExtras.normalize({ ...raw, effects, provides }) });
}

/** Registers the check. Called once, at `init`. */
export function registerReadersRepairCheck() {
  registerRepairCheck({
    id: "abilities.readers",
    label: `${CHECK_PREFIX}.label`,
    hint: `${CHECK_PREFIX}.hint`,
    order: 10,
    scan: findings,
    fix: (chosen) => fixEach(chosen, async ({ uuid }) => {
      const ability = /** @type {Ability | null} */ (/** @type {unknown} */ (await fromUuid(String(uuid))));
      if (!ability) throw new Error(loc("gone"));
      await mark(ability);
      return loc("done");
    }),
  });
}
