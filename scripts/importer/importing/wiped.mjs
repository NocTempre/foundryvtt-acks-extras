// @ts-check
/* global game */
/**
 * What a repair deleted, held against what the import that follows made again. It is noted before the delete and saved
 * with the import, so a repair a closed browser cut off is judged as a whole one is.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { noteLost } from "../blank-reads.mjs";
import { stepOutcomes } from "../progress.mjs";
import { FLAG_TEMPLATE_PART } from "../../lib/constants.mjs";
import { keepGood, keptGoods, keptIds, restoreKept } from "../../lib/kept-ids.mjs";
import { savedWipe, saveWipe } from "../../lib/saved-import.mjs";
import { publishProgress } from "../../lib/progress.mjs";
import { ADVENTURE_TYPE } from "../../lib/imported-items.mjs";
import { remakeMembers } from "./family-members.mjs";
import { remakeKits } from "./kits-again.mjs";
import { claimedId, cookbookEntry, statLinePlace } from "./state.mjs";
import { PLACE_GOOD, importedIdsOfType } from "./target.mjs";
import { wipedNames } from "./wiped-names.mjs";

/** @typedef {{name: string, flags: Record<string, Record<string, unknown>|undefined>}} Wiped a document about to go */

/**
 * The claims deleted, by the step that makes them again.
 * @type {Record<string, string[]>}
 */
let claims = {};

/**
 * Whether a claim is of a creature or an item a place made for itself (`<place>-o<n>`, `<place>-t<n>`) and its place is
 * among those that stay: a place that stands makes nothing again.
 * @param {string} claim
 * @param {ReadonlySet<string>} stay every claim that stays
 * @returns {boolean}
 */
export function placeStays(claim, stay) {
  const place = claim.replace(/-[ot]\d+$/u, "");
  return place !== claim && stay.has(place);
}

/** The part flag of an item a place made for itself, null on any other document. */
const placeGoodOf = (/** @type {Wiped} */ doc) => {
  const part = /** @type {{kind?: string, name?: string}|undefined} */ (doc.flags[MODULE_ID]?.[FLAG_TEMPLATE_PART]);
  return part?.kind === PLACE_GOOD ? part : null;
};

/**
 * Keeps the number each of the places' own items stood under, in the order of the numbers.
 * @param {Wiped[]} items
 */
export function keepGoods(items) {
  const ordinal = /-t(?<n>\d+)$/u;
  const own = items.flatMap((item) => {
    const part = placeGoodOf(item);
    const claim = claimedId(item);
    const n = ordinal.exec(claim);
    return part && n ? [{ claim, n: Number(n.groups?.["n"]), name: part.name ?? item.name }] : [];
  });
  for (const { claim, name } of own.toSorted((a, b) => a.n - b.n)) keepGood(claim.replace(ordinal, ""), name, claim);
}

/**
 * Notes what a repair is about to delete.
 * @param {Wiped[]} docs
 * @param {{saved: boolean, stepOf: (claim: string) => string}} how `saved` where the import that follows can be gone on with after a reload
 * @returns {Promise<void>}
 */
export async function noteWiped(docs, { saved, stepOf }) {
  claims = {};
  wipedNames.clear();
  for (const doc of docs) {
    if (placeGoodOf(doc)) continue; // its room answers for it: a library item may stand in its stead
    const claim = claimedId(doc);
    const step = stepOf(claim);
    claims[step] = [...(claims[step] ?? []), claim];
    wipedNames.set(claim, doc.name);
  }
  if (saved) await saveWipe({ claims, ids: keptIds(), goods: [...keptGoods()] });
}

/** Takes up what the repair being gone on with deleted, on a seat that did not delete it. */
export function restoreWiped() {
  const saved = savedWipe();
  if (!saved) return;
  ({ claims } = saved);
  restoreKept(saved);
}

/**
 * Takes a deleted sheet off what the import owes: its place, made again, holds somebody for that line, whether the line's own
 * sheet or another creature. Saved as well where the wipe is, so an import gone on with after a reload still knows it.
 * @param {string} claim the id a sheet of the line's own stands under
 * @returns {Promise<void>}
 */
export async function lineAnswered(claim) {
  const step = Object.keys(claims).find((key) => claims[key]?.includes(claim));
  if (step === undefined) return;
  claims[step] = (claims[step] ?? []).filter((id) => id !== claim);
  const saved = savedWipe();
  if (saved) await saveWipe({ ...saved, claims });
}

/**
 * The ids the library answers for, of every type a repair deletes.
 * @returns {Promise<Set<string>>}
 */
async function heldClaims() {
  const collections = /** @type {const} */ ([["Actor", game.actors], ["Item", game.items], ["JournalEntry", game.journal], ["RollTable", game.tables], [ADVENTURE_TYPE, []]]);
  const sets = /** @type {Set<string>[]} */ (await Promise.all(collections.map(([type, world]) => importedIdsOfType(type, world))));
  return new Set(sets.flatMap((ids) => [...ids]));
}

/** The later printing an entry is imported from in its stead, or null. */
const laterPrinting = (/** @type {string} */ claim) => /** @type {{entry?: {meta?: {revisedBy?: string}}}|null} */ (cookbookEntry(claim))?.entry?.meta?.revisedBy;

/**
 * Whether a claim is of a creature its place, made again, no longer states: the place's row says whom its text counts, and neither that list nor its stat lines hold this one's number.
 * @param {string} claim
 * @param {ReadonlySet<string>} held every claim the world holds
 * @returns {boolean}
 */
function noLongerStated(claim, held) {
  const place = statLinePlace(claim);
  if (!place || !held.has(place)) return false;
  const { fields = {}, occupantsInText } = /** @type {{entry?: {fields?: object, occupantsInText?: {of?: string, index?: number}[]}}|null} */ (cookbookEntry(place))?.entry ?? {};
  const n = claim.slice(place.length + 2);
  return Boolean(occupantsInText) && !Object.hasOwn(fields, `occupants.${n}.name`) && !occupantsInText?.some(({ of, index }) => !of && String(index) === n);
}

/**
 * Ends a repair's import: makes the family members and kits no step makes, then counts what was deleted and is still gone. Each
 * is named with what the import could not write, and the step that should have made it is marked failed.
 * @returns {Promise<void>}
 */
export async function settleWiped() {
  const deleted = Object.entries(claims);
  claims = {};
  restoreKept({ ids: [], goods: [] });
  if (deleted.length === 0) return;
  const all = deleted.flatMap(([, ids]) => ids);
  await remakeMembers(all);
  await remakeKits(all);
  const held = await heldClaims();
  for (const [step, ids] of deleted) {
    const gone = ids.filter((id) => !held.has(id) && !held.has(laterPrinting(id) ?? "") && !noLongerStated(id, held));
    if (gone.length === 0) continue;
    for (const id of gone) noteLost(id);
    if (step) stepOutcomes.set(step, { state: "failed", message: game.i18n.format(`${LANG_PREFIX}.gs.notRemade`, { n: String(gone.length) }) });
  }
  publishProgress();
}
