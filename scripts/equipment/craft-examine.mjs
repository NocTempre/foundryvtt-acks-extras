/* global game, ChatMessage, ui */
/**
 * Examine craftsmanship: a held item's owner has a character with an Art/Craft
 * proficiency throw its concealed craft variations, from the item sheet's
 * Details tab. The throw is the proficiency's own and is settled by the
 * abilities roller (`rollAbility`); this file picks who throws, reads what the
 * roller answered, and writes only the variations it reveals, never a figure
 * of its own. A secret throw writes nothing and tells the Judges.
 *
 * The control is drawn on every held physical item, so its presence says
 * nothing about what the item conceals, and a failed throw reads the same
 * whatever the item holds.
 */
import { LANG } from "./constants.mjs";
import { familyOf } from "./variations.mjs";
import { revealVariation } from "./variation-items.mjs";
import { variationItemsOf, isVariationItem } from "../lib/variation-read.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { abilitiesNamed, rankOf } from "../lib/capabilities.mjs";
import { capabilityForId, slug } from "../lib/vocab.mjs";
import { isPhysical, isCurrency } from "../lib/item-model.mjs";
import { actingActors, mayActAs } from "../lib/acting-actors.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { escape as esc, judgesAndOwners, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc(LANG);

/**
 * The variation families a craft examination can reveal (RR p. 107): the
 * quality and material of arms and armour. A magical, language or other
 * variation is not the craft's to name and stays as it was.
 */
export const CRAFT_FAMILIES = Object.freeze(["masterwork", "material"]);

/** The proficiency's definition id, and the names a sheet writes for it: the merged name and each of its two halves. */
const CRAFT_ID = "def.prof.artCraft";
const CRAFT_NAMES = Object.freeze(["Art/Craft", "Art", "Craft"]);

/** The variations an item holds that a craft examination would reveal: concealed, of a craft family. */
export const revealedBy = (variations) =>
  [...(variations ?? [])].filter((v) => v?.system?.hidden && CRAFT_FAMILIES.includes(familyOf(v.system?.key)));

/**
 * The Art/Craft copies an actor holds, one per craft: copies sharing a name are
 * one craft taken again, and the rank is the count (`rankOf`).
 * @returns {{copy: Item, rank: number}[]}
 */
export function craftCopies(actor) {
  const token = capabilityForId(CRAFT_ID);
  const seen = new Map();
  for (const name of CRAFT_NAMES) {
    for (const copy of abilitiesNamed(actor, name, token)) {
      const craft = slug(copy.name);
      if (!seen.has(craft)) seen.set(craft, copy);
    }
  }
  return [...seen.values()].map((copy) => ({ copy, rank: rankOf(actor, copy) }));
}

/**
 * The key of the throw a copy examines with: its `identify` throw, else its
 * default one (a hand-made proficiency states whatever it states), else null
 * where the copy has no throw.
 * @param {Item} copy
 * @param {object} ar the abilities roller's module (`abilities/ability-rolls.mjs`)
 */
export function examineThrowKey(copy, ar) {
  const rolls = ar.rollsOf(copy);
  if (!rolls.length) return null;
  const keys = rolls.map((r, i) => ar.keyOf(r, i));
  return keys.includes("identify") ? "identify" : ar.defaultKeyOf(copy);
}

/** The abilities roller, loaded when first asked: its module needs Foundry's globals, which the readers above do not. */
let rollerModule = null;
const roller = () => (rollerModule ??= import("../abilities/ability-rolls.mjs"));

/** Where in a sort a throw stands: an automatic one first, then the lowest figure of an "above" throw or the highest of a "below" one. */
const orderOf = (verdict, type) => (verdict.outcome === "auto" ? -Infinity : type === "below" ? -verdict.target : verdict.target);

/**
 * The options of the examiner pick: every craft copy of every actor the user
 * may act as, ready ones first and the best target first. An option is ready
 * where its copy states a throw that resolves; the others stay listed, disabled,
 * with "—" where the figure would be.
 * @param {Item} item the item examined
 * @param {object} ar the abilities roller's module
 * @param {{user?: User}} [opts]
 * @returns {{value: string, label: string, ready: boolean}[]}
 */
export function examinerOptions(item, ar, { user = game.user } = {}) {
  const options = [];
  for (const actor of actingActors(user)) {
    for (const { copy } of craftCopies(actor)) {
      const key = examineThrowKey(copy, ar);
      const roll = key == null ? null : ar.rollsOf(copy).find((r, i) => ar.keyOf(r, i) === key);
      const verdict = roll ? ar.throwOutcome(roll, actor, copy) : null;
      const ready = Boolean(verdict) && (verdict.outcome === "auto" || (verdict.outcome === "throw" && verdict.target != null));
      const figure = ready ? ar.throwText(roll, actor, copy) : "—";
      options.push({
        value: `${actor.id}:${copy.id}`,
        label: `${actor.name} — ${copy.name} — ${figure}`,
        ready,
        order: ready ? orderOf(verdict, roll.rollType || "above") : Infinity,
      });
    }
  }
  return options
    .sort((a, b) => Number(b.ready) - Number(a.ready) || a.order - b.order || a.label.localeCompare(b.label))
    .map(({ order, ...option }) => option);
}

/**
 * What the item sheet's snapshot holds of this control: whether the item is one
 * the control is drawn on (held by an actor, owned by this seat, physical, not
 * coin and not a variation) and the examiner options.
 * @param {Item} item
 * @returns {Promise<{held: boolean, options: object[]}>}
 */
export async function examineSnapshot(item) {
  const held = item?.parent?.documentName === "Actor" && Boolean(item.isOwner) && isPhysical(item) && !isCurrency(item) && !isVariationItem(item);
  if (!held) return { held: false, options: [] };
  const { warmBorrowedClasses } = await import("../abilities/ability-rolls.mjs");
  // The pick is no sheet a class's landing redraws, so the throws it lists wait for the classes they borrow from.
  for (const actor of actingActors(game.user)) await warmBorrowedClasses(actor);
  return { held: true, options: examinerOptions(item, await roller()) };
}

/** The names of some variations, escaped and joined. */
const namesOf = (variations) => variations.map((v) => esc(v.name)).join(", ");

/** One notice into the chat, whispered to the Judges and to the owners of the item and of the examiner. */
function whisper(item, actor, text) {
  const to = new Set([...judgesAndOwners(item.actor), ...judgesAndOwners(actor)]);
  return ChatMessage.create({ content: noticeCard("examined", `<p>${text}</p>`), whisper: [...to], speaker: ChatMessage.getSpeaker({ actor }) });
}

/**
 * Examine an item with one of the examiner options. The throw is
 * `rollAbility`'s, dialog and card included; its answer decides everything here.
 * A success (or an automatic throw) reveals the item's concealed craft
 * variations and whispers what was found; a failure writes nothing and
 * whispers that it failed; a secret throw writes nothing and tells the
 * Judges what a success would reveal.
 * @param {Item} item the item examined
 * @param {string} value an examiner option's value
 * @param {{event?: Event}} [opts] the gesture, read for the roll dialog's skip key
 * @returns {Promise<{revealed: Item[], answer: object}|null>} null where nothing was thrown
 */
export async function examineItem(item, value, { event } = {}) {
  const [actorId, copyId] = String(value ?? "").split(":", 2);
  const actor = game.actors?.get(actorId);
  const copy = actor?.items.get(copyId);
  if (!actor || !copy || !item?.isOwner || !mayActAs(actor)) return null;

  const ar = await roller();
  const key = examineThrowKey(copy, ar);
  if (key == null) {
    notifyGuidance("warn", loc("examine.notImported", { cite: loc("examine.cite") }));
    return null;
  }
  const answer = await ar.rollAbility(copy, key, { event });
  if (!answer || answer.outcome === "none") return null;
  const subject = { name: esc(actor.name), item: esc(item.name) };

  if (answer.secret) {
    const names = namesOf(revealedBy(variationItemsOf(item)));
    await postToJudges({
      content: `<p>${loc(names ? "examine.secret" : "examine.secretNone", { ...subject, found: names })}</p>`,
      speaker: ChatMessage.getSpeaker({ actor }),
      blind: true,
    });
    return { revealed: [], answer };
  }
  // A throw with no target to meet is unknown, not failed: nothing is applied.
  if (answer.success == null) return { revealed: [], answer };
  if (!answer.success) {
    await whisper(item, actor, loc("examine.failed", subject));
    return { revealed: [], answer };
  }

  const found = revealedBy(variationItemsOf(item));
  for (const variation of found) await revealVariation(variation);
  await whisper(item, actor, loc(found.length ? "examine.found" : "examine.foundNone", { ...subject, found: namesOf(found) }));
  return { revealed: found, answer };
}
