// @ts-check
/* global ChatMessage, game */
/**
 * Gear that does something while it is held up or worn openly: a mirror aimed by
 * (RR p. 144) and garlic against vampires (RR p. 143). Using it puts a state on
 * whoever has it, which the attack throws read as they read a spell's record;
 * using it again takes the state off. The card names the figure and warns where
 * the hands are already full. No field says a creature is a vampire, so garlic's
 * figure is told on an attack against its bearer and the Judge adds it. What the
 * mirror hides and whom a vampire turns to are the Judge's too.
 */
import { FLAG_ROLL_MODS, MODULE_ID } from "../lib/constants.mjs";
import { hasStock } from "../lib/item-model.mjs";
import { signed } from "../lib/frame-model.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { askBoard, asksBoard, keepEntry, mayEditThrows, savedEntry } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { gearCite, gearRule, GEAR_TABLES } from "./gear-rules-figure.mjs";
import { getLoadout } from "./loadout.mjs";

const MIRROR_PREFIX = "ACKS-EQUIPMENT.mirror";
const GARLIC_PREFIX = "ACKS-EQUIPMENT.garlic";

/**
 * Each kind: `key` is the record's id and the name a saved figure is kept under,
 * `part` what the figure makes of an attack throw.
 * @typedef {object} HeldKind
 * @property {"mirror" | "garlic"} key
 * @property {RegExp} name
 * @property {string} icon
 * @property {(key: string, data?: Record<string, string>) => string} loc
 * @property {(attack: number) => Record<string, unknown>} part
 */

/** @type {readonly HeldKind[]} */
const KINDS = Object.freeze([
  { key: "mirror", name: /\bmirror\b/iu, icon: "fa-solid fa-eye", loc: makeLoc(MIRROR_PREFIX), part: (attack) => ({ on: "attack", value: attack }) },
  // An Armor Class part is the attacker's penalty turned round; the empty branch leaves its scope to be told.
  { key: "garlic", name: /\bgarlic\b/iu, icon: "fa-solid fa-hand", loc: makeLoc(GARLIC_PREFIX), part: (attack) => ({ on: "ac", value: -attack, anyOf: [{}] }) },
]);

/**
 * What an item does while somebody holds it up, or null.
 * @param {unknown} thing an item
 * @returns {HeldKind | null}
 */
function heldKind(thing) {
  const item = /** @type {Item.Implementation} */ (thing);
  if (item.type !== ITEM_TYPE.item || item.actor === null || !hasStock(item)) return null;
  return KINDS.find(({ name }) => name.test(item.name)) ?? null;
}

/**
 * The state a kind put on an actor, or null.
 * @param {Actor.Stored} actor
 * @param {HeldKind["key"]} key
 */
const stateOn = (actor, key) => actor.effects.find((effect) => {
  const record = /** @type {unknown} */ (effect.getFlag(MODULE_ID, /** @type {never} */ (FLAG_ROLL_MODS)));
  return isRecord(record) && record["id"] === key;
}) ?? null;

/**
 * What this item does to an attack: the figure saved on it, else the book's.
 * @param {unknown} thing an item
 * @param {HeldKind} kind
 * @returns {number | null}
 */
function heldFigure(thing, { key }) {
  const item = /** @type {Item.Implementation} */ (thing);
  return numOrNull(savedEntry(item, key)?.["attack"]) ?? gearRule(key, item);
}

/**
 * The group of the Rolls tab for such an item, as a list of one, or of none for any other.
 * @param {unknown} item
 */
export function heldRolls(item) {
  const kind = heldKind(item);
  if (kind === null) return [];
  const { key, loc } = kind;
  const attack = heldFigure(item, kind);
  return [{
    key, name: loc("title"), note: "", src: null,
    rows: [{ id: `${key}:use`, m: loc("short"), glyph: null, v: attack === null ? "" : signed(attack), label: loc("use"), line: loc("line"), tip: loc("cite"), mods: [], rollable: true }],
  }];
}

/**
 * @param {Item.Implementation} item
 * @param {HeldKind} kind
 * @returns {Promise<number | null>} null when the board is closed or saved
 */
async function askFigure(item, kind) {
  const { key, icon, loc } = kind;
  const attack = heldFigure(item, kind);
  const read = (/** @type {(name: string) => unknown} */ valueOf) => numOrNull(valueOf("attack"));
  return askBoard({
    title: item.name,
    content: fieldHtml({ name: "attack", label: loc("attack"), kind: "number", ...(attack === null ? {} : { value: attack }) }),
    read,
    once: { icon, label: loc("use") },
    save: (said) => keepEntry(item, key, said === null || said === gearRule(key, item) ? null : { attack: said }),
  });
}

/**
 * Raise or lower it: a click does it, a right click opens its figure first.
 * @param {unknown} thing an item
 * @param {{event?: unknown}} [opts]
 * @returns {Promise<boolean>} whether anything changed
 */
export async function useHeld(thing, { event = null } = {}) {
  const item = /** @type {Item.Implementation} */ (thing);
  const kind = heldKind(item);
  if (kind === null) return false;
  const { key, loc } = kind;
  const actor = /** @type {Actor.Stored} */ (item.actor);
  const held = stateOn(actor, key);
  const asked = asksBoard(event) && mayEditThrows(game.user);
  if (held && !asked) {
    await held.delete();
    return true;
  }
  const attack = asked ? await askFigure(item, kind) : heldFigure(item, kind);
  if (attack === null) {
    if (!asked) notifyGuidance("warn", loc("noFigure"));
    return false;
  }
  if (held) await held.delete();
  const label = loc("state");
  const cite = gearCite(GEAR_TABLES[key], item) ?? loc("cite");
  const data = { name: label, img: item.img, flags: { [MODULE_ID]: { [FLAG_ROLL_MODS]: { id: key, label, cite, sourceAlignment: null, parts: [{ ...kind.part(attack), key }] } } } };
  await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {ActiveEffect.CreateData} */ (/** @type {unknown} */ (data))]);
  const full = getLoadout(actor).handsCommitted > 1;
  await postInChatMode({
    content: renderRollCard({ title: label, subtitle: actor.name, note: loc("card", { attack: attack < 0 ? `−${Math.abs(attack)}` : `+${attack}` }), lines: full ? [loc("handsFull")] : [], footnote: cite, bare: true }),
    speaker: ChatMessage.getSpeaker({ actor }),
  });
  return true;
}

/** Let the system's own Use of such an item, a hotbar macro's included, run it. */
export async function installHeldStates() {
  const { addItemUseClaimant } = await import("../lib/patches/item-use.mjs");
  addItemUseClaimant({ key: "held", claims: (/** @type {unknown} */ item) => heldKind(item) !== null, run: (/** @type {Item.Implementation} */ item, /** @type {{event?: unknown}} */ options) => useHeld(item, options) });
}
