/* global game, Hooks */
/**
 * The chat messages that carry an item-run card (`FLAG_ITEM_RUN_CARD`), kept in
 * the order `game.messages` holds them, so a lookup walks the cards and not the
 * whole chat log. The strip's glyph pass, a hover, a sheet render and the reach
 * moment all look a card up by activation or by subject and kind.
 *
 * The index holds the message documents themselves, so a card's contents are
 * always read live; only which messages carry a card is kept. A message is
 * added on create, dropped on delete (a chat flush deletes each message, so the
 * hook fires for every one), and on an update that gives a message its first
 * card the index is rebuilt, since an append would break the log's order.
 * Before `installItemRunCardIndex` runs, `itemRunCards` answers the whole log
 * unchanged.
 */
import { FLAG_ITEM_RUN_CARD, MODULE_ID } from "./constants.mjs";

/** Message id to message, for each message of `game.messages` that carries a card, in the log's order; null until first read. */
let index = null;
/** The collection `index` was read from. */
let seededOn = null;
let installed = false;

const hasCard = (message) => !!message?.flags?.[MODULE_ID]?.[FLAG_ITEM_RUN_CARD];

const seed = () => {
  seededOn = game.messages;
  index = new Map();
  for (const message of game.messages ?? []) if (hasCard(message)) index.set(message.id, message);
  return index;
};

/**
 * The messages that may hold an item-run card, in the order of `game.messages`:
 * every one that does and no other that does not. Iterate it at once; a write
 * to the log changes it.
 * @returns {Iterable<object>}
 */
export function itemRunCards() {
  if (!installed) return game.messages ?? [];
  // The index is a subset of the log, so a log shorter than it was flushed under it.
  const live = index && seededOn === game.messages && (game.messages?.size ?? Infinity) >= index.size ? index : seed();
  return live.values();
}

/** Register the hooks that keep the index current, and read it once. Idempotent. */
export function installItemRunCardIndex() {
  if (installed) return;
  installed = true;
  seed();
  Hooks.on("createChatMessage", (message) => {
    if (index && hasCard(message)) index.set(message.id, message);
  });
  Hooks.on("deleteChatMessage", (message) => {
    index?.delete(message?.id);
  });
  Hooks.on("updateChatMessage", (message) => {
    if (!index) return;
    const has = hasCard(message);
    if (has && !index.has(message.id)) index = null;
    else if (!has) index.delete(message.id);
  });
}
