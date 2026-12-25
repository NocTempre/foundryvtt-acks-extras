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
import { hasCapability } from "../../lib/capabilities.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { monthSeconds, sizeOf } from "./capital.mjs";
import { err, logged, marketWriter, personHere } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { monopolyRate } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";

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
const GUILD_POWER = "def.power.guildhouse";
const MONOPOLY_POWER = "def.power.monopolyPower";

/** @type {(actor: unknown, power: string) => boolean} */
const has = (actor, power) => hasCapability(/** @type {Actor.Implementation} */ (actor), power);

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

/** @type {(location: Market, rows: Guildhouse[], log: LogRow[]) => Promise<unknown>} */
const save = (location, rows, log) => location.update({ "system.market.goods.guildhouses": rows, ...logged(location, log) });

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

/**
 * Buy a guildhouse, or put more into the one held here. The Judge may record one already owned.
 * @param {Market} location
 * @param {Request & {actorUuid: string, gp: number, owned?: boolean}} request
 * @returns {Promise<Answer>}
 */
async function writeFound(location, { actorUuid, gp, owned = false, requestUserId = null }) {
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const judge = judgeDeclares(requestUserId);
  const cp = Math.round(gp * 100);
  if (!judge && !mayFound(person)) return err("noGuildPower", { name: person.name });
  if (cp < 1) return err("noWorth");
  const free = owned && judge;
  const paid = free || await adapter.spendGold(/** @type {never} */ (person), cp / 100, loc("reason"), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.actorUuid === person.uuid);
  if (held) held.worthCp += cp;
  else houses.push({ id: foundry.utils.randomID(), actorUuid: person.uuid, worthCp: cp, monopoly: false, sharePct: null, nextDueTime: 0, accruedCp: 0 });
  const worth = (held?.worthCp ?? cp) / 100;
  await save(location, houses, [row(person.uuid, `${person.name}: guildhouse worth ${worth}gp`, free ? 0 : -cp / 100)]);
  await postCard(location, person, `<strong>${loc("founded", { name: esc(person.name), gp: gpText(worth) })}</strong>`);
  return { ok: true };
}

/**
 * What the Judge types over a guildhouse's own figures; a worth of nothing takes it off the list.
 * @param {Market} location
 * @param {Request & {id: string, worthGp: number, sharePct: number | null}} request
 * @returns {Promise<Answer>}
 */
async function writeEdit(location, { id, worthGp, sharePct, requestUserId = null }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held) return err("noGuildhouse");
  Object.assign(held, { worthCp: Math.max(0, Math.round(worthGp * 100)), sharePct });
  await save(location, houses.filter(({ worthCp }) => worthCp > 0), [row(held.actorUuid, `guildhouse worth ${worthGp}gp by the Judge`, 0)]);
  return { ok: true };
}

/**
 * Seize the settlement's monopoly from a guildhouse, or give it up.
 * @param {Market} location
 * @param {Request & {id: string}} request
 * @returns {Promise<Answer>}
 */
async function writeMonopoly(location, { id, requestUserId = null }) {
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held) return err("noGuildhouse");
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  if (!held.monopoly) {
    if (monopolyRate() === null) return /** @type {Answer} */ (printedError("monopolyProse"));
    if (!judgeDeclares(requestUserId) && !has(person, MONOPOLY_POWER)) return err("noMonopolyPower", { name: person.name });
  }
  Object.assign(held, { monopoly: !held.monopoly, nextDueTime: now() + monthSeconds() });
  await save(location, houses, [row(person.uuid, `${person.name}: monopoly ${held.monopoly ? "seized" : "given up"}`, 0)]);
  await postCard(location, person, `<strong>${loc(held.monopoly ? "seized" : "released", { name: esc(person.name), market: esc(location.name) })}</strong>`);
  return { ok: true };
}

/**
 * Collect the monopoly's revenue.
 * @param {Market} location
 * @param {Request & {id: string}} request
 * @returns {Promise<Answer>}
 */
async function writeCollect(location, { id, requestUserId = null }) {
  const houses = guildhousesOf(location);
  const held = houses.find((house) => house.id === id);
  if (!held?.accruedCp) return err("nothingToCollect");
  const { person, refusal } = await personHere(location, held.actorUuid, requestUserId);
  if (!person) return refusal;
  const gp = held.accruedCp / 100;
  const got = await adapter.grantGold(/** @type {never} */ (person), gp, /** @type {never} */ ({ from: location, at: location, allowMint: true, within: location, judge: judgeDeclares(requestUserId) }));
  if (!got) return err("payoutRefused");
  held.accruedCp = 0;
  await save(location, houses, [row(person.uuid, `${person.name}: collected ${gp}gp of monopoly revenue`, gp)]);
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
  await save(location, houses, []);
  return due.length;
}

/**
 * Run a guildhouse's write (`found`, `edit`, `monopoly`, `collect`) on the market's one writer.
 * @type {ReturnType<typeof marketWriter>}
 */
export const performGuildhouse = marketWriter("marketsGuildhouse", { found: writeFound, edit: writeEdit, monopoly: writeMonopoly, collect: writeCollect });
