// @ts-check
/* global Combat, Hooks, canvas, game */
/**
 * A skirmish as it is played (SKS 2-8): drawn up on the map from the window of
 * its fight, a turn in the tracker for each commander and free hero, the orders
 * a commander spends points on, and the losses told back to the fight at its
 * end. A player's order goes to the Judge's seat, which writes it.
 */
import { automated, automationOn, unswitched } from "../lib/automations.mjs";
import { speedsOf } from "../lib/capacity.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { bodyDown } from "../lib/hp-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { registerInitiativeShift } from "../lib/patches/initiative-card.mjs";
import { postToTable } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { registerHandler, relayToGM, senderOwns } from "../lib/sockets.mjs";
import { optTable } from "../lib/tables.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { makeLoc } from "../lib/util.mjs";
import { SKIRMISH_PREFIX } from "./constants.mjs";
import { fightNow, rollFight, writeFight } from "./fight.mjs";
import { bandsFrom } from "./unit-source.mjs";
import { fightOf } from "./fight-of.mjs";
import { alone, breaksOf, costOf, initiativeShift, otherSide, personOf, platoonOf, SIDES, sideNow, skirmishSet, writePlatoons } from "./skirmish.mjs";
import { installAttackCards, platoonAttack, shoots } from "./skirmish-attack.mjs";
import { clearGround, drawUp, fits, joinGround, layOut, march, onStandardMoved, platoonTokens, standOf, standing, tokenOfPerson, wayTo } from "./skirmish-ground.mjs";
import { STEADFAST, nimble, openTo } from "./skirmish-logic.mjs";
import { installSkirmishMorale } from "./skirmish-morale.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish.mjs").SideKey} SideKey */
/** @typedef {{platoon: string, move: string, act: string, against: string, feet?: number | null, cost?: number | null, strike?: Partial<import("./skirmish-attack.mjs").Hand>}} Order */

const loc = makeLoc(SKIRMISH_PREFIX);
const ORDER = "skirmishOrder";
/** Two fronts this near are engaged, in feet. */
const TOUCH = 5;
/** What each way of moving, and each act, leaves a platoon in. */
const STATE_OF = Object.freeze(/** @type {Record<string, string | undefined>} */ ({ charge: "charging", withdraw: "withdrawing", retreat: "retreating", defend: "defending", ready: "readied", cast: "casting" }));

export const combatOf = (/** @type {FightItem} */ { system }) => /** @type {Combat.Stored | null} */ (/** @type {unknown} */ (game.combats.get(system.skirmish.combatId) ?? null));

/** Whether a fight is being fought on a map now. */
export const underWay = (/** @type {FightItem} */ item) => combatOf(item) !== null;

/* ------------------------- its beginning and end ------------------------- */

/** Give those met that stand in no platoon yet the ones they make. */
export async function keepBands(/** @type {FightItem} */ item) {
  const lone = item.system.foes.filter(({ id }) => item.system.bands.every(({ foeId }) => foeId !== id));
  if (lone.length === 0) return;
  const more = await bandsFrom(lone);
  await writeFight(item, ({ bands }) => ({ bands: [...bands, ...more.filter(({ foeId }) => bands.every((unit) => unit.foeId !== foeId))] }));
}

/**
 * Draw both sides up on the map in view and begin the combat.
 * @param {FightItem} item
 * @returns {Promise<boolean>}
 */
export async function startSkirmish(item) {
  await skirmishSet.load();
  await keepBands(item);
  const scene = /** @type {Scene | null} */ (canvas.scene);
  if (!scene || !fits(scene)) {
    notifyGuidance("warn", loc("noMap"));
    return false;
  }
  if (underWay(item)) return false;
  for (const side of SIDES) if (!item.system.skirmish[side].commander) notifyGuidance("warn", loc("noCommander", { side: loc(`side.${side}`) }));
  await clearGround(item);
  await writeFight(item, ({ skirmish }) => ({ skirmish: { ...skirmish, sceneId: scene.id ?? "", ours: { ...skirmish.ours, spent: 0 }, theirs: { ...skirmish.theirs, spent: 0 } } }));
  const { standards, fighters } = await drawUp(item, scene, fightNow(item).heroes);
  const combat = /** @type {Combat.Stored} */ (/** @type {unknown} */ (await Combat.implementation.create(/** @type {never} */ ({ scene: scene.id, active: true, flags: { [MODULE_ID]: { skirmish: { fight: item.id } } } }))));
  const rows = fighters.map(({ tokenId, side }) => {
    const token = scene.tokens.get(tokenId);
    return { tokenId, sceneId: scene.id, actorId: token?.actorId, hidden: token?.hidden ?? false, flags: { [MODULE_ID]: { skirmish: { side } } } };
  });
  await combat.createEmbeddedDocuments("Combatant", /** @type {never} */ (rows));
  await writePlatoons(item, Object.fromEntries(Object.entries(standards).map(([id, standard]) => [id, { standard, states: [], ordered: false }])), ({ skirmish }) => ({ ...skirmish, combatId: combat.id }));
  return true;
}

/** What a skirmish has cost so far: how many of each platoon are down, and which of the heroes. */
export function lossesOf(/** @type {FightItem} */ item) {
  const felled = Object.fromEntries(SIDES.flatMap((side) => sideNow(item.system, side).platoons).map((unit) => [unit.id, Math.max(0, (unit.men ?? 0) - standing(item, unit))]));
  const hurt = fightNow(item).heroes.map(({ uuid }) => uuid).filter((uuid) => {
    const token = tokenOfPerson(item, uuid);
    return token !== null && bodyDown(/** @type {never} */ (token));
  });
  return { felled, hurt };
}

/**
 * Settle a skirmish by what the Judge's board says, and by what is left on the map where it says nothing: the losses go to the fight's After page, and
 * its tokens and its combat are taken away.
 * @param {FightItem} item
 * @param {import("./fight.mjs").Said} said what the Judge's board makes of it
 */
export async function finishSkirmish(item, said) {
  const onMap = lossesOf(item);
  if (!(await rollFight(item, { ...said, byHand: true, felled: { ...onMap.felled, ...said.felled }, hurt: said.hurt ?? onMap.hurt }))) return false;
  await clearSkirmish(item);
  return true;
}

/** Take a skirmish off the map and out of the tracker with nothing settled. */
export async function clearSkirmish(/** @type {FightItem} */ item) {
  const combat = combatOf(item);
  await clearGround(item);
  await writePlatoons(item, Object.fromEntries([...item.system.units, ...item.system.bands].map(({ id }) => [id, { standard: "", states: [], ordered: false }])), ({ skirmish }) => ({ ...skirmish, combatId: "", sceneId: "" }));
  await combat?.delete();
}

/* ------------------------- orders ------------------------- */

/** Whether a platoon is of a body of troops marked as mounted. */
const isBorne = (/** @type {Platoon} */ { uuid, stackKey }) => /** @type {{system: {stacks?: {key: string, mounted?: boolean}[]}} | null} */ (/** @type {unknown} */ (personOf(uuid)))?.system.stacks?.some(({ key, mounted }) => key === stackKey && mounted === true) === true;

/**
 * How many feet each way of moving takes a platoon at most: its slowest body's combat speed or its mounts', its running speed at a charge or a retreat, and the part of the first the book gives a withdrawal (RR 294).
 * @param {FightItem} item
 * @param {Platoon} unit
 * @returns {Record<string, number | null>}
 */
export function feetOf(item, unit) {
  const actors = platoonTokens(item, unit.id).up.map(({ actor }) => speedsOf(/** @type {never} */ (actor)));
  const [one] = actors.length > 0 ? actors : [speedsOf(/** @type {never} */ (personOf(unit.uuid)))];
  // Riders whose mount nobody named have no speed until a hand gives it: their own feet are no figure of theirs.
  const borne = isBorne(unit);
  const least = (/** @type {"combat" | "run"} */ key) => {
    if (borne) return null;
    const known = (actors.length > 0 ? actors : [one]).flatMap((speeds) => speeds?.[key] ?? []);
    return known.length > 0 ? Math.min(...known) : null;
  };
  const combat = unit.speed ?? least("combat");
  const run = unit.speed !== null && one?.combat && one.run ? (unit.speed * one.run) / one.combat : least("run");
  const share = /** @type {{withdrawShare?: number} | null} */ (optTable("battles", "figures"))?.withdrawShare ?? null;
  return { hold: 0, march: combat, charge: run, retreat: run, withdraw: combat === null || share === null ? null : Math.floor(combat * share) };
}

/** Whether a platoon is past its commander's voice; one with no commander or no figure is not. */
export function outOfReach(/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {Platoon} */ unit) {
  const { commander, reach } = sideNow(item.system, side);
  const from = commander && tokenOfPerson(item, commander.uuid);
  const { standard } = platoonTokens(item, unit.id);
  if (!from || !standard || reach.value === null) return false;
  const [a, b] = [tokenCentre(/** @type {never} */ (from)), standOf(standard)];
  return Math.hypot(a.x - b.x, a.y - b.y) * sceneFeetPerPixel(/** @type {never} */ (standard.parent)) > reach.value;
}

/** What an order to a platoon costs as things stand. */
export const costNow = (/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {Platoon} */ unit, casting = false) => costOf(unit, { far: outOfReach(item, side, unit), casting });

/** The platoons of the other side in contact with one. */
const touching = (/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {Platoon} */ unit) => sideNow(item.system, otherSide(side)).platoons.filter((foe) => Math.min(wayTo(item, foe.id, unit.id)?.feet ?? Infinity, wayTo(item, unit.id, foe.id)?.feet ?? Infinity) <= TOUCH);

/** Those of them that may strike it as it turns away. */
const holding = (/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {Platoon} */ unit) => touching(item, side, unit).filter((foe) => {
  const [ours, theirs] = [feetOf(item, unit)["march"] ?? 0, feetOf(item, foe)["march"] ?? 0];
  return !foe.states.includes("disordered") && !foe.states.includes("charging") && !(nimble(unit.formation) && theirs < ours);
});

/** What a platoon may not be told to do where it stands, each with why. */
export const barredTo = (/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {Platoon} */ unit, /** @type {string} */ move) => openTo({ engaged: touching(item, side, unit).length > 0, disordered: unit.states.includes("disordered"), move });

/** Whether a side's commander is down: nobody gives its orders until it has another. */
export function leaderless(/** @type {FightItem} */ item, /** @type {SideKey} */ side) {
  const token = tokenOfPerson(item, item.system.skirmish[side].commander);
  return token !== null && bodyDown(/** @type {never} */ (token));
}

/** @typedef {{id: string | null, actorId: string | null, hidden: boolean, parent: {id: string | null} | null}} Stands as much of a token as a combatant is made of */

/** Give a side's commander, named while it is fought, a place on the map and in the tracker, for the Judge to throw their initiative. */
export async function seatCommander(/** @type {FightItem} */ item, /** @type {SideKey} */ side) {
  const combat = combatOf(item);
  const { commander } = item.system.skirmish[side];
  if (!combat || !commander) return;
  const token = /** @type {Stands | null} */ (tokenOfPerson(item, commander)) ?? /** @type {Stands | null} */ (/** @type {unknown} */ (await joinGround(item, commander, side)));
  if (!token?.parent || combat.combatants.some(({ tokenId }) => tokenId === token.id)) return;
  await combat.createEmbeddedDocuments("Combatant", /** @type {never} */ ([{ tokenId: token.id, sceneId: token.parent.id, actorId: token.actorId, hidden: token.hidden, flags: { [MODULE_ID]: { skirmish: { side } } } }]));
}

/**
 * Give one order: its cost is spent, the platoon moves, and then it acts. One it cannot pay for is refused to a player and only told to a Judge.
 * @param {FightItem} item
 * @param {Order} order
 * @param {boolean} [judge]
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
async function carryOut(item, { platoon, move, act, against, ...said }, judge = true) {
  await skirmishSet.load();
  const found = platoonOf(item.system, platoon);
  if (!found || !underWay(item)) return { ok: false, reason: "gone" };
  const { side, unit } = found;
  const { left } = sideNow(item.system, side);
  const cost = said.cost ?? costNow(item, side, unit, act === "cast").cost ?? 0;
  if (!judge && cost > (left ?? cost)) return { ok: false, reason: "points" };
  const going = move === "withdraw" || move === "retreat";
  if (going) for (const foe of holding(item, side, unit)) await platoonAttack(item, { id: foe.id, against: unit.id, kind: "melee", free: true });
  await writePlatoons(item, { [platoon]: { states: [...unit.states.filter((state) => state === STEADFAST), ...statesOf(move, act)], ordered: true } }, ({ skirmish }) => ({ ...skirmish, [side]: { ...skirmish[side], spent: skirmish[side].spent + cost, against } }));
  const fresh = platoonOf(item.system, platoon)?.unit ?? unit;
  if (automationOn("automateSkirmishOrders")) {
    if (move === "hold") await layOut(item, fresh);
    else await march(item, fresh, { against, feet: said.feet ?? feetOf(item, fresh)[move] ?? 0, away: going, turn: move === "retreat" });
  }
  await tellOrder(item, { unit, move, act, against, cost });
  if (act === "attack") await fightOut(item, { id: platoon, against, charged: move === "charge" }, said.strike);
  return { ok: true };
}

/** The conditions an order puts a platoon in. */
const statesOf = (/** @type {string} */ move, /** @type {string} */ act) => [STATE_OF[move], STATE_OF[act]].filter((state) => state !== undefined);

/** Tell the table what a platoon was ordered to do. */
async function tellOrder(/** @type {FightItem} */ item, /** @type {{unit: Platoon, move: string, act: string, against: string, cost: number}} */ { unit, move, act, against, cost }) {
  await postToTable(/** @type {never} */ ({ content: renderRollCard({ title: loc("order.title"), subtitle: unit.name, sections: [{ rows: [{ name: loc(`move.${move}`), detail: platoonOf(item.system, against)?.unit.name ?? "", total: loc("order.cost", { cost: String(cost) }), outcome: act ? loc(`act.${act}`) : "", emphasis: "neutral" }] }] }) }));
}

/** Whether a platoon shoots at another or closes with it, as they stand. */
export function kindOf(/** @type {FightItem} */ item, /** @type {{id: string, against: string}} */ { id, against }) {
  const unit = platoonOf(item.system, id)?.unit;
  return unit && (wayTo(item, id, against)?.feet ?? 0) > TOUCH && shoots(item, unit) ? "missile" : "melee";
}

/** A platoon attacks where it now stands, after those who stood ready for it. */
async function fightOut(/** @type {FightItem} */ item, /** @type {{id: string, against: string, charged: boolean}} */ { id, against, charged }, /** @type {Order["strike"]} */ said = {}) {
  if (!against || !automationOn("automateSkirmishAttacks")) return;
  if (platoonOf(item.system, against)?.unit.states.includes("readied")) {
    const first = { id: against, against: id };
    await platoonAttack(item, { ...first, kind: kindOf(item, first) });
    await writePlatoons(item, { [against]: { states: platoonOf(item.system, against)?.unit.states.filter((state) => state !== "readied") ?? [] } });
  }
  if (platoonTokens(item, id).up.length === 0) return;
  const done = await platoonAttack(item, { id, against, kind: charged ? "melee" : kindOf(item, { id, against }), said });
  if (!done) notifyGuidance("info", loc("noReach"));
}

/** Whether a user may give a side its orders. */
export const commands = (/** @type {FightItem} */ item, /** @type {SideKey} */ side) => game.user.isGM || personOf(item.system.skirmish[side].commander)?.isOwner === true;

/** Whether a side's commander has the turn. */
export function onTurn(/** @type {FightItem} */ item, /** @type {SideKey} */ side) {
  const actor = /** @type {{uuid?: string} | null | undefined} */ (combatOf(item)?.combatant?.actor);
  const { commander } = item.system.skirmish[side];
  return commander !== "" && (actor?.uuid === commander || tokenOfPerson(item, commander)?.id === combatOf(item)?.combatant?.tokenId);
}

/**
 * Give an order from this seat.
 * @param {FightItem} item
 * @param {Order} order
 */
export const giveOrder = (item, order) => relayToGM(ORDER, { fight: item.id, order }, () => carryOut(item, order));

/** An order another seat asks for. */
function onOrder(/** @type {unknown} */ payload) {
  const { fight = "", order, requestUserId = null } = /** @type {{fight?: string, order?: Order, requestUserId?: string | null}} */ (payload ?? {});
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(fight)));
  const found = item && order && platoonOf(item.system, order.platoon);
  if (!item || !order || !found) return { ok: false, reason: "gone" };
  if (!senderOwns(requestUserId, /** @type {never} */ (personOf(item.system.skirmish[found.side].commander)))) return { ok: false, reason: "notYours" };
  if (!onTurn(item, found.side)) return { ok: false, reason: "turn" };
  if (found.unit.ordered) return { ok: false, reason: "ordered" };
  if (leaderless(item, found.side)) return { ok: false, reason: "down" };
  // What a player may not choose is worked out here.
  const { platoon, move, act, against } = order;
  const { moves, acts } = barredTo(item, found.side, found.unit, move);
  if (moves[move] || acts[act]) return { ok: false, reason: "barred" };
  return carryOut(item, { platoon, move, act, against }, false);
}

/** Bring a platoon and the one it pressed back forward together, by the ground one body takes. */
async function pressOn(/** @type {{fight: string, platoon: string, against: string}} */ { fight, platoon, against }) {
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(fight)));
  const [own, foe] = item ? [platoonOf(item.system, platoon)?.unit, platoonOf(item.system, against)?.unit] : [];
  if (!item || !own || !foe || !game.user.isGM) return;
  await march(item, foe, { against: platoon, feet: TOUCH, away: true });
  await march(item, own, { against, feet: TOUCH });
}

/* ------------------------- what listens ------------------------- */

/** A new round: every commander has their points again, and every platoon may be ordered. */
async function freshRound(/** @type {FightItem} */ item) {
  await writePlatoons(item, Object.fromEntries([...item.system.units, ...item.system.bands].map(({ id }) => [id, { ordered: false }])), ({ skirmish }) => ({ ...skirmish, ours: { ...skirmish.ours, spent: 0 }, theirs: { ...skirmish.theirs, spent: 0 } }));
}

/** Whether a platoon has lost enough to be thrown for. */
export const wavers = (/** @type {FightItem} */ item, /** @type {Platoon} */ unit) => {
  const { morale } = breaksOf(unit);
  return morale !== null && !alone(unit) && (unit.men ?? 0) - standing(item, unit) >= morale;
};

/** Register what a skirmish listens for. Called once, at `init`. */
export function installSkirmish() {
  registerHandler(ORDER, onOrder);
  installSkirmishMorale();
  registerInitiativeShift((combat, combatant) => {
    const item = fightOf(combat);
    const { actor } = combatant;
    if (!item || !actor || !automationOn("automateSkirmishOrders")) return null;
    const { acks } = /** @type {{acks?: {prepareSpell?: unknown}}} */ (combatant.flags);
    const { key, shift } = initiativeShift(item, /** @type {Actor.Stored} */ (actor), Boolean(acks?.prepareSpell));
    return shift === 0 ? null : { label: loc(`initiative.${key}`), value: shift };
  });
  installAttackCards(pressOn);
  Hooks.on("updateToken", automated("automateSkirmishOrders", (token, changed, options) => {
    onStandardMoved(token, /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (changed)), /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (options)))?.catch(console.error);
  }));
  Hooks.on("combatTurnChange", unswitched((combat, prior, current) => {
    const item = fightOf(combat);
    if (item && game.user.isActiveGM && current.round > prior.round) freshRound(item).catch(console.error);
  }));
  Hooks.on("deleteCombat", unswitched((combat) => {
    const item = fightOf(combat);
    if (item && game.user.isActiveGM && item.system.skirmish.combatId === combat.id) clearSkirmish(item).catch(console.error);
  }));
}
