// @ts-check
/* global game, Hooks */
/**
 * The vagaries of war (JJ 113-115): an army on campaign is thrown for each week
 * once it has been out long enough, and one in a siege twice with the worse
 * standing. Where the army is, since when, its enemy and its artillery are said
 * in the Vagaries window (`apps/vagaries-window.mjs`) and kept on the army's
 * group. The clock's own part of every kind is here too: a week's throw, a
 * recruiting ruler's, and the end of what was in force.
 */
import { MODULE_ID } from "./constants.mjs";
import { allDomains, domainOf, isDomain } from "./domains.mjs";
import { armyAt, domainOfLeader, leaderOf, realmKindOf } from "./vagary-army.mjs";
import { armies, button, carryOut } from "./vagary-acts.mjs";
import { awaitsRoll, inSiege, nextThrow, spent, throwsBetween, tierOf, totalOf } from "./vagary-logic.mjs";
import { bindVagaryCard } from "./vagary-press.mjs";
import { VAGARIES_FLAG, VAGARY_PREFIX, addForces, askVagary, diceBox, drawVagary, drawnRow, effectsOn, figuresNow, forcesOf, postVagary, recordOf, vagarySet, writeRecord } from "./vagary-throw.mjs";
import { owedPeace } from "./peace.mjs";
import { countsIn, movesMonth } from "./peace-logic.mjs";
import { openDomainMonth } from "./month.mjs";
import { owedVagary } from "./vagaries.mjs";
import { automated, unswitched } from "../lib/automations.mjs";
import { worldGroups } from "../lib/group-logic.mjs";
import * as services from "../lib/services.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc, wholeDoc } from "../lib/util.mjs";
import { monthsToDays, onWorldTimeAdvanced, secondsPerDay, secondsPerWeek } from "../lib/world-time.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./vagary-throw.mjs").Said} Said */
/** @typedef {import("./vagary-throw.mjs").Part} Part */
/** @typedef {import("./vagary-logic.mjs").Force} Force */

const loc = makeLoc(VAGARY_PREFIX);

/** How long a week is and how long an army is out before its first throw, by the imported figure. */
function times() {
  const { monthsOut } = figuresNow();
  return { week: secondsPerWeek(), grace: typeof monthsOut === "number" ? (monthsToDays(monthsOut) ?? 0) * secondsPerDay() : 0 };
}

/** @type {(group: Actor.Stored) => number | null} When an army is next thrown for, null for one that is not. */
export const warThrowAt = (group) => nextThrow(recordOf(group), { now: game.time.worldTime, ...times() });

/** @type {(group: Actor.Stored) => Part[]} The omens that wait for an army's next roll. */
const omensOf = (group) => recordOf(group).rows.filter(awaitsRoll).map(({ name, effects }) => ({ label: name, value: Number(effects["nextRoll"]) }));

/** @type {(parts: Part[]) => number} */
const sumOf = (parts) => parts.reduce((sum, { value }) => sum + value, 0);

/** @type {(group: Actor.Stored) => Part[]} What moves an army's roll: the omens that wait for it, and the modifier a hand saved. */
function warParts(group) {
  const { modifier } = recordOf(group);
  return [...omensOf(group), ...(modifier === null ? [] : [{ label: loc("part.saved"), value: modifier }])];
}

/**
 * Throw for an army, carry the result out and post it to the Judge. An omen counts for one throw and is spent by it.
 * @param {Actor.Stored} group
 * @param {Said} said
 * @param {number} [now] the moment it is thrown for
 */
async function throwWar(group, said, now = game.time.worldTime) {
  await vagarySet.load();
  const { where, foe, engines } = recordOf(group);
  const { rolls, throwOne } = diceBox();
  const drawn = await drawVagary("war", said, { parts: warParts(group), keep: inSiege(where) ? "worse" : null, throwOne });
  const { entry } = drawn;
  const { row, text } = drawnRow(drawn);
  if (!entry) return postVagary(group, { title: loc("title.war"), rows: [row], lines: [text] }, rolls);
  await writeRecord(group, ({ rows }) => ({ rows: rows.map(spent) }));
  const leader = leaderOf(group);
  const domain = domainOfLeader(leader);
  const realmKind = realmKindOf(domain);
  const foeGroup = /** @type {Actor.Stored | null} */ (wholeDoc(foe));
  const result = await carryOut({ kind: "war", domain, group, leader, army: armyAt(group), foe: foeGroup ? armyAt(foeGroup) : null, foeGroup, engines, figures: figuresNow(), tier: tierOf(realmKind), realmKind, now, saves: said.saves ?? 0, throwOne, rolls }, entry);
  await addForces(group, result.forces);
  return postVagary(group, { title: loc("title.war"), rows: [row], results: result.rows, lines: [text, ...result.lines, loc("card.cite.war")], buttons: result.buttons }, rolls);
}

/** Roll a vagary of war for an army: a click rolls, a right click asks the board first. */
export const pressWar = vagarySet.command(
  /**
   * @param {Actor.Stored} group
   * @param {Event | null} event
   */
  (group, event) => withSwap(async (swap) => {
    const said = event && asksBoard(event) ? await askVagary("war", swap, { modifier: sumOf(warParts(group)), save: (modifier) => writeRecord(group, () => ({ modifier: modifier === null ? null : modifier - sumOf(omensOf(group)) })) }) : {};
    if (said) await throwWar(group, said);
  }),
);

/* ------------------------- the clock ------------------------- */

/** @type {(actor: Actor.Stored) => boolean} */
const keepsRecord = (actor) => Boolean(actor.getFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (VAGARIES_FLAG)));

/** Everyone a vagary of recruitment or war may be in force for. */
const holders = () => [.../** @type {Actor.Stored[]} */ (/** @type {unknown} */ (allDomains())), .../** @type {Actor.Stored[]} */ (worldGroups())].filter(keepsRecord);

/**
 * Run a clock's pass over many actors, one that fails leaving the rest.
 * @template T
 * @param {T[]} rows
 * @param {(row: T) => Promise<unknown>} run
 */
async function each(rows, run) {
  for (const row of rows) {
    try {
      await run(row);
    } catch (error) {
      console.error(`${MODULE_ID} | a vagary could not be settled`, error);
    }
  }
}

/** The weekly throws that fell due while the clock moved. */
async function throwDue(/** @type {number} */ now, /** @type {number} */ dt) {
  const armed = /** @type {Actor.Stored[]} */ (worldGroups()).filter((group) => recordOf(group).where !== "garrison");
  if (armed.length === 0) return;
  await vagarySet.load();
  await each(armed, async (group) => {
    for (const at of throwsBetween(recordOf(group), { from: now - dt, to: now, ...times() })) {
      await writeRecord(group, () => ({ thrownTo: at }));
      await throwWar(group, {}, at);
    }
  });
}

/** A ruler raising troops whose month has had no vagary yet. */
const throwOwed = (/** @type {number} */ now, /** @type {number} */ dt) => each(
  /** @type {DomainActor[]} */ (/** @type {unknown} */ (allDomains())).filter(({ system: { month } }) => month.recruiting && !month.vagary),
  (domain) => owedVagary(domain, now - dt),
);

/** @type {Readonly<Record<string, string>>} What a card says of a vagary's end that brings something. */
const END_WORDS = Object.freeze({ drop: "goes", peace: "follows" });

/** @type {(then: Force["then"]) => import("../lib/roll-card.mjs").RollCardAction[]} The button for what the end of a vagary brings. */
function endButtons(then) {
  if (then?.act === "drop" && armies()) return [button("drop", "fa-person-walking-arrow-right", { ...then }, { name: then.name })];
  return then?.act === "peace" ? [button("following", "fa-dice-d20", { domain: then.group, entry: then.stack, every: then.every ?? "" }, { name: then.name })] : [];
}

/** @type {(actor: Actor.Stored, force: Force) => boolean} Whether a vagary whose time is up still counts in the month its domain has yet to run. */
function monthNeeds(actor, force) {
  if (!isDomain(actor) || !movesMonth(force)) return false;
  const now = game.time.worldTime;
  return countsIn(force, { since: openDomainMonth(/** @type {DomainActor} */ (/** @type {unknown} */ (actor))).since ?? now, now });
}

/** Take away what is over, and hand the Judge what the end of it brings. An omen still waiting for an army's next roll stays. */
const settleOver = () => each(holders(), async (actor) => {
  const out = recordOf(actor).where !== "garrison";
  const past = forcesOf(actor).past.filter((force) => !(out && awaitsRoll(force)) && !monthNeeds(actor, force));
  if (past.length === 0) return;
  const ids = new Set(past.map(({ id }) => id));
  await writeRecord(actor, ({ rows }) => ({ rows: rows.filter(({ id }) => !ids.has(id)) }));
  await postVagary(actor, {
    title: loc("title.over"),
    rows: past.map(({ name, then }) => ({ name, total: "", outcome: loc(`result.${END_WORDS[then?.act ?? ""] ?? "over"}`), emphasis: then ? "failure" : "muted" })),
    lines: [],
    buttons: past.flatMap(({ then }) => endButtons(then)),
  }, []);
});

/**
 * What one figure comes to in the realm a place stands in, its neutral value where no domain holds the place.
 * @param {Actor.Stored} place
 * @param {string} key
 */
function effectAt(place, key) {
  const domain = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (domainOf(/** @type {never} */ (place))));
  return totalOf(domain ? effectsOn(domain) : [], key);
}

/** The weekly throws under way: what they leave in force is settled after them. */
let throwing = Promise.resolve();

/** Bind the cards, answer for what is in force, and watch the clock. Called once, at init. */
export function installVagaries() {
  services.register("troop-effects", { of: effectsOn, at: effectAt });
  services.register("month-vagary", { due: owedPeace });
  services.register("campaign-income.vagaries", { of: tributesOf });
  Hooks.on("renderChatMessageHTML", unswitched((_message, html) => {
    bindVagaryCard(html);
  }));
  onWorldTimeAdvanced(automated("automateRecruitVagaries", (now, dt) => {
    void throwOwed(now, dt);
  }));
  onWorldTimeAdvanced(automated("automateWarVagaries", (now, dt) => {
    throwing = throwing.then(() => throwDue(now, dt)).catch(console.error);
  }));
  onWorldTimeAdvanced(automated("automateVagaryEnds", () => {
    void throwing.then(settleOver);
  }));
}

/** Coin a tribute brought a ruler, which counts as domain income toward campaign experience (JJ 112). */
const tributesOf = (/** @type {Actor.Stored} */ { uuid }) => /** @type {Actor.Stored[]} */ (/** @type {unknown} */ (allDomains())).filter((domain) => /** @type {DomainActor} */ (/** @type {unknown} */ (domain)).system.rulerUuid === uuid).flatMap((domain) => recordOf(domain).tributes.map(({ at, gp }) => ({ key: "domain", at, gp })));
