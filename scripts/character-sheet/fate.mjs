// @ts-check
/* global ChatMessage, Hooks, game */
/**
 * A Fate Point spent on a throw or on damage already rolled (JJ 395), where the
 * ACKS system's Heroic Fate setting is on. The chat's own menu offers it on the
 * card: the dice are thrown again as they were, the new result is posted with the
 * old one, and the point comes off the character. Damage thrown again on a hit
 * nobody has applied yet is what its Apply then takes. A throw's natural 1 stands.
 * A luck token a character carries buys a throw again the same way, setting or no.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { fatedRoll } from "./fate-logic.mjs";
import { heroicFateOn } from "./tabs/effects.mjs";
import { ATTACK_APPLY_FLAG } from "../lib/patches/attack-throw.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { FLAG_LUCK } from "../lib/constants.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

const FATE_PREFIX = `${LANG}.fate`;
const loc = makeLoc(FATE_PREFIX);

/** @typedef {import("./fate-logic.mjs").Thrown} Thrown */

/** @typedef {{actor: Actor.Stored, left: number, spend: () => Promise<unknown>}} Purse what pays for a throw again: how many are left, and the write that takes one */
/** @typedef {{what: "throw" | "damage", purse: (actor: Actor.Stored) => Omit<Purse, "actor"> | null}} Use */

/**
 * The character's Fate Points, while the system's setting is on.
 * @param {Actor.Stored} actor
 */
function points(actor) {
  if (!heroicFateOn()) return null;
  const { details } = /** @type {{details?: {fatepoints?: unknown}}} */ (actor.system);
  const left = numOrNull(details?.fatepoints) ?? 0;
  return { left, spend: () => actor.update(/** @type {Actor.UpdateData} */ ({ "system.details.fatepoints": left - 1 })) };
}

/**
 * The luck tokens the character carries, whether or not the setting is on. The last of a stack leaves with its use.
 * @param {Actor.Stored} actor
 */
function tokens(actor) {
  const held = actor.items.filter((item) => item.getFlag(MODULE_ID, FLAG_LUCK) === true).map((item) => ({ item, count: quantityOf(item)?.value ?? 1 })).filter(({ count }) => count > 0);
  const [first] = held;
  if (!first) return null;
  const spend = () => (first.count > 1 ? first.item.update(/** @type {Item.UpdateData} */ ({ "system.quantity": first.count - 1 })) : first.item.delete());
  return { left: held.reduce((sum, { count }) => sum + count, 0), spend };
}

/**
 * The chat menu's uses, by the key of their words.
 * @type {Record<string, Use>}
 */
const USES = { throw: { what: "throw", purse: points }, luck: { what: "throw", purse: tokens }, damage: { what: "damage", purse: points } };

/**
 * The character a card speaks for and what it has to spend, where this seat may spend one.
 * @param {ChatMessage.Stored | undefined} message
 * @param {Use} use
 * @returns {Purse | null}
 */
function spender(message, { purse }) {
  if (!message?.isContentVisible) return null;
  const actor = /** @type {Actor.Stored | null} */ (ChatMessage.getSpeakerActor(message.speaker));
  if (actor?.type !== ACTOR_TYPE.character || !actor.isOwner) return null;
  const held = purse(actor);
  return held && held.left > 0 ? { actor, ...held } : null;
}

/** @param {ChatMessage.Stored} message */
const rollsOf = (message) => /** @type {Thrown[]} */ (/** @type {unknown} */ (message.rolls));

/**
 * Throw a card's roll again, paid as the use says.
 * @param {ChatMessage.Stored} message
 * @param {string} key a key of `USES`
 * @param {Use} use
 * @returns {Promise<void>}
 */
async function spendOn(message, key, use) {
  const held = spender(message, use);
  const roll = fatedRoll(rollsOf(message), use.what);
  if (!held || !roll) return;
  const again = await roll.reroll();
  await held.spend();
  const stamp = /** @type {{result?: unknown} | undefined} */ (message.flags[MODULE_ID]?.[ATTACK_APPLY_FLAG]);
  const owed = use.what === "damage" && stamp && !stamp.result && message.isOwner;
  if (owed) await message.update(/** @type {ChatMessage.UpdateData} */ ({ [`flags.${MODULE_ID}.${ATTACK_APPLY_FLAG}.rolled`]: Math.max(1, again.total ?? 0) }));
  const lines = [loc(`spent.${key}`, { name: held.actor.name, was: roll.total ?? "", left: held.left - 1 }), ...(owed ? [loc("applies")] : [])];
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ (/** @type {unknown} */ ({
    speaker: message.speaker, whisper: message.whisper, rolls: [again], flavor: lines.map((line) => esc(line)).join("<br>"), content: await again.render(),
  })));
}

/** Offer the uses in the chat's own menu. */
export function installFate() {
  Hooks.on("getChatMessageContextOptions", (/** @type {unknown} */ _app, /** @type {object[]} */ options) => {
    for (const [key, use] of Object.entries(USES)) {
      const messageOf = (/** @type {HTMLElement} */ li) => game.messages.get(li.dataset["messageId"] ?? "");
      options.push({
        label: `${FATE_PREFIX}.menu.${key}`,
        icon: "fa-solid fa-star",
        visible: (/** @type {HTMLElement} */ li) => {
          const message = messageOf(li);
          return Boolean(message && spender(message, use) && fatedRoll(rollsOf(message), use.what));
        },
        onClick: (/** @type {Event} */ _event, /** @type {HTMLElement} */ li) => {
          const message = messageOf(li);
          if (!message) return;
          spendOn(message, key, use).catch((/** @type {unknown} */ error) => {
            console.error(`${MODULE_ID} | a throw could not be made again`, error);
          });
        },
      });
    }
  });
}
