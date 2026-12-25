// @ts-check
/* global ChatMessage, Roll, foundry, game */
/**
 * The construction projects a place keeps (RR 174-177): some days of work on
 * one, its upkeep where it is crude, mud thrown for, and a finished stronghold
 * entered on the domain that holds the place. The reckoning is `site-logic.mjs`.
 * Wages are counted on the project and the card, and leave the treasury of the
 * domain that holds the place while their switch is on.
 */
import { parseMoneyCp } from "../markets/rules/commissions.mjs";
import { automationOn } from "../lib/automations.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { calendarDay, ofMonth } from "../lib/world-time.mjs";
import { domainsHolding, domainsRuledBy } from "./domains.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { SITE_KINDS, WORKERS, costOf, crewOf, dayOf, designOf, laborOf, mostHeads, supervisionOf, upkeepOf, workFor } from "./site-logic.mjs";

/** @typedef {import("./site-logic.mjs").Said} Said */
/** @typedef {import("./site-logic.mjs").SiteTables} SiteTables */
/** @typedef {import("./site-logic.mjs").Work} Work */
/** @typedef {import("./site-logic.mjs").Worker} Worker */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {Actor.Stored & {system: {works: Work[]}}} SitePlace */
/** @typedef {{id: string, label: string, improvement: number | null, landValue: number | null}} LandRow */
/** @typedef {Actor.Stored & {system: {treasuryGp: number | null, structures: object[], territory: LandRow[], toObject: () => {structures: object[], territory: LandRow[]}}}} Holder */

export const SITE_PREFIX = "ACKS-DOMAINS.site";
const loc = makeLoc(SITE_PREFIX);
/** The markets' own names of the workers they build commissions with. */
const WORKER_PREFIX = "ACKS-MARKETS.commissions.worker";
const workerLoc = makeLoc(WORKER_PREFIX);

/** The name of one kind of worker. */
export const workerName = (/** @type {Worker} */ worker) => (worker === "typical" ? loc("typical") : workerLoc(worker));
/** The name a project goes by. */
export const nameOf = (/** @type {Work} */ work) => work.name || loc(`kind.${work.kind}`);

/** The tables a project is reckoned from, loaded as a press begins. */
export const siteSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["sites"]);

const rows = (/** @type {string} */ doc, /** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable(doc, id))?.rows ?? [];
const gold = (/** @type {unknown} */ money) => {
  const cp = parseMoneyCp(money);
  return cp > 0 ? cp / 100 : null;
};

/** @returns {SiteTables} */
export function siteTables() {
  const figures = /** @type {import("./site-logic.mjs").Printed} */ (optTable("sites", "figures") ?? {});
  const { typicalGp, typicalHeads } = figures;
  const typical = typeof typicalGp === "number" && typeof typicalHeads === "number" ? typicalGp / typicalHeads : null;
  const paid = /** @type {{worker: string, ratePerDay: unknown, wagePerMonth: unknown}[]} */ (rows("construction", "wageAndConstructionRates"));
  const wages = Object.fromEntries(paid.map((row) => [row.worker, { rate: gold(row.ratePerDay), wage: ofMonth(gold(row.wagePerMonth), "day") }]));
  return /** @type {SiteTables} */ ({ materials: rows("sites", "materials"), complexities: rows("sites", "complexities"), figures, wages: { ...wages, typical: { rate: typical, wage: typical } } });
}

/** A project with nothing said of it. */
export const freshWork = () => ({ id: foundry.utils.randomID(), kind: SITE_KINDS[0], crew: [{ worker: WORKERS[0], count: 0 }] });

const plainWorks = (/** @type {SitePlace} */ place) => /** @type {{works: Work[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).works;

/**
 * Write the place's projects, each write in its turn, so it changes what the one before it left.
 * @param {SitePlace} place
 * @param {(all: Work[]) => object[]} change
 */
export const writeWorks = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.works": change(plainWorks(place)) }));
});

/**
 * Write part of one project.
 * @param {SitePlace} place
 * @param {string} id
 * @param {(work: Work) => Partial<Work>} change
 */
export const writeWork = (place, id, change) => writeWorks(place, (all) => all.map((work) => (work.id === id ? { ...work, ...change(work) } : work)));

/** How many days have gone by since a project was last worked on, one where nothing says. */
export const daysSince = (/** @type {Work} */ { lastAt }) => {
  const today = calendarDay();
  return lastAt === null || today === null ? 1 : Math.max(1, today - lastAt);
};

/** Whether every day up to today has been worked on a project, so another needs its number said. */
export const workedToday = (/** @type {Work} */ { lastAt }) => lastAt !== null && calendarDay() === lastAt;

/**
 * What stands in the project's way, in words. None of it stops a press.
 * @param {Work} work
 * @param {SiteTables} tables
 * @returns {string[]}
 */
export function warningsOf(work, tables) {
  const { figures } = tables;
  const { heads, crowd } = dayOf(work, tables);
  const most = mostHeads(work, figures);
  const overseen = supervisionOf(work, tables);
  const cost = costOf(work, tables);
  const { boughtPct } = figures;
  const buys = cost !== null && typeof boughtPct === "number" ? (cost * boughtPct) / 100 : null;
  return [
    overseen && overseen.short > 0 ? loc("warn.supervisor", { gp: gpText(overseen.short), n: String(overseen.needed) }) : "",
    most !== null && heads > most ? loc("warn.heads", { n: gpText(heads), most: gpText(most) }) : "",
    crowd < 1 ? loc("warn.crowded", { full: gpText(Number(figures["fullHeads"])), pct: String(figures["crowdedPct"]) }) : "",
    buys !== null && work.bought > buys ? loc("warn.bought", { gp: gpText(buys) }) : "",
  ].filter(Boolean);
}

/**
 * Post a project's card in the poster's own chat mode.
 * @param {SitePlace} place
 * @param {{title: string, work: Work, rows: RollCardRow[], lines: string[], rolls?: Roll.Evaluated<Roll>[]}} card
 */
async function postWork(place, { title, work, rows: lines, lines: notes, rolls = [] }) {
  const content = renderRollCard({ title, subtitle: `${nameOf(work)}, ${place.name}`, sections: lines.length > 0 ? [{ rows: lines }] : [], lines: notes });
  await postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * The rows a day's work was made of.
 * @param {Work} work
 * @param {SiteTables} tables
 * @param {Said} said
 * @returns {RollCardRow[]}
 */
function dayRows(work, tables, said) {
  const day = dayOf(work, tables);
  const crew = crewOf(work, tables).filter(({ count }) => count > 0).map((row) => ({ name: `${gpText(row.count)} × ${workerName(row.worker)}`, detail: row.might === 1 ? "" : loc("card.might", { n: String(row.might) }), total: gpText(row.builds) }));
  if (said.rate !== null) return [...crew, { name: loc("card.typedRate"), total: gpText(said.rate) }];
  return [
    ...crew,
    ...(day.crowd < 1 ? [{ name: loc("card.crowded"), total: gpText(day.hands) }] : []),
    ...(day.mud > 0 ? [{ name: loc(`mud.${work.mud}`), total: `+${gpText(day.mud)}` }] : []),
    ...(day.magic > 0 ? [{ name: loc("card.magic"), total: `+${gpText(day.magic)}` }] : []),
  ];
}

/**
 * Work on a project for some days, and post what came of it.
 * @param {SitePlace} place
 * @param {Work} work
 * @param {Said} said
 * @returns {Promise<"" | "blank" | "finished" | "idle">} what stood in the way
 */
export async function workOn(place, work, said) {
  const tables = siteTables();
  const got = workFor(work, tables, said);
  const labor = laborOf(work, tables);
  if (!got || labor === null) return "blank";
  if (work.done >= labor && labor > 0) return "finished";
  if (got.built <= 0) return "idle";
  const payer = got.paid > 0 && automationOn("automateBuildingPay") ? holdersOf(place)[0] ?? null : null;
  if (payer) await payFrom(payer, got.paid);
  await writeWork(place, work.id, (held) => ({ done: held.done + got.built, spent: held.spent + got.paid, mudDays: got.mudLeft, ...(got.mudLeft === 0 ? { mud: "" } : {}), lastAt: calendarDay() }));
  await postWork(place, {
    title: loc("card.work"),
    work,
    rows: [...dayRows(work, tables, said), { name: loc("card.days", { n: gpText(got.days) }), detail: loc("card.paid", { gp: gpText(got.paid) }), total: gpText(got.built) }],
    lines: [got.finished ? loc("card.finished") : loc("card.left", { gp: gpText(got.left), labor: gpText(labor) }), payer ? loc("card.treasury", { gp: gpText(got.paid), name: payer.name, left: gpText(payer.system.treasuryGp) }) : "", ...warningsOf(work, tables), loc("card.cite")].filter(Boolean),
  });
  return "";
}

/**
 * Take what is paid out of a domain's treasury, which may run into debt as a month may leave it.
 * @param {Holder} domain
 * @param {number} gp
 */
export const payFrom = (domain, gp) => inTurn(domain, async () => {
  await domain.update(/** @type {never} */ ({ "system.treasuryGp": (domain.system.treasuryGp ?? 0) - gp }));
});

/**
 * Keep crude work up for some days (RR 176).
 * @param {SitePlace} place
 * @param {Work} work
 * @param {{days: number, wet: number}} said
 * @returns {Promise<"" | "blank">}
 */
export async function keepUp(place, work, said) {
  const cost = upkeepOf(work, siteTables().figures, said);
  if (!cost) return "blank";
  await writeWork(place, work.id, (held) => ({ spent: held.spent + cost.gp, worn: held.worn + cost.shp, lastAt: calendarDay() }));
  await postWork(place, {
    title: loc("card.upkeep"),
    work,
    rows: [{ name: loc("card.kept", { n: gpText(said.days) }), total: loc("card.gp", { gp: gpText(cost.gp) }) }, { name: loc("card.wet", { n: gpText(said.wet) }), total: loc("card.shp", { n: gpText(cost.shp) }) }],
    lines: [loc("card.cite")],
  });
  return "";
}

/**
 * Throw for how long the mud at a project lasts (RR 176).
 * @param {SitePlace} place
 * @param {Work} work
 * @param {number | null} typed the days said, else the page's dice
 * @returns {Promise<"" | "blank">}
 */
export async function pourMud(place, work, typed) {
  const { mudDice } = siteTables().figures;
  if (typed === null && typeof mudDice !== "string") return "blank";
  const roll = typed === null ? await new Roll(String(mudDice)).evaluate() : null;
  const days = roll?.total ?? typed ?? 0;
  await writeWork(place, work.id, (held) => ({ mud: held.mud || "mud", mudDays: days }));
  await postWork(place, { title: loc("card.mud"), work, rows: [{ name: loc("card.mudDays"), detail: roll?.formula ?? "", total: String(days) }], lines: [loc("card.cite")], rolls: roll ? [roll] : [] });
  return "";
}

/**
 * What a ruler spent on the structures finished on their domains, for the experience a campaign earns (RR 423).
 * @param {{uuid: string}} actor
 * @returns {{key: string, at: number, gp: number}[]}
 */
export const raisedBy = (actor) => /** @type {{system: {structures: {raisedAt: number | null, costGp: number | null}[]}}[]} */ (/** @type {unknown} */ (domainsRuledBy(/** @type {never} */ (actor))))
  .flatMap(({ system }) => system.structures.flatMap(({ raisedAt, costGp }) => (raisedAt === null || costGp === null ? [] : [{ key: "construction", at: raisedAt, gp: costGp }])));

/** The domains of this seat a finished structure at the place can be entered on. */
export const holdersOf = (/** @type {SitePlace} */ place) => /** @type {Holder[]} */ (/** @type {unknown} */ (domainsHolding(place).filter((domain) => domain.isOwner)));

/**
 * Enter finished work on the land: the tract it was begun for is worth more to each family, and the project is done with (RR 341).
 * @param {Holder} domain
 * @param {Work} work its design names the tract
 * @returns {Promise<Holder | null>} null where the tract is gone or no figure is imported
 */
async function improveTract(domain, work) {
  await siteSet.load();
  const { stepGp } = /** @type {{improve?: {stepGp?: number}} | null} */ (optTable("domain", "landRules"))?.improve ?? {};
  if (stepGp === undefined || domain.system.territory.every((row) => row.id !== work.design)) return null;
  await inTurn(domain, async () => {
    await domain.update(/** @type {never} */ ({ "system.territory": domain.system.toObject().territory.map((row) => (row.id === work.design ? { ...row, improvement: (row.improvement ?? 0) + stepGp } : row)) }));
  });
  return domain;
}

/**
 * Enter a finished structure, or finished work on the land, on the domain that holds the place.
 * @param {SitePlace} place
 * @param {Work} work
 * @returns {Promise<Holder | null>} the domain, null where none can take it
 */
export async function enterStructure(place, work) {
  const [domain = null] = holdersOf(place);
  if (!domain) return null;
  const tables = siteTables();
  const design = designOf(work, tables);
  if (work.kind === "land") return improveTract(domain, work);
  const structure = { id: foundry.utils.randomID(), name: nameOf(work), count: 1, unitCapacity: design.units, shp: work.shp ?? design.shp, costGp: costOf(work, tables), raisedAt: game.time.worldTime, note: loc("raisedAt", { name: place.name }) };
  await inTurn(domain, async () => {
    await domain.update(/** @type {never} */ ({ "system.structures": [...domain.system.toObject().structures, structure] }));
  });
  return domain;
}
