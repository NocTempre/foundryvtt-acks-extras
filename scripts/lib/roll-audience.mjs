/* global game, ChatMessage, Hooks */
/**
 * Who sees which part of a roll this module posts: the card meant for the
 * Judges alone, the public line a secret throw leaves beside it, and the Dice
 * So Nice calls.
 *
 * Foundry shows every seat a whispered message that carries rolls, as a
 * "privately rolled some dice" placeholder naming the roller. A card meant for
 * the Judges alone therefore never attaches its rolls: the dice are written
 * into its content where Foundry would have drawn them, and Dice So Nice is
 * shown to the Judges explicitly.
 */
import { MODULE_ID } from "./constants.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { gmIds } from "./util.mjs";

/**
 * Show rolls through Dice So Nice, when it is active. `whisper` limits who
 * sees them; an empty or missing list means every seat, because Dice So Nice
 * reads an empty list as nobody.
 *
 * @param {Roll|Roll[]} rolls
 * @param {{whisper?: string[]|null, blind?: boolean}} [opts]
 */
export async function showDice(rolls, { whisper = null, blind = false } = {}) {
  const dice3d = game.dice3d;
  if (!dice3d?.showForRoll) return;
  const viewers = whisper?.length ? whisper : null;
  for (const roll of [rolls].flat().filter(Boolean)) {
    try {
      await dice3d.showForRoll(roll, game.user, true, viewers, !!blind);
    } catch (err) {
      console.warn(`${MODULE_ID} | Dice So Nice could not show a roll`, err);
    }
  }
}

/** A promise that settles once Dice So Nice has shown a message's dice; undefined without Dice So Nice. */
export function diceSettled(messageId) {
  return game.dice3d?.waitFor3DAnimationByMessageID?.(messageId);
}

/**
 * Does this HTML hold an element of its own? Foundry draws a roll's box only
 * where it does not. A tag opening is an element; text, entities and comments
 * are not.
 */
const hasMarkup = (html) => /<[a-z][\w-]*[\s/>]/i.test(String(html ?? ""));

/**
 * Post a card for the GMs: whispered to every GM with no rolls attached.
 * Where the content has no markup of its own the rolls' boxes become the
 * content, as Foundry would have drawn them; a card that states its own totals
 * keeps its content. The dice show through Dice So Nice to the GMs.
 *
 * Foundry shows a whisper to its author too unless it is `blind`, so a card
 * holding a Judge secret goes through `postSecretThrow`. A caller that sets `blind` has it carried on the message,
 * which Foundry answers by showing the author `???` in place of the card, and
 * on the dice shown through Dice So Nice. Without it the message is not blind.
 *
 * A receipt for a seat's own act (a fee it paid) adds that seat's users with
 * `alsoTo`, and they read it as the GMs do.
 *
 * @param {object} data ChatMessage data; `rolls` is taken off it and `whisper` is set
 * @param {string[]} [data.alsoTo] user ids besides the GMs who read the card; not sent on to ChatMessage
 * @returns {Promise<ChatMessage>}
 */
export async function postToJudges({ rolls = [], alsoTo = [], ...data } = {}) {
  const dice = [rolls].flat().filter(Boolean);
  const whisper = [...new Set([...gmIds(), ...alsoTo])];
  const message = { ...data, whisper, rolls: [] };
  if (dice.length && !hasMarkup(data.content)) {
    message.content = (await Promise.all(dice.map((r) => r.render()))).join("");
  }
  await showDice(dice, { whisper, blind: data.blind });
  return ChatMessage.create(message);
}

/**
 * Post a roll card in the poster's chat message mode, as Foundry's own
 * `Roll#toMessage` does: the mode a flow's own dialog chose, else the
 * `core.messageMode` setting. A bare `ChatMessage.create` applies no mode and
 * is public whatever the poster picked. The card keeps its `rolls`, which
 * Foundry shows to the seats that may see the card.
 *
 * @param {object} data ChatMessage data
 * @param {string|null} [mode] a key of `CONFIG.ChatMessage.modes`; empty takes the setting
 * @returns {Promise<ChatMessage>}
 */
export function postInChatMode(data, mode = null) {
  return ChatMessage.create(data, { messageMode: mode || game.settings.get("core", "messageMode") });
}

/**
 * Post a card for every seat: the table's own result, dice and all. The mirror
 * of `postToJudges` with nobody left out, so the rolls are likewise taken off
 * the message and the dice show through Dice So Nice to every seat. A card
 * that states its own totals keeps its content.
 *
 * @param {object} data ChatMessage data; `rolls` is taken off it and `whisper` is set empty
 * @returns {Promise<ChatMessage>}
 */
export async function postToTable({ rolls = [], ...data } = {}) {
  const dice = [rolls].flat().filter(Boolean);
  const message = { ...data, whisper: [], rolls: [] };
  if (dice.length && !hasMarkup(data.content)) {
    message.content = (await Promise.all(dice.map((r) => r.render()))).join("");
  }
  await showDice(dice);
  return ChatMessage.create(message);
}

/**
 * The public line a secret throw leaves in the log: who tried what, and that
 * the result went to the Judges. Spoken by the actor, whispered to no one,
 * carrying no roll and no figure. It posts only where Foundry says the actor
 * has a player owner; a Judge's throw for an actor no player owns announces
 * nothing.
 *
 * @param {object} notice
 * @param {Actor} notice.actor
 * @param {string} notice.subtitle the throw's label, already localized
 * @returns {Promise<ChatMessage|null>} the message, or null when no line is due
 */
export async function postNotice({ actor, subtitle } = {}) {
  if (!actor?.hasPlayerOwner) return null;
  const content = renderRollCard({
    title: actor.name,
    subtitle,
    note: game.i18n.localize("ACKS-LIB.rollAudience.toJudges"),
    bare: true,
  });
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content });
}

/**
 * Post a throw whose result is the Judges' alone: the public line first, then
 * the card to the GMs. With no actor there is no public line. The card is
 * Foundry's `blind` mode from every seat: whispered to every GM and `blind`, so
 * the author's seat reads `???` in place of it unless that seat is a GM, and
 * the dice are shown blind.
 *
 * @param {object} secret
 * @param {Actor} [secret.actor] who threw; with none, no public line
 * @param {string} secret.notice the throw's label for the public line, already localized
 * @param {...*} secret.card the rest is `postToJudges` data
 * @returns {Promise<ChatMessage>} the Judges' card
 */
export async function postSecretThrow({ actor, notice, ...card } = {}) {
  await postNotice({ actor, subtitle: notice });
  return postToJudges({ ...card, blind: true });
}

/**
 * Draw from a table without posting anything: the caller shows the results on
 * a card of its own. A draw that lands on rows shows its dice to the GMs
 * through Dice So Nice; a draw that lands on none shows nothing.
 *
 * @param {RollTable} table
 * @param {object} [options] passed to `table.draw`; `displayChat` is always false
 * @returns {Promise<{roll: Roll, results: TableResult[]}>}
 */
export async function drawQuietly(table, options = {}) {
  const drawn = await table.draw({ ...options, displayChat: false });
  if (drawn?.results?.length) await showDice(drawn.roll, { whisper: gmIds() });
  return drawn;
}

/**
 * Draw from a table for the GMs alone: Foundry's own result card, whispered
 * to them, with the roll taken off the message before it is created. The
 * card's own dice box stays in its content.
 *
 * @param {RollTable} table
 * @param {object} [options] passed to `table.draw`
 * @param {(results: TableResult[]) => TableResult[]} [shown] the results as the card shows them; the draw answers the table's own
 * @returns {Promise<{roll: Roll, results: TableResult[]}>}
 */
export async function drawForJudges(table, options = {}, shown = (results) => results) {
  const drawn = await drawQuietly(table, options);
  if (!drawn?.results?.length) return drawn;
  const strip = (doc, _data, _options, userId) => {
    if (userId !== game.user.id || doc.getFlag?.("core", "RollTable") !== table.id) return;
    doc.updateSource({ rolls: [], sound: null });
  };
  Hooks.on("preCreateChatMessage", strip);
  try {
    await table.toMessage(shown(drawn.results), { roll: drawn.roll, messageOptions: { messageMode: "gm" } });
  } finally {
    Hooks.off("preCreateChatMessage", strip);
  }
  return drawn;
}
