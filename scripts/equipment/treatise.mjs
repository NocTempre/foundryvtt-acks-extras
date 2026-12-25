// @ts-check
/* global ChatMessage, game */
/**
 * A treatise (RR p. 146): what it is on and its rank are set on its board, and
 * who has read it is kept with them. Using one that its bearer has not read
 * marks it read; using it after makes the proficiency's throw again. That throw
 * is the ability's own, so a treatise of a lower rank than the reader's names
 * the rank and leaves the throw to be made from the ability, at that target.
 * Nothing here spends the time reading takes.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { heldAbility, rankOf } from "../lib/capabilities.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, keepEntry, mayEditThrows, savedEntry } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

const LANG_PREFIX = "ACKS-EQUIPMENT.treatise";
const loc = makeLoc(LANG_PREFIX);

/** The name the treatise's own record is kept under on the item. */
const KEY = "treatise";

const TREATISE = /\btreatise\b/iu;

/** @typedef {{subject: string, rank: number, readers: string[]}} Treatise `readers` are the ids of the actors who have read it */

/**
 * What a treatise holds, blanks for one nobody has filled; null for any other item.
 * @param {Item.Implementation} item
 * @returns {Treatise | null}
 */
function treatiseOf(item) {
  if (item.type !== ITEM_TYPE.item || !TREATISE.test(item.name)) return null;
  const kept = savedEntry(item, KEY);
  const { subject, readers } = kept ?? {};
  return {
    subject: typeof subject === "string" ? subject : "",
    rank: Math.max(1, Math.floor(numOrNull(kept?.["rank"]) ?? 1)),
    readers: Array.isArray(readers) ? /** @type {unknown[]} */ (readers).filter((id) => typeof id === "string") : [],
  };
}

/**
 * The line of a treatise's row on the Rolls tab, null for any other item.
 * @param {unknown} thing an item
 * @returns {string | null}
 */
export function treatiseLine(thing) {
  const book = treatiseOf(/** @type {Item.Implementation} */ (thing));
  if (book === null) return null;
  return book.subject === "" ? loc("unset") : loc("line", { subject: book.subject, rank: String(book.rank) });
}

/**
 * The board over what the treatise is and whether its bearer has read it.
 * @param {Item.Implementation} item
 * @param {Treatise} book
 * @param {string} reader the bearer's id, or empty
 * @returns {Promise<Treatise | null>} null when it was closed or saved
 */
function askTreatise(item, book, reader) {
  return askBoard({
    title: item.name,
    content: [
      fieldHtml({ name: "subject", label: loc("subject"), kind: "text", value: book.subject }),
      fieldHtml({ name: "rank", label: loc("rank"), kind: "number", value: book.rank }),
      reader === "" ? "" : fieldHtml({ name: "read", label: loc("read"), kind: "checkbox", value: book.readers.includes(reader) }),
    ].join(""),
    read: (/** @type {(name: string) => unknown} */ valueOf) => {
      const subject = valueOf("subject");
      const others = book.readers.filter((id) => id !== reader);
      return {
        subject: typeof subject === "string" ? subject.trim() : "",
        rank: Math.max(1, Math.floor(numOrNull(valueOf("rank")) ?? 1)),
        readers: reader !== "" && Boolean(valueOf("read")) ? [...others, reader] : others,
      };
    },
    once: { icon: "fa-solid fa-book-open", label: loc("use") },
    save: (said) => keepEntry(item, KEY, said),
  });
}

/**
 * Use a treatise: a click reads it or refers to it, a right click opens its
 * board first, and so does a click on one that does not say what it is on.
 * @param {unknown} thing an item
 * @param {{event?: unknown}} [opts]
 * @returns {Promise<boolean>} whether anything was done
 */
export async function useTreatise(thing, { event = null } = {}) {
  const item = /** @type {Item.Implementation} */ (thing);
  const opened = treatiseOf(item);
  if (opened === null) return false;
  const actor = /** @type {Actor.Stored | null} */ (item.actor);
  const asked = (asksBoard(event) && mayEditThrows(game.user)) || (opened.subject === "" && item.isOwner);
  const book = asked ? await askTreatise(item, opened, actor?.id ?? "") : opened;
  if (book === null || actor === null) return false;
  if (book.subject === "") {
    notifyGuidance("warn", loc("unset"));
    return false;
  }
  const subject = book.subject.toLowerCase();
  const held = /** @type {Item.Implementation | null} */ (/** @type {unknown} */ (heldAbility(/** @type {never} */ (actor), null, (/** @type {string} */ name) => name.trim().toLowerCase() === subject)));
  const own = held ? rankOf(/** @type {never} */ (actor), /** @type {never} */ (held)) : 0;
  const ranks = { name: actor.name, subject: book.subject, rank: String(book.rank), own: String(own) };
  if (!book.readers.includes(actor.id)) {
    await keepEntry(item, KEY, { ...book, readers: [...book.readers, actor.id] });
    await postInChatMode({
      content: renderRollCard({ title: item.name, subtitle: actor.name, note: loc("readNow", ranks), lines: [loc("ranks", ranks)], footnote: loc("cite"), bare: true }),
      speaker: ChatMessage.getSpeaker({ actor }),
    });
    return true;
  }
  if (held === null || book.rank < own) {
    notifyGuidance("warn", loc(held === null ? "notHeld" : "lowerRank", ranks));
    return false;
  }
  const { rollAbility } = await import("../abilities/ability-rolls.mjs");
  const made = await rollAbility(held);
  if (!made) return false;
  await postInChatMode({
    content: renderRollCard({ title: item.name, subtitle: actor.name, note: loc("again", ranks), lines: [], footnote: loc("activity"), bare: true }),
    speaker: ChatMessage.getSpeaker({ actor }),
  });
  return true;
}

/** Let the system's own Use of a treatise, a hotbar macro's included, run it. */
export async function installTreatises() {
  const { addItemUseClaimant } = await import("../lib/patches/item-use.mjs");
  addItemUseClaimant({
    key: `${MODULE_ID}-${KEY}`,
    claims: (/** @type {Item.Implementation} */ item) => item.actor !== null && treatiseOf(item) !== null,
    run: (/** @type {Item.Implementation} */ item, /** @type {{event?: unknown}} */ options) => useTreatise(item, options),
  });
}
