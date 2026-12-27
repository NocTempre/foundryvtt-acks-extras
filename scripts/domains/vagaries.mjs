// @ts-check
/* global game */
/**
 * What befalls a ruler raising troops this month (JJ 111-112): one roll on the
 * imported table, the day it comes on, and its result carried out. What comes is
 * written to a field of the month, and what lasts of it to the domain's own list
 * (`vagary-throw.mjs`).
 */
import { monthSet, sacredOf } from "./month.mjs";
import { armyOfDomain, realmKindOf } from "./vagary-army.mjs";
import { carryOut } from "./vagary-acts.mjs";
import { beyond, tierOf } from "./vagary-logic.mjs";
import { VAGARY_PREFIX, addForces, askVagary, diceBox, drawVagary, drawnRow, entriesOf, figuresNow, postVagary, recordOf, vagarySet } from "./vagary-throw.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import * as services from "../lib/services.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { docOf, makeLoc, replaced, wholeDoc } from "../lib/util.mjs";
import { dateLabel, monthStart, nextMonthStart, secondsPerDay } from "../lib/world-time.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {import("./vagary-throw.mjs").Said} Said */
/** @typedef {import("./vagary-throw.mjs").Part} Part */
/** @typedef {{uuid: string, name: string, families: number}} Town */
/** @typedef {{button: (place: Town, shift: {steps: number, months: number, note: string}) => import("../lib/roll-card.mjs").RollCardAction}} MarketShift */

const loc = makeLoc(VAGARY_PREFIX);

/** The name the roll's modifier is saved under among the month's figures. */
const MODIFIER_KEY = "vagaryModifier";

/**
 * The month a moment is in: its first moment and its days, null with no calendar to bound it.
 * @param {number} at
 * @returns {{start: number, days: number} | null}
 */
function monthSpan(at) {
  const start = monthStart(at);
  const end = nextMonthStart(at);
  return start === null || end === null ? null : { start, days: Math.max(1, Math.round((end - start) / secondsPerDay())) };
}

/**
 * The day of the month it comes on, "" with no calendar.
 * @param {number} at
 * @param {number | null | undefined} typed
 * @param {(formula: string) => Promise<number>} throwOne
 */
async function dayOf(at, typed, throwOne) {
  const span = monthSpan(at);
  if (!span) return "";
  const day = typed ?? (await throwOne(`1d${span.days}`));
  return dateLabel(span.start + (day - 1) * secondsPerDay());
}

/**
 * The button that moves the class of the domain's largest settlement with a market, for an entry that does.
 * @param {DomainActor} domain
 * @param {Vagary | null} entry
 * @param {(formula: string) => Promise<number>} throwOne
 */
export async function shiftButtons(domain, entry, throwOne) {
  const service = /** @type {MarketShift | null} */ (/** @type {unknown} */ (services.get("market-shift")));
  if (!service || !entry?.classSteps || !entry.classMonths) return [];
  const towns = /** @type {{uuid?: string}[]} */ (rowsOf(domain.system.holdings)).flatMap(({ uuid }) => {
    const place = /** @type {{uuid: string, name: string, system?: {market?: {urbanFamilies?: number | null} | null}} | null} */ (uuid ? docOf(uuid) : null);
    return place?.system?.market ? [{ uuid: place.uuid, name: place.name, families: place.system.market.urbanFamilies ?? 0 }] : [];
  });
  const [town] = towns.toSorted((a, b) => b.families - a.families);
  return town ? [service.button(town, { steps: entry.classSteps, months: await throwOne(entry.classMonths), note: entry.name })] : [];
}

/**
 * What moves the roll: the domain's morale (RR 350-351), or the modifier a hand saved over it.
 * @param {DomainActor} domain
 * @returns {Part[]}
 */
function recruitParts(domain) {
  const saved = domain.system.month.edits[MODIFIER_KEY];
  if (typeof saved === "number") return [{ label: loc("part.saved"), value: saved }];
  const morale = /** @type {{of: (domain: DomainActor) => {recruit?: number | null} | null} | null} */ (/** @type {unknown} */ (services.get("domain-morale")))?.of(domain)?.recruit ?? 0;
  return morale === 0 ? [] : [{ label: loc("part.morale"), value: morale }];
}

const sumOf = (/** @type {Part[]} */ parts) => parts.reduce((sum, { value }) => sum + value, 0);

/** @type {(sacred: number) => "better" | "worse" | null} which of two throws a consecration keeps */
function keepOf(sacred) {
  if (sacred === 0) return null;
  return sacred > 0 ? "better" : "worse";
}

/**
 * Roll what comes and when, carry it out, write it to the month, and post it to the Judge.
 * @param {DomainActor} domain
 * @param {Said} said
 * @param {number} now
 */
async function throwVagary(domain, said, now) {
  await vagarySet.load();
  const actor = /** @type {Actor.Stored} */ (/** @type {unknown} */ (domain));
  const { rolls, throwOne } = diceBox();
  // A consecrated ruler throws twice and takes the better, one whose consecration went awry the worse (RR 422).
  const drawn = await drawVagary("recruitment", said, { parts: recruitParts(domain), keep: keepOf(sacredOf(domain)), throwOne });
  const { entry } = drawn;
  const { row, text } = drawnRow(drawn);
  if (!entry) return postVagary(actor, { title: loc("title.recruitment"), rows: [row], lines: [text] }, rolls);
  const end = beyond(entriesOf("recruitment"), drawn.total);
  const when = await dayOf(now, said.day, throwOne);
  const realmKind = realmKindOf(domain);
  const ctx = { kind: /** @type {const} */ ("recruitment"), domain, group: null, leader: /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid)), army: armyOfDomain(domain), foe: null, foeGroup: null, engines: recordOf(actor).engines, figures: figuresNow(), tier: tierOf(realmKind), realmKind, now, saves: said.saves ?? 0, throwOne, rolls };
  const result = await carryOut(ctx, entry);
  await domain.update(/** @type {never} */ ({ "system.month.vagary": when ? loc("kept", { name: entry.name, when }) : entry.name }));
  await addForces(actor, result.forces);
  return postVagary(actor, {
    title: loc("title.recruitment"),
    rows: [row],
    results: result.rows,
    lines: [text, end ? loc(`card.${end}`) : "", when ? loc("card.when", { when }) : "", ...result.lines, loc("card.cite.recruitment")],
    buttons: [...result.buttons, ...(await shiftButtons(domain, entry, throwOne))],
  }, rolls);
}

/** Keep a modifier for the month's rolls, or drop the one kept. */
async function keepModifier(/** @type {DomainActor} */ domain, /** @type {number | null} */ modifier) {
  const { [MODIFIER_KEY]: _old, ...others } = domain.system.month.edits;
  await domain.update(/** @type {never} */ ({ "system.month.edits": replaced(modifier === null ? others : { ...others, [MODIFIER_KEY]: modifier }) }));
}

/** Roll a vagary of recruitment: a click rolls, a right click asks the board first. */
export const pressVagary = monthSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event | null} event none where the whole realm is rolled for
   */
  (domain, event) => withSwap(async (swap) => {
    const said = event && asksBoard(event) ? await askVagary("recruitment", swap, { modifier: sumOf(recruitParts(domain)), day: true, save: (modifier) => keepModifier(domain, modifier) }) : {};
    if (said) await throwVagary(domain, said, game.time.worldTime);
  }),
);

/** Roll for a ruler whose month is owed one, in the month a moment is in. */
export const owedVagary = monthSet.command((/** @type {DomainActor} */ domain, /** @type {number} */ at) => throwVagary(domain, {}, at));
