/* global Hooks, game, foundry, fromUuid, fromUuidSync, ChatMessage, CONST, ui */
/**
 * Search the fallen: the post-battle way into a scene search. When a fight ends
 * the primary Judge's client records what its defeated hostile combatants
 * carried and posts a Judge-only card; its Search the scene button opens the
 * scene search (`acksExtras.sceneSearch.searchHere`) with that record, which
 * turns the fallen into the scene's bodies. The rules are `search-logic.mjs`'s;
 * this file reads and writes documents for them and owns the two hooks
 * (`deleteCombat` and the card's render). Nothing reaches a player until the
 * Judge shows the scene; a card the Judge has revealed (Foundry's own chat
 * action) draws its Search the scene button to a member-owner of its party, whose
 * press the Judge's client runs (`scene-search/ways-in.mjs`, `fromSeat`). The card also records the deal choices its press will
 * search on (`deal`, seeded as a new pot is); `search-deal.mjs` draws and writes
 * them.
 *
 * The record is built synchronously inside `deleteCombat`, before the first
 * await, because the bodies' tokens may be removed the moment after. It is
 * kept on the card's flag, which is display-level storage like every card flag.
 * Carried goods are moved, not copied: the scene search calls `takeOffBodies`
 * for the lots a check has just found, so a good leaves its body when its lot
 * is found, and only from a body that still exists.
 */
import { automationOn } from "../lib/automations.mjs";
import { docOf, escape as esc, isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { combatantDown, outOfFight } from "../lib/hp-logic.mjs";
import { isGoods, isNaturalWeapon } from "../lib/item-model.mjs";
import { drawQuietly, postToJudges } from "../lib/roll-audience.mjs";
import { acksExtras } from "../namespace.mjs";
import { ARMS_LAST_FLAG, LANG, MODULE_ID, POT_FLAG } from "./constants.mjs";
import { potOf, truthsFromItem, truthsOfDrop } from "./pot.mjs";
import { seedDeal } from "./pot-logic.mjs";
import { dealRows } from "./printed-hoards.mjs";
import { dealFiguresStamp } from "./search-deal-figure.mjs";
import {
  DRAW_REQUEST, SEARCH_FLAG, bodyActorOf, cardRows, entryOf, fallenOf, heldDraw, needsTakeOff, normalizeRecord, planTakeOff, recordOf, settleSheetButtons,
  settleTableButtons, specOfResult,
} from "./search-logic.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc(LANG);
const originPath = `flags.${MODULE_ID}.${POT_FLAG}.origin`;
const TEMPLATE = `modules/${MODULE_ID}/templates/treasure/search-card.hbs`;

/** The actor a uuid names: a world actor, or the actor behind an unlinked token's uuid. Null once it is gone. */
function actorOfUuid(uuid) {
  const doc = docOf(uuid);
  if (doc?.documentName === "Token") return doc.actor ?? null;
  return doc?.documentName === "Actor" ? doc : null;
}

/**
 * Whether a fallen body's uuid still names an actor this seat may open: Foundry's
 * own view permission on it, which a Judge always holds. A Judge's control is
 * drawn disabled where it is false, any other seat's is left out.
 * @param {string|null} uuid the fallen's actor uuid
 */
export function bodySheetExists(uuid) {
  return seatSeesBody(bodyActorOf(uuid, fromUuidSync));
}

/** Whether this seat may view an actor's sheet (the document's own LIMITED test). */
function seatSeesBody(actor) {
  return Boolean(actor?.testUserPermission?.(game.user, "LIMITED"));
}

/**
 * Open the sheet of the actor a fallen body stands for (an unlinked token's own
 * actor where the body has a token). A body whose actor and token are gone
 * opens nothing, says nothing and throws nothing. Reads only: nothing is taken
 * from the sheet.
 * @param {string|null} uuid the fallen's actor uuid
 * @returns {boolean} whether a sheet was asked to open
 */
export function openBodySheet(uuid) {
  const sheet = bodyActorOf(uuid, fromUuidSync)?.sheet;
  if (!sheet) return false;
  sheet.render({ force: true });
  return true;
}

/* -------------------------------------------- */
/*  The record                                   */
/* -------------------------------------------- */

/** What the tracker and the token say of one combatant, as `CombatantFacts`. */
function factsOf(combatant) {
  const token = combatant.token ?? null;
  const actor = combatant.actor ?? null;
  return {
    id: combatant.id,
    name: combatant.name ?? actor?.name ?? "",
    actorUuid: actor?.uuid ?? null,
    disposition: token ? (token.disposition ?? null) : null,
    down: outOfFight(combatant),
  };
}

/** Whether an item is a part of the creature itself, which is harvested and never carried. */
const isPart = (item) => Boolean(item.flags?.[MODULE_ID]?.spoil);

/**
 * The goods a body carries as snapshot truths. Synchronous.
 * @param {Actor.Stored} actor
 * @returns {{itemId: string, truths: object[]}[]}
 */
function goodsOf(actor) {
  return actor.items.contents
    .filter((item) => isGoods(item) && !isPart(item) && !isNaturalWeapon(item, { ownerType: actor.type }))
    .map((item) => ({ itemId: item.id, truths: truthsFromItem(item) }));
}

/**
 * The record of a combat that ended, or null when no fallen creature held
 * anything. Reads every document before returning and awaits nothing.
 */
export function recordCombat(combat) {
  const hostile = CONST.TOKEN_DISPOSITIONS.HOSTILE;
  const byId = new Map(combat.combatants.map((c) => [c.id, c]));
  const entries = fallenOf(combat.combatants.map(factsOf), { hostile }).map((facts) => {
    const actor = byId.get(facts.id).actor;
    const hoards = dealRows(actor).flatMap((row) => (row.letter ? new Array(row.hoards).fill(row.letter) : []));
    return entryOf(facts, { goods: goodsOf(actor), treasure: actor.system?.details?.treasure ?? {}, hoards, parts: combatantDown(byId.get(facts.id)) ? actor.items.contents.filter(isPart).length : 0 });
  });
  const record = recordOf({ combatId: combat.id, sceneId: combat.scene?.id ?? combat.sceneId ?? null, entries });
  // Read now: the party walks on and the bodies' tokens may go.
  return record && { ...record, foughtAt: acksExtras.sceneSearch?.foughtAt?.(record, entries.flatMap((entry) => /** @type {object|null|undefined} */ (byId.get(entry.combatantId)?.token) ?? [])) ?? [] };
}

/**
 * What a new pot starts its deal with on this seat: the arms column this Judge
 * last chose on a pot, blank where none was. The card's recorded choices and a
 * card's unrecorded ones read from it exactly as `newPot` seeds a pot.
 */
export const cardSeed = () => ({ armsSetting: game.user?.getFlag?.(MODULE_ID, ARMS_LAST_FLAG) ?? "" });

/** Post the Judge-only card carrying a record, with the deal choices it will search on seeded as a new pot seeds them and the deal tables' figures its block shows stamped beside it. */
async function postSearchCard(record) {
  const rows = cardRows(record);
  const content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, { rows });
  const flag = { ...record, deal: seedDeal(cardSeed()) };
  return postToJudges({ content, flags: { [MODULE_ID]: { [SEARCH_FLAG]: flag, ...(await dealFiguresStamp()) } } });
}

/* -------------------------------------------- */
/*  Drawing                                      */
/* -------------------------------------------- */

/** Draw each linked table quietly and sort its results into item truths and lines of text. */
async function drawTables(draws) {
  const truths = [];
  const lines = [];
  for (const draw of draws) {
    const table = await fromUuid(draw.tableUuid);
    if (!table?.draw) {
      notifyGuidance("warn", loc("search.noTable", { name: draw.name }));
      continue;
    }
    const drawn = await drawQuietly(table, draw.request);
    for (const result of drawn?.results ?? []) {
      const spec = specOfResult(result);
      if (!spec) continue;
      const item = spec.kind === "item" ? await fromUuid(spec.uuid) : null;
      const found = item?.documentName === "Item" ? await truthsOfDrop(item) : [];
      if (found.length) truths.push(...found);
      else if (spec.label) lines.push(spec.label);
    }
  }
  return { truths, lines };
}

/**
 * Draw one fallen creature's linked table quietly, for the scene search that
 * is opening from a card. A result that points at an item is made into the
 * truths of its cards; a result that is only text is kept on the card for the
 * Judge to read (the card's `drawnText`, shown by its render hook). The truths
 * are kept on the card by combatant, and a later press for the same body takes
 * them from there without rolling again (`heldDraw`).
 * With no card to keep them on, the text lines go to the Judges as a message of their own.
 * @param {{messageId: string|null, combatantId?: string|null, name: string, tableUuid: string}} draw the card the record is on, the fallen's combatant, the creature, and its table
 * @returns {Promise<object[]>} the truths the table dealt
 */
export async function drawFallenTable({ messageId, combatantId = null, name, tableUuid }) {
  const message = messageId ? game.messages?.get(messageId) : null;
  const flag = message?.flags?.[MODULE_ID]?.[SEARCH_FLAG] ?? null;
  const held = combatantId ? heldDraw(flag, combatantId) : null;
  if (held) return held;
  const drawn = await drawTables([{ name, tableUuid, request: { ...DRAW_REQUEST } }]);
  if (message) {
    const update = {};
    if (combatantId) update[`flags.${MODULE_ID}.${SEARCH_FLAG}.drawnBy.${combatantId}`] = drawn.truths;
    if (drawn.lines.length) update[`flags.${MODULE_ID}.${SEARCH_FLAG}.drawnText`] = [...normalizeRecord(flag).drawnText, ...drawn.lines];
    if (Object.keys(update).length) await message.update(update);
  } else if (drawn.lines.length) await postToJudges({ content: `<p><strong>${esc(name)}</strong></p><ul>${drawn.lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` });
  return drawn.truths;
}

/** The fight's record on a card's message, or null where the message is gone or carries none. */
export function recordOfMessage(messageId) {
  return game.messages?.get(messageId)?.flags?.[MODULE_ID]?.[SEARCH_FLAG] ?? null;
}

/**
 * Mark a card's record as opened, so the card deals once, and keep what the
 * opening made: the pot, the place it opened at and each dealt lot's key, entry
 * and layer. A later press on the card (a Judge's, or a member-owner's) reopens the scene from these
 * without dealing again.
 * @param {string} messageId
 * @param {{potUuid?: string|null, placeUuid?: string|null, lots?: Array<{key: string, thing: string, layer: string}>}} [made] what the opening made
 */
export async function markCardOpened(messageId, { potUuid = null, placeUuid = null, lots = [] } = {}) {
  const base = `flags.${MODULE_ID}.${SEARCH_FLAG}`;
  await game.messages?.get(messageId)?.update({
    [`${base}.opened`]: true,
    [`${base}.potUuid`]: potUuid,
    [`${base}.placeUuid`]: placeUuid,
    [`${base}.lots`]: lots.map(({ key, thing, layer }) => ({ key, thing, layer })),
  });
}

/** Open the scene search for a card's record. The scene search says why it refuses. */
async function searchFromCard(message) {
  const searchHere = acksExtras.sceneSearch?.searchHere;
  if (typeof searchHere !== "function") return;
  await searchHere({ recordMessageId: message.id });
}

/* -------------------------------------------- */
/*  The take-off                                 */
/* -------------------------------------------- */

/**
 * Take the goods of these cards off the bodies that still carry them, where the
 * pot's origin asks for it (`takeOff`). The scene search calls it with the cards
 * a check has just found, so a good leaves its body when its lot is found and
 * never before. The cards are recorded in the origin's `taken` first, so a
 * second call for the same card (a reopened search, a repeated find) takes
 * nothing; a body that is gone leaves its card standing on the snapshot.
 * @param {Cards.Stored} pile the scene's pot
 * @param {{cardIds?: string[]|null}} [options] `cardIds`: the cards to take for, every mapped card where null
 * @returns {Promise<number>} the items deleted
 */
export async function takeOffBodies(pile, { cardIds = null } = {}) {
  const pot = potOf(pile);
  if (!needsTakeOff(pot.origin, cardIds)) return 0;
  const has = (actorUuid, itemId) => Boolean(actorOfUuid(actorUuid)?.items?.get(itemId));
  const plan = planTakeOff({ carried: pot.origin.carried, order: pot.order, exists: has, taken: pot.origin.taken, only: cardIds });
  if (!plan.settled.length) return 0;
  await pile.update({ [`${originPath}.taken`]: [...(Array.isArray(pot.origin.taken) ? pot.origin.taken : []), ...plan.settled] });
  let removed = 0;
  // One delete to a body: a container that goes alone hands its contents out while they are being taken too.
  for (const [actorUuid, goods] of Map.groupBy(plan.take, (each) => each.actorUuid)) {
    try {
      const body = actorOfUuid(actorUuid);
      const ids = goods.map(({ itemId }) => itemId).filter((id) => body?.items.has(id));
      if (!body || ids.length === 0) continue;
      await body.deleteEmbeddedDocuments("Item", ids);
      removed += ids.length;
    } catch (error) {
      console.error(`${MODULE_ID} | search the fallen could not take the goods off a body`, error);
    }
  }
  return removed;
}

/* -------------------------------------------- */
/*  Hooks                                        */
/* -------------------------------------------- */

Hooks.on("deleteCombat", (combat) => {
  if (!isPrimaryGM() || !automationOn("automateSearchFallen")) return;
  let record;
  try {
    record = recordCombat(combat);
  } catch (error) {
    console.error(`${MODULE_ID} | search the fallen could not read the fight`, error);
    return;
  }
  if (record) {
    postSearchCard(record).catch((error) => console.error(`${MODULE_ID} | search the fallen could not post its card`, error));
  }
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  const flag = message.flags?.[MODULE_ID]?.[SEARCH_FLAG];
  if (!flag) return;
  // An open-sheet button stays only for a seat that may view that body's actor: removed here for any other, never hidden by the template.
  const sheetButtons = [...html.querySelectorAll('[data-action="openSheet"]')];
  settleSheetButtons(sheetButtons, { isGM: game.user.isGM, record: flag, resolve: fromUuidSync, sees: seatSeesBody });
  const record = normalizeRecord(flag);
  for (const sheetButton of sheetButtons) {
    sheetButton.addEventListener("click", () => {
      const row = record.fallen.find((e) => e.combatantId === sheetButton.dataset.combatant);
      openBodySheet(row?.actorUuid ?? null);
    });
  }
  // A linked table opens on Foundry's own permission for it, so the button is drawn to every seat that reads the card and disabled only where nothing resolves.
  const tableButtons = [...html.querySelectorAll('[data-action="openTable"]')];
  settleTableButtons(tableButtons, fromUuidSync);
  for (const tableButton of tableButtons) {
    tableButton.addEventListener("click", () => {
      Promise.resolve(fromUuid(tableButton.dataset.table))
        .then((table) => table?.sheet?.render({ force: true }))
        .catch((error) => console.error(`${MODULE_ID} | search the fallen could not open a linked table`, error));
    });
  }
  const button = html.querySelector('[data-action="searchScene"]');
  if (record.opened && button) button.textContent = loc("search.open");
  // The button is the Judge's and, for a card a Judge has revealed, a member-owner's of its party: removed here for any other seat, never hidden by the template.
  const mayPress = game.user.isGM || Boolean(acksExtras.sceneSearch?.seatOwnsCardParty?.(message.id));
  if (!mayPress) {
    button?.remove();
    html.querySelector(".acks-extras-treasure-search__note")?.remove();
  }
  // The block is hidden here, never by the template: a chat card's stored content loses its `hidden` attribute.
  const wrap = html.querySelector('[data-field="textWrap"]');
  const list = html.querySelector('[data-field="text"]');
  // What a linked table drew is the Judge's to read.
  if (!game.user.isGM) {
    if (wrap) wrap.hidden = true;
  } else if (wrap) wrap.hidden = !(list && record.drawnText.length);
  if (game.user.isGM && list && record.drawnText.length) {
    list.replaceChildren(
      ...record.drawnText.map((line) => {
        const li = list.ownerDocument.createElement("li");
        li.textContent = line;
        return li;
      }),
    );
  }
  button?.addEventListener("click", () => {
    searchFromCard(message).catch((error) => {
      console.error(`${MODULE_ID} | search the fallen could not open the scene search`, error);
      notifyFault("error", loc("search.failed"));
    });
  });
});
