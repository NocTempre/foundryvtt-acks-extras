// @ts-check
/* global game, foundry, ChatMessage */
/**
 * Games put on by a sponsor: who may, what the plan costs, who the town's
 * schools send, and the press that takes the coin and puts the contests on the
 * card. It works on a Judge's seat whoever presses, and a price only a Judge
 * may name is dropped from a player's plan. The schools are paid when each
 * contest is decided, and the domain counts the cost among its festivals.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { domainOf } from "../../domains/domains.mjs";
import { spendGold } from "../../henchmen/acks-adapter.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { registerHandler, relayToGM, senderOwns } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { contestTerms, seatOf, townOf } from "../school/acts.mjs";
import { kept } from "../school/logic.mjs";
import { act as atSchool, allSchools, awaits, living, placeAt, schoolAt, storedSchool, withFighter, writeSchool } from "../school/store.mjs";
import { act, storedGames, writeGames } from "./acts.mjs";
import { fighter, openingOdds } from "./draw.mjs";
import { SIDES, unfought } from "./logic.mjs";
import { fighterAt } from "./record.mjs";
import { daysFor, kindOfLevel, pairsOf, priceOf, sentBy, sumKnown, valueOf, warningsOf } from "./sponsor-logic.mjs";

/** @typedef {import("./fields.mjs").Games} Games */
/** @typedef {import("./fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("./fields.mjs").Bout} Bout */
/** @typedef {import("./fields.mjs").Side} Side */
/** @typedef {import("./fields.mjs").Entrant} Entrant */
/** @typedef {import("./fields.mjs").Match} Match */
/** @typedef {import("./fields.mjs").Plan} Plan */
/** @typedef {import("../school/fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("../school/fields.mjs").Fighter} Fighter */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{placeUuid: string, what: string, plan?: Plan, cost?: number, requestUserId?: string | null}} Ask */
/** @typedef {Entrant & {price: number | null, value: number | null, coin: boolean, busy: boolean}} Priced `coin` is false for one the sponsor provides */
/** @typedef {{id: string, ends: string, a: Priced[], b: Priced[], values: {a: number | null, b: number | null}, cost: number | null, coin: number | null, warnings: string[]}} PricedMatch */

const SPONSOR_PREFIX = `${LANG_PREFIX}.sponsor`;
const loc = makeLoc(SPONSOR_PREFIX);
const no = (/** @type {string} */ reason) => ({ ok: false, reason });
const DONE = Object.freeze({ ok: true });

/**
 * Whether a user may put games on here: a Judge, whoever plays the ruler, or anybody where the place lets characters.
 * @param {GamesPlace} place
 * @param {User | User.Stored} user
 */
export function maySponsor(place, user) {
  if (user.isGM || storedGames(place).sponsoring.open) return true;
  const { rulerUuid = "" } = /** @type {{rulerUuid?: string}} */ (/** @type {unknown} */ (domainOf(/** @type {never} */ (place))?.system ?? {}));
  return Boolean(fighterAt(rulerUuid)?.testUserPermission(/** @type {never} */ (user), "OWNER"));
}

/**
 * The schools that serve a place: those of the same town, or every one where no town is known.
 * @param {GamesPlace} place
 * @returns {SchoolHouse[]}
 */
export function schoolsFor(place) {
  const town = townOf(place);
  return allSchools().filter((one) => kept(storedSchool(one).fighters).length > 0 && (!town || townOf(seatOf(one))?.uuid === town.uuid));
}

/**
 * A school's fighter an entrant is, with its school; null where it is none, or gone.
 * @param {Entrant} entrant
 */
function rented({ school, uuid }) {
  const house = school ? schoolAt(school) : null;
  const held = house && storedSchool(house);
  const one = held?.fighters.find((row) => row.uuid === uuid && row.state === "ready");
  return house && held && one ? { house, school: held, fighter: one } : null;
}

/**
 * A school's fighter as an entrant.
 * @param {string} school
 * @param {Fighter} fighterRow
 * @param {import("../school/fields.mjs").Terms} terms
 * @param {number | null} championAt
 * @returns {Entrant}
 */
export function entrantOf(school, { uuid, worth }, terms, championAt) {
  const actor = fighterAt(uuid);
  const kind = kindOfLevel(classLevel(/** @type {never} */ (actor)) || 0, championAt);
  return { id: foundry.utils.randomID(), kind, count: 1, name: actor?.name ?? "", uuid, school, worth: worth ?? (kind === "ordinary" ? terms.worth : null), rent: null, own: false };
}

/**
 * One entrant with what it costs and is worth.
 * @param {Games} games
 * @param {Entrant} entrant
 * @param {boolean} death
 * @returns {Priced}
 */
function pricedEntrant({ sponsoring }, entrant, death) {
  const from = rented(entrant);
  const fee = from && contestTerms(from.school, from.fighter, death).rent;
  const { who } = sponsoring.plan;
  const own = entrant.own || (who !== "" && from?.school.keeper === who);
  return { ...entrant, own, price: priceOf(entrant, sponsoring, { death, fee }), value: valueOf(entrant, sponsoring), coin: !own, busy: Boolean(entrant.school && (!from || awaits(from.fighter))) };
}

/**
 * A plan with every price worked out.
 * @param {GamesPlace} place
 */
export function pricedPlan(place) {
  const games = storedGames(place);
  const { sponsoring } = games;
  const { plan } = sponsoring;
  const matches = plan.matches.map((match) => {
    const [a, b] = SIDES.map((side) => match[side].map((one) => pricedEntrant(games, one, match.ends === "death")));
    const sides = { a: a ?? [], b: b ?? [] };
    const all = [...sides.a, ...sides.b];
    const values = { a: sumKnown(sides.a.map(({ value }) => value)), b: sumKnown(sides.b.map(({ value }) => value)) };
    return /** @type {PricedMatch} */ ({ ...match, ...sides, values, cost: sumKnown(all.map(({ price }) => price)), coin: sumKnown(all.map(({ price, coin }) => (coin ? price : 0))), warnings: [...warningsOf(match, values, sponsoring), ...(all.some(({ busy }) => busy) ? ["busy"] : [])] });
  });
  const people = matches.flatMap(({ a, b }) => [...a, ...b]);
  const families = townOf(place)?.families ?? null;
  return {
    games, plan, matches,
    cost: sumKnown(matches.map(({ cost }) => cost)),
    coin: sumKnown(matches.map(({ coin }) => coin)),
    known: people.reduce((sum, { price }) => sum + (price ?? 0), 0),
    spentOn: (/** @type {string} */ kind) => people.filter((one) => one.kind === kind).reduce((sum, { price }) => sum + (price ?? 0), 0),
    families,
    least: families === null || sponsoring.perFamily === null ? null : families * sponsoring.perFamily,
    days: daysFor(matches.length, sponsoring.mostDay),
  };
}

/**
 * A plan as it may be written: a player's keeps what a Judge priced and cannot price or claim for itself.
 * @param {Plan} held
 * @param {Plan} said
 * @param {string | null} user
 * @returns {Plan}
 */
function allowed(held, said, user) {
  if (!user) return said;
  const known = new Map(held.matches.flatMap(({ a, b }) => [...a, ...b]).map((one) => [one.id, one]));
  const plain = (/** @type {Entrant} */ one) => {
    const before = known.get(one.id);
    const from = rented(one);
    const same = before?.uuid === one.uuid && before.kind === one.kind && before.school === one.school;
    const own = one.own && Boolean(fighterAt(one.uuid)) && senderOwns(user, fighterAt(one.uuid));
    return { ...one, own, rent: same ? before.rent : null, worth: same ? before.worth : (from && entrantOf(one.school, from.fighter, from.school.terms, null).worth) };
  };
  return { ...said, matches: said.matches.map((match) => ({ ...match, a: match.a.map(plain), b: match.b.map(plain) })) };
}

/**
 * The plan with contests between those the town's schools send for its money.
 * @param {GamesPlace} place
 * @param {Games} games
 * @returns {Match[]}
 */
function drawnMatches(place, { sponsoring }) {
  const { plan, championAt, gap } = sponsoring;
  const death = plan.ends === "death";
  /** @type {Map<string, Entrant>} */
  const entrants = new Map();
  const stables = schoolsFor(place).map((one) => {
    const school = storedSchool(one);
    const offers = school.fighters.filter((row) => row.state === "ready" && fighterAt(row.uuid) && !awaits(row)).map((row) => {
      const entrant = entrantOf(one.uuid, row, school.terms, championAt);
      entrants.set(entrant.id, entrant);
      return { id: entrant.id, kind: entrant.kind, worth: entrant.worth, fee: contestTerms(school, row, death).rent, fought: row.fights.length };
    });
    return { school: one.uuid, heads: kept(living(school.fighters)).length, offers };
  });
  return pairsOf(sentBy(stables, plan), gap).map((pair) => {
    const [a, b] = pair.map(({ id }) => entrants.get(id)).map((one) => (one ? [one] : []));
    return { id: foundry.utils.randomID(), ends: plan.ends, a: a ?? [], b: b ?? [] };
  });
}

/**
 * Some entrants as one side of a contest.
 * @param {Priced[]} entrants
 * @param {number | null} worth
 * @returns {Side}
 */
function sideOf(entrants, worth) {
  const [first] = entrants;
  const actor = entrants.length === 1 && first?.count === 1 ? fighterAt(first.uuid) : null;
  if (actor) return { ...fighter(actor), worth };
  const names = entrants.map(({ count, name, uuid }) => (count > 1 ? `${count} ${name}` : fighterAt(uuid)?.name ?? name));
  return { name: game.i18n.getListFormatter().format(names), img: entrants.map(({ uuid }) => fighterAt(uuid)?.img).find(Boolean) ?? "", uuid: "", worth, members: entrants.filter(({ count }) => count === 1).flatMap(({ uuid }) => (fighterAt(uuid) ? [uuid] : [])) };
}

/**
 * Why a plan cannot be held as it stands, or "".
 * @param {ReturnType<typeof pricedPlan>} priced
 * @param {boolean} said whether a Judge named the whole cost
 */
function unready({ matches, coin, plan }, said) {
  if (matches.length === 0) return "empty";
  if (matches.some(({ a, b }) => a.length === 0 || b.length === 0)) return "oneSided";
  if (matches.some(({ warnings }) => warnings.includes("busy"))) return "busy";
  const sent = matches.flatMap(({ a, b }) => [...a, ...b]).flatMap(({ uuid }) => (uuid ? [uuid] : []));
  if (new Set(sent).size < sent.length) return "twice";
  if (coin === null && !said) return "askJudge";
  return fighterAt(plan.who) || !automationOn("automateSponsoring") ? "" : "nobody";
}

/**
 * Take the coin for contests already on the card, or take them off again and give the plan back. True where it was paid.
 * @param {GamesPlace} place
 * @param {Games} before the games as they stood without the contests
 * @param {{card: Bout[], purse: Actor.Stored, coin: number}} owed
 */
async function charge(place, before, { card, purse, coin }) {
  let paid = false;
  try {
    paid = await spendGold(/** @type {never} */ (purse), coin, loc("note", { place: place.name }), { chat: false, gate: false });
  } finally {
    const { held, sponsoring } = before;
    if (!paid) await writeGames(place, { card: storedGames(place).card.filter(({ id }) => card.every((bout) => bout.id !== id)), held, sponsoring });
  }
  return paid;
}

/**
 * Put a plan's contests on the card and take its cost.
 * @param {GamesPlace} place
 * @param {number | null} said the coin a Judge named
 * @returns {Promise<Answer>}
 */
function hold(place, said) {
  return act(place, async (games) => {
    const priced = pricedPlan(place);
    const { plan, matches } = priced;
    const refused = unready(priced, said !== null);
    if (refused) return no(refused);
    const coin = said ?? priced.coin ?? 0;
    const purse = fighterAt(plan.who);
    const moves = automationOn("automateSponsoring") && purse !== null && coin > 0;
    if (moves && spendableGp(/** @type {never} */ (purse)) < coin) return no("purse");
    // A sum a Judge named is spread over the contests as their own prices stand to one another.
    const part = (/** @type {number | null} */ own) => (priced.coin ? ((own ?? 0) * coin) / priced.coin : coin / matches.length);
    const card = matches.map((match) => {
      const [a, b] = [sideOf(match.a, match.values.a), sideOf(match.b, match.values.b)];
      const paid = part(match.coin);
      return { ...unfought(match.ends), id: foundry.utils.randomID(), kind: games.lists.find(({ ends, name }) => ends === match.ends && name)?.name ?? loc(`ends.${match.ends || "none"}`), a, b, ...openingOdds(a, b, games), value: null, prize: null, fix: 0, winner: "", sponsor: plan.who, cost: paid + (match.cost ?? 0) - (match.coin ?? 0), paid: moves ? paid : 0 };
    });
    const cost = card.reduce((sum, bout) => sum + bout.cost, 0);
    // The marks first, since one whose contest is not on the card counts for nothing, and the coin last: a reload in between
    // costs the sponsor nothing and no school its rent. Each school's turn is taken inside the games', as a decided contest takes it.
    await bookAll(place, matches, card);
    await writeGames(place, { card: [...games.card, ...card], held: [...games.held, { time: Math.floor(game.time.worldTime), gp: cost }], sponsoring: { ...games.sponsoring, plan: { ...plan, matches: [] } } });
    if (moves && !(await charge(place, games, { card, purse, coin }))) return no("purse");
    const domain = domainOf(/** @type {never} */ (place));
    const lines = [
      loc("costLine", { gp: gpText(cost), coin: gpText(coin) }),
      ...(moves || coin === 0 ? [] : [loc("byHand")]),
      ...(priced.days > 1 ? [loc("daysLine", { n: priced.days })] : []),
      ...(priced.least !== null && cost < priced.least ? [loc("belowLeast", { gp: gpText(priced.least) })] : []),
      ...(domain && automationOn("automateSponsoring") ? [loc("festivalLine", { domain: domain.name })] : []),
    ];
    await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
      speaker: { alias: place.name },
      content: renderRollCard({ title: place.name, subtitle: purse?.name ?? "", flavor: loc("heldLine", { n: card.length }), labels: { name: loc("contests"), total: loc("cost") }, sections: [{ rows: card.map((bout) => ({ name: loc("versus", { a: bout.a.name, b: bout.b.name }), total: gpText(bout.cost), detail: bout.kind })) }], lines }),
    }));
    return DONE;
  });
}

/**
 * Mark a school's fighter as sent to a contest, its rent due once that is decided. The sponsor's own costs no rent.
 * @param {GamesPlace} place
 * @param {Priced} entrant
 * @param {{bout: string, death: boolean}} contest
 */
async function book(place, entrant, { bout, death }) {
  const from = rented(entrant);
  if (!from) return;
  const { prize } = contestTerms(from.school, from.fighter, death);
  const booked = { place: place.uuid, bout, rent: entrant.coin ? (entrant.price ?? 0) : 0, prize: prize ?? 0, death };
  await atSchool(from.house, (now) => writeSchool(from.house, { fighters: withFighter(now, from.fighter.id, { booked }) }));
}

/**
 * Mark every school's fighter of some contests, each contest with the bout it will be on the card.
 * @param {GamesPlace} place
 * @param {PricedMatch[]} matches
 * @param {{id: string}[]} card
 */
async function bookAll(place, matches, card) {
  for (const [i, { a, b, ends }] of matches.entries()) {
    for (const one of [...a, ...b]) await book(place, one, { bout: card[i]?.id ?? "", death: ends === "death" });
  }
}

/**
 * Do what a press on a plan asked, on a Judge's seat.
 * @param {Ask} asked
 * @returns {Promise<Answer>}
 */
async function doHere({ placeUuid, what, plan, cost, requestUserId = null }) {
  const place = placeAt(placeUuid);
  if (!place) return no("gone");
  const user = requestUserId ? game.users.get(requestUserId) : null;
  const held = storedGames(place).sponsoring.plan;
  const mine = (/** @type {string} */ who) => !requestUserId || !who || Boolean(fighterAt(who) && senderOwns(requestUserId, fighterAt(who)));
  if (requestUserId && (!user || !maySponsor(place, user))) return no("closed");
  // Another's plan stands until it is held or its sponsor lets go of it.
  if (!mine(held.who) || !mine(plan?.who ?? "")) return no("taken");
  if (what === "hold") return !requestUserId || held.who ? hold(place, requestUserId ? null : (cost ?? null)) : no("nobody");
  if (what !== "plan" && what !== "draw") return no("gone");
  return act(place, async (games) => {
    const matches = what === "draw" ? drawnMatches(place, games) : null;
    if (matches?.length === 0) return no("noneSent");
    const { sponsoring } = games;
    await writeGames(place, { sponsoring: { ...sponsoring, plan: matches ? { ...sponsoring.plan, matches } : allowed(sponsoring.plan, plan ?? sponsoring.plan, requestUserId) } });
    return DONE;
  });
}

/**
 * Ask the Judge's seat for something on a place's plan, and say why where it was refused.
 * @param {GamesPlace} place
 * @param {string} what "plan" writes it, "draw" lets the schools choose, "hold" pays for it
 * @param {{plan?: Plan, cost?: number}} [said]
 */
export async function askSponsor(place, what, said = {}) {
  const { ok, reason = "gone" } = /** @type {Answer} */ (await relayToGM("gamesSponsor", { placeUuid: place.uuid, what, ...said }, /** @type {never} */ (doHere)));
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
  return ok;
}

registerHandler("gamesSponsor", (asked) => doHere(/** @type {Ask} */ (asked)));
