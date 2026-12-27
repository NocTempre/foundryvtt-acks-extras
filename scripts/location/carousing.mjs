// @ts-check
/* global game, ChatMessage, Hooks, Roll, fromUuid, fromUuidSync */
/**
 * A place's two menus, its carousing and its lodging: a paid offer, one throw, an
 * outcome and a benefit read off two RollTables by the same total. The throw adds
 * the offer's bonus and the hidden standing the place's faction holds toward the
 * party, so it runs on a Judge's seat whoever presses: the table's card gives the
 * results, and the Judges' card the figures. The cost is banked in the player's
 * reserve (RR 311) where its rate is imported. A menu with no outcome table, an
 * ordinary inn's, only takes the money, and banks none: a bed is a benefit.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { legacyRates, playerOf, recordLegacy } from "../classes/legacy.mjs";
import { classesSets } from "../classes/rules.mjs";
import { addStanding, addTonight, tonightFor, turnStanding } from "../factions/ledger.mjs";
import { movedOf } from "../factions/night-logic.mjs";
import { isFaction, standingFor, subjectsOfActor } from "../factions/standing.mjs";
import { spendGold } from "../henchmen/acks-adapter.mjs";
import { isRollTable } from "../lib/document-socket.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { spendableGp } from "../lib/money.mjs";
import { creditExperience } from "../lib/experience.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { registerHandler, relayToGM, senderOwns } from "../lib/sockets.mjs";
import { makeLoc } from "../lib/util.mjs";
import { automationOn } from "../lib/automations.mjs";
import { HOW } from "./fire/fields.mjs";
import { burn, isShut } from "./fire/acts.mjs";
import { MENUS, lodgeStay } from "./menus.mjs";
import { resultsAt } from "./table-result.mjs";

/** @typedef {{id: string, name: string, cost: number, bonus: number, uuid: string}} CarouseEvent an offer; `uuid` is the person or item it is about */
/** @typedef {import("./menus.mjs").MenuKey} MenuKey */
/** @typedef {{id: string, total: number, xp: number, burns: boolean, standing: number}} CarouseAward what a total does beside its words: experience, a fire, and a change of the hidden standing */
/** @typedef {{events: CarouseEvent[], awards: CarouseAward[], outcomeUuid: string, benefitUuid: string, factionUuid: string, turns: boolean, burnsUuid: string}} Carousing `burnsUuid` is the place its fires burn, blank for its own */
/** @typedef {import("./fire/fields.mjs").FirePlace & {system: Record<MenuKey, Carousing>}} CarousePlace */
/** @typedef {import("../factions/ledger.mjs").Ledger} Ledger */
/** @typedef {{cost?: number, bonus?: number, hidden?: number, rate?: number, xp?: number, open?: boolean}} CarouseEdit the figures a press changed; `open` carouses at a place a fire has shut */
/** @typedef {{placeUuid: string, menu: MenuKey, eventId: string, actorUuid: string, edit: CarouseEdit, requestUserId?: string | null}} CarouseAsk */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{actorUuid: string, goods: string[], taken: string[]}} Spoils what a card hands out, and what of it is taken */

const CARD_FLAG = "carousing";
const TAKE = "acksExtrasCarouseTake";
const CAROUSING_PREFIX = `${LANG_PREFIX}.carousing`;
const loc = makeLoc(CAROUSING_PREFIX);
const LODGING_PREFIX = `${LANG_PREFIX}.lodging`;
const lodging = makeLoc(LODGING_PREFIX);

/** @type {Record<MenuKey, typeof loc>} The words that differ between the two menus: `title`, `judgeTitle` and `turnedReason`. */
const WORDS = { carousing: loc, lodging };

/**
 * A document by uuid, or null.
 * @template T
 * @param {string} uuid
 * @returns {Promise<T | null>}
 */
const read = async (uuid) => /** @type {T | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));

/** @type {(uuid: string) => Promise<RollTable.Stored | null>} The table a menu links, or null where the link holds none. */
const tableOf = async (uuid) => {
  const doc = /** @type {RollTable.Stored | null} */ (await read(uuid));
  return doc && isRollTable(doc) ? doc : null;
};

/**
 * The side a carouser stands for, and the hidden standing the place's faction holds toward it: where a night turns the deeds over, as it stood at the night's first roll.
 * @param {Carousing} carousing
 * @param {Actor.Stored} actor
 * @param {MenuKey} menu
 */
export async function hiddenToward({ factionUuid, turns }, actor, menu) {
  const found = /** @type {Ledger | null} */ (await read(factionUuid));
  const faction = isFaction(found) ? found : null;
  const subjects = /** @type {{partyUuid?: string}} */ (subjectsOfActor(actor));
  const who = `${menu} ${actor.uuid}`;
  const tonight = faction && turns ? tonightFor(faction, { subjects, who }) : [];
  const hidden = faction ? standingFor(faction, subjects, { hidden: true }) - movedOf(tonight) : 0;
  const own = [...(subjects.partyUuid ? [{ scope: "party", uuid: subjects.partyUuid }] : []), { scope: "character", uuid: actor.uuid }];
  return { faction, subjects, hidden, who, own, again: tonight.length > 0 };
}

/** The imported share of the cost that is banked, in percent, or null. */
export const bankedRate = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (classesSets["experience"])
  .command(() => /** @type {{reserve: number | null}} */ (legacyRates()).reserve);

/**
 * What a total does beside its words, read at the nearest end where the total falls outside the list.
 * @param {CarouseAward[]} awards
 * @param {number} total
 */
function awardAt(awards, total) {
  const totals = awards.map((row) => row.total);
  const at = Math.min(Math.max(total, Math.min(...totals)), Math.max(...totals));
  return awards.find((row) => row.total === at) ?? null;
}

/**
 * Take the cost, banked in the player's reserve where a rate stands.
 * @param {Actor.Stored} actor
 * @param {{cost: number, rate: number | null, note: string}} what
 * @returns {Promise<{paid: boolean, xp: number | null}>}
 */
async function pay(actor, { cost, rate, note }) {
  if (!cost) return { paid: true, xp: null };
  const paid = await spendGold(/** @type {never} */ (actor), cost, note, { chat: false, gate: false });
  if (!paid || !rate || rate < 0 || !playerOf(actor)) return { paid, xp: null };
  // The purse pays the whole price; the reserve counts whole gold pieces of it.
  const entry = /** @type {{xp: number} | null | undefined} */ (await recordLegacy(actor, { kind: "reserve", gp: cost, note, rate }));
  return { paid, xp: entry?.xp ?? null };
}

/**
 * The place, menu, offer and carouser of an ask, and the menu's tables; or why it is refused.
 * @param {CarouseAsk} ask
 */
async function askedOf({ placeUuid, menu, eventId, actorUuid, edit, requestUserId = null }) {
  const place = /** @type {CarousePlace | null} */ (await read(placeUuid));
  const actor = /** @type {Actor.Stored | null} */ (await read(actorUuid));
  const offers = MENUS.includes(menu) ? place?.system[menu] : undefined;
  const event = offers?.events.find((row) => row.id === eventId);
  if (!place || !actor || !offers || !event || !senderOwns(requestUserId, actor)) return "gone";
  if (isShut(place) && (requestUserId || !edit.open)) return "shut";
  const outcomes = await tableOf(offers.outcomeUuid);
  const benefits = await tableOf(offers.benefitUuid);
  return offers.outcomeUuid && !outcomes?.results.contents.length ? "noTable" : { place, actor, offers, event, outcomes, benefits };
}

/**
 * The figures of a carouse: the event's, as the press changed them. A player's
 * press states nothing of what only a Judge is shown.
 * @param {CarouseAsk} ask
 * @param {CarouseEvent} event
 * @param {number} standing the hidden standing
 * @param {boolean} rolled whether the menu is rolled for; one that is not banks nothing by itself
 */
async function figuresOf({ edit, requestUserId = null }, event, standing, rolled) {
  const imported = rolled ? /** @type {number | null | undefined} */ (await bankedRate()) ?? null : null;
  const { hidden = standing, rate = imported, xp: stated = null } = requestUserId ? {} : edit;
  return { cost: Math.max(0, edit.cost ?? event.cost), bonus: edit.bonus ?? event.bonus, hidden, rate, stated };
}

/**
 * Turn the hidden deeds of a side over, where the menu says a night does.
 * @param {string} reason
 * @param {Carousing} offers
 * @param {Awaited<ReturnType<typeof hiddenToward>>} toward
 * @returns {Promise<string>} the Judges' line about it, blank where nothing turned
 */
async function turnOver(reason, { turns }, { faction, subjects, who, own, again }) {
  if (!faction || !turns) return "";
  const was = await turnStanding(faction, { subjects, reason, who, own });
  if (again) return loc("turnedAlready");
  return was ? loc("turned", { was: signed(was), now: signed(-was) }) : "";
}

/**
 * Do what a total calls for: change the side's hidden standing, and set a place on fire.
 * @param {CarousePlace} place
 * @param {MenuKey} menu
 * @param {Awaited<ReturnType<typeof hiddenToward>>} toward
 * @param {CarouseAward} award
 */
async function follow(place, menu, { faction, own: [subject] }, { standing, burns }) {
  if (standing && faction && subject) await (place.system[menu].turns ? addTonight : addStanding)(faction, { subject, value: standing, reason: WORDS[menu]("turnedReason", { place: place.name }), source: "deed", hidden: true });
  if (!burns || !automationOn("automateFireCarouse")) return;
  const burnt = /** @type {CarousePlace | null} */ (await read(place.system[menu].burnsUuid)) ?? place;
  await burn(burnt, HOW.carouse);
}

/**
 * Take an offer, on a Judge's seat: pay, and where the menu is rolled for, throw, tell and record what came of it.
 * @param {CarouseAsk} ask
 * @returns {Promise<Answer>}
 */
async function carouseHere(ask) {
  const asked = await askedOf(ask);
  if (typeof asked === "string") return { ok: false, reason: asked };
  const { place, actor, offers, event, outcomes } = asked;
  const toward = await hiddenToward(offers, actor, ask.menu);
  const figures = await figuresOf(ask, event, toward.hidden, outcomes !== null);
  const { cost, rate } = figures;
  const { paid, xp } = spendableGp(/** @type {never} */ (actor)) < cost ? { paid: false, xp: null } : await pay(actor, { cost, rate, note: `${place.name}: ${event.name}` });
  if (!paid) return { ok: false, reason: "purse" };
  const bill = { menu: ask.menu, actor, place, event, cost, xp };
  if (outcomes) await throwFor({ ...asked, outcomes }, bill, toward, figures);
  else {
    await tellTable({ ...bill, gained: null, outcome: "", benefit: "", goods: [] });
    await lodgeStay({ actor, place, event, lines: [] });
  }
  return { ok: true };
}

/**
 * Throw for an offer that is paid, post both cards, write the stay down and do what the total calls for.
 * @param {{offers: Carousing, outcomes: RollTable.Stored, benefits: RollTable.Stored | null}} from
 * @param {Bill} bill
 * @param {Awaited<ReturnType<typeof hiddenToward>>} toward
 * @param {Awaited<ReturnType<typeof figuresOf>>} figures
 */
async function throwFor({ offers, outcomes, benefits }, bill, toward, { bonus, hidden, stated }) {
  const { menu, actor, place, event } = bill;
  const words = WORDS[menu];
  const roll = await new Roll(/** @type {string} */ (outcomes.formula)).evaluate();
  const total = roll.total + bonus + hidden;
  const [outcome, benefit] = [resultsAt(outcomes, total), resultsAt(benefits, total)];
  const goods = [...outcome.goods, ...benefit.goods];
  const award = awardAt(offers.awards, total);
  const gained = await creditExperience(/** @type {import("../lib/experience.mjs").ExperienceActor} */ (/** @type {unknown} */ (actor)), stated ?? award?.xp ?? 0, { source: event.name });
  await tellTable({ ...bill, gained: gained?.amount ?? null, outcome: outcome.text, benefit: benefit.text, goods });
  await postToJudges({
    rolls: [roll],
    content: renderRollCard({
      title: words("judgeTitle"),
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
      footnote: await turnOver(words("turnedReason", { place: place.name }), offers, toward),
    }),
  });
  if (award) await follow(place, menu, toward, award);
  await lodgeStay({ actor, place, event, lines: [outcome.text, benefit.text ? loc("benefit", { text: benefit.text }) : "", ...goods.map(({ name }) => loc("benefit", { text: name }))] });
}

/** @typedef {{menu: MenuKey, actor: Actor.Stored, place: CarousePlace, event: CarouseEvent, cost: number, xp: number | null}} Bill what was taken, by whom, and what it cost and banked */

/**
 * The card every seat reads: the results in the tables' words, what was paid, banked and gained, and what may be taken.
 * @param {Bill & {gained: number | null, outcome: string, benefit: string, goods: {uuid: string, name: string}[]}} said
 */
async function tellTable({ menu, actor, place, event, cost, xp, gained, outcome, benefit, goods }) {
  const rows = [{ name: loc("paid"), total: gpText(cost) }, ...(xp === null ? [] : [{ name: loc("banked"), total: xp, detail: loc("bankedCite") }]), ...(gained === null ? [] : [{ name: loc("gained"), total: gained }])];
  const spoils = /** @type {Spoils} */ ({ actorUuid: actor.uuid, goods: goods.map((g) => g.uuid), taken: [] });
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: { [MODULE_ID]: { [CARD_FLAG]: spoils } },
    content: renderRollCard({
      title: WORDS[menu]("title", { place: place.name }),
      subtitle: `${actor.name}: ${event.name}`,
      flavor: outcome,
      labels: { total: loc("figure") },
      sections: [{ rows }],
      lines: benefit ? [loc("benefit", { text: benefit })] : [],
      buttons: goods.map((g) => ({ action: TAKE, label: loc("take", { name: g.name }), icon: "fa-solid fa-hand", data: { goodsUuid: g.uuid } })),
    }),
  }));
}

/** One card's takes run one after another, so an item asked for twice at once is given once. */
const takes = keyedLanes();

/** @param {ChatMessage.Stored | undefined} message */
const spoilsOf = (message) => /** @type {Spoils | undefined} */ (/** @type {Record<string, unknown> | undefined} */ (message?.flags[MODULE_ID])?.[CARD_FLAG]);

/** @typedef {{messageId: string, uuid: string, requestUserId?: string | null}} TakeAsk */

/** One place's rolls run one after another, so two pressed at once turn the deeds over once. */
const rolls = keyedLanes();

/** @type {(ask: CarouseAsk) => Promise<Answer>} */
const carouseInTurn = (ask) => rolls(ask.placeUuid, carouseHere, ask);

/** @type {(ask: TakeAsk) => Promise<Answer>} */
const takeHere = (ask) => takes(ask.messageId, takeOnce, ask);

/**
 * Give a card's item to its carouser, once.
 * @param {TakeAsk} ask
 * @returns {Promise<Answer>}
 */
async function takeOnce({ messageId, uuid, requestUserId = null }) {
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
 * Take an offer of a place's menu.
 * @param {CarouseAsk} ask
 */
export const carouse = (ask) => put("carouse", ask, carouseInTurn);

registerHandler("carouse", (ask) => carouseInTurn(/** @type {CarouseAsk} */ (ask)));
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
