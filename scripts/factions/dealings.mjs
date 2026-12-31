// @ts-check
/* global game, fromUuid, ChatMessage, Roll */
/**
 * What is done with an organisation from outside, on a Judge's seat whoever
 * presses: asking to join it, facing its throw, and selling it goods or paying
 * it to carry them. One organisation's acts run in turn. A player acts for a
 * character of their own, with the organisation's figures.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { countedParts, isThrownFor, listed, rowAt, shareOf, turnsAway } from "./dealings-logic.mjs";
import { mayCurate } from "./standing.mjs";
import { readFormations } from "../formation/formation-model.mjs";
import { grantGold } from "../henchmen/acks-adapter.mjs";
import { spendGold } from "../lib/spend-gold.mjs";
import { abilityMod, actorAlignment } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { apparentValueOf, stackCountOf } from "../lib/item-model.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { occupantRow } from "../lib/place.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { htmlText, stripSecrets } from "../lib/secrets.mjs";
import { registerHandler, relayToGM, senderOwns } from "../lib/sockets.mjs";
import { takeFromCount } from "../lib/storage-logic.mjs";
import { editedThrow, readEdit, savedChange } from "../lib/throw-dialog.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { gmIds, makeLoc } from "../lib/util.mjs";
import { daysUntil, spanSeconds } from "../lib/world-time.mjs";

/** @typedef {import("./dealings-logic.mjs").Dealings} Dealings */
/** @typedef {import("./dealings-logic.mjs").Applicant} Applicant */
/** @typedef {import("./dealings-logic.mjs").Facts} Facts */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdit} ThrowEdit */
/** @typedef {{uuid: string, title: string}} MemberRow */
/** @typedef {Actor.Stored & {system: Dealings & {members: MemberRow[]}}} Dealer an organisation, as its dealings use it */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{factionUuid: string, actorUuid: string, requestUserId?: string | null}} Asked */
/** @typedef {Asked & {fee?: number | null, days?: number | null}} JoinAsk the fee and the wait in days a Judge put in place of the organisation's own */
/** @typedef {Asked & {edit?: ThrowEdit | null}} FaceAsk */
/** @typedef {Asked & {index: number, itemUuid: string, count: number, worth?: number | null, percent?: number | null}} DealAsk `worth` and `percent` are a Judge's */

const DEALINGS_PREFIX = `${LANG_PREFIX}.dealings`;
const loc = makeLoc(DEALINGS_PREFIX);
const inTurn = keyedLanes();

/**
 * @template T
 * @param {string} uuid
 * @returns {Promise<T | null>}
 */
const read = async (uuid) => /** @type {T | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));

/**
 * An organisation's dealings and members as plain data, a copy.
 * @param {Dealer} faction
 */
export const storedDealings = (faction) => /** @type {{system: Dealings & {members: MemberRow[]}}} */ (/** @type {unknown} */ (faction.toObject())).system;

/**
 * @param {Dealer} faction
 * @param {object} patch
 */
export const writeDealings = (faction, patch) => faction.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: patch })));

const classOf = (/** @type {Actor.Stored | null | undefined} */ actor) => /** @type {{details?: {class?: string}} | undefined} */ (/** @type {unknown} */ (actor?.system))?.details?.class ?? "";

/**
 * What the dealings read off one person.
 * @param {Actor.Stored} actor
 * @returns {Facts}
 */
export function factsOf(actor) {
  const formations = /** @type {{members?: {actorId?: string}[]}[]} */ (Object.values(readFormations()));
  const party = formations.find(({ members }) => members?.some((one) => one.actorId === actor.id))?.members ?? [];
  const levels = actor.items.filter((item) => /** @type {string} */ (item.type) === "spell").map((item) => Number(/** @type {{lvl?: number}} */ (/** @type {unknown} */ (item.system)).lvl) || 0);
  return {
    alignment: actorAlignment(/** @type {never} */ (actor)) ?? "",
    classes: listed(classOf(actor)),
    party: party.flatMap(({ actorId = "" }) => {
      const one = game.actors.get(actorId);
      return one ? [{ name: classOf(one), alignment: actorAlignment(/** @type {never} */ (one)) ?? "" }] : [];
    }),
    ability: (key) => abilityMod(/** @type {never} */ (actor), key),
    spell: Math.max(0, ...levels),
    rank: (name) => abilityRank(/** @type {never} */ (actor), name),
  };
}

/** @type {(faction: Dealer, actor: Actor.Stored) => boolean} Whether a line of the organisation's turns this one away. */
export const isTurnedAway = (faction, actor) => storedDealings(faction).services.some((service) => turnsAway(service, factsOf(actor)));

/**
 * What one applicant's throw is made of, before any change by hand.
 * @param {Dealings} dealings
 * @param {Actor.Stored} actor
 * @param {Applicant} applicant
 */
export function throwParts({ joining }, actor, applicant) {
  const parts = countedParts(joining.parts, factsOf(actor), applicant);
  return { parts, modifier: parts.reduce((sum, { value }) => sum + value, 0), source: parts.filter(({ on }) => on).map(({ label, value }) => `${label} ${signed(value)}`).join(", ") };
}

/** @type {(faction: Dealer) => string} The name a saved change to this organisation's throw is kept under on the one who throws. */
export const joiningId = ({ id }) => `joining-${id}`;

/** @type {(uuid: string) => Promise<RollTable.Stored | null>} */
const tableAt = (uuid) => read(uuid);

/**
 * A table's rows, lowest first, as the outcomes name them.
 * @param {string} uuid
 */
export async function outcomeRows(uuid) {
  const results = /** @type {{name?: string, description?: string, range: [number, number]}[]} */ (/** @type {unknown} */ ([...((await tableAt(uuid))?.results ?? [])]));
  return results.toSorted((a, b) => a.range[0] - b.range[0]).map(({ name, description, range }) => ({ range, text: htmlText(stripSecrets([description, name].find(Boolean) ?? "")) }));
}

/**
 * World time once a wait written as dice has passed; null where none is written or the dice don't read.
 * @param {string} wait
 * @param {string} unit
 */
async function readyAfter(wait, unit) {
  if (!wait || !Roll.validate(wait)) return null;
  const { total } = await new Roll(wait).evaluate();
  return game.time.worldTime + (spanSeconds(total, unit) ?? 0);
}

/** What a card about a line players may not see adds, so that it goes to the Judges alone. */
const audienceOf = (/** @type {{hidden: boolean}} */ { hidden }) => (hidden ? { whisper: gmIds() } : {});

/**
 * Post a card, which says its line also where nothing was paid and nothing waits.
 * @param {Actor.Stored} actor
 * @param {{title: string, subtitle?: string, flavor?: string, lines?: string[]}} card
 * @param {{hidden: boolean}} about
 */
const tell = (actor, card, about) => ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: ChatMessage.getSpeaker({ actor }), content: renderRollCard({ ...card, bare: true }), ...audienceOf(about) }));

/**
 * Put someone on the members with the title a newcomer takes, and off the applicants.
 * @param {Dealer} faction
 * @param {Actor.Stored} actor
 */
async function admit(faction, actor) {
  const { applicants, members, joining } = storedDealings(faction);
  const row = { .../** @type {object} */ (occupantRow(actor)), title: joining.title };
  await writeDealings(faction, {
    applicants: applicants.filter(({ uuid }) => uuid !== actor.uuid),
    ...(members.some(({ uuid }) => uuid === actor.uuid) ? {} : { members: [...members, row] }),
  });
}

/**
 * One act of a character's with an organisation, after those before it. A player's is refused for a character not theirs.
 * @template {Asked} A
 * @param {A} ask
 * @param {(faction: Dealer, actor: Actor.Stored, judge: boolean) => Promise<Answer>} work
 * @returns {Promise<Answer>}
 */
async function act({ factionUuid, actorUuid, requestUserId = null }, work) {
  const [faction, actor] = [/** @type {Dealer | null} */ (await read(factionUuid)), /** @type {Actor.Stored | null} */ (await read(actorUuid))];
  if (!faction || !actor || !senderOwns(requestUserId, actor)) return { ok: false, reason: "gone" };
  return /** @type {Promise<Answer>} */ (inTurn(factionUuid, () => work(faction, actor, !requestUserId)));
}

/**
 * Why someone may not ask to join, or "". A Judge may bring in one the organisation turns away.
 * @param {Dealer} faction
 * @param {Actor.Stored} actor
 * @param {boolean} judge
 */
function askRefusal(faction, actor, judge) {
  const { joining, applicants, members } = storedDealings(faction);
  if (members.some(({ uuid }) => uuid === actor.uuid)) return "member";
  if (applicants.some(({ uuid }) => uuid === actor.uuid)) return "asked";
  if (judge) return "";
  if (joining.hidden) return "gone";
  return isTurnedAway(faction, actor) ? "turnedAway" : "";
}

/**
 * The fee and the day of an asking: a Judge's own, else the organisation's, its wait rolled.
 * @param {Dealings["joining"]} joining
 * @param {{fee?: number | null, days?: number | null}} put
 */
async function termsOf({ fee: own, wait, waitUnit }, { fee, days }) {
  if (typeof days === "number") return { fee: fee ?? own ?? 0, readyAt: game.time.worldTime + (spanSeconds(days, "day") ?? 0) };
  return { fee: fee ?? own ?? 0, readyAt: automationOn("automateJoining") ? await readyAfter(wait, waitUnit) : null };
}

/**
 * Ask to join, on a Judge's seat: the fee is paid and the wait rolled, and one with nothing left to wait for, face or have checked is in at once.
 * @param {JoinAsk} ask
 */
const askHere = (ask) => act(ask, async (faction, actor, judge) => {
  const { joining, applicants } = storedDealings(faction);
  const reason = askRefusal(faction, actor, judge);
  if (reason) return { ok: false, reason };
  const { fee, readyAt } = await termsOf(joining, judge ? ask : {});
  const coin = automationOn("automateDealings") && fee > 0;
  if (coin && !(await spendGold(/** @type {never} */ (actor), fee, loc("feeNote", { name: faction.name }), { chat: false, gate: false }))) return { ok: false, reason: "purse" };
  const auto = automationOn("automateJoining");
  const paid = fee ? loc(coin ? "card.paid" : "card.owes", { gp: gpText(fee) }) : "";
  const waits = readyAt === null ? "" : loc("card.waits", { days: daysUntil(readyAt) });
  // Who may ask is the Judge's to check, so a player's asking waits where it says anything.
  if (auto && !joining.wait && !isThrownFor(joining) && (judge || !joining.who)) {
    await admit(faction, actor);
    await tell(actor, { title: faction.name, subtitle: actor.name, flavor: loc("card.in", { name: actor.name }), lines: [paid].filter(Boolean) }, joining);
    return { ok: true };
  }
  await writeDealings(faction, { applicants: [...applicants, { uuid: actor.uuid, name: actor.name, paid: coin ? fee : null, gift: null, counted: [], readyAt, passed: false }] });
  await tell(actor, { title: faction.name, subtitle: actor.name, flavor: loc("card.asks", { name: actor.name }), lines: [paid, waits].filter(Boolean) }, joining);
  return { ok: true };
});

/**
 * What a throw's total leads to: the row of the table it falls on, or the target met or missed.
 * @param {Dealings["joining"]} joining
 * @param {number} total
 * @param {number | null} target
 * @returns {Promise<{does: string, text: string, wait: string, waitUnit: string}>}
 */
async function verdict({ tableUuid, outcomes }, total, target) {
  if (!tableUuid) {
    const met = target !== null && total >= target;
    return { does: met ? "admit" : "refuse", text: loc(met ? "met" : "missed"), wait: "", waitUnit: "day" };
  }
  const rows = await outcomeRows(tableUuid);
  const at = rowAt(rows.map(({ range }) => range), total);
  const { does = "", wait = "", waitUnit = "day" } = outcomes.find((one) => one.at === at) ?? {};
  return { does, text: rows[at - 1]?.text ?? "", wait, waitUnit };
}

/**
 * Put what the throw led to on the organisation, and say it.
 * @param {Dealer} faction
 * @param {Actor.Stored} actor
 * @param {{does: string, wait: string, waitUnit: string}} led
 * @returns {Promise<string>} the card's line
 */
async function settle(faction, actor, { does, wait, waitUnit }) {
  const { applicants } = storedDealings(faction);
  if (does === "admit") await admit(faction, actor);
  if (does === "refuse") await writeDealings(faction, { applicants: applicants.filter(({ uuid }) => uuid !== actor.uuid) });
  if (does === "wait") {
    const readyAt = await readyAfter(wait, waitUnit);
    await writeDealings(faction, { applicants: applicants.map((one) => (one.uuid === actor.uuid ? { ...one, passed: true, readyAt } : one)) });
  }
  return does ? loc(`led.${does}`, { name: actor.name }) : "";
}

/** @type {Record<string, "success" | "failure" | undefined>} How a card marks what a throw led to. */
const VERDICTS = { admit: "success", wait: "success", refuse: "failure" };

/**
 * Face an organisation's throw, on a Judge's seat.
 * @param {FaceAsk} ask
 */
const faceHere = (ask) => act(ask, async (faction, actor, judge) => {
  const dealings = storedDealings(faction);
  const { joining, applicants } = dealings;
  const applicant = applicants.find(({ uuid }) => uuid === actor.uuid);
  if (!applicant || applicant.passed || !isThrownFor(joining)) return { ok: false, reason: "gone" };
  if (!judge && (applicant.readyAt ?? 0) > game.time.worldTime) return { ok: false, reason: "early" };
  const formula = [joining.dice, (await tableAt(joining.tableUuid))?.formula].find(Boolean) ?? "";
  if (!formula || !Roll.validate(formula)) return { ok: false, reason: "dice" };
  const { parts, modifier } = throwParts(dealings, actor, applicant);
  const { asked, target, changed } = editedThrow({ modifier, target: joining.tableUuid ? null : joining.target }, readEdit(ask.edit), savedChange(actor, joiningId(faction)));
  const counted = parts.filter(({ on }) => on);
  const { roll, total } = await rollThrow({ formula, parts: counted, asked });
  const led = await verdict(joining, total, target);
  const line = await settle(faction, actor, led);
  const left = parts.filter(({ on }) => !on).map(({ label }) => label);
  await postInChatMode(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor }),
    rolls: [roll], ...audienceOf(joining),
    content: renderRollCard({
      title: faction.name, subtitle: joining.call || loc("face"),
      sections: [{ rows: [{ name: actor.name, total, ...(target === null ? {} : { target }), detail: counted.map(({ label, value }) => `${label} ${signed(value)}`).join(", "), changed, outcome: led.text, emphasis: VERDICTS[led.does] ?? "neutral" }] }],
      lines: [line, left.length ? loc("card.notCounted", { parts: left.join(", ") }) : "", joining.page].filter(Boolean),
    }),
  }));
  return { ok: true };
});

/**
 * Take sold goods from their owner, before any coin moves, so a second press finds them gone.
 * @param {{delete: () => Promise<unknown>}} item
 * @param {number} count
 * @param {number} held
 */
const handOver = (item, count, held) => (count >= held ? item.delete() : takeFromCount(/** @type {never} */ (item), count));

/**
 * Sell an organisation goods, or pay it to carry them, on a Judge's seat. Goods it carries stay with their owner until a Judge moves them.
 * @param {DealAsk} ask
 */
const dealHere = (ask) => act(ask, async (faction, actor, judge) => {
  const service = storedDealings(faction).services.find(({ does, hidden }, index) => index === ask.index && (does === "buy" || does === "carry") && (judge || !hidden));
  const item = actor.items.find(({ uuid }) => uuid === ask.itemUuid);
  if (!item || !service) return { ok: false, reason: "gone" };
  if (!judge && isTurnedAway(faction, actor)) return { ok: false, reason: "turnedAway" };
  const held = stackCountOf(/** @type {never} */ (item)) ?? 1;
  const count = Math.min(held, Math.max(1, Math.trunc(ask.count) || 1));
  const { worth = null, percent: share = null } = judge ? ask : {};
  const each = worth ?? worthOf(/** @type {never} */ (item));
  const percent = share ?? service.percent;
  if (each === null || percent === null) return { ok: false, reason: "worth" };
  const gp = shareOf(each * count, percent);
  const moves = automationOn("automateDealings");
  if (moves && service.does === "carry" && !(await spendGold(/** @type {never} */ (actor), gp, service.text, { chat: false, gate: false }))) return { ok: false, reason: "purse" };
  if (moves && service.does === "buy") {
    await handOver(item, count, held);
    await grantGold(/** @type {never} */ (actor), gp, { gate: false });
  }
  await tell(actor, {
    title: faction.name, subtitle: service.text,
    flavor: loc(`card.${service.does}`, { name: actor.name, count, item: item.name, gp: gpText(gp) }),
    lines: [loc("card.share", { percent, worth: gpText(each * count) }), moves ? "" : loc("card.byHand"), service.page].filter(Boolean),
  }, service);
  return { ok: true };
});

/**
 * What one of an item is worth: what it is known to be worth, else its price. Null where it has neither.
 * @param {Item.Stored} item
 */
export const worthOf = (item) => apparentValueOf(/** @type {never} */ (item)) ?? (Number(/** @type {{cost?: number}} */ (/** @type {unknown} */ (item.system)).cost) || null);

/**
 * Put an ask to the Judge's seat, and say why where it was refused.
 * @template {Asked} A
 * @param {string} action
 * @param {A} ask
 * @param {(ask: A) => Promise<Answer>} here
 */
async function put(action, ask, here) {
  const { ok, reason = "gone" } = /** @type {Answer} */ (await relayToGM(action, ask, /** @type {never} */ (here)));
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
  return ok;
}

export const askToJoin = (/** @type {JoinAsk} */ ask) => put("factionAsk", ask, askHere);
export const faceThrow = (/** @type {FaceAsk} */ ask) => put("factionFace", ask, faceHere);
export const deal = (/** @type {DealAsk} */ ask) => put("factionDeal", ask, dealHere);

/**
 * Take someone in by hand, whatever stands in their way.
 * @param {Dealer} faction
 * @param {Actor.Stored} actor
 */
export async function takeIn(faction, actor) {
  if (mayCurate(faction)) await inTurn(faction.uuid, () => admit(faction, actor));
}

registerHandler("factionAsk", (ask) => askHere(/** @type {JoinAsk} */ (ask)));
registerHandler("factionFace", (ask) => faceHere(/** @type {FaceAsk} */ (ask)));
registerHandler("factionDeal", (ask) => dealHere(/** @type {DealAsk} */ (ask)));
