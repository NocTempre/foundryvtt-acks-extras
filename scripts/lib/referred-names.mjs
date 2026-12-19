// @ts-check
/* global Hooks, ChatMessage */
/**
 * An item is named with its variations where the system refers to it: the
 * attack dialog's header, the attack card and the card of an item shown to
 * chat each print `item.name` alone, and here it becomes `referredName`.
 */
import { MODULE_ID } from "./constants.mjs";
import { referredName } from "./item-model.mjs";
import { attackInFlight } from "./patches/attack-throw.mjs";

/**
 * `attackInFlight` as this file reads it: the item of the attack the actor is making.
 * @type {(actor: object) => { item?: Item.Stored | null } | null}
 */
const flightOf = attackInFlight;

/** The class core's attack dialog declares. */
const DIALOG_CLASS = "attack-throw-dialog";
/** A system card's title, as its template writes it. */
const CARD_TITLE = /(?<open><h3[^>]*card-header__name[^>]*>\s*<a>)(?<title>[^<]*)(?=<\/a>)/u;

/** The entities Handlebars escapes text with, which a stored card's title holds. */
const ESCAPED = /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;", "`": "&#x60;", "=": "&#x3D;" });

/**
 * Text as Handlebars writes it into a card.
 * @param {string} text
 * @returns {string}
 */
const escaped = (text) => text.replaceAll(/[&<>"'`=]/gu, (c) => ESCAPED[c] ?? c);

/**
 * `text` with the last mention of `name` replaced: a title names the item last, after whoever uses it.
 * @param {string} text
 * @param {string} name
 * @param {string} full
 * @returns {string}
 */
function lastNamed(text, name, full) {
  const at = name ? text.lastIndexOf(name) : -1;
  return at < 0 ? text : text.slice(0, at) + full + text.slice(at + name.length);
}

/**
 * A card's content with its title naming the item in full, or the content unchanged.
 * @param {string} content
 * @param {Item.Stored} item
 * @returns {string}
 */
function titled(content, item) {
  const full = referredName(item);
  if (full === item.name) return content;
  return content.replace(CARD_TITLE, (_all, /** @type {string} */ open, /** @type {string} */ title) => open + lastNamed(title, escaped(item.name), escaped(full)));
}

/**
 * The item a system card is about to name: the attack's in flight, else the one the item card marks.
 * @param {string} content
 * @param {object} speaker the actor the message speaks for
 * @returns {Item.Stored | null}
 */
function itemOfCard(content, speaker) {
  const actor = /** @type {Actor.Stored} */ (speaker);
  if (content.includes("attack-throw-card")) return flightOf(actor)?.item ?? null;
  const id = /\bitem-card"[^>]*data-item-id="(?<id>[^"]+)"/u.exec(content)?.groups?.["id"];
  return id ? (actor.items.get(id) ?? null) : null;
}

/**
 * @param {ChatMessage.Implementation} message the message about to be created
 */
function onPreCreate(message) {
  try {
    const { content } = message;
    if (!/attack-throw-card|item-card/u.test(content)) return;
    const actor = ChatMessage.getSpeakerActor(message.speaker);
    const item = actor ? itemOfCard(content, actor) : null;
    const next = item ? titled(content, item) : content;
    if (next !== content) message.updateSource({ content: next });
  } catch (error) {
    console.error(`${MODULE_ID} | a card could not name its item in full; it keeps the item's own name`, error);
  }
}

/**
 * The attack dialog's header, named as its card will be.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{ item?: Item.Stored | null }} context core's own, which carries the item attacked with
 */
function onRender(app, element, context) {
  if (!app.options.classes.includes(DIALOG_CLASS) || !context.item) return;
  const header = element.querySelector(".attack-throw-header__attacker");
  const full = referredName(context.item);
  if (header && !header.textContent.includes(full)) header.textContent = lastNamed(header.textContent, context.item.name, full);
}

/** Install the hooks; called once, at `ready`. */
export function installReferredNames() {
  Hooks.on("preCreateChatMessage", onPreCreate);
  Hooks.on("renderApplicationV2", onRender);
}
