/**
 * The experience adjustment a character's key attributes earn (RR ch. 1, Key
 * Attributes; applied to an adventure's total, RR ch. 6).
 *
 * A class with two key attributes is governed by the LOWER score. The bands and
 * percentages are the imported `experience` table's; with no table there is no
 * derived adjustment, never a remembered one. A percentage the Judge typed into
 * the character sheet's Adjustments group (`system.details.xp.bonus`) outranks the derived
 * one, because core applies that field itself on every gain.
 *
 * The derived part is the character's own state at rest: `xp-figure.mjs` stores
 * it (`flags["acks-extras"].xpBonus`) when the scores or the class change and
 * when the bands are written, and `xpBonusFor` reads that and no table. Only
 * `xpBonusForAsync` computes from the tables, for the caller that writes on its
 * answer.
 */
import { getDoc, hasDoc, expectTables, bracketRow } from "../lib/tables.mjs";
import { roundHalfEven } from "../lib/hp-logic.mjs";
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { resolveKeyAttributes } from "./attributes.mjs";
import { MODULE_ID } from "./constants.mjs";
import { classForActor, classForActorAsync } from "./registry.mjs";
import { classesSets } from "./rules.mjs";

/** The registered tables document the adjustment reads. */
export const EXPERIENCE_DOC = "experience";

/** The actor flag the derived adjustment is stored under: `{attr, score, bonus}`. */
export const XP_BONUS_FLAG = "xpBonus";

/** The actor types whose key attributes earn an adjustment. */
export const XP_BONUS_TYPES = Object.freeze(["character", "monster"]);

/** Declare what is read — here and by `legacy.mjs` — so import UX can name the gap. */
export function registerXpBonusExpectations() {
  expectTables(EXPERIENCE_DOC, ["keyAttributeXp", "monsterXp", "monsterXpBeyond", "treasureXp", "reserveRate", "reserveWait", "funeralRate", "bankFee", "zeroLevelXp", "implicitSlots", "campaignThreshold", "campaignXp"]);
}

/** The imported band rows, or null where no book has been read; read where the document is in hand. */
export function keyAttributeRows() {
  if (!hasDoc(EXPERIENCE_DOC)) return null;
  const rows = getDoc(EXPERIENCE_DOC)?.tables?.keyAttributeXp;
  return Array.isArray(rows) && rows.length ? rows : null;
}

/**
 * The least a class asks of its key attributes (RR p. 14): the score the key
 * attribute bands open at. Null, which asks nothing, where no band is in hand
 * or one opens at no score.
 * @returns {number|null}
 */
export function keyAttributeFloor() {
  const rows = classesSets.experience.inHand() ? keyAttributeRows() : null;
  const least = Math.min(...(rows ?? []).map((/** @type {{min?: number|null}|null} */ row) => row?.min ?? -Infinity));
  return Number.isFinite(least) ? least : null;
}

/**
 * The governing key attribute and the adjustment it earns. Pure.
 * @param {Record<string, number>} scores - attribute key → score
 * @param {Iterable<string>} keys - the class's key attributes
 * @param {object[]|null} rows - `[{min, max, bonus}]`
 * @returns {{attr: string|null, score: number|null, bonus: number|null}}
 *   `bonus` null when there is no table or no key attribute to read; a score
 *   in no band earns 0.
 */
export function deriveXpBonus(scores, keys, rows) {
  const scored = [...(keys ?? [])]
    .map((attr) => ({ attr, score: Number(scores?.[attr]) }))
    .filter((k) => Number.isFinite(k.score));
  if (!scored.length) return { attr: null, score: null, bonus: null };
  const low = scored.reduce((a, b) => (b.score < a.score ? b : a));
  if (!rows) return { ...low, bonus: null };
  return { ...low, bonus: Number(bracketRow(rows, low.score)?.bonus) || 0 };
}

/** What an actor with no key attribute derives. */
const NONE = Object.freeze({ attr: null, score: null, bonus: null });

/**
 * The adjustment an actor's key attributes earn, computed from the bands and
 * the class as loaded now. Reads the bands, so the experience document is in
 * hand: a pass of the figure keeper, an entry, or `xpBonusForAsync`.
 * @returns {{attr: string|null, score: number|null, bonus: number|null}} as `deriveXpBonus`
 */
export function computeXpBonus(actor) {
  if (!XP_BONUS_TYPES.includes(actor?.type)) return NONE;
  const keys = classForActor(actor)?.system?.keyAttributes;
  const scores = Object.fromEntries(Object.keys(ATTRIBUTES).map((k) => [k, actor?.system?.scores?.[k]?.value]));
  return deriveXpBonus(scores, resolveKeyAttributes(keys, scores), keyAttributeRows());
}

/**
 * The adjustment an actor stores, or null where it stores none. It counts only
 * while the score it was read from is the character's now (an effect can move a
 * score with no write of the actor), so a figure the world has left behind draws
 * as none and never as a wrong percentage.
 * @returns {{attr: string, score: number, bonus: number}|null}
 */
export function storedXpBonus(actor) {
  const stored = actor?.flags?.[MODULE_ID]?.[XP_BONUS_FLAG];
  if (!stored?.attr || !Number.isFinite(stored.bonus)) return null;
  return Number(actor?.system?.scores?.[stored.attr]?.value) === stored.score ? stored : null;
}

/** The answer of `xpBonusFor` for a derived adjustment, the manual one standing over it. */
function adjustment(actor, derived) {
  const manual = Number(actor?.system?.details?.xp?.bonus) || 0;
  const attrLabel = derived.attr ? ATTRIBUTES[derived.attr]?.label ?? derived.attr.toUpperCase() : null;
  const base = { attr: derived.attr, attrLabel, score: derived.score, unread: Boolean(derived.attr) && derived.bonus == null };
  if (manual) return { ...base, bonus: manual, source: "tweaks" };
  if (derived.bonus) return { ...base, bonus: derived.bonus, source: "keyAttribute" };
  return { ...base, bonus: 0, source: null };
}

/**
 * The adjustment an actor's experience takes, and where it comes from, read
 * from what the actor stores and no table.
 * @returns {{bonus: number, source: "tweaks"|"keyAttribute"|null, attr: string|null,
 *   attrLabel: string|null, score: number|null, unread: boolean}}
 *   `source` "tweaks" when the system's own field is set (core applies it).
 *   `unread` is never true here: a character that stores none (no table was
 *   read, or the figure is not written yet) draws no key-attribute note, and
 *   `xpBonusForAsync` is what says a table is unread.
 */
export function xpBonusFor(actor) {
  return adjustment(actor, storedXpBonus(actor) ?? NONE);
}

/**
 * `xpBonusFor` computed from the tables once the experience set and the
 * actor's class are loaded: a class its shelf has let go reads as no key
 * attributes, and the bands may be unloaded, so a caller that writes on the
 * answer awaits it. `unread` is true where the class names key attributes and
 * no table is imported.
 */
export async function xpBonusForAsync(actor) {
  await Promise.all([classForActorAsync(actor), classesSets.experience.load()]);
  return adjustment(actor, computeXpBonus(actor));
}

/** `amount` with an adjustment of `bonus` percent applied, to the nearest point (RR p. 10). */
export const withXpBonus = (amount, bonus) => roundHalfEven(amount + (amount * (Number(bonus) || 0)) / 100);

/** A percentage's whole. */
const WHOLE = 100;

/**
 * What to hand the system so that, once it adds its own percentage, the character gains `xp` and never more.
 * @param {unknown} row a division's row
 * @returns {number}
 */
export function beforeBonus(row) {
  const { xp, bonus } = /** @type {{xp: number, bonus: number}} */ (row);
  if (bonus <= -WHOLE) return xp;
  let handed = Math.floor((xp * WHOLE) / (WHOLE + bonus));
  while (withXpBonus(handed + 1, bonus) <= xp) handed += 1;
  return handed;
}
