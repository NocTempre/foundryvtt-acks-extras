/**
 * What an item a book introduces says about itself beside its prose
 * (`kind.adventureItem`): where on the body it is worn, what it costs, and
 * whether it is a made magic item. Foundry-free. The items step reads the
 * materialized paragraph through `adventureItemShape` and writes the answers
 * as the item's slot declaration, its cost and its magic mark, and the rows
 * the row's authored `effects` specs located as the item's transferred
 * effects (`adventureItemEffects`); a grant with no spec (a daily power, a
 * search penalty) stays in its prose. The words looked for are the body's
 * places, a wearing verb and a price's label and units — the module's own
 * vocabulary; the figures beside them arrive from the Judge's copy at import
 * and are never written here. A register row's `meta.slot` states the place
 * itself and stands over the words, for an item whose prose names a body place
 * without being worn there.
 */
import { MODULE_ID } from "./constants.mjs";
import { WEAR_SLOTS } from "../lib/vocab.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { grantChanges } from "../equipment/grant-changes.mjs";

/** A clause that says the item is worn, wrapped, tied or fastened on a body. */
const WEARING = /\b(?:worn|wears?|wearer|wearing|wrapped|tied|strapped|fastened|attached|buckled|slipped|hung|draped)\b/i;

/**
 * Body places and the garments that stand for them, each to the lib's slot.
 * Earliest mention in the paragraph wins, so an item "worn around the wrists"
 * whose prose later mentions the wearer's hands reads as handwear once, not
 * twice. A tail, a torso or a place no pattern names is the uncapped `worn`.
 */
const PLACES = [
  // A tail, a torso, a chest: places no slot names, read as `worn` here so
  // that a later mention of a hand does not move the item there.
  { slot: "worn", re: /\b(?:tails?|torsos?|chests?|skin)\b/i },
  { slot: "hands", re: /\b(?:hands?|palms?|wrists?|forearms?|gloves?|gauntlets?|bracers?|mittens?|hand\s?wraps?)\b/i },
  // "finger", never "ring": the verb rings a bell in the same sentences.
  { slot: "ring", re: /\b(?:fingers?)\b/i },
  { slot: "belt", re: /\b(?:belts?|waists?|bandoliers?|sash(?:es)?|girdles?|baldrics?)\b/i },
  { slot: "feet", re: /\b(?:feet|foot|boots?|ankles?|sandals?)\b/i },
  { slot: "head", re: /\b(?:heads?|brows?|helms?|hats?|circlets?|crowns?|hoods?|headbands?)\b/i },
  { slot: "neck", re: /\b(?:necks?|throats?|collars?|amulets?|necklaces?|pendants?|torcs?)\b/i },
  { slot: "shoulders", re: /\b(?:shoulders?|cloaks?|capes?|mantles?)\b/i },
];

/** A price the paragraph states as a run-in, in gp. `null` where none is. */
export function priceStatedIn(text) {
  const m = /Cost:?\s{0,8}([\d,]+(?:\.\d+)?)\s*(gp|sp|cp)\b/i.exec(String(text ?? ""));
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const unit = m[2].toLowerCase();
  return unit === "gp" ? n : unit === "sp" ? n / 10 : n / 100;
}

/**
 * A price the paragraph states under the capitalized `Value` label, or as the
 * "is worth ... and weighs" clause that closes an item's paragraph, in gp.
 * `null` where none is, where a figure is a range, and where the paragraph
 * states more than one different figure (one for each variety), since no one
 * of them is the item's.
 */
export function valueStatedIn(text) {
  const s = String(text ?? "");
  const found = new Set();
  const per = { gp: 1, sp: 10, cp: 100 };
  for (const re of [
    /\bValue:?\s{0,8}([\d,]+(?:\.\d+)?)\s*(gp|sp|cp)\b(?!\s*(?:[-–—]|to\s+\d))/g,
    /\bis worth\s+([\d,]+(?:\.\d+)?)\s*(gp|sp|cp)\s+and\s+weighs\b/gi,
  ]) {
    for (const m of s.matchAll(re)) {
      const n = parseFloat(m[1].replace(/,/g, ""));
      if (Number.isFinite(n)) found.add(n / per[m[2].toLowerCase()]);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * The slot a register row states for itself (`meta.slot`): a `WEAR_SLOTS` key,
 * or `none` for an item nobody wears. `undefined` where the row states none
 * and the paragraph's own words decide (`wornPlaceIn`).
 */
export function statedSlot(stated) {
  if (stated === "none") return null;
  return typeof stated === "string" && Object.hasOwn(WEAR_SLOTS, stated) ? stated : undefined;
}

/**
 * Where the paragraph says the item is worn: a `WEAR_SLOTS` key, or `null`
 * for a thing nobody wears (a dose, a tool). A wearing clause with no named
 * place is the uncapped `worn`.
 */
export function wornPlaceIn(text) {
  const s = String(text ?? "");
  if (!WEARING.test(s)) return null;
  let best = null;
  for (const { slot, re } of PLACES) {
    const m = re.exec(s);
    if (m && (best === null || m.index < best.index)) best = { slot, index: m.index };
  }
  const slot = best?.slot ?? "worn";
  return slot in WEAR_SLOTS ? slot : "worn";
}

/** Does the paragraph state a crafting time — the mark of a made magic item? */
export function isCraftedIn(text) {
  return /\bto\s+craft\b|\bcraft(?:ing)?\s+time\b/i.test(String(text ?? ""));
}

/**
 * The item's shape beside its prose.
 * @param {string} text  the item's paragraphs
 * @param {{slot?: string}} [stated]  what the register row states: `slot`, a
 *   `WEAR_SLOTS` key or `none`, which stands over the words' reading
 * @returns {{slot: string|null, cost: number|null, magic: boolean}} the slot
 *   it may occupy, its stated price in gp, and whether it is magic.
 */
export function adventureItemShape(text, { slot } = {}) {
  const own = statedSlot(slot);
  return {
    slot: own === undefined ? wornPlaceIn(text) : own,
    cost: priceStatedIn(text) ?? valueStatedIn(text),
    magic: isCraftedIn(text),
  };
}

/**
 * The transferred effects an item carries for the grants its register row
 * authors, as creation data. Only a row that ships `effects` specs has any
 * (`node.effectsFrom` is "recipe"): without them the executor's description
 * scan has guessed rows, and a guess is never bound. The located rows
 * translate through `grantChanges`, one effect for each condition the rows
 * carry (none for the unconditional ones), each named for the item and flagged
 * with the cookbook id. The rows are written as the effect's changes and
 * nowhere else: a copy in the item's `extras.effects` would be read with no
 * test of whether the item is worn (`abilityModifiers`).
 *
 * @param {object} node  the executed entry
 * @param {{id: string, name: string, img: string}} item  the cookbook id, and
 *   the name and picture the item is made with
 * @returns {object[]} effect creation data, none where nothing was located
 */
export function adventureItemEffects(node, { id, name, img }) {
  if (node?.effectsFrom !== "recipe") return [];
  const byCondition = new Map();
  for (const row of node.fields?.effects ?? []) {
    const condition = String(row?.condition ?? "").trim();
    if (!byCondition.has(condition)) byCondition.set(condition, []);
    byCondition.get(condition).push(row);
  }
  const out = [];
  for (const [condition, rows] of byCondition) {
    const changes = grantChanges(rows);
    if (!changes.length) continue;
    out.push({
      name,
      img,
      transfer: true,
      disabled: false,
      changes,
      flags: { [MODULE_ID]: { cookbook: sourceStamp({ id }, { require: ["id"] }), ...(condition ? { condition } : {}) } },
    });
  }
  return out;
}
