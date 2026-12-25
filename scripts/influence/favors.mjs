// @ts-check
/**
 * Favors owed between a character and someone they know, kept on the stored
 * relationship until the hand that keeps it marks them repaid. The open ones
 * fill the Influence page's own favors row (JJ 85).
 */
import { countKey, escape as esc, makeLoc } from "../lib/util.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { ATTITUDE_TYPE } from "./constants.mjs";

const LANG_PREFIX = "ACKS-INFLUENCE.favor";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{owes: "target"|"holder", count: number, reason: string, time: number, repaid: boolean}} Favor */
/** @typedef {{type: string, isOwner: boolean, name: string, parent: {name: string}|null, system: {targetUuid?: string, targetName?: string, favors?: Favor[]}, update: (changes: object) => Promise<unknown>}} Relationship */

/**
 * What a relationship calls the one it is about; its own name where none is stored.
 * @param {{name: string, system: {targetName?: string}}} item
 * @returns {string}
 */
export const knownName = ({ name, system: { targetName = "" } }) => (targetName === "" ? name : targetName);

/**
 * The open favors of a relationship, counted by who owes them.
 * @param {{favors?: Favor[]}} system
 * @returns {{target: number, holder: number}}
 */
function openFavors({ favors = [] }) {
  const owed = { target: 0, holder: 0 };
  for (const { owes, count, repaid } of favors) if (!repaid) owed[owes] += count;
  return owed;
}

/**
 * The favors between two people as the Influence page's row counts them: what
 * the target owes the character, less what the character owes them.
 * @param {unknown} actor
 * @param {unknown} target
 * @returns {number}
 */
export function favorsBetween(actor, target) {
  const { items = [] } = /** @type {{items?: Iterable<Relationship>}|null} */ (actor) ?? {};
  const { uuid } = /** @type {{uuid?: string}|null} */ (target) ?? {};
  if (!uuid) return 0;
  const held = [...items].find((item) => item.type === ATTITUDE_TYPE && item.system.targetUuid === uuid);
  const owed = openFavors(held?.system ?? {});
  return owed.target - owed.holder;
}

/**
 * What a list of favors draws: each row in words with its debtor named, and a
 * short label for each side that owes.
 * @param {Relationship} item
 */
export function favorView(item) {
  const names = { target: knownName(item), holder: item.parent?.name ?? "" };
  const owesLabel = (/** @type {"target"|"holder"} */ who, /** @type {number} */ n) => loc(countKey("owes", n), { name: names[who], n });
  const owed = openFavors(item.system);
  return {
    rows: (item.system.favors ?? []).map((favor, index) => ({ ...favor, index, label: owesLabel(favor.owes, favor.count), day: dateLabel(favor.time) })),
    short: /** @type {const} */ (["holder", "target"]).filter((who) => owed[who] > 0).map((who) => loc(`short.${who}`, { n: owed[who] })),
    tags: /** @type {const} */ (["holder", "target"]).filter((who) => owed[who] > 0).map((who) => owesLabel(who, owed[who])),
  };
}

/**
 * Write a relationship's list of favors, for a seat that may.
 * @param {Relationship|null|undefined} item
 * @param {(favors: Favor[]) => Favor[]} change
 */
async function writeFavors(item, change) {
  if (!item?.isOwner) return;
  const { favors } = /** @type {{toObject: () => {favors: Favor[]}}} */ (/** @type {unknown} */ (item.system)).toObject();
  await item.update({ "system.favors": change(favors) });
}

/**
 * Ask for a favor and write it down.
 * @param {Relationship|null|undefined} item
 */
export async function addFavor(item) {
  if (!item?.isOwner) return;
  const names = { target: knownName(item), holder: item.parent?.name ?? "" };
  const field = (/** @type {string} */ label, /** @type {string} */ control) => `<div class="form-group"><label>${esc(loc(label))} ${control}</label></div>`;
  const answer = /** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt(/** @type {never} */ ({
    window: { title: loc("addTitle", { name: names.target }) },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content: [
      field("whoOwes", `<select name="owes">${Object.entries(names).map(([who, name]) => `<option value="${who}">${esc(name)}</option>`).join("")}</select>`),
      field("count", '<input type="number" name="count" value="1" min="1" step="1">'),
      field("reason", '<input type="text" name="reason">'),
    ].join(""),
    ok: { callback: (/** @type {Event} */ _event, /** @type {{form: HTMLFormElement}} */ { form }) => Object.fromEntries(new FormData(form)) },
    rejectClose: false,
  })));
  if (!answer) return;
  const { owes, count, reason = "" } = /** @type {Record<string, string>} */ (answer);
  await writeFavors(item, (favors) => [...favors, { owes: owes === "holder" ? "holder" : "target", count: Math.max(1, Math.trunc(Number(count)) || 1), reason: reason.trim(), time: game.time.worldTime, repaid: false }]);
}

/**
 * Mark a favor repaid, or take the mark off again.
 * @param {Relationship|null|undefined} item
 * @param {number} index
 */
export const settleFavor = (item, index) => writeFavors(item, (favors) => favors.map((favor, i) => (i === index ? { ...favor, repaid: !favor.repaid } : favor)));

/**
 * Strike a favor from the list, once confirmed.
 * @param {Relationship|null|undefined} item
 * @param {number} index
 */
export async function strikeFavor(item, index) {
  if (item?.isOwner && await confirmDelete({ text: loc("strike") })) await writeFavors(item, (favors) => favors.filter((_, i) => i !== index));
}
