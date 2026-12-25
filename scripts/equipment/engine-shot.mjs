// @ts-check
/* global canvas, CONFIG, game, Hooks */
/**
 * The press that shoots a piece of artillery (RR pp. 298-299). The crew make
 * one throw, that of their lowest level, at the token targeted or at a point
 * picked on the map; a click throws, and a right click opens the attack window
 * first; a siphon throws nothing (RR p. 156). What the rules forbid stops a player and warns a Judge. A shot sets
 * the round the engine is loaded again in.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { engineCarrier } from "./engine-carrier.mjs";
import { installEngineAim, shotFigures, shotReady } from "./engine-aim.mjs";
import { landShot, squirt } from "./engine-land.mjs";
import { installStructureHit } from "./structure-hit.mjs";
import { fightOf, hitDiceOrLevel } from "../lib/actor-read.mjs";
import { centreOfToken, feetPerUnit, pointGapFeet } from "../lib/distance-units.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { POST_ATTACK_HOOK } from "../lib/patches/attack-throw.mjs";
import { pickPoint } from "../lib/point-pick.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { pathOf } from "../lib/turn-path.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ENGINE_CREW, ENGINE_TYPES, engineFigures, paceOf, ratingsReady } from "../vehicles/engine.mjs";
import { handsServing, waitOf } from "../vehicles/engine-view.mjs";
import { occupantsOf } from "../vehicles/occupants.mjs";

/** @typedef {TokenDocument.Implementation} Token */
/** @typedef {import("../vehicles/engine.mjs").EngineSystem} EngineSystem */
/** @typedef {{actor: Actor.Implementation, role: string, bodies: number, qualified: boolean | null}} Hand */
/** @typedef {{x: number, y: number}} Point */

const SHOOT_PREFIX = `${LANG}.engineShot`;
const loc = makeLoc(SHOOT_PREFIX);

const systemOf = (/** @type {Actor.Implementation} */ engine) => /** @type {EngineSystem} */ (/** @type {unknown} */ (engine.system));

/**
 * Whose throw it is: the lowest level of the crew who have a sheet.
 * @param {Hand[]} crew
 * @returns {Actor.Implementation | null}
 */
function shooterOf(crew) {
  const level = (/** @type {Hand} */ { actor }) => hitDiceOrLevel(actor);
  const throwers = crew.filter(({ actor }) => typeof (/** @type {{attack?: {throw?: unknown}}} */ (actor.system)).attack?.throw === "number");
  return throwers.toSorted((a, b) => level(a) - level(b))[0]?.actor ?? null;
}

/**
 * How far a target went in its last turn of its fight, in feet.
 * @param {Token | null} token
 * @returns {number}
 */
function feetGone(token) {
  const fight = token ? /** @type {{combat: Combat.Implementation, combatant: Combatant.Implementation} | null} */ (fightOf(token)) : null;
  if (!token || !fight) return 0;
  const { combat, combatant } = fight;
  const place = combat.turns.findIndex(({ id }) => id === combatant.id);
  const round = combat.turn !== null && place <= combat.turn ? combat.round : combat.round - 1;
  const points = pathOf({ combat, combatantId: combatant.id, round });
  return points.length < 2 ? 0 : Math.round(token.measureMovementPath(points).distance * feetPerUnit(token.parent?.grid.units));
}

/** Whether a wall of the scene in view stands between two points. */
function sightBlocked(/** @type {Scene.Implementation | null} */ scene, /** @type {Point} */ from, /** @type {Point} */ to) {
  if (!scene || canvas.scene?.id !== scene.id) return false;
  return CONFIG.Canvas.polygonBackends.sight.testCollision(from, to, { type: "sight", mode: "any" });
}

/**
 * What the rules hold against a shot, as lines.
 * @param {Actor.Implementation} engine
 * @param {{token: Token, to: Point, hands: number}} shot
 * @returns {string[]}
 */
function barsOf(engine, { token, to, hands }) {
  const { steps, rangeMinFt, rangeMaxFt } = engineFigures(engine);
  const from = centreOfToken(token);
  const feet = pointGapFeet(token.parent, from, to);
  const wait = waitOf(engine);
  const lines = [
    wait,
    steps.some(({ crew }) => crew !== null) && !paceOf(steps, hands) ? loc("bar.crew") : "",
    feet !== null && rangeMinFt !== null && feet < rangeMinFt ? loc("bar.near", { feet: Math.round(feet), least: rangeMinFt }) : "",
    feet !== null && rangeMaxFt !== null && feet > rangeMaxFt ? loc("bar.far", { feet: Math.round(feet), most: rangeMaxFt }) : "",
    from && sightBlocked(token.parent, from, to) ? loc("bar.sight") : "",
  ];
  return lines.filter(Boolean);
}

/**
 * Whether a shot goes ahead: a player's stops at what the rules forbid, and a Judge's is warned of it.
 * @param {Actor.Implementation} engine
 * @param {string[]} bars
 * @returns {boolean}
 */
function mayShoot(engine, bars) {
  if (bars.length === 0) return true;
  notifyGuidance("warn", `${engine.name}: ${bars.join(" · ")}`);
  return game.user.isGM;
}

/**
 * Write the round an engine is loaded again in. Nothing outside a fight or with no pace known.
 * @param {Actor.Implementation} engine
 * @param {{token: Token, hands: number, trained: boolean}} crew
 */
async function spendShot(engine, { token, hands, trained }) {
  const fight = /** @type {{combat: Combat.Implementation} | null} */ (fightOf(token));
  const pace = paceOf(engineFigures(engine).steps, hands);
  if (!fight || !pace) return;
  const { readyRound, readyCombat } = systemOf(engine).engine ?? {};
  const { id, round } = fight.combat;
  const slower = trained ? 0 : shotFigures().number("untrainedRate") ?? 0;
  const from = readyCombat === String(id) ? Math.max(readyRound ?? round, round) : round;
  await engine.update(/** @type {Actor.UpdateData} */ ({ "system.engine.readyRound": from + pace.rounds / pace.shots / (1 - slower), "system.engine.readyCombat": id }));
}

/**
 * Who shoots an engine and with how many hands, or why nobody does.
 * @param {Actor.Implementation} engine
 * @returns {{shooter: Actor.Implementation, hands: number, trained: boolean} | {why: string}}
 */
function crewOf(engine) {
  const crew = /** @type {Hand[]} */ (occupantsOf(engine)).filter(({ role }) => role === ENGINE_CREW);
  const shooter = shooterOf(crew);
  if (!shooter) return { why: "noShooter" };
  if (!shooter.isOwner) return { why: "notYours" };
  const system = systemOf(engine);
  return { shooter, hands: handsServing(crew, system), trained: system.engine?.artillerist === true || crew.some(({ qualified }) => qualified === true) };
}

/**
 * An engine's token on the scene in view, or the one it is a copy of.
 * @param {Actor.Implementation} engine
 * @returns {Token | null}
 */
function tokenOf(engine) {
  /** @type {unknown} */
  const own = engine.token ?? engine.getActiveTokens(false, true).find(({ parent }) => parent.id === canvas.scene?.id);
  return /** @type {Token | undefined} */ (own) ?? null;
}

/**
 * Shoot an engine from its sheet.
 * @param {Actor.Implementation} engine
 * @param {Event} event
 */
export async function shootEngine(engine, event) {
  const ask = asksBoard(event);
  await Promise.all([ratingsReady(), shotReady()]);
  const crew = crewOf(engine);
  if ("why" in crew) {
    notifyGuidance("warn", loc(crew.why, { engine: engine.name }));
    return;
  }
  const token = tokenOf(engine);
  if (!token) {
    notifyGuidance("warn", loc("noToken", { engine: engine.name }));
    return;
  }
  const [target] = [...game.user.targets].map(({ document }) => document);
  const spot = target ? null : await pickPoint({ text: { banner: loc("pick", { engine: engine.name }), tip: loc("pickTip") } });
  const to = target ? centreOfToken(target) : spot;
  if (!to || !mayShoot(engine, barsOf(engine, { token, to, hands: crew.hands }))) return;
  const family = ENGINE_TYPES[systemOf(engine).engine?.type ?? ""]?.family ?? null;
  const shot = { engine, token, figures: engineFigures(engine), family, trained: crew.trained, spot, load: /** @type {const} */ ("sound"), movedFt: feetGone(target ?? null) };
  if (family === "siphon") {
    await squirt(crew.shooter, shot, to);
    await spendShot(engine, { token, ...crew });
    return;
  }
  const thrower = /** @type {{makeAttackThrow: (options: object) => Promise<object | null>}} */ (/** @type {unknown} */ (crew.shooter));
  if (await thrower.makeAttackThrow({ item: engineCarrier(crew.shooter, shot), attackType: "missile", skipDialog: !ask })) await spendShot(engine, { token, ...crew });
}

/** Take the seats of an engine's shot, and of any attack on a vehicle, at the attack throw. */
export function installEngineShot() {
  installEngineAim();
  installStructureHit();
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ (POST_ATTACK_HOOK)), /** @type {(...args: never[]) => void} */ ((/** @type {Actor.Implementation} */ _actor, /** @type {Parameters<typeof landShot>[0]} */ ctx, /** @type {Parameters<typeof landShot>[1]} */ outcome) => {
    landShot(ctx, outcome).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | an artillery shot could not be worked out`, error);
    });
  }));
}
