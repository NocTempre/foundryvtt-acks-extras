// @ts-check
/* global foundry */
/**
 * What each vagary of recruitment and of war does (JJ 112-115). The throws a
 * result asks for are made at once and read in its own order; a unit's rest and
 * a figure in force are written, since a hand can undo both; anything that adds,
 * takes away or kills is a button of the card (`vagary-press.mjs`), with its
 * figures filled in. A figure that is not imported stays blank for the Judge.
 */
import { VAGARY_PREFIX, signedText } from "./vagary-throw.mjs";
import { deadly, figureOf, lastingOf, nearest, unitSize } from "./vagary-logic.mjs";
import { allDomains } from "./domains.mjs";
import { musterPeriodOf, periodsLater, realmFamilies } from "./month.mjs";
import { platoonAnswer } from "../henchmen/rules/followers.mjs";
import { troopRow } from "../henchmen/rules/troops.mjs";
import { ARTILLERY } from "../formation/siege-logic.mjs";
import { clampedAt } from "../influence/reaction-result.mjs";
import { printedBands } from "../influence/printed.mjs";
import { monsterSaveRow } from "../monsters/save-progressions.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import { saveSucceeds, saveThrow } from "../lib/saves.mjs";
import * as services from "../lib/services.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { docOf, makeLoc, wholeDoc } from "../lib/util.mjs";
import { dateLabel, nextMonthStart, secondsPerDay, secondsPerWeek } from "../lib/world-time.mjs";

/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {import("./vagary-logic.mjs").Force} Force */
/** @typedef {import("./vagary-logic.mjs").Then} Then */
/** @typedef {import("./vagary-logic.mjs").Figures} Figures */
/** @typedef {import("./vagary-logic.mjs").Tier} Tier */
/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardAction} RollCardAction */
/** @typedef {{group: Actor.Stored, stack: string, name: string, type: string, troops: number, source: string, morale: number | null, loyalty: number | null, wage: number | null, veteran: boolean, out: unknown}} Unit A unit as the `army` contract answers it; `stack` is its key. */
/** @typedef {{actor: Actor.Stored, group: Actor.Stored}} Commander */
/** @typedef {{leader: Actor.Stored | null, commanders: Commander[], units: Unit[]}} Army */
/** @typedef {{armyOf: (group: Actor.Stored) => Army | null, addTroops: (group: Actor.Stored, unit: object) => Promise<string>, newCompany: (leader: Actor.Stored, company: {name: string, loyalty: number}) => Promise<Actor.Stored | null>, dropTroops: (group: Actor.Stored, key: string, count: number) => Promise<number>, restTroops: (group: Actor.Stored, key: string, rest: {until: number, note: string}) => Promise<unknown>}} ArmyService */
/** @typedef {{kind: "recruitment" | "war" | "peace", domain: DomainActor | null, group: Actor.Stored | null, leader: Actor.Stored | null, army: Army, foe: Army | null, foeGroup: Actor.Stored | null, engines: import("./vagary-throw.mjs").Engine[], figures: Figures, tier: Tier, realmKind: string, now: number, saves: number, throwOne: (formula: string) => Promise<number>, rolls: unknown[]}} Ctx `saves` is what a hand adds to every save. */
/** @typedef {{rows?: RollCardRow[], lines?: string[], buttons?: RollCardAction[], forces?: Force[]}} Outcome */
/** @typedef {(ctx: Ctx, entry: Vagary) => Outcome | Promise<Outcome>} Act */

const loc = makeLoc(VAGARY_PREFIX);

/** The `data-action` every button of a vagary's card carries; `data-act` says which press it is. */
export const PRESS = "acksExtrasVagary";

/** The troops' keeper, null where no feature keeps armies. */
export const armies = () => /** @type {ArmyService | null} */ (/** @type {unknown} */ (services.get("army")));

/**
 * A button of a vagary's card.
 * @param {string} act
 * @param {string} icon
 * @param {Record<string, string | number | boolean>} data
 * @param {Record<string, unknown>} [words] what its label names
 * @returns {RollCardAction}
 */
export const button = (act, icon, data, words = {}) => ({ action: PRESS, icon: `fas ${icon}`, label: loc(`press.${act}`, words), tooltip: loc("press.tip"), data: { act, ...data } });

/* ------------------------- what lasts ------------------------- */

/** @type {(ctx: Ctx, count: number, unit: string) => number | null} when a span from now is over */
export function endOf({ now, domain }, count, unit) {
  if (unit === "day") return now + count * secondsPerDay();
  if (unit === "week") return now + count * secondsPerWeek();
  if (unit === "openMonth") return nextMonthStart(now);
  const period = unit === "period" ? (domain ? musterPeriodOf(domain) : "") || "month" : unit;
  return periodsLater(now, period, count);
}

/** @type {(value: number, key: string) => string} a factor with its sign, any other figure with its own */
const figureText = (value, key) => (key === "levyTraining" || key === "mercenaryCrop" ? `×${value}` : signedText(value));

/** @type {(value: number | null, key: string) => string} */
export const effectText = (value, key) => loc(`effect.${key}`, { n: value === null ? "—" : figureText(value, key) });

/**
 * What an entry leaves in force, thrown for and dated, a row for each length of time; none for one that is over as it comes.
 * @param {Ctx} ctx
 * @param {Vagary} entry
 * @param {import("./vagary-logic.mjs").Lasting | null} [lasting]
 * @returns {Promise<Force[]>}
 */
async function lasts(ctx, entry, lasting = lastingOf(ctx.kind, entry.does ?? "")) {
  if (!lasting) return [];
  const { name, does = "", text } = entry;
  /** @type {Record<string, number | null>} */
  const effects = {};
  for (const [key, source] of Object.entries(lasting.effects)) effects[key] = await figureOf(source, ctx.figures, ctx.throwOne);
  const count = lasting.span ? await figureOf(lasting.span[0], ctx.figures, ctx.throwOne) : null;
  const until = lasting.span && count !== null ? endOf(ctx, count, lasting.span[1]) : null;
  const more = lasting.also ? await lasts(ctx, entry, lasting.also) : [];
  return [{ id: foundry.utils.randomID(), kind: ctx.kind, does, name, from: ctx.now, until, note: text, effects, then: null }, ...more];
}

/** @type {(name: string, ctx: Ctx, until: number, then: Then) => Force} what comes of a unit when its time is up */
const later = (name, { kind, now }, until, then) => ({ id: foundry.utils.randomID(), kind, does: "later", name, from: now, until, note: "", effects: {}, then });

/* ------------------------- the throws a result asks for ------------------------- */

/** The rungs of the Hireling Loyalty table, worst first, and the two that lose a hireling (RR 166). */
const LOYALTY_RUNGS = Object.freeze(["hostility", "resignation", "grudging", "loyal", "fanatic"]);
const LOST = Object.freeze(["hostility", "resignation"]);
const LOYALTY_CLAMPS = Object.freeze({ natural2: "resignation", natural12: "loyal" });

/**
 * A loyalty throw at a score.
 * @param {Ctx} ctx
 * @param {number} score
 */
async function throwLoyalty({ throwOne }, score) {
  const bands = /** @type {{key: string}[]} */ (printedBands("hirelingLoyalty", /** @type {never} */ (LOYALTY_RUNGS), "influence"));
  const natural = await throwOne("2d6");
  const total = natural + score;
  if (bands.length === 0) return { natural, total, result: null };
  const at = clampedAt(bands, Math.max(0, bands.indexOf(/** @type {never} */ (bracketRow(bands, total)))), natural, LOYALTY_CLAMPS);
  return { natural, total, result: bands[at]?.key ?? null };
}

/**
 * Throw for loyalty one after another until the first is lost.
 * @template T
 * @param {Ctx} ctx
 * @param {T[]} from in the order they throw
 * @param {(one: T) => {name: string, score: number}} read
 * @returns {Promise<{rows: RollCardRow[], lost: T | null}>}
 */
async function firstLost(ctx, from, read) {
  /** @type {RollCardRow[]} */
  const rows = [];
  for (const one of from) {
    const { name, score } = read(one);
    const { natural, total, result } = await throwLoyalty(ctx, score);
    const lost = LOST.includes(result ?? "");
    rows.push({ name, detail: loc("result.loyalty", { score: signedText(score) }), trace: String(natural), total, outcome: result === null ? loc("result.unread") : loc(`rung.${result}`), emphasis: lost ? "failure" : "success" });
    if (lost) return { rows, lost: one };
  }
  return { rows, lost: null };
}

/** @type {<T>(rows: T[], score: (row: T) => number | null) => T[]} the lowest score first */
const lowestFirst = (rows, score) => rows.toSorted((a, b) => (score(a) ?? 0) - (score(b) ?? 0));

/** @type {(actor: Actor.Stored) => {morale: number, loyalty: number, age: number}} */
export function scoresOf(actor) {
  const { details, retainer } = /** @type {{details?: {age?: unknown, morale?: unknown}, retainer?: {loyalty?: unknown, morale?: unknown}}} */ (actor.system);
  const loyalty = /** @type {{of: (actor: Actor.Stored) => number | null} | null} */ (/** @type {unknown} */ (services.get("hireling-loyalty")))?.of(actor);
  return { morale: Number(retainer?.morale ?? details?.morale) || 0, loyalty: loyalty ?? (Number(retainer?.loyalty) || 0), age: Number(details?.age) || 0 };
}

/** @type {(army: Army) => Commander[]} the commanders a leader could lose: all but the leader */
const officersOf = ({ commanders, leader }) => commanders.filter(({ actor }) => actor.uuid !== leader?.uuid);

/** @type {(ctx: Ctx, commanders: Commander[]) => Promise<{rows: RollCardRow[], lost: Commander | null}>} */
const loyaltyOfCommanders = (ctx, commanders) => firstLost(ctx, lowestFirst(commanders, ({ actor }) => scoresOf(actor).morale), ({ actor }) => ({ name: actor.name, score: scoresOf(actor).loyalty }));

/** @type {(unit: Unit) => string} */
const unitText = ({ name, type, troops }) => loc("result.unit", { name: name || type, n: String(troops) });

/** The words for a throw nobody was there to make. */
const NOBODY = Object.freeze({ commanders: "result.noCommanders", units: "result.noUnits", engines: "result.noEngines" });
/** @type {(who: keyof typeof NOBODY) => Outcome} */
const nobody = (who) => ({ lines: [loc(NOBODY[who])] });

/** @type {(unit: Unit) => Then} The button that takes a unit away. */
const dropOf = ({ group, stack, troops, name, type }) => ({ act: "drop", group: group.uuid, stack, count: troops, name: name || type });

/* ------------------------- commanders ------------------------- */

/** @type {Act} A commander steps down (JJ 112). */
async function resignation(ctx) {
  const from = officersOf(ctx.army);
  if (from.length === 0) return nobody("commanders");
  const { rows, lost } = await loyaltyOfCommanders(ctx, from);
  return lost ? { rows, lines: [loc("result.resigns", { name: lost.actor.name })], buttons: [button("vacate", "fa-door-open", { group: lost.group.uuid, name: lost.actor.name }, { name: lost.actor.name })] } : { rows, lines: [loc("result.allStay")] };
}

/**
 * A save each, one after another, until one of them fails it.
 * @param {Ctx} ctx
 * @param {Actor.Stored[]} people
 * @param {"death" | "paralysis"} save
 * @param {(a: Actor.Stored, b: Actor.Stored) => number} order who throws before whom
 * @returns {Promise<{rows: RollCardRow[], failed: Actor.Stored | null, unread: boolean}>} `unread` where somebody has no save on record
 */
export async function firstToFail(ctx, people, save, order) {
  /** @type {RollCardRow[]} */
  const rows = [];
  let unread = false;
  for (const actor of people.toSorted(order)) {
    const { roll, natural, total, target, success } = await saveThrow(/** @type {never} */ (actor), save, { situational: ctx.saves });
    if (roll) ctx.rolls.push(roll);
    rows.push({ name: actor.name, detail: loc("result.age", { n: String(scoresOf(actor).age || "—") }), trace: String(natural ?? "—"), total: total ?? "—", ...(target === null ? {} : { target }), emphasis: success === false ? "failure" : "success" });
    if (success === false) return { rows, failed: actor, unread };
    unread ||= success === null;
  }
  return { rows, failed: null, unread };
}

/** @type {Act} The oldest commander first, a Death save each until one fails (JJ 112, 114). */
async function casualty(ctx) {
  const all = [...new Map([...(ctx.army.leader ? [ctx.army.leader] : []), ...ctx.army.commanders.map(({ actor }) => actor)].map((actor) => [actor.uuid, actor])).values()];
  if (all.length === 0) return nobody("commanders");
  const { rows, failed, unread } = await firstToFail(ctx, all, "death", (a, b) => scoresOf(b).age - scoresOf(a).age);
  if (failed) return { rows, lines: [loc("result.dies", { name: failed.name })], buttons: [button("slain", "fa-skull", { actor: failed.uuid, name: failed.name }, { name: failed.name })] };
  return { rows, lines: [loc(unread ? "result.unsaved" : "result.allLive")] };
}

/**
 * A commander who may take their units to the other side (JJ 114).
 * @param {Ctx} ctx
 * @param {Army} army whose commander it is
 * @param {Actor.Stored | null} to the army they would join
 * @returns {Promise<Outcome>}
 */
async function defects(ctx, army, to) {
  const from = officersOf(army);
  if (from.length === 0) return nobody("commanders");
  const { rows, lost } = await loyaltyOfCommanders(ctx, from);
  if (!lost) return { rows, lines: [loc("result.allStay")] };
  const led = army.units.filter(({ group }) => group.uuid === lost.group.uuid);
  return {
    rows,
    lines: [loc(to ? "result.defects" : "result.waits", { name: lost.actor.name }), ...led.map(unitText)],
    buttons: to ? [button("defect", "fa-right-left", { group: lost.group.uuid, to: to.uuid, name: lost.actor.name }, { name: lost.actor.name })] : [],
  };
}

/** @type {Act} */
const defection = (ctx) => defects(ctx, ctx.army, ctx.foeGroup);
/** @type {Act} */
const foeDefection = (ctx) => (ctx.foe ? defects(ctx, ctx.foe, ctx.group) : { lines: [loc("result.noFoe")] });

/* ------------------------- units ------------------------- */

/** @type {Act} A paid unit goes once it has its wages (JJ 112). */
async function treachery(ctx, entry) {
  const from = lowestFirst(ctx.army.units.filter(({ source }) => source === "mercenary"), ({ loyalty }) => loyalty);
  if (from.length === 0) return nobody("units");
  const { rows, lost } = await firstLost(ctx, from, (unit) => ({ name: unitText(unit), score: unit.loyalty ?? 0 }));
  if (!lost) return { rows, lines: [loc("result.allStay")] };
  const paid = nextMonthStart(ctx.now);
  const day = paid === null ? ctx.now : paid + secondsPerDay();
  return { rows, lines: [loc("result.leaves", { name: unitText(lost), when: dateLabel(day) })], buttons: [button("drop", "fa-person-walking-arrow-right", { ...dropOf(lost) }, { name: unitText(lost) })], forces: [later(entry.name, ctx, day, dropOf(lost))] };
}

/** @type {Act} The unit of the lowest morale first (JJ 114). */
async function desertion(ctx) {
  const from = lowestFirst(ctx.army.units, ({ morale }) => morale);
  if (from.length === 0) return nobody("units");
  const { rows, lost } = await firstLost(ctx, from, (unit) => ({ name: unitText(unit), score: unit.loyalty ?? 0 }));
  if (!lost) return { rows, lines: [loc("result.allStay")] };
  const then = dropOf(lost);
  return {
    rows,
    lines: [loc("result.deserts", { name: unitText(lost) })],
    buttons: [button("drop", "fa-person-walking-arrow-right", { ...then }, { name: unitText(lost) }), ...(ctx.foeGroup ? [button("join", "fa-right-left", { ...then, to: ctx.foeGroup.uuid }, { name: unitText(lost) })] : [])],
  };
}

/**
 * A Death save for a unit or an engine, on the line of a fighter of a level (RR ch. 6).
 * @param {Ctx} ctx
 * @param {{level: number, bonus: number}} how
 */
export async function deathSave(ctx, { level, bonus }) {
  const target = monsterSaveRow({ class: "fighter", level })?.death ?? null;
  if (target === null) return null;
  const natural = await ctx.throwOne("1d20");
  const total = natural + bonus + ctx.saves;
  return { natural, total, target, success: saveSucceeds({ natural, total, target }) };
}

/** @type {Act} What a sickness does (JJ 114): the type, a save for each unit, the sick at rest, and those that die of it at its end. */
async function disease(ctx) {
  const kinds = /** @type {{rows?: {name: string, min: number, max: number, bonus: number, lasts: string, unit: string, diesBy?: number}[]} | null} */ (optTable("vagaries", "diseases"))?.rows ?? [];
  if (kinds.length === 0) return { lines: [loc("result.noDiseases")] };
  const thrown = await ctx.throwOne("1d100");
  const kind = /** @type {(typeof kinds)[number]} */ (bracketRow(kinds, thrown) ?? kinds[0]);
  /** @type {RollCardRow[]} */
  const rows = [{ name: kind.name, detail: loc("result.disease", { bonus: signedText(kind.bonus) }), total: thrown }];
  /** @type {Force[]} */
  const forces = [];
  const units = ctx.army.units.filter(({ out }) => !out);
  for (const unit of units) {
    const save = await deathSave(ctx, { level: 0, bonus: kind.bonus });
    if (!save) {
      rows.push({ name: unitText(unit), detail: loc("result.noSave"), total: "—" });
      continue;
    }
    const { natural, total, target, success } = save;
    const dies = !success && deadly({ natural, total, target }, kind.diesBy);
    const sickness = dies ? "result.sickDies" : "result.sick";
    rows.push({ name: unitText(unit), trace: String(natural), total, target, outcome: loc(success ? "result.well" : sickness), emphasis: success ? "success" : "failure" });
    if (success) continue;
    const until = /** @type {number} */ (endOf(ctx, await ctx.throwOne(kind.lasts || "1"), kind.unit || "week"));
    await armies()?.restTroops(unit.group, unit.stack, { until, note: kind.name });
    forces.push(later(loc("result.sickUnit", { disease: kind.name, name: unitText(unit) }), ctx, until, { ...dropOf(unit), act: dies ? "drop" : "well" }));
  }
  return { rows, forces, lines: units.length === 0 ? [loc(NOBODY.units)] : [loc("result.cure")] };
}

/** @type {(ctx: Ctx) => Promise<string>} the kind of troops a leader's following is drawn from (RR 334), "" where the table is not read */
export async function troopType({ leader, throwOne }) {
  const answer = await platoonAnswer(/** @type {{details?: {class?: string}} | undefined} */ (leader?.system)?.details?.class ?? "", throwOne);
  return answer ?? "";
}

/**
 * The button that takes a unit on, sized by the realm (JJ 111, 113).
 * @param {Ctx} ctx
 * @param {{type: string, veteran: boolean, loyalty?: number}} unit
 */
function offer({ group, army, figures, tier }, { type, veteran, loyalty = 0 }) {
  const mounted = troopRow({ type, veteran })?.mounted ?? false;
  const count = unitSize(figures, tier, mounted) ?? 0;
  const to = group ?? army.commanders[0]?.group ?? null;
  return { count, buttons: [button("hire", "fa-handshake", { group: to?.uuid ?? "", type, count, veteran, loyalty }, { type: type || loc("result.anyType"), n: String(count) })] };
}

/** @type {Act} A company for hire (JJ 112, 115). */
async function mercenaries(ctx) {
  const type = await troopType(ctx);
  const chance = Number(ctx.figures["veteranChance"]) || 0;
  const thrown = await ctx.throwOne("1d100");
  const veteran = thrown <= chance;
  const { count, buttons } = offer(ctx, { type, veteran });
  return { rows: [{ name: type || loc("result.anyType"), detail: loc(veteran ? "result.veteran" : "result.regular", { chance: String(chance), thrown: String(thrown) }), total: count }], buttons, lines: type ? [] : [loc("result.pickType")] };
}

/** @type {Act} Troops of a sort the realm does not raise (JJ 112). */
async function foreignLegion(ctx) {
  const market = largestMarket(ctx.domain);
  const rows = /** @type {{rows?: {type: string, byMarketClass?: unknown[]}[]} | null} */ (optTable("availability", "mercenaryAvailability"))?.rows ?? [];
  const held = (/** @type {{byMarketClass?: unknown[]}} */ { byMarketClass }) => market !== null && Boolean(byMarketClass?.[market - 1]);
  const strange = rows.filter((row) => !held(row));
  const from = strange.length > 0 ? strange : rows;
  const type = from.length > 0 ? from[(await ctx.throwOne(`1d${from.length}`)) - 1]?.type ?? "" : "";
  const loyalty = Number(ctx.figures["foreignLoyalty"]) || 0;
  const { count, buttons } = offer(ctx, { type, veteran: false, loyalty });
  return { rows: [{ name: type || loc("result.anyType"), detail: loc("result.foreign", { n: signedText(loyalty) }), total: count }], buttons, lines: type ? [] : [loc("result.pickType")] };
}

/** @type {(domain: DomainActor | null) => number | null} the class of the realm's largest market, 1 the largest */
function largestMarket(domain) {
  const classes = /** @type {{uuid?: string}[]} */ (domain ? rowsOf(domain.system.holdings) : []).flatMap(({ uuid }) => {
    const { system } = /** @type {{system?: {marketClass?: number | null}} | null} */ (uuid ? docOf(uuid) : null) ?? {};
    return typeof system?.marketClass === "number" ? [system.marketClass] : [];
  });
  return classes.length > 0 ? Math.min(...classes) : null;
}

/* ------------------------- people who come ------------------------- */

/** @type {(title: string) => {title: string, level: number} | null} a mercenary officer's row by rank (RR ch. 4) */
const officer = (title) => /** @type {{rows: {title: string, level: number}[]} | null} */ (optTable("wages", "mercenaryOfficers"))?.rows.find((row) => row.title.toLowerCase().includes(title)) ?? null;

/** @type {Readonly<Record<Tier, string>>} The rank that leads raiders, by the size of the realm (JJ 112). */
const RAIDERS = Object.freeze({ County: "captain", Duchy: "colonel", Kingdom: "general" });

/** @type {Readonly<Record<string, string>>} The rank a young captain has, by the realm (JJ 112). */
const RANKS = Object.freeze({ empire: "general", kingdom: "colonel", principality: "major", duchy: "major" });

/** @type {Act} */
function boldCaptain({ figures, leader, realmKind }) {
  const row = officer(RANKS[realmKind] ?? "captain");
  const loyalty = Number(figures["captainLoyalty"]) || 0;
  const level = row?.level ?? 0;
  return { rows: [{ name: row?.title ?? loc("result.officer"), detail: loc("result.captain", { n: signedText(loyalty) }), total: level || "—" }], buttons: [button("make", "fa-user-plus", { level, classKey: "fighter", loyalty, employer: leader?.uuid ?? "" }, { level: String(level) })] };
}

/** @type {Act} An adventurer looking for a master (JJ 112). */
async function soldierOfFortune({ leader, figures }) {
  const below = figures["soldierBelow"];
  const own = Number(/** @type {{details?: {level?: unknown}} | undefined} */ (leader?.system)?.details?.level) || 0;
  const level = typeof below === "number" ? Math.max(0, own - below) : own;
  const maker = /** @type {{rollClass: () => Promise<string | null>} | null} */ (/** @type {unknown} */ (services.get("npc-maker")));
  const classKey = (await maker?.rollClass()) ?? "special";
  return { rows: [{ name: loc("result.soldier"), detail: loc("result.belowLeader", { own: String(own), below: String(below ?? "—") }), total: level }], buttons: [button("make", "fa-user-plus", { level, classKey, loyalty: 0, employer: leader?.uuid ?? "" }, { level: String(level) })] };
}

/** @type {Act} Holy men who come to serve; how many and of what level (JJ 115). */
async function ministers({ figures, throwOne }) {
  const [dice, level] = [figures["ministerDice"], figures["ministerLevel"]];
  if (typeof dice !== "string" || typeof level !== "string") return {};
  const count = await throwOne(dice);
  const levels = [];
  for (let i = 0; i < count; i += 1) levels.push(await throwOne(level));
  return { rows: [{ name: loc("result.crusaders"), detail: loc("result.levels", { list: levels.toSorted((a, b) => b - a).join(", ") }), total: count }] };
}

/* ------------------------- realms ------------------------- */

/** @type {(ctx: Ctx) => {name: string, families: number}[]} the other rulers' realms, the nearest in size first */
function neighbors({ domain }) {
  const own = domain ? realmFamilies(domain) : 0;
  const lord = (/** @type {DomainActor} */ one) => !one.system.parentUuid && one.uuid !== domain?.uuid && one.system.rulerUuid !== domain?.system.rulerUuid;
  return nearest(/** @type {DomainActor[]} */ (/** @type {unknown} */ (allDomains())).filter(lord).map((one) => ({ name: one.name, families: realmFamilies(one) })), own);
}

/** The most realms a card offers. */
const OFFERED = 3;

/** @type {(ctx: Ctx, total: (families: number) => string | number) => Outcome} */
export function realmsOffered(ctx, total) {
  const near = neighbors(ctx).slice(0, OFFERED);
  if (near.length > 0) return { rows: near.map(({ name, families }, i) => ({ name, detail: loc("result.families", { n: String(families) }), total: total(families), emphasis: i === 0 ? "neutral" : "muted" })), lines: [loc("result.nearest")] };
  return { lines: [loc("result.noRealm")], buttons: ctx.domain ? [button("again", "fa-dice-d20", { domain: ctx.domain.uuid, kind: ctx.kind })] : [] };
}

/** @type {Act} */
const alliance = (ctx) => realmsOffered(ctx, (families) => (typeof ctx.figures["allyGp"] === "number" ? loc("result.troopsWorth", { gp: gpText(families * ctx.figures["allyGp"]) }) : "—"));
/** @type {Act} */
const warDeclared = (ctx) => realmsOffered(ctx, () => "");

/** @type {Act} The lesser of the army's wages and what the realm's families give (JJ 112). */
function tribute({ army, domain, figures }) {
  const wages = army.units.reduce((sum, { wage }) => sum + (wage ?? 0), 0);
  const families = domain ? realmFamilies(domain) : 0;
  const rate = figures["tributeGp"];
  const given = typeof rate === "number" ? families * rate : null;
  const gp = Math.floor(given === null ? wages : Math.min(wages, given));
  return {
    rows: [{ name: loc("result.wages"), total: gpText(wages) }, { name: loc("result.given"), detail: loc("result.families", { n: String(families) }), total: given === null ? "—" : gpText(given) }, { name: loc("result.tribute"), total: gpText(gp), emphasis: "neutral" }],
    buttons: domain ? [button("tribute", "fa-coins", { domain: domain.uuid, gp }, { gp: gpText(gp) })] : [],
  };
}

/** @type {Act} The raiders, their officers and who rides with them (JJ 112-113). */
async function brigands({ kind, domain, figures, tier, throwOne }, entry) {
  const [foot, horse] = [unitSize(figures, tier, false), unitSize(figures, tier, true)];
  const [captain, lieutenant] = [figures[`captain${tier}`], figures[`lieutenant${tier}`]];
  /** @type {RollCardRow[]} */
  const rows = [
    { name: loc("result.bowmen"), total: foot ?? "—" },
    { name: loc(kind === "war" ? "result.mediumHorse" : "result.lightHorse"), total: horse ?? "—" },
    ...(kind === "war" ? [{ name: loc("result.lieutenants"), detail: loc("result.level"), total: lieutenant ?? "—" }, { name: loc("result.captainOf"), detail: loc("result.level"), total: captain ?? "—" }] : [{ name: loc(`result.leader${tier}`), detail: loc("result.level"), total: officer(RAIDERS[tier])?.level ?? "—" }]),
  ];
  const level = figures[`caster${tier}`];
  for (const who of /** @type {const} */ (["crusader", "mage"])) {
    const chance = Number(figures[`${who}Chance`]) || 0;
    const thrown = await throwOne("1d100");
    const comes = thrown <= chance;
    rows.push({ name: loc(`result.${who}`), detail: loc("result.chance", { chance: String(chance), thrown: String(thrown) }), total: comes && typeof level === "string" ? await throwOne(level) : "—", outcome: loc(comes ? "result.comes" : "result.absent"), emphasis: comes ? "neutral" : "muted" });
  }
  return { rows, buttons: domain ? [button("encounter", "fa-flag", { domain: domain.uuid, name: entry.name, count: (foot ?? 0) + (horse ?? 0) })] : [] };
}

/* ------------------------- engines and spies ------------------------- */

/** @type {Act} A Death save for each piece the army takes with it (JJ 115). */
async function siegeTrain(ctx) {
  if (ctx.engines.length === 0) return nobody("engines");
  /** @type {RollCardRow[]} */
  const rows = [];
  /** @type {RollCardAction[]} */
  const buttons = [];
  for (const { uuid, manned } of ctx.engines) {
    const engine = /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
    if (!engine) continue;
    const save = await deathSave(ctx, { level: manned ? Number(ctx.figures["crewedLevel"]) || 0 : 0, bonus: 0 });
    rows.push({ name: engine.name, detail: loc(manned ? "result.manned" : "result.unmanned"), ...(save ? { trace: String(save.natural), total: save.total, target: save.target, outcome: loc(save.success ? "result.holds" : "result.breaks"), emphasis: save.success ? "success" : "failure" } : { total: "—", outcome: loc("result.noSave") }) });
    if (save && !save.success) buttons.push(button("wreck", "fa-hammer", { actor: engine.uuid, name: engine.name }, { name: engine.name }));
  }
  return { rows, buttons };
}

/** @type {Act} Pieces somebody laid by, each of another kind (JJ 113). */
async function magazine({ figures, throwOne }) {
  const [dice, days] = [figures["magazineDice"], figures["magazineDays"]];
  const pieces = /** @type {{rows: {id: string, name: string}[]} | null} */ (optTable("sieges", "engines"))?.rows.filter(({ id }) => ARTILLERY.includes(id)) ?? [];
  if (typeof dice !== "string" || typeof days !== "string") return {};
  const count = await throwOne(dice);
  /** @type {RollCardRow[]} */
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const [piece] = pieces.length > 0 ? pieces.splice((await throwOne(`1d${pieces.length}`)) - 1, 1) : [];
    rows.push({ name: piece?.name ?? loc("result.piece", { n: String(i + 1) }), detail: loc("result.ammunition"), total: await throwOne(days) });
  }
  return { rows };
}

/** @type {Act} What a caught spy gives away (JJ 115). */
async function spy({ figures, throwOne }) {
  const dice = figures["spyFacts"];
  return typeof dice === "string" ? { rows: [{ name: loc("result.spyFacts"), total: await throwOne(dice) }] } : {};
}

/* ------------------------- the way in ------------------------- */

/** @type {Readonly<Record<string, Act>>} What each result does beside what it leaves in force; one not listed leaves only that, or nothing. */
const ACTS = Object.freeze({ resignation, casualty, defection, foeDefection, treachery, desertion, disease, mercenaries, foreignLegion, boldCaptain, soldierOfFortune, ministers, alliance, warDeclared, tribute, brigands, siegeTrain, magazine, spyFound: spy, spyLost: spy });

/**
 * Carry a result out: its throws, its buttons, and what it leaves in force.
 * @param {Ctx} ctx
 * @param {Vagary} entry
 * @returns {Promise<{rows: RollCardRow[], lines: string[], buttons: RollCardAction[], forces: Force[]}>}
 */
export async function carryOut(ctx, entry) {
  const { rows = [], lines = [], buttons = [], forces = [] } = (await ACTS[entry.does ?? ""]?.(ctx, entry)) ?? {};
  const lasting = await lasts(ctx, entry);
  const told = lasting.flatMap(({ effects, until }) => [...Object.entries(effects).map(([key, value]) => effectText(value, key)), loc(until === null ? "card.untilEnded" : "card.until", { when: until === null ? "" : dateLabel(until) })]);
  return { rows, buttons, lines: [...told, ...lines].filter(Boolean), forces: [...lasting, ...forces] };
}
