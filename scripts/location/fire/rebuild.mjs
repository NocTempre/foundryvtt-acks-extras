// @ts-check
/* global fromUuid */
/**
 * The rebuilding of a burned place, a construction project of the place's own
 * (RR 174-177): the house's own people build it in the weeks a Judge gives it,
 * and workers hired or timber bought bring the day it opens nearer. A place
 * with no cost to rebuild has its weeks alone, and nothing speeds them.
 */
import { spendGold } from "../../henchmen/acks-adapter.mjs";
import { WORKERS, costOf, crewOn, dayOf, daysLeft, laborOf, mostHeads, runWork } from "../../domains/site-logic.mjs";
import { freshWork, siteSet, siteTables, warningsOf, workerName, writeWork, writeWorks } from "../../domains/site.mjs";
import { gpLabel, gpText } from "../../lib/figure-text.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { postToJudges, postToTable } from "../../lib/roll-audience.mjs";
import { registerHandler, relayToGM, senderOwns } from "../../lib/sockets.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";
import { FIRE } from "./fields.mjs";
import { cardOf, inTurn, loc, storedFire, today, writeFire } from "./store.mjs";

/** @typedef {import("./fields.mjs").FirePlace} FirePlace */
/** @typedef {import("../../domains/site-logic.mjs").Work} Work */
/** @typedef {import("../../domains/site-logic.mjs").Worker} Worker */
/** @typedef {import("../../domains/site-logic.mjs").CrewRow} CrewRow */
/** @typedef {import("../../domains/site.mjs").SitePlace} SitePlace */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{placeUuid: string, actorUuid: string, requestUserId?: string | null}} Asked */
/** @typedef {Asked & {worker: Worker, count: number, days: number, rate?: number | null, wage?: number | null}} HireAsk `rate` and `wage` are a Judge's, in place of the page's */
/** @typedef {Asked & {gp: number}} TimberAsk */

/** A share of a gold piece this small is rounding, not work. */
const GRAIN = 10_000;
const up = (/** @type {number} */ figure) => Math.ceil(figure * GRAIN) / GRAIN;
const COPPER = 100;
const toCopper = (/** @type {number} */ gp) => Math.round(gp * COPPER) / COPPER;

/** @type {(place: FirePlace) => SitePlace} */
const site = (place) => /** @type {SitePlace} */ (/** @type {unknown} */ (place));

/**
 * The project that rebuilds a place, or null.
 * @param {FirePlace} place
 * @returns {Work | null}
 */
const workOf = (place) => {
  const { state, workId } = place.system.fire;
  if (state !== FIRE.rebuilding || !workId) return null;
  return site(place).system.works.find(({ id }) => id === workId) ?? null;
};

/** Whether a row of the crew is the house's own people. */
export const isOwn = (/** @type {CrewRow} */ { worker, until = null, rate }) => worker === WORKERS[0] && until === null && rate !== null;

/** The house's own people, who build `cost` in `days`. */
const ownPeople = (/** @type {number} */ cost, /** @type {number} */ days) => ({ worker: WORKERS[0], count: 1, load: null, rate: up(cost / days), wage: 0 });

/**
 * A project as it stands today: what was built since it was last looked at, and who is still there.
 * @param {Work} work
 * @returns {Partial<Work>}
 */
function settled(work) {
  const day = today();
  const days = Math.max(0, day - (work.lastAt ?? day));
  const got = days ? runWork(work, siteTables(), { days, rate: work.rate, wages: work.wages }) : null;
  return { crew: crewOn(work.crew, day), lastAt: day, ...(got ? { done: work.done + got.built, spent: work.spent + got.paid, mudDays: got.mudLeft, mud: got.mudLeft === 0 ? "" : work.mud } : {}) };
}

/**
 * A place's project as it stands today, or null.
 * @param {FirePlace} place
 */
export function workNow(place) {
  const work = workOf(place);
  return work && { ...work, ...settled(work) };
}

/**
 * Change a place's project, counted up to today first.
 * @param {FirePlace} place
 * @param {(work: Work) => Partial<Work>} change
 */
async function writeNow(place, change) {
  await writeWork(site(place), place.system.fire.workId ?? "", (work) => {
    const now = settled(work);
    return { ...now, ...change({ ...work, ...now }) };
  });
}

/**
 * When a place being rebuilt opens, in the world's seconds; null where no day is set.
 * @param {FirePlace} place
 * @returns {number | null}
 */
export function openingAt(place) {
  const work = workOf(place);
  if (!work) return place.system.fire.until;
  const left = daysLeft(work, siteTables());
  return left === null ? null : ((work.lastAt ?? today()) + left) * secondsPerDay();
}

/**
 * How many days are left until it opens, null where no day is set.
 * @param {FirePlace} place
 */
export function daysToOpen(place) {
  const at = openingAt(place);
  return at === null ? null : Math.max(0, Math.ceil(at / secondsPerDay()) - today());
}

/**
 * Begin the project that rebuilds a place; no weeks given, nobody of the house works on it.
 * @param {FirePlace} place
 * @param {number} cost
 * @param {number | null} days
 */
export async function beginWork(place, cost, days) {
  const work = { ...freshWork(), name: loc("work", { name: place.name }), cost, engineers: 1, crew: days ? [ownPeople(cost, days)] : [], lastAt: today() };
  await writeWorks(site(place), (all) => [work, ...all]);
  await writeFire(place, { workId: work.id, until: null });
}

/**
 * Take a place's project off it.
 * @param {FirePlace} place
 */
export async function dropWork(place) {
  const { workId } = storedFire(place);
  if (workId) await writeWorks(site(place), (all) => all.filter(({ id }) => id !== workId));
}

/**
 * Set how many days are left: less is still to build, or the house's own people build slower.
 * @param {FirePlace} place
 * @param {number} days
 */
export const setDaysLeft = (place, days) => inTurn(place.uuid, async () => {
  await siteSet.load();
  if (!workOf(place)) {
    await writeFire(place, { until: (today() + days) * secondsPerDay() });
    return;
  }
  await writeNow(place, (work) => {
    const tables = siteTables();
    const labor = laborOf(work, tables) ?? 0;
    const built = (/** @type {CrewRow[]} */ crew) => runWork({ ...work, crew, cost: Number.MAX_SAFE_INTEGER, bought: 0, scavenged: 0, done: 0 }, tables, { days, rate: work.rate, wages: null })?.built ?? 0;
    if (days === 0) return { done: labor };
    const all = built(work.crew);
    if (all > 0 && all <= labor) return { done: up(labor - all) };
    const others = work.crew.filter((row) => !isOwn(row));
    return { done: 0, crew: [ownPeople(Math.max(0, labor - built(others)), days), ...others] };
  });
});

/**
 * Write what rebuilding costs. A rebuilding under way takes it too, its own people at the same pace.
 * @param {FirePlace} place
 * @param {number | null} cost
 */
export const writeCost = (place, cost) => inTurn(place.uuid, async () => {
  await siteSet.load();
  const left = daysToOpen(place);
  await writeFire(place, { cost });
  if (!cost || place.system.fire.state !== FIRE.rebuilding) return;
  if (!workOf(place)) {
    await beginWork(place, cost, left);
    return;
  }
  await writeNow(place, (work) => ({ cost, crew: work.crew.map((row) => (isOwn(row) && work.cost ? { ...row, rate: up((row.rate ?? 0) * (cost / work.cost)) } : row)) }));
});

/**
 * What one worker builds and is paid in a day, by the imported page or as a Judge typed it.
 * @param {{worker: Worker, rate?: number | null, wage?: number | null}} row
 */
export function hireFigures({ worker, rate = null, wage = null }) {
  const page = siteTables().wages[worker];
  return { rate: rate ?? page?.rate ?? null, wage: wage ?? page?.wage ?? null };
}

/** What some workers are paid for their days, to the copper; null where no wage is known. */
export const hirePrice = (/** @type {number | null} */ wage, /** @type {number} */ count, /** @type {number} */ days) => (wage === null ? null : toCopper(wage * count * days));

/**
 * The place, its project and the payer of an ask; or why it is refused.
 * @param {Asked} ask
 */
async function askedOf({ placeUuid, actorUuid, requestUserId = null }) {
  await siteSet.load();
  const [place, actor] = /** @type {[FirePlace | null, Actor.Stored | null]} */ (/** @type {unknown} */ (await Promise.all([placeUuid, actorUuid].map((uuid) => fromUuid(/** @type {`Actor.${string}`} */ (uuid))))));
  if (!place || !actor || !senderOwns(requestUserId, actor)) return "gone";
  const work = workNow(place);
  return work ? { place, actor, work } : "noWork";
}

const isCount = (/** @type {number} */ n) => Number.isInteger(n) && n > 0;

/**
 * Take the payer's gold.
 * @param {Actor.Stored} actor
 * @param {number} gp
 * @param {string} note
 */
const paid = async (actor, gp, note) => spendableGp(/** @type {never} */ (actor)) >= gp && (gp === 0 || spendGold(/** @type {never} */ (actor), gp, note, { chat: false, gate: false }));

/**
 * Tell the table what was paid for, and the Judges what it comes to.
 * @param {FirePlace} place
 * @param {string} line
 */
async function tell(place, line) {
  await postToTable(cardOf(place, { title: loc("rebuilding"), lines: [line] }));
  const [work, days] = [workNow(place), daysToOpen(place)];
  const last = days === null ? null : today() + days;
  const idle = last !== null && work?.crew.some(({ until = null }) => until !== null && until > last);
  await postToJudges(cardOf(place, { title: loc("rebuilding"), lines: [days === null ? loc("opensUnknown") : loc("opensIn", { n: days, date: opensText(place) }), ...(idle ? [loc("paidPast")] : []), ...(work ? warningsOf(work, siteTables()) : [])] }));
}

/** @type {(place: FirePlace) => string} When a place opens again, in words; "" where no day is set. */
export const opensText = (place) => dateLabel(openingAt(place));

/**
 * Hire workers for some days, paid ahead, on a Judge's seat.
 * @param {HireAsk} ask
 * @returns {Promise<Answer>}
 */
const hireHere = (ask) => inTurn(ask.placeUuid, async () => {
  const asked = await askedOf(ask);
  if (typeof asked === "string") return { ok: false, reason: asked };
  const { place, actor, work } = asked;
  const { worker, count, days, requestUserId = null } = ask;
  if (!WORKERS.includes(worker) || !isCount(count) || !isCount(days)) return { ok: false, reason: "howMany" };
  const { rate, wage } = hireFigures(requestUserId ? { worker } : ask);
  const price = hirePrice(wage, count, days);
  if (rate === null || price === null) return { ok: false, reason: "noWages" };
  /** @type {CrewRow} */
  const row = { worker, count, load: null, rate, wage: 0, until: today() + days };
  const tables = siteTables();
  const most = mostHeads(work, tables.figures);
  // A Judge is only warned of a crowd (`warningsOf`).
  if (requestUserId && most !== null && dayOf({ ...work, crew: [...work.crew, row] }, tables).heads > most) return { ok: false, reason: "crowd" };
  if (!(await paid(actor, price, loc("hirePaid", { place: place.name })))) return { ok: false, reason: "purse" };
  await writeNow(place, ({ crew }) => ({ crew: [...crew, row] }));
  await tell(place, loc("hired", { name: actor.name, n: gpText(count), worker: workerName(worker), days: gpText(days), cost: gpLabel(price) }));
  return { ok: true };
});

/**
 * Buy timber, so less is left to build (RR 175), on a Judge's seat.
 * @param {TimberAsk} ask
 * @returns {Promise<Answer>}
 */
const timberHere = (ask) => inTurn(ask.placeUuid, async () => {
  const asked = await askedOf(ask);
  if (typeof asked === "string") return { ok: false, reason: asked };
  const { place, actor, work } = asked;
  const gp = toCopper(ask.gp);
  if (Number.isNaN(gp) || gp <= 0) return { ok: false, reason: "howMuch" };
  const tables = siteTables();
  const { boughtPct } = tables.figures;
  const most = (costOf(work, tables) ?? 0) * (typeof boughtPct === "number" ? boughtPct / 100 : 1);
  // The purse is looked at first, or a refusal would tell the building's cost to a seat that can't pay.
  if (spendableGp(/** @type {never} */ (actor)) < gp) return { ok: false, reason: "purse" };
  if (ask.requestUserId && work.bought + gp > most) return { ok: false, reason: "overmuch" };
  if (!(await paid(actor, gp, loc("timberPaid", { place: place.name })))) return { ok: false, reason: "purse" };
  await writeNow(place, ({ bought }) => ({ bought: bought + gp }));
  await tell(place, loc("timberBought", { name: actor.name, cost: gpLabel(gp) }));
  return { ok: true };
});

/** @type {(ask: HireAsk) => Promise<Answer>} */
export const hire = async (ask) => /** @type {Answer} */ (await relayToGM("fireHire", ask, /** @type {never} */ (hireHere)));
/** @type {(ask: TimberAsk) => Promise<Answer>} */
export const buyTimber = async (ask) => /** @type {Answer} */ (await relayToGM("fireTimber", ask, /** @type {never} */ (timberHere)));

registerHandler("fireHire", (ask) => hireHere(/** @type {HireAsk} */ (ask)));
registerHandler("fireTimber", (ask) => timberHere(/** @type {TimberAsk} */ (ask)));
