/* global game, ui, ChatMessage, Hooks, fromUuidSync */
/**
 * Purify, and the card it leaves. A press of Purify on the casting strip empties
 * the invoker's stigma ledger at once (no confirm window; with no implement set
 * carried a Player is refused and a Judge warned) and posts a chat card
 * speaking as the caster: the implement set the caster carries, the rest and the
 * rite times the world imported (their words, shown and never run, each with the
 * page that prints it in its tooltip; a time not imported shows blank and the
 * tooltip is the page alone), and how many marks came off. The marks themselves
 * ride on the card's flag, `flags["acks-extras"].purifyCard.removed`, which is
 * what an Undo puts back, with the trinkets the purify took or emptied
 * (`trinkets`, BTA p. 124).
 *
 * The stored content is seatless. A render hook rebuilds the body per seat and
 * draws an Undo press for a seat that passes `mayWriteCeremony` on the caster
 * (Foundry's ownership, no role) while the card is not undone. The press asks
 * that predicate again, puts the entries back through the actor's flag (merged
 * into the ledger as it stands, and written once per purify however many seats
 * press), and stamps the card undone where the seat may write the card (its
 * author or a GM); a seat that may not leaves the stamp to the next one that can,
 * and a second press by anyone writes nothing.
 *
 * The card has a flag and a press of its own and is not a cast card, so the cast
 * card's render hook leaves it alone.
 */
import { MODULE_ID } from "./constants.mjs";
import { mayWriteCeremony, purifyActor, readActorState, readItemState, unpurifyActor } from "./ceremony-state.mjs";
import { readCeremonyTables } from "./ceremony-tables.mjs";
import { canWriteCard } from "./cast-card.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { drainedCount, drainTrinkets, undrainTrinkets } from "./gnosis-trinket.mjs";
import { magicSets, refuseUnloaded } from "./rules.mjs";

/** The flag key under `flags[MODULE_ID]` that holds the card's record. */
export const PURIFY_CARD_FLAG = "purifyCard";

/** The press the card's Undo carries. */
export const PURIFY_UNDO_ACTION = "magicPurifyUndo";

/** The lang root of the card's words. */
const PREFIX = "ACKS-MAGIC.gnosis";

const liveLoc = (key, data = {}) => game.i18n.format(key, data);

/**
 * @typedef {{casterUuid: string|null, casterName: string, at: number, set: string[], rest: string|null, rite: string|null, cites: Record<string, string|null>, byHand: Record<string, boolean>, removed: object[], trinkets: import("./gnosis-trinket.mjs").Drained|null, undone: boolean}} PurifyCard
 */

/**
 * The record of a message, or null.
 * @param {{flags?: Record<string, Record<string, unknown>|undefined>}|null|undefined} message
 * @returns {PurifyCard|null}
 */
export const purifyCardOf = (message) => /** @type {PurifyCard|undefined} */ (message?.flags?.[MODULE_ID]?.[PURIFY_CARD_FLAG]) ?? null;

/** The tooltip of a time or figure: "set by hand" where its table was overridden, else the table's page, else the shipped reference. */
function pageTip(figure, cites, byHand, loc) {
  if (byHand?.[figure] === true) return loc(`${PREFIX}.tip.byHand`);
  return loc(`${PREFIX}.tip.cite`, { cite: cites?.[figure] ?? loc(`${PREFIX}.cite.${figure}`) });
}

/**
 * The card as a roll-card model for one seat. `seat.ownsCaster` decides whether
 * the Undo is drawn; the stored content passes `{ownsCaster: false}`.
 *
 * @param {PurifyCard|null} card  the record
 * @param {{ownsCaster?: boolean}} seat
 * @param {(key: string, data?: object) => string} loc
 */
export function purifyCardView(card, seat, loc) {
  const sets = Array.isArray(card?.set) ? card.set : [];
  const removed = Array.isArray(card?.removed) ? card.removed.length : 0;
  const rows = [
    { name: loc(`${PREFIX}.purify.row.set`), total: sets.length ? sets.join(", ") : loc(`${PREFIX}.purify.row.setNone`) },
    { name: loc(`${PREFIX}.purify.row.rest`), total: card?.rest ?? "", tooltipText: pageTip("rest", card?.cites, card?.byHand, loc) },
    { name: loc(`${PREFIX}.purify.row.rite`), total: card?.rite ?? "", tooltipText: pageTip("rite", card?.cites, card?.byHand, loc) },
    { name: loc(`${PREFIX}.purify.row.removed`), total: removed },
    { name: loc(`${PREFIX}.purify.row.trinkets`), total: drainedCount(card?.trinkets), tooltipText: loc(`${PREFIX}.cite.storing`) },
  ];
  const mayUndo = seat?.ownsCaster === true && card?.undone !== true && removed > 0;
  return {
    title: loc(`${PREFIX}.purify.title`),
    subtitle: card?.casterName ?? "",
    note: card?.undone === true ? loc(`${PREFIX}.purify.undone`) : "",
    sections: [{ rows }],
    labels: { name: loc(`${PREFIX}.purify.col.what`), total: loc(`${PREFIX}.purify.col.value`) },
    buttons: mayUndo ? [{ action: PURIFY_UNDO_ACTION, label: loc(`${PREFIX}.purify.undo`), icon: "fa-solid fa-rotate-left", tooltip: loc(`${PREFIX}.purify.undoTip`, { n: removed }) }] : [],
  };
}

/** The card's content with no seat's press: what is stored. */
export const purifyCardContent = (card, loc = liveLoc) => renderRollCard(purifyCardView(card, { ownsCaster: false }, loc));

/** The names of the implement sets an actor carries: the items that hold an implement level. */
export function setsCarried(actor) {
  return [...(actor?.items ?? [])].filter((item) => readItemState(item).implementLevel !== null).map((item) => String(item.name ?? ""));
}

/**
 * Purify an actor and post the card. Asks `mayWriteCeremony(actor)` first and
 * says so where the seat may not. Nothing is posted when the ledger was already
 * empty. With no implement set carried, a Player's seat is refused and a GM's
 * purifies with a warning (`isGM`, the cast's own block-or-warn split). Returns
 * the card record posted, or null.
 *
 * @param {object} actor
 * @param {{now?: Function, warn?: Function, loc?: Function, isGM?: Function, readTables?: Function, purify?: Function, drain?: typeof drainTrinkets, post?: Function}} [deps]  the world's reads and writes, replaceable
 * @returns {Promise<object|null>}
 */
export async function purifyAndPostNow(
  actor,
  {
    now = () => game.time.worldTime,
    warn = (text) => notifyGuidance("warn", text),
    loc = liveLoc,
    isGM = () => game.user?.isGM === true,
    readTables = (key) => readCeremonyTables(key),
    purify = purifyActor,
    drain = drainTrinkets,
    post = (card, content) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content, flags: { [MODULE_ID]: { [PURIFY_CARD_FLAG]: card } } }),
  } = {},
) {
  if (!mayWriteCeremony(actor)) {
    warn(loc(`${PREFIX}.strip.notOwner`));
    return null;
  }
  if (!readActorState(actor).stigma.length) {
    warn(loc(`${PREFIX}.purify.nothing`));
    return null;
  }
  // A purify asks for a set carried: a Player's press is refused without one, and a Judge's goes on with a warning and a card that says none was carried.
  const sets = setsCarried(actor);
  if (!sets.length) {
    if (!isGM()) {
      warn(loc(`${PREFIX}.purify.noSet`));
      return null;
    }
    warn(loc(`${PREFIX}.purify.noSetAnyway`));
  }
  const answer = await purify(actor);
  if (!answer.written) {
    warn(loc(`${PREFIX}.purify.nothing`));
    return null;
  }
  const prose = readTables("gnosis")?.prose ?? null;
  const card = {
    casterUuid: actor.uuid ?? null,
    casterName: actor.name ?? "",
    at: now(),
    set: sets,
    rest: prose?.purification?.rest ?? null,
    rite: prose?.purification?.rite ?? null,
    cites: { rest: prose?.cites?.rest ?? null, rite: prose?.cites?.rite ?? null },
    byHand: { rest: prose?.byHand?.rest === true, rite: prose?.byHand?.rite === true },
    removed: answer.removed ?? [],
    trinkets: await drain(actor),
    undone: false,
  };
  await post(card, purifyCardContent(card, loc));
  return card;
}

/** `purifyAndPostNow` behind the `gnosis` set's load; unloaded, nothing is purified or posted. */
export const purifyAndPost = magicSets.gnosis.command(purifyAndPostNow, { refuse: refuseUnloaded(null) });

/**
 * An Undo press: asks `mayWriteCeremony` on the card's caster again, puts the
 * removed entries back, and stamps the card undone where this seat may write it.
 * Returns whether this press wrote the entries back.
 *
 * @param {object} message  the purify card's chat message
 * @param {{resolve?: Function, warn?: Function, loc?: Function, undo?: Function, refill?: typeof undrainTrinkets, canWrite?: Function}} [deps]
 * @returns {Promise<boolean>}
 */
export async function pressPurifyUndo(
  message,
  { resolve = (uuid) => fromUuidSync(uuid), warn = (text) => notifyGuidance("warn", text), loc = liveLoc, undo = unpurifyActor, refill = undrainTrinkets, canWrite = canWriteCard } = {},
) {
  const card = purifyCardOf(message);
  const actor = card?.casterUuid ? (resolve(card.casterUuid) ?? null) : null;
  if (!card || !mayWriteCeremony(actor)) {
    warn(loc(`${PREFIX}.purify.notOwner`));
    return false;
  }
  const answer = await undo(actor, { entries: card.removed });
  if (!answer.written && answer.reason !== "replay") return false;
  if (answer.written && card.trinkets) await refill(actor, card.trinkets);
  if (canWrite(message)) {
    const next = { ...card, undone: true };
    await message.update({ [`flags.${MODULE_ID}.${PURIFY_CARD_FLAG}.undone`]: true, content: purifyCardContent(next, loc) });
  }
  if (!answer.written) warn(loc(`${PREFIX}.purify.alreadyUndone`));
  return answer.written;
}

/** Rebuild one rendered purify card for this seat and bind its Undo. */
function onRender(message, html) {
  const card = purifyCardOf(message);
  const root = html?.nodeType === 1 ? html : (html?.[0] ?? null);
  if (!card || !root) return;
  const body = root.querySelector?.(".message-content");
  if (!body) return;
  const caster = card.casterUuid ? fromUuidSync(card.casterUuid) : null;
  body.innerHTML = renderRollCard(purifyCardView(card, { ownsCaster: mayWriteCeremony(caster) }, liveLoc));
  bindCardButtons(body, { [`[data-action='${PURIFY_UNDO_ACTION}']`]: () => pressPurifyUndo(message) }, { failed: "a purify card's Undo failed" });
}

let hooked = false;

/** Register the render hook that draws the card per seat and binds its Undo. Once, at `init`. */
export function registerPurifyCard() {
  if (hooked) return;
  hooked = true;
  Hooks.on("renderChatMessageHTML", onRender);
}
