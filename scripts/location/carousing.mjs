// @ts-check
/* global game, ChatMessage, Hooks, Roll, fromUuid, fromUuidSync */
/**
 * Carousing at a place: a paid event, one throw, an outcome and a benefit read
 * off two RollTables by the same total. The throw adds the event's bonus and
 * the hidden standing the place's faction holds toward the party, so it runs on
 * a Judge's seat whoever presses: the table's card gives the results, and the
 * Judges' card the figures. The cost is banked in the player's reserve (RR 311)
 * where its rate is imported.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { legacyRates, playerOf, recordLegacy } from "../classes/legacy.mjs";
import { classesSets } from "../classes/rules.mjs";
import { turnStanding } from "../factions/ledger.mjs";
import { isFaction, standingFor, subjectsOfActor } from "../factions/standing.mjs";
import { spendGold } from "../henchmen/acks-adapter.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { spendableGp } from "../lib/money.mjs";
import { creditExperience } from "../lib/experience.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { htmlText, stripSecrets } from "../lib/secrets.mjs";
import { registerHandler, relayToGM, senderOwns } from "../lib/sockets.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {{id: string, name: string, cost: number, bonus: number}} CarouseEvent */
/** @typedef {{id: string, total: number, xp: number}} CarouseAward */
/** @typedef {{events: CarouseEvent[], awards: CarouseAward[], outcomeUuid: string, benefitUuid: string, factionUuid: string, turns: boolean}} Carousing */
/** @typedef {Actor.Stored & {system: {carousing: Carousing}}} CarousePlace */
/** @typedef {import("../factions/ledger.mjs").Ledger} Ledger */
/** @typedef {{cost?: number, bonus?: number, hidden?: number, rate?: number, xp?: number}} CarouseEdit the figures a press changed */
/** @typedef {{placeUuid: string, eventId: string, actorUuid: string, edit: CarouseEdit, requestUserId?: string | null}} CarouseAsk */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{actorUuid: string, goods: string[], taken: string[]}} Spoils what a card hands out, and what of it is taken */

const CARD_FLAG = "carousing";
const TAKE = "acksExtrasCarouseTake";
const CAROUSING_PREFIX = `${LANG_PREFIX}.carousing`;
const loc = makeLoc(CAROUSING_PREFIX);

/**
 * A document by uuid, or null.
 * @template T
 * @param {string} uuid
 * @returns {Promise<T | null>}
 */
const read = async (uuid) => /** @type {T | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));

/**
 * The side a carouser stands for, and the hidden standing the place's faction holds toward it.
 * @param {Carousing} carousing
 * @param {Actor.Stored} actor
 */
export async function hiddenToward({ factionUuid }, actor) {
  const found = /** @type {Ledger | null} */ (await read(factionUuid));
  const faction = isFaction(found) ? found : null;
  const subjects = /** @type {{partyUuid?: string}} */ (subjectsOfActor(actor));
  const hidden = faction ? standingFor(faction, subjects, { hidden: true }) : 0;
  return { faction, subjects, hidden };
}

/** The imported share of the cost that is banked, in percent, or null. */
export const bankedRate = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (classesSets["experience"])
  .command(() => /** @type {{reserve: number | null}} */ (legacyRates()).reserve);

/**
 * What a table gives for a total, what it hides from players beside the rest (`secret`), read at the table's nearest end where the total falls outside it.
 * @param {RollTable.Stored | null} table
 * @param {number} total
 */
function resultsAt(table, total) {
  const rows = table?.results.contents ?? [];
  if (!rows.length) return { text: "", secret: "", goods: [] };
  const at = Math.min(Math.max(total, Math.min(...rows.map((r) => r.range[0]))), Math.max(...rows.map((r) => r.range[1])));
  const met = rows.filter((r) => r.range[0] <= at && at <= r.range[1]);
  const goods = met.flatMap((r) => (r.documentUuid ? [{ uuid: r.documentUuid, name: r.name }] : []));
  const html = met.filter((r) => !r.documentUuid).map((r) => r.description).join(" ");
  const text = htmlText(stripSecrets(html));
  const whole = htmlText(html);
  return { text, secret: whole === text ? "" : whole, goods };
}

/**
 * What the carouser gains at a total, read at the nearest end where the total falls outside the list.
 * @param {CarouseAward[]} awards
 * @param {number} total
 */
function awardAt(awards, total) {
  const totals = awards.map((row) => row.total);
  const at = Math.min(Math.max(total, Math.min(...totals)), Math.max(...totals));
  return awards.find((row) => row.total === at)?.xp ?? 0;
}

/**
 * Take the cost, banked in the player's reserve where a rate stands.
 * @param {Actor.Stored} actor
 * @param {{cost: number, rate: number | null, note: string}} what
 * @returns {Promise<{paid: boolean, xp: number | null}>}
 */
async function pay(actor, { cost, rate, note }) {
  if (!cost) return { paid: true, xp: null };
  if (rate === null || !playerOf(actor)) return { paid: await spendGold(/** @type {never} */ (actor), cost, note, { chat: false, gate: false }), xp: null };
  const entry = /** @type {{xp: number} | null | undefined} */ (await recordLegacy(actor, { kind: "reserve", gp: cost, note, pay: true, rate }));
  return { paid: Boolean(entry), xp: entry?.xp ?? null };
}

/**
 * The place, event and carouser of an ask, and the place's tables; or why it is refused.
 * @param {CarouseAsk} ask
 */
async function askedOf({ placeUuid, eventId, actorUuid, requestUserId = null }) {
  const place = /** @type {CarousePlace | null} */ (await read(placeUuid));
  const actor = /** @type {Actor.Stored | null} */ (await read(actorUuid));
  const event = place?.system.carousing.events.find((row) => row.id === eventId);
  if (!place || !actor || !event || !senderOwns(requestUserId, actor)) return "gone";
  const outcomes = /** @type {RollTable.Stored | null} */ (await read(place.system.carousing.outcomeUuid));
  const benefits = /** @type {RollTable.Stored | null} */ (await read(place.system.carousing.benefitUuid));
  return outcomes ? { place, actor, event, outcomes, benefits } : "noTable";
}

/**
 * The figures of a carouse: the event's, as the press changed them. A player's
 * press states nothing of what only a Judge is shown.
 * @param {CarouseAsk} ask
 * @param {CarouseEvent} event
 * @param {number} standing the hidden standing
 */
async function figuresOf({ edit, requestUserId = null }, event, standing) {
  const imported = /** @type {number | null | undefined} */ (await bankedRate()) ?? null;
  const { hidden = standing, rate = imported, xp: stated = null } = requestUserId ? {} : edit;
  return { cost: Math.max(0, edit.cost ?? event.cost), bonus: edit.bonus ?? event.bonus, hidden, rate, stated };
}

/**
 * Turn the hidden deeds of a side over, where the place says a carouse does.
 * @param {CarousePlace} place
 * @param {Awaited<ReturnType<typeof hiddenToward>>} toward
 * @returns {Promise<string>} the Judges' line about it, blank where nothing turned
 */
async function turnOver(place, { faction, subjects }) {
  if (!faction || !place.system.carousing.turns) return "";
  const was = await turnStanding(faction, { subjects, reason: loc("turnedReason", { place: place.name }) });
  return was ? loc("turned", { was: signed(was), now: signed(-was) }) : "";
}

/**
 * Carouse, on a Judge's seat: pay, throw, post both cards, and turn the deeds over where the place does.
 * @param {CarouseAsk} ask
 * @returns {Promise<Answer>}
 */
async function carouseHere(ask) {
  const asked = await askedOf(ask);
  if (typeof asked === "string") return { ok: false, reason: asked };
  const { place, actor, event, outcomes, benefits } = asked;
  const toward = await hiddenToward(place.system.carousing, actor);
  const { cost, bonus, hidden, rate, stated } = await figuresOf(ask, event, toward.hidden);
  const { paid, xp } = spendableGp(/** @type {never} */ (actor)) < cost ? { paid: false, xp: null } : await pay(actor, { cost, rate, note: `${place.name}: ${event.name}` });
  if (!paid) return { ok: false, reason: "purse" };

  const roll = await new Roll(/** @type {string} */ (outcomes.formula)).evaluate();
  const total = roll.total + bonus + hidden;
  const [outcome, benefit] = [resultsAt(outcomes, total), resultsAt(benefits, total)];
  const gained = await creditExperience(/** @type {import("../lib/experience.mjs").ExperienceActor} */ (/** @type {unknown} */ (actor)), stated ?? awardAt(place.system.carousing.awards, total), { source: event.name });
  await tellTable({ actor, place, event, cost, xp, gained: gained?.amount ?? null, outcome: outcome.text, benefit: benefit.text, goods: [...outcome.goods, ...benefit.goods] });
  await postToJudges({
    rolls: [roll],
    content: renderRollCard({
      title: loc("judgeTitle"),
      subtitle: `${actor.name}: ${event.name}`,
      labels: { total: loc("figure") },
      sections: [{
        rows: [
          { name: loc("roll", { formula: outcomes.formula }), total: roll.total },
          { name: loc("bonus"), total: signed(bonus) },
          ...(toward.faction ? [{ name: loc("hidden", { name: toward.faction.name }), total: signed(hidden) }] : []),
          { name: loc("total"), total, emphasis: "neutral" },
        ],
      }],
      lines: [outcome.secret, benefit.secret].filter(Boolean),
      footnote: await turnOver(place, toward),
    }),
  });
  return { ok: true };
}

/**
 * The card every seat reads: the results in the tables' words, what was paid, banked and gained, and what may be taken.
 * @param {{actor: Actor.Stored, place: CarousePlace, event: CarouseEvent, cost: number, xp: number | null, gained: number | null, outcome: string, benefit: string, goods: {uuid: string, name: string}[]}} said
 */
async function tellTable({ actor, place, event, cost, xp, gained, outcome, benefit, goods }) {
  const rows = [{ name: loc("paid"), total: gpText(cost) }, ...(xp === null ? [] : [{ name: loc("banked"), total: xp, detail: loc("bankedCite") }]), ...(gained === null ? [] : [{ name: loc("gained"), total: gained }])];
  const spoils = /** @type {Spoils} */ ({ actorUuid: actor.uuid, goods: goods.map((g) => g.uuid), taken: [] });
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: { [MODULE_ID]: { [CARD_FLAG]: spoils } },
    content: renderRollCard({
      title: loc("title", { place: place.name }),
      subtitle: `${actor.name}: ${event.name}`,
      flavor: outcome,
      labels: { total: loc("figure") },
      sections: [{ rows }],
      lines: benefit ? [loc("benefit", { text: benefit })] : [],
      buttons: goods.map((g) => ({ action: TAKE, label: loc("take", { name: g.name }), icon: "fa-solid fa-hand", data: { goodsUuid: g.uuid } })),
    }),
  }));
}

/** @param {ChatMessage.Stored | undefined} message */
const spoilsOf = (message) => /** @type {Spoils | undefined} */ (/** @type {Record<string, unknown> | undefined} */ (message?.flags[MODULE_ID])?.[CARD_FLAG]);

/**
 * Give a card's item to its carouser, once.
 * @param {{messageId: string, uuid: string, requestUserId?: string | null}} ask
 * @returns {Promise<Answer>}
 */
async function takeHere({ messageId, uuid, requestUserId = null }) {
  const message = game.messages.get(messageId);
  const spoils = spoilsOf(message);
  if (!message || !spoils?.goods.includes(uuid) || spoils.taken.includes(uuid)) return { ok: false, reason: "taken" };
  const [actor, item] = await Promise.all([/** @type {Promise<Actor.Stored | null>} */ (read(spoils.actorUuid)), /** @type {Promise<Item.Stored | null>} */ (read(uuid))]);
  if (!actor || !item || !senderOwns(requestUserId, actor)) return { ok: false, reason: "gone" };
  // Marked first, so a second press while the item is made finds it taken.
  await message.update(/** @type {ChatMessage.UpdateData} */ ({ [`flags.${MODULE_ID}.${CARD_FLAG}.taken`]: [...spoils.taken, uuid] }));
  await actor.createEmbeddedDocuments("Item", [/** @type {Item.CreateData} */ (item.toObject())]);
  return { ok: true };
}

/**
 * Put an ask to the Judge's seat, and say why where it was refused.
 * @param {string} action
 * @param {object} ask
 * @param {(ask: never) => Promise<Answer>} here
 * @returns {Promise<boolean>} whether it was done
 */
async function put(action, ask, here) {
  const { ok, reason = "gone" } = /** @type {Answer} */ (await relayToGM(action, ask, /** @type {never} */ (here)));
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
  return ok;
}

/**
 * Carouse at a place.
 * @param {CarouseAsk} ask
 */
export const carouse = (ask) => put("carouse", ask, carouseHere);

registerHandler("carouse", (ask) => carouseHere(/** @type {CarouseAsk} */ (ask)));
registerHandler("carouseTake", (ask) => takeHere(/** @type {Parameters<typeof takeHere>[0]} */ (ask)));

/** Bind the cards' take buttons, which only a seat that owns the carouser keeps (called from the init hook). */
export function installCarousing() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const spoils = spoilsOf(/** @type {ChatMessage.Stored} */ (message));
    if (!spoils?.goods.length) return;
    const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (fromUuidSync(/** @type {`Actor.${string}`} */ (spoils.actorUuid))));
    for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (html.querySelectorAll(`[data-action="${TAKE}"]`))) {
      if (!actor?.isOwner) button.remove();
      else button.disabled = spoils.taken.includes(button.dataset["goodsUuid"] ?? "");
    }
    bindCardButtons(html, {
      [`[data-action="${TAKE}"]`]: { run: (button) => put("carouseTake", { messageId: message.id, uuid: button.dataset["goodsUuid"] ?? "" }, takeHere), spent: Boolean },
    });
  });
}
