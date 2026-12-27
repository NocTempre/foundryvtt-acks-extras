// @ts-check
/* global CONFIG, Hooks, game */
/**
 * What a Judge rolls behind the raised screen. Raising it turns the Judge's roll
 * mode to the GMs', which the system's own rolls follow. A card made with no
 * mode is turned the same way as it is created. Either way the message is marked,
 * and a player's window shows no trace of a marked one: core would otherwise list
 * a whispered roll as privately made. A Judge who picks another mode has it kept,
 * and one who asks the chat for a public roll gets it.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { hideDiceWhile, seatMessageMode } from "../lib/roll-audience.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { servedPlayers } from "../lib/sockets.mjs";
import { gmIds } from "../lib/util.mjs";
import { priorMode, screenUp, setPriorMode, settingStore } from "./state.mjs";

/** The mark on a message made behind the screen. */
const BEHIND = "behindScreen";

/** The roll mode of the raised screen. */
const HIDDEN = "gm";
const PUBLIC = "public";

/** @returns {boolean} whether this seat's rolls are behind the screen now */
const isBehind = () => game.user.isGM && screenUp() && seatMessageMode() !== PUBLIC;

/**
 * Turn this Judge's roll mode with the screen, and back to what it was. A mode
 * the Judge changed meanwhile stands.
 */
export async function followScreen() {
  if (!game.user.isGM) return;
  const before = priorMode();
  if (screenUp()) {
    if (before) return;
    await setPriorMode(seatMessageMode());
    await settingStore().set("core", "messageMode", HIDDEN);
    return;
  }
  if (!before) return;
  if (seatMessageMode() === HIDDEN) await settingStore().set("core", "messageMode", before);
  await setPriorMode("");
}

/** @typedef {{whisper: string[], rolls: unknown[], content: string, speaker: {actor?: string | null}, updateSource: (changes: object) => unknown}} NewMessage */

/**
 * Whether a message made here is a player's own act that this seat carries out:
 * the player asked for something still under way and owns the actor it speaks for.
 * @param {NewMessage} message
 * @returns {boolean}
 */
function isForPlayer({ speaker }) {
  const actor = speaker.actor ? game.actors.get(speaker.actor) : null;
  return actor !== null && actor !== undefined && servedPlayers().some((id) => {
    const user = game.users.get(id);
    return user !== undefined && actor.testUserPermission(/** @type {never} */ (user), "OWNER");
  });
}

/** The chat's own command for a roll everybody sees. */
const PUBLIC_COMMAND = /^\/(?:pr|publicroll)\s/iu;
/** How long the roll of that command may take to be posted, in milliseconds. */
const COMMAND_WAIT = 2000;

/** When this seat last asked for a public roll by that command; 0 once it is posted. */
let askedPublicAt = 0;

/**
 * Whether a message is the public roll this Judge just asked the chat for.
 * @param {NewMessage} message
 * @returns {boolean}
 */
function isAskedPublic({ rolls, content }) {
  if (rolls.length === 0 || content.includes("acks-") || Date.now() - askedPublicAt > COMMAND_WAIT) return false;
  askedPublicAt = 0;
  return true;
}

/** A roll, or one of the family's cards, which print their totals in their own text. */
const isResult = (/** @type {NewMessage} */ { rolls, content }) => rolls.length > 0 || /class="[^"]*\backs-(?:chat|extras-roll-card)\b/u.test(content);

/**
 * @param {unknown} doc
 * @param {unknown} _data
 * @param {unknown} _options
 * @param {string} userId
 */
function onPreCreate(doc, _data, _options, userId) {
  if (userId !== game.user.id || !isBehind()) return;
  const message = /** @type {NewMessage} */ (doc);
  if (!isResult(message) || isForPlayer(message) || isAskedPublic(message)) return;
  const whisper = message.whisper.length > 0 ? message.whisper : gmIds();
  message.updateSource({ whisper, [`flags.${MODULE_ID}.${BEHIND}`]: true });
}

/**
 * Whether a message was made behind a screen and this seat is no Judge's.
 * @param {unknown} message
 * @returns {boolean}
 */
function isKeptFrom(message) {
  if (game.user.isGM || !isRecord(message)) return false;
  const flags = message["flags"];
  const mine = isRecord(flags) ? flags[MODULE_ID] : null;
  const whisper = /** @type {string[]} */ (message["whisper"] ?? []);
  return isRecord(mine) && mine[BEHIND] === true && !whisper.includes(game.user.id);
}

/** Leave a marked message out of a player's log. */
function hideTrace() {
  const { documentClass } = CONFIG.ChatMessage;
  const get = getterOf(documentClass.prototype);
  if (!get) return;
  Object.defineProperty(documentClass.prototype, "visible", {
    configurable: true,
    enumerable: false,
    /** @this {ChatMessage} */
    get() {
      return isKeptFrom(this) ? false : /** @type {boolean} */ (get.call(this));
    },
  });
}

/**
 * The getter of `visible`, the class's own or the one it inherits.
 * @param {object} proto
 * @returns {(() => unknown) | null}
 */
function getterOf(proto) {
  const own = Object.getOwnPropertyDescriptor(proto, "visible");
  if (own?.get) return /** @type {() => unknown} */ (own.get);
  /** @type {unknown} */
  const parent = Object.getPrototypeOf(proto);
  return typeof parent === "object" && parent !== null ? getterOf(parent) : null;
}

/** Call once at `setup`, before the log is first drawn. */
export function installHiding() {
  hideTrace();
  hideDiceWhile(isBehind);
  Hooks.on("preCreateChatMessage", onPreCreate);
  Hooks.on("chatMessage", (/** @type {unknown} */ _log, /** @type {string} */ words) => {
    askedPublicAt = PUBLIC_COMMAND.test(words) ? Date.now() : 0;
  });
}
