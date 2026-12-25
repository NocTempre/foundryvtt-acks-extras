// @ts-check
/* global game, ChatMessage, Hooks, CONFIG */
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

/** @typedef {Roll | Roll.Evaluated<Roll<Record<string, unknown>>>} CardRoll a roll a card carries, as built or as evaluated */
/** @typedef {{showForRoll?: (roll: CardRoll, user: NonNullable<typeof game.user>, synchronize: boolean, viewers: string[] | null, blind: boolean) => Promise<unknown>, waitFor3DAnimationByMessageID?: (id: string) => Promise<unknown>}} DiceSoNice */
/** @typedef {Omit<ChatMessage.CreateData, "rolls" | "whisper" | "blind"> & {rolls?: (CardRoll | null | undefined)[], whisper?: string[], blind?: boolean | undefined}} CardData */

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Create a chat message from data the caller has built.
 * @param {ChatMessage.CreateData} data
 * @param {NonNullable<Parameters<typeof ChatMessage.create>[1]> & {messageMode?: ChatMessage.Mode}} [operation]
 * @returns {Promise<ChatMessage.Stored | undefined>}
 */
function createMessage(data, operation = {}) {
  return ChatMessage.create(data, operation);
}

/**
 * The Dice So Nice API, absent where that module is not active.
 * @returns {DiceSoNice | undefined}
 */
function diceSoNice() {
  return /** @type {Game & {dice3d?: DiceSoNice}} */ (game).dice3d;
}

/** Whether this seat's dice are for the GMs alone, whatever a card says; a feature that hides them answers (`hideDiceWhile`). */
let areDiceHidden = () => false;

/**
 * Keep the dice this seat shows to the GMs while `test` answers true.
 * @param {() => boolean} test
 */
export function hideDiceWhile(test) {
  areDiceHidden = test;
}

/**
 * Show rolls through Dice So Nice, when it is active. `whisper` limits who
 * sees them; an empty or missing list means every seat, because Dice So Nice
 * reads an empty list as nobody, unless this seat's dice are hidden.
 *
 * @param {CardRoll | CardRoll[]} rolls
 * @param {{whisper?: string[]|null, blind?: boolean | undefined}} [opts]
 */
export async function showDice(rolls, { whisper = null, blind = false } = {}) {
  const dice3d = diceSoNice();
  const user = seatUser();
  if (!dice3d?.showForRoll || !user) return;
  const every = areDiceHidden() ? gmIds() : null;
  const viewers = whisper?.length ? whisper : every;
  for (const roll of [rolls].flat().filter(Boolean)) {
    try {
      await dice3d.showForRoll(roll, user, true, viewers, blind);
    } catch (error) {
      console.warn(`${MODULE_ID} | Dice So Nice could not show a roll`, error);
    }
  }
}

/**
 * A promise that settles once Dice So Nice has shown a message's dice; undefined without Dice So Nice.
 * @param {string} messageId
 * @returns {Promise<unknown> | undefined}
 */
export function diceSettled(messageId) {
  return diceSoNice()?.waitFor3DAnimationByMessageID?.(messageId);
}

/**
 * Does this HTML hold an element of its own? Foundry draws a roll's box only
 * where it does not. A tag opening is an element; text, entities and comments
 * are not.
 * @param {unknown} html
 * @returns {boolean}
 */
const hasMarkup = (html) => /<[a-z][\w-]*[\s/>]/iu.test(typeof html === "string" ? html : "");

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
 * @param {CardData & {alsoTo?: string[]}} [data] ChatMessage data; `rolls` is taken off it and `whisper` is set;
 *   `alsoTo` lists user ids besides the GMs who read the card and is not sent on to ChatMessage
 * @returns {Promise<ChatMessage.Stored | undefined>}
 */
export async function postToJudges({ rolls = [], alsoTo = [], ...data } = {}) {
  const dice = [rolls].flat().filter((r) => r != null);
  const whisper = [...new Set([...gmIds(), ...alsoTo])];
  const message = { ...data, whisper, rolls: [] };
  if (dice.length && !hasMarkup(data.content)) {
    message.content = (await Promise.all(dice.map((r) => r.render()))).join("");
  }
  await showDice(dice, { whisper, blind: data.blind });
  return createMessage(message);
}

/**
 * Post a roll card in the poster's chat message mode, as Foundry's own
 * `Roll#toMessage` does: the mode a flow's own dialog chose, else the
 * `core.messageMode` setting. A bare `ChatMessage.create` applies no mode and
 * is public whatever the poster picked. The card keeps its `rolls`, which
 * Foundry shows to the seats that may see the card.
 *
 * @param {ChatMessage.CreateData} data ChatMessage data
 * @param {string|null} [mode] a key of `CONFIG.ChatMessage.modes`; empty takes the setting
 * @returns {Promise<ChatMessage.Stored | undefined>}
 */
export function postInChatMode(data, mode = null) {
  return createMessage(data, { messageMode: messageModeOr(mode) });
}

/**
 * This seat's `core.messageMode`, which a request relayed to another client
 * carries so a card posted there for this seat takes its mode, not that client's.
 * @returns {ChatMessage.Mode}
 */
export function seatMessageMode() {
  const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
  const mode = settings.get("core", "messageMode");
  return isMessageMode(mode) ? mode : "public";
}

/**
 * `mode` where it is a key of `CONFIG.ChatMessage.modes`, else this seat's own.
 * @param {unknown} mode
 * @returns {ChatMessage.Mode}
 */
export function messageModeOr(mode) {
  return isMessageMode(mode) ? mode : seatMessageMode();
}

/**
 * Whether `mode` is a key of `CONFIG.ChatMessage.modes`.
 * @param {unknown} mode
 * @returns {mode is ChatMessage.Mode}
 */
function isMessageMode(mode) {
  if (typeof mode !== "string" || mode === "") return false;
  // Outside a loaded Foundry there is no mode list to check a name against.
  const config = /** @type {{modes?: object} | undefined} */ (/** @type {unknown} */ (typeof CONFIG === "undefined" ? undefined : CONFIG.ChatMessage));
  return !config?.modes || Object.hasOwn(config.modes, mode);
}

/**
 * Post a card for every seat: the table's own result, dice and all. The mirror
 * of `postToJudges` with nobody left out, so the rolls are likewise taken off
 * the message and the dice show through Dice So Nice to every seat. A card
 * that states its own totals keeps its content.
 *
 * @param {CardData} [data] ChatMessage data; `rolls` is taken off it and `whisper` is set empty
 * @returns {Promise<ChatMessage.Stored | undefined>}
 */
export async function postToTable({ rolls = [], ...data } = {}) {
  const dice = [rolls].flat().filter((r) => r != null);
  const message = { ...data, whisper: [], rolls: [] };
  if (dice.length && !hasMarkup(data.content)) {
    message.content = (await Promise.all(dice.map((r) => r.render()))).join("");
  }
  await showDice(dice);
  return createMessage(message);
}

/**
 * The public line a secret throw leaves in the log: who tried what, and that
 * the result went to the Judges. Spoken by the actor, whispered to no one,
 * carrying no roll and no figure. It posts only where Foundry says the actor
 * has a player owner; a Judge's throw for an actor no player owns announces
 * nothing.
 *
 * @param {{actor?: Actor.Stored | undefined, subtitle: string}} notice `subtitle` is the throw's label, already localized
 * @returns {Promise<ChatMessage.Stored|undefined|null>} the message, or null when no line is due
 */
export async function postNotice({ actor, subtitle }) {
  if (!actor?.hasPlayerOwner) return null;
  const content = renderRollCard({
    title: actor.name,
    subtitle,
    note: game.i18n.localize("ACKS-LIB.rollAudience.toJudges"),
    bare: true,
  });
  return createMessage({ speaker: ChatMessage.getSpeaker({ actor }), content });
}

/**
 * Post a throw whose result is the Judges' alone: the public line first, then
 * the card to the GMs. With no actor there is no public line. The card is
 * Foundry's `blind` mode from every seat: whispered to every GM and `blind`, so
 * the author's seat reads `???` in place of it unless that seat is a GM, and
 * the dice are shown blind.
 *
 * @param {CardData & {actor?: Actor.Stored | undefined, notice: string}} secret `actor` is who threw (with none, no public line),
 *   `notice` the throw's label for the public line, already localized, and the rest is `postToJudges` data
 * @returns {Promise<ChatMessage.Stored | undefined>} the Judges' card
 */
export async function postSecretThrow({ actor, notice, ...card }) {
  await postNotice({ actor, subtitle: notice });
  return postToJudges({ ...card, blind: true });
}

/**
 * Draw from a table without posting anything: the caller shows the results on
 * a card of its own. A draw that lands on rows shows its dice to the GMs
 * through Dice So Nice; a draw that lands on none shows nothing.
 *
 * @param {RollTable} table
 * @param {RollTable.DrawOptions} [options] passed to `table.draw`; `displayChat` is always false
 * @returns {Promise<{roll: Roll, results: TableResult[]}>}
 */
export async function drawQuietly(table, options = {}) {
  const drawn = await table.draw({ ...options, displayChat: false });
  if (drawn.results.length) await showDice(drawn.roll, { whisper: gmIds() });
  return drawn;
}

/**
 * Show what a table gave to the GMs alone: Foundry's own result card, whispered
 * to them, with the roll taken off the message before it is created. The
 * card's own dice box stays in its content.
 *
 * @param {RollTable} table
 * @param {{roll?: Roll | null | undefined, results: TableResult[]}} drawn `roll` is absent where no dice picked the row
 * @param {(results: TableResult[]) => TableResult[]} [shown] the results as the card shows them
 */
export async function showDrawnToJudges(table, drawn, shown = (results) => results) {
  /**
   * @param {ChatMessage} doc
   * @param {unknown} _data
   * @param {unknown} _options
   * @param {string} userId
   * @returns {void}
   */
  const strip = (doc, _data, _options, userId) => {
    if (userId !== seatUser()?.id || doc.getFlag("core", "RollTable") !== table.id) return;
    doc.updateSource({ rolls: [], sound: null });
  };
  Hooks.on("preCreateChatMessage", strip);
  try {
    /** @type {NonNullable<NonNullable<Parameters<RollTable["toMessage"]>[1]>["messageOptions"]> & {messageMode: string}} */
    const messageOptions = { messageMode: "gm" };
    await table.toMessage(shown(drawn.results), { roll: drawn.roll ?? null, messageOptions });
  } finally {
    Hooks.off("preCreateChatMessage", strip);
  }
}
