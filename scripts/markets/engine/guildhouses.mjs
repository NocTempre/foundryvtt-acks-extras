// @ts-check
/**
 * A venturer's guildhouse at a market (RR p. 43): what it is worth, which
 * adds to the investments its owner can look after, and the monopoly it may
 * hold, whose monthly revenue waits here until it is collected. The followers
 * it draws are rolled on a card, for the Judge to bring in.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { abilitiesNamed } from "../../lib/capabilities.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { monthSeconds, sizeOf } from "./capital.mjs";
import { err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { monopolyRate } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { traderIn } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {{id: string, actorUuid: string, worthCp: number, monopoly: boolean, sharePct: number | null, nextDueTime: number, accruedCp: number}} Guildhouse
 */

const GUILD_PREFIX = `${LANG}.guildhouse`;
const loc = makeLoc(GUILD_PREFIX);
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** The cookbook ids of the class powers that found a guildhouse and seize a monopoly from it. */
const GUILD_POWER = "Guildhouse";
const MONOPOLY_POWER = "Monopoly Power";

/** @type {(actor: unknown, power: string) => boolean} */
const has = (actor, power) => abilitiesNamed(/** @type {Actor.Implementation} */ (actor), power).length > 0;

/**
 * Whether the character's class founds guildhouses.
 * @param {unknown} actor
 * @returns {boolean}
 */
export const mayFound = (actor) => has(actor, GUILD_POWER);

/** @type {(location: unknown) => Guildhouse[]} */
export const guildhousesOf = (location) => {
  const { system } = /** @type {{system?: {market?: {goods?: {guildhouses?: Guildhouse[]}} | null}}} */ (location);
  return foundry.utils.deepClone([...system?.market?.goods?.guildhouses ?? []]);
};

/** @type {(guildhouses: Guildhouse[]) => Record<string, unknown>} */
const guildhousesNow = (guildhouses) => ({ "system.market.goods.guildhouses": guildhouses });

/** @type {(actorUuid: string, note: string, gp: number) => LogRow} */
const row = (actorUuid, note, gp) => ({ time: now(), type: "guildhouse", note, actorUuid, gp });

/**
 * What a monopoly brings its holder in a month, in coppers: the settlement's families at the printed rate, split
 * evenly among those who hold one here unless a share is typed.
 * @param {unknown} location
 * @param {Guildhouse} house
 * @returns {number}
 */
export function monopolyCp(location, { monopoly, sharePct }) {
  if (!monopoly) return 0;
  const holders = guildhousesOf(location).filter((held) => held.monopoly).length;
  return Math.round(((monopolyRate() ?? 0) * sizeOf(location).families * (sharePct ?? 100 / holders)));
}

/** @type {(actor: import("./caster-market.mjs").Person) => import("../../lib/market-queue.mjs").Refusal | null} the rule against a character who may found no guildhouse */
export const foundRule = (actor) => (mayFound(actor) ? null : err("noGuildPower", { name: actor.name }));

/** @type {(actor: import("./caster-market.mjs").Person) => import("../../lib/market-queue.mjs").Refusal | null} the rule against a character who may seize no monopoly */
export const monopolyRule = (actor) => (has(actor, MONOPOLY_POWER) ? null : err("noMonopolyPower", { name: actor.name }));

/**
 * Buy a guildhouse, or put more into the one held here. The Judge may record one already owned.
 * @param {MarketTurn<Request & {actorUuid: string, gp: number, owned?: boolean}>} turn
 * @returns {Promise<Answer>}
 */
async function writeFound({ location, request: { actorUuid, gp, owned = false, requestUserId = null }, save }) {
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const judge = judgeDeclares(requestUserId);
  const cp = Math.round(gp * 100);
  const barred = unlessPassed(location, foundRule(person));
  if (barred) return barred;
  if (cp < 1) return err("noWorth");
  const free = owned && judge;
  const paid = free || await adapter.spendGold(/** @type {never} */ (person), cp / 100, loc("reason"), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.actorUuid === person.uuid);
  if (held) held.worthCp += cp;
  else houses.push({ id: foundry.utils.randomID(), actorUuid: person.uuid, worthCp: cp, monopoly: false, sharePct: null, nextDueTime: 0, accruedCp: 0 });
  const worth = (held?.worthCp ?? cp) / 100;
  await save(guildhousesNow(houses), [row(person.uuid, `${person.name}: guildhouse worth ${worth}gp`, free ? 0 : -cp / 100)]);
  await postCard(location, person, `<strong>${loc("founded", { name: esc(person.name), gp: gpText(worth) })}</strong>`);
  return { ok: true };
}

/**
 * What the Judge types over a guildhouse's own figures; a worth of nothing takes it off the list.
 * @param {MarketTurn<Request & {id: string, worthGp: number, sharePct: number | null}>} turn
 * @returns {Promise<Answer>}
 */
async function writeEdit({ location, request: { id, worthGp, sharePct, requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held) return err("noGuildhouse");
  Object.assign(held, { worthCp: Math.max(0, Math.round(worthGp * 100)), sharePct });
  await save(guildhousesNow(houses.filter(({ worthCp }) => worthCp > 0)), [row(held.actorUuid, `guildhouse worth ${worthGp}gp by the Judge`, 0)]);
  return { ok: true };
}

/**
 * Seize the settlement's monopoly from a guildhouse, or give it up.
 * @param {MarketTurn<Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeMonopoly({ location, request: { id, requestUserId = null }, save }) {
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held) return err("noGuildhouse");
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  if (!held.monopoly) {
    if (monopolyRate() === null) return /** @type {Answer} */ (printedError("monopolyProse"));
    const barred = unlessPassed(location, monopolyRule(person));
    if (barred) return barred;
  }
  Object.assign(held, { monopoly: !held.monopoly, nextDueTime: now() + monthSeconds() });
  await save(guildhousesNow(houses), [row(person.uuid, `${person.name}: monopoly ${held.monopoly ? "seized" : "given up"}`, 0)]);
  await postCard(location, person, `<strong>${loc(held.monopoly ? "seized" : "released", { name: esc(person.name), market: esc(location.name) })}</strong>`);
  return { ok: true };
}

/**
 * Collect the monopoly's revenue.
 * @param {MarketTurn<Request & {id: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeCollect({ location, request: { id, requestUserId = null }, save }) {
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held?.accruedCp) return err("nothingToCollect");
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  const gp = held.accruedCp / 100;
  const got = await adapter.grantGold(/** @type {never} */ (person), gp, /** @type {never} */ ({ from: location, at: location, allowMint: true, within: location, judge: judgeDeclares(requestUserId) }));
  if (!got) return err("payoutRefused");
  held.accruedCp = 0;
  await save(guildhousesNow(houses), [row(person.uuid, `${person.name}: collected ${gp}gp of monopoly revenue`, gp)]);
  await postCard(location, person, `<strong>${loc("collected", { name: esc(person.name), gp: gpText(gp) })}</strong>`);
  return { ok: true };
}

/**
 * Roll the followers a guildhouse draws and the weeks they take to come.
 * @param {Market} location
 * @param {Guildhouse} house
 * @param {{followers: string, weeks: string}} dice
 */
export async function rollGuildFollowers(location, { actorUuid }, { followers, weeks }) {
  const [came, wait] = await Promise.all([new Roll(followers).evaluate(), new Roll(weeks).evaluate()]);
  const name = /** @type {{name?: string} | null} */ (fromUuidSync(actorUuid))?.name ?? "";
  const line = loc("drawn", { name: esc(name), n: came.total, weeks: wait.total });
  await postToJudges({ content: `<strong>${line}</strong><br>${loc("drawnHow", { followers: `${came.formula} = ${came.total}`, weeks: `${wait.formula} = ${wait.total}` })}`, rolls: [came, wait], speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (location) }) });
}

/**
 * Lay up each monopoly's revenue for the months that have passed.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many were settled
 */
export async function settleGuildhouses(location, t) {
  const month = monthSeconds();
  const houses = guildhousesOf(location);
  const due = month > 0 && monopolyRate() !== null ? houses.filter(({ monopoly, nextDueTime }) => monopoly && nextDueTime <= t) : [];
  if (!due.length) return 0;
  for (const held of due) {
    const months = Math.floor((t - held.nextDueTime) / month) + 1;
    held.nextDueTime += months * month;
    held.accruedCp += months * monopolyCp(location, held);
  }
  await writeInTurn(location, guildhousesNow(houses));
  return due.length;
}

defineActs({
  "marketsGuildhouse.found": { rules: TRADE, writes: traderIn("actorUuid"), run: writeFound },
  "marketsGuildhouse.edit": { rules: TRADE, run: writeEdit },
  "marketsGuildhouse.monopoly": { rules: TRADE, writes: rowOwner(guildhousesOf, ({ actorUuid }) => actorUuid), run: writeMonopoly },
  "marketsGuildhouse.collect": { rules: TRADE, writes: rowOwner(guildhousesOf, ({ actorUuid }) => actorUuid), run: writeCollect },
});

/** Ask for a guildhouse's act (`found`, `edit`, `monopoly`, `collect`) from any seat. */
export const performGuildhouse = pressOf("marketsGuildhouse");
