// @ts-check
/* global game, Roll */
/**
 * What an artillery shot does where it comes down (RR pp. 298-299): on a hit
 * the bodies in its area save for less, and on a splash, or where a miss
 * scatters to, for none; an unmodified 1 sets the engine alight, jams it or
 * throws the shot wide. A vessel takes its share through the attack card's own
 * Apply. Nothing is posted for an area with nobody in it.
 */
import { LANG } from "./constants.mjs";
import { engineShotOf, shotDamage } from "./engine-carrier.mjs";
import { shotFigures } from "./engine-aim.mjs";
import { postHit, rollScatter, tellShot } from "./scatter.mjs";
import { vehicleArmor } from "./structure-hit.mjs";
import { SQUARE_FEET, centreOfToken, pointGapFeet, sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { nameSeen } from "../lib/engagement.mjs";
import { hpEligibility, roundHalfEven } from "../lib/hp-logic.mjs";
import { citeOf } from "../lib/tables.mjs";
import { tokenSize } from "../lib/token-centre.mjs";
import { escape, makeLoc, numOrNull } from "../lib/util.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { ENGINE_DOC, ENGINE_TYPES } from "../vehicles/engine.mjs";

/** @typedef {TokenDocument.Implementation} Token */
/** @typedef {import("./engine-carrier.mjs").EngineShot} EngineShot */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {import("../lib/card-area-logic.mjs").Area} Area */
/** @typedef {{bodies: Token[], area?: Area}} Fall  who an area holds, and the area */
/** @typedef {{result: {attack: {targetValue: number}}, resolution: {total: number, isHit: boolean, isAutomaticMiss: boolean}, damageTotal: number | null}} Outcome  the system's own */
/** @typedef {{actor: Actor.Implementation, item: Item.Implementation | null, target: Token | null, targetName: string | null}} AttackCtx */
/** @typedef {{rolled?: number, reduction?: number | null, types?: string[], splash?: boolean, savedRolled?: number, savedFormula?: string, formula?: string, cite?: string}} ShotCard */

/** The card kind this feature registers its outcome for. */
const SHOT_KIND = "engineShot";
/** The save a body in a shot's area makes. */
const SHOT_SAVE = "blast";
const SHOT_PREFIX = `${LANG}.engineShot`;
const loc = makeLoc(SHOT_PREFIX);

/** The table's page, or the page the rules of a shot stand on. */
const cite = () => /** @type {string | null} */ (citeOf(ENGINE_DOC, "artilleryScatter")) ?? loc("cite");

/** Whether a body takes hit points of its own and is seen from here. */
const canBeHit = (/** @type {Token} */ token) => hpEligibility(token.actor) === null && (game.user.isGM || !token.hidden);

/**
 * The corners of a line of feet that begins at a point and runs one way.
 * @param {{from: Point, toward: Point, longFt: number, wideFt: number, feetPerPixel: number}} line  `toward` a unit vector
 * @returns {number[]}
 */
function outlineOf({ from, toward, longFt, wideFt, feetPerPixel }) {
  const [long, half] = [longFt / feetPerPixel, wideFt / 2 / feetPerPixel];
  const corner = (/** @type {number} */ along, /** @type {number} */ across) => [from.x + toward.x * along - toward.y * across, from.y + toward.y * along + toward.x * across].map(Math.round);
  return [corner(0, -half), corner(long, -half), corner(long, half), corner(0, half)].flat();
}

/** The way from one point to another, as a unit vector; up the map where they are one. */
function wayTo(/** @type {Point} */ from, /** @type {Point} */ to) {
  const gap = Math.hypot(to.x - from.x, to.y - from.y);
  return gap > 0 ? { x: (to.x - from.x) / gap, y: (to.y - from.y) / gap } : { x: 0, y: -1 };
}

/**
 * The tokens an area holds: a circle of so many feet about a point, or an outline.
 * @param {EngineShot} shot
 * @param {{at: Point} | {points: number[]}} shape
 * @param {{feet: number, on: Token | null}} reach  `feet` a circle's radius, and how far up and down either goes; `on` whose height and level it lies at, null for the ground of the engine's own level
 * @returns {Promise<Fall>}
 */
async function tokensIn({ token }, shape, { feet, on }) {
  if (!token.parent) return { bodies: [] };
  const { reachSnapshot } = await import("../lib/aura-reach.mjs");
  const { level = null } = /** @type {{level?: string | null}} */ (/** @type {unknown} */ (on ?? token));
  const elevation = on?.elevation ?? 0;
  const centre = "at" in shape ? { point: { ...shape.at, elevation, level } } : { outline: { points: shape.points, elevation, level } };
  const { tokens = [], area } = /** @type {{tokens?: Token[], area?: Area}} */ (reachSnapshot(token.parent, centre, feet));
  return { bodies: tokens, ...(area ? { area } : {}) };
}

/**
 * The bodies in a shot's area about the point it struck: a circle, or a line
 * that begins half its width short of the point and runs on from the engine.
 * @param {EngineShot} shot
 * @param {Point} point
 * @param {Token | null} target  what it was shot at, null for a point of the map
 * @returns {Promise<Fall>}
 */
async function bodiesIn(shot, point, target) {
  const { areaFt, areaWideFt, areaShape } = shot.figures;
  const feetPerPixel = sceneFeetPerPixel(shot.token.parent);
  if (!areaFt || !feetPerPixel) return { bodies: [] };
  const from = centreOfToken(shot.token);
  if (areaShape !== "line" || shot.load === "pitch" || !from) return seenIn(await tokensIn(shot, { at: point }, { feet: areaFt / 2, on: target }));
  const toward = wayTo(from, point);
  const wideFt = areaWideFt ?? SQUARE_FEET;
  const back = wideFt / 2 / feetPerPixel;
  const points = outlineOf({ from: { x: point.x - toward.x * back, y: point.y - toward.y * back }, toward, longFt: areaFt, wideFt, feetPerPixel });
  return seenIn(await tokensIn(shot, { points }, { feet: areaFt, on: target }));
}

/** An area with the bodies this seat may ask alone. */
const seenIn = (/** @type {Fall} */ fall) => ({ ...fall, bodies: fall.bodies.filter(canBeHit) });

/**
 * Post the save card of the bodies in a shot's area.
 * @param {Actor.Implementation} shooter
 * @param {EngineShot} shot
 * @param {Fall & {rolled: number | null, splash: boolean, own?: object}} fall  `rolled` null to roll its damage here; `own` the facts a siphon states otherwise
 */
async function postArea(shooter, shot, { bodies, area, rolled, splash: splashed, own = {} }) {
  if (bodies.length === 0) return;
  const { formula, type } = shotDamage(shot);
  if (rolled === null && !formula) {
    await tellShot(shot.engine.name, loc("blank"));
    return;
  }
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  const { areaFor } = await import("../lib/card-area-logic.mjs");
  const total = rolled ?? (await new Roll(formula).evaluate()).total;
  await postOutcomeCard({
    kind: SHOT_KIND,
    title: loc(splashed ? "splashTitle" : "areaTitle", { engine: shot.engine.name }),
    subtitle: shooter.name,
    subjects: bodies.map((token) => ({ key: token.uuid ?? "", name: nameSeen(token) ?? loc("someone") })),
    saveName: SHOT_SAVE,
    // Burning pitch leaves its share to one that saves even where a stone would miss.
    facts: { rolled: total, formula, types: [type], reduction: shotFigures().number("savedShare"), splash: splashed && shot.load !== "pitch", saveMagical: false, cite: cite(), ...own },
    area: areaFor(area, { bearer: shot.token, actors: [shooter, ...bodies.map((token) => token.actor)] }),
    speakerActorUuid: shooter.uuid ?? "",
  });
}

/**
 * Burn a wooden structure pitch hit or splashed, or a siphon's stream crossed.
 * @param {EngineShot} shot
 * @param {Token} struck
 * @param {string} word
 */
async function burn(shot, struck, word) {
  const { formula, type } = shotDamage(shot);
  if (!formula) return;
  await postHit(shot.engine.name, loc(word, { engine: escape(shot.engine.name), target: escape(nameSeen(struck) ?? loc("someone")) }), formula, { targetUuid: struck.uuid, types: [type], structure: shot.load === "pitch" ? 1 : shot.figures.wood });
}

/** Say how burning pitch goes on, for the Judge to count. */
async function tellFire(/** @type {EngineShot} */ shot) {
  if (shot.load !== "pitch") return;
  const { dice, number } = shotFigures();
  const formula = dice("pitchDice");
  await tellShot(shot.engine.name, formula ? loc("burning", { formula, feet: number("pitchReachFt") ?? "", actions: number("pitchActions") ?? "" }) : loc("burningBlank"));
}

/**
 * Scatter a shot from what it was aimed at, and resolve it there as a splash.
 * @param {AttackCtx} ctx
 * @param {EngineShot} shot
 * @param {{to: Point, key: "scatterDice" | "fumbleDice"}} miss
 */
async function scatter({ actor, target, targetName }, shot, { to, key }) {
  const scene = shot.token.parent;
  const from = centreOfToken(shot.token);
  const { dice, number } = shotFigures();
  const [die, step] = [dice(key), number("perFt")];
  const range = pointGapFeet(scene, from, to);
  if (!scene || !die || !step || range === null) {
    await tellShot(shot.engine.name, loc("blank"));
    return;
  }
  const formula = Array.from({ length: Math.max(1, Math.ceil(range / step)) }, () => die).join(" + ");
  const { spot, hour, feet, rolls } = await rollScatter(scene, { from, to, formula });
  await tellShot(shot.engine.name, loc("scatter", { feet, hour, target: escape(targetName ?? loc("spot")) }), rolls);
  await postArea(actor, shot, { ...await bodiesIn(shot, spot, target), rolled: null, splash: true });
  await tellFire(shot);
}

/**
 * An unmodified 1: pitch sets the engine alight, a repeating one jams, and any other shot goes wide.
 * @param {AttackCtx} ctx
 * @param {EngineShot} shot
 * @param {Point} to
 */
async function fumble(ctx, shot, to) {
  if (shot.load === "pitch") {
    await burn(shot, shot.token, "alight");
    await tellFire(shot);
    return;
  }
  const { type } = /** @type {{engine: {type: string}}} */ (/** @type {unknown} */ (shot.engine.system)).engine;
  if (ENGINE_TYPES[type]?.repeats) {
    await shot.engine.update(/** @type {Actor.UpdateData} */ ({ "system.engine.jammed": true }));
    await tellShot(shot.engine.name, loc("jams", { engine: escape(shot.engine.name) }));
    return;
  }
  await scatter(ctx, shot, { to, key: "fumbleDice" });
}

/**
 * Say what a hit on a point of the map does to a wall there.
 * @param {EngineShot} shot
 * @param {number | null} rolled
 */
async function tellWalls({ engine, figures, load }, rolled) {
  const wood = load === "pitch" ? 1 : figures.wood;
  if (rolled === null || wood === null || figures.stone === null) return;
  await tellShot(engine.name, loc("walls", { wood: roundHalfEven(rolled * wood), stone: roundHalfEven(rolled * figures.stone) }));
}

/**
 * The stream of a fire-bearing siphon, which needs no throw: every vessel in its line burns, and every body saves for less.
 * @param {Actor.Implementation} shooter
 * @param {EngineShot} shot
 * @param {Point} to
 */
export async function squirt(shooter, shot, to) {
  const from = centreOfToken(shot.token);
  const feetPerPixel = sceneFeetPerPixel(shot.token.parent);
  if (!from || !feetPerPixel) return;
  const { areaFt, areaWideFt, damage } = shot.figures;
  const { dice, number } = shotFigures();
  const [formula, savedFormula] = [dice("siphonBody"), dice("siphonSaved")];
  if (!areaFt || !damage || !formula || !savedFormula) {
    await tellShot(shot.engine.name, loc("blankSiphon"));
    return;
  }
  const line = { from, toward: wayTo(from, to), longFt: areaFt + (tokenSize(shot.token).w * feetPerPixel) / 2, wideFt: areaWideFt ?? SQUARE_FEET, feetPerPixel };
  const { bodies, area } = await tokensIn(shot, { points: outlineOf(line) }, { feet: line.longFt, on: shot.token });
  const struck = bodies.filter((token) => token !== shot.token);
  for (const vessel of struck.filter(isVessel)) await burn(shot, vessel, "streams");
  await postArea(shooter, shot, { ...(area ? { area } : {}), bodies: struck.filter(canBeHit), rolled: (await new Roll(formula).evaluate()).total, splash: false, own: { formula, savedFormula, savedRolled: (await new Roll(savedFormula).evaluate()).total } });
  const rounds = number("siphonRounds");
  await tellShot(shot.engine.name, loc("siphonBurns", { rounds: rounds ?? "", dice: ["siphonBurn2", "siphonBurn3", "siphonBurn4", "siphonBurn5"].map(dice).filter(Boolean).join(", "), formula }));
}

/** Whether a token is a vehicle's. */
const isVessel = (/** @type {Token | null} */ token) => /** @type {string | undefined} */ (token?.actor?.type) === VEHICLE_TYPE;

/**
 * The Armor Class a throw had to beat, 0 for a point of the map.
 * @param {Token | null} token
 * @returns {number}
 */
function armorOf(token) {
  if (!token?.actor) return 0;
  if (isVessel(token)) return vehicleArmor(token.actor);
  const { ac } = /** @type {{ac?: {value?: unknown}}} */ (token.actor.system);
  return numOrNull(ac?.value) ?? 0;
}

/**
 * A hit: what it struck is the attack card's, and those about it save for their share.
 * A stone that strikes a vessel's structure spares those about it.
 * @param {AttackCtx} ctx
 * @param {EngineShot} shot
 * @param {{to: Point, rolled: number | null}} hit
 */
async function strike({ actor, target }, shot, { to, rolled }) {
  if (!target) await tellWalls(shot, rolled);
  if (!isVessel(target) || shot.load === "pitch") {
    const about = await bodiesIn(shot, to, target);
    await postArea(actor, shot, { ...about, bodies: about.bodies.filter((token) => token !== target), rolled, splash: false });
  }
  await tellFire(shot);
}

/**
 * A throw that beats all but the target's Armor Class: everyone in the area saves, the target too.
 * @param {AttackCtx} ctx
 * @param {EngineShot} shot
 * @param {Point} to
 */
async function splash({ actor, target }, shot, to) {
  if (target && isVessel(target) && shot.load === "pitch") await burn(shot, target, "burns");
  await postArea(actor, shot, { ...await bodiesIn(shot, to, target), rolled: null, splash: true });
  await tellFire(shot);
}

/**
 * What a crew's throw came to. Nothing for any attack but an engine's.
 * @param {AttackCtx} ctx
 * @param {Outcome} outcome
 */
export async function landShot(ctx, { result, resolution, damageTotal }) {
  const shot = engineShotOf(ctx.item);
  const { target } = ctx;
  const to = target ? centreOfToken(target) : shot?.spot ?? null;
  if (!shot || !to) return;
  if (resolution.isAutomaticMiss) {
    await fumble(ctx, shot, to);
    return;
  }
  if (resolution.isHit) await strike(ctx, shot, { to, rolled: damageTotal });
  else if (resolution.total + armorOf(target) >= result.attack.targetValue) await splash(ctx, shot, to);
  else await scatter(ctx, shot, { to, key: "scatterDice" });
}

/**
 * The outcome of one body's save: a splash saved is no damage, and any other save leaves its share.
 * @param {{phase: string, saved: boolean, card: ShotCard, actor: Actor.Implementation, subjectToken: Token}} press
 */
async function shotOutcome({ phase, saved, card, actor, subjectToken }) {
  if (phase !== "verdict" || (saved && card.splash)) return { records: [], names: [], life: "raised" };
  const { dealToSubject } = await import("../lib/item-run.mjs");
  const { rolled = 0, savedRolled, types = [], reduction = null } = card;
  // A siphon's own roll for one that saves is already the lesser one.
  if (saved && savedRolled !== undefined) return dealToSubject({ rolled: savedRolled, types, saved: false, reduction: null, actor, subjectToken });
  return dealToSubject({ rolled, types, saved, reduction, actor, subjectToken });
}

/** What the card draws beyond the common save card. */
const VIEW = Object.freeze({
  lines: (/** @type {ShotCard} */ card) => [
    loc("dealt", { amount: card.rolled ?? "", formula: card.formula ?? "", cite: card.cite ?? "" }),
    ...(card.savedRolled === undefined ? [] : [loc("dealtSaved", { amount: card.savedRolled, formula: card.savedFormula ?? "" })]),
  ],
  result: (/** @type {ShotCard} */ card, /** @type {{state?: string, amount?: number}} */ entry) =>
    (entry.state === "applied" && Number.isFinite(entry.amount) ? { text: loc("struck", { amount: entry.amount ?? 0 }), tip: loc("struckTip", { formula: card.formula ?? "", cite: card.cite ?? "" }) } : null),
});

/** Register the shot card's outcome and what its card draws. */
export async function installShotCard() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(SHOT_KIND, shotOutcome);
  registerOutcomeView(SHOT_KIND, VIEW);
}
