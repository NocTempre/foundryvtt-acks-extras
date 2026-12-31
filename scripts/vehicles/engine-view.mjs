// @ts-check
/* global game */
/**
 * What a piece of artillery's own tab shows: its shot, and each figure's box
 * with the imported figure a blank one stands for.
 */
import { AREA_SHAPES, ENGINE_DOC, ENGINE_TYPES, RATINGS_TABLE, engineFigures, isEngine, paceOf, printedEngine } from "./engine.mjs";
import { DAMAGE_TYPES } from "../lib/vocab.mjs";
import { fightOf } from "../lib/actor-read.mjs";
import { citeOf } from "../lib/tables.mjs";
import { fractionLabel, makeLoc } from "../lib/util.mjs";

const ENGINE_PREFIX = "ACKS-VEHICLES.engine";
const loc = makeLoc(ENGINE_PREFIX);

/** @typedef {import("./engine.mjs").EngineSystem} EngineSystem */

/** @typedef {{name: string, label: string, value: unknown, placeholder: string, text?: boolean}} Box */

/**
 * The options of a select, `picked` marked.
 * @param {Record<string, {label: string}>} rows
 * @param {string | undefined} picked
 */
const optionsOf = (rows, picked) => Object.entries(rows).map(([value, { label }]) => ({ value, label: game.i18n.localize(label), selected: value === picked }));

/** The word for a picked value, blank for none. */
const wordOf = (/** @type {Record<string, {label: string}>} */ rows, /** @type {string} */ picked) => (rows[picked] ? game.i18n.localize(rows[picked].label) : "");

/** The number boxes of the engine itself, then of its shot, in the order they are read. */
const BODY = Object.freeze(["costGp", "weightStone"]);
const NUMBERS = Object.freeze(["ammoStone", "rangeMinFt", "rangeMaxFt", "areaFt", "areaWideFt", "wood", "stone"]);
/** The dice boxes. */
const DICE = Object.freeze(["damage", "pitchDamage"]);

/** A printed figure as its box shows it: a share as a fraction, a blank as nothing. */
const shown = (/** @type {unknown} */ figure) => {
  if (typeof figure === "string") return figure;
  if (typeof figure !== "number") return "";
  return figure > 0 && figure < 1 ? fractionLabel(figure) : String(figure);
};

/**
 * When an engine shoots again, in the fight its token is in.
 * @param {Actor.Implementation} actor
 * @returns {string} blank once it can
 */
export function waitOf(actor) {
  const { engine } = /** @type {EngineSystem} */ (/** @type {unknown} */ (actor.system));
  if (engine?.jammed) return loc("jammed");
  /** @type {unknown} */
  const token = actor.token ?? actor.getActiveTokens(false, true)[0];
  const fight = token ? fightOf(/** @type {Parameters<typeof fightOf>[0]} */ (token)) : null;
  if (!fight || engine?.readyCombat !== String(fight.combat.id) || Math.floor(engine.readyRound ?? 0) <= fight.combat.round) return "";
  return loc("ready", { round: Math.floor(engine.readyRound ?? 0) });
}

/**
 * How many serve it: everyone attached as crew, and the hands with no sheet.
 * @param {{bodies: number}[]} crew
 * @param {EngineSystem} system
 */
export const handsServing = (crew, system) => (system.engine?.hands ?? 0) + crew.reduce((sum, { bodies }) => sum + bodies, 0);

/**
 * The context of the engine tab, null for any other vehicle.
 * @param {Actor.Implementation} actor
 * @param {{role: string, bodies: number, qualified: boolean | null}[]} occupants
 */
export function engineView(actor, occupants) {
  if (!isEngine(actor)) return null;
  const system = /** @type {EngineSystem} */ (/** @type {unknown} */ (actor.system));
  const own = /** @type {Record<string, unknown>} */ (system.engine ?? {});
  const printed = printedEngine(system.engine?.type);
  const figures = engineFigures(actor);
  const crew = occupants.filter(({ role }) => role === "crew");
  const hands = handsServing(crew, system);
  const pace = paceOf(figures.steps, hands);
  const box = (/** @type {string} */ key, text = false) => /** @type {Box} */ ({ name: `system.engine.${key}`, label: loc(key), value: own[key], placeholder: shown(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (printed))[key]), text });
  return {
    name: actor.name,
    line: [loc("hands", { hands }), pace ? loc("pace", pace) : loc("short"), waitOf(actor)].filter(Boolean).join(" · "),
    jammed: system.engine?.jammed === true,
    artillerist: system.engine?.artillerist === true,
    trained: crew.some(({ qualified }) => qualified === true),
    types: optionsOf(ENGINE_TYPES, system.engine?.type),
    damageTypes: optionsOf(DAMAGE_TYPES, system.engine?.damageType),
    damageAuto: wordOf(DAMAGE_TYPES, printed.damageType),
    shapes: optionsOf(AREA_SHAPES, system.engine?.areaShape),
    shapeAuto: wordOf(AREA_SHAPES, printed.areaShape),
    body: BODY.map((key) => box(key)),
    boxes: [...DICE.map((key) => box(key, true)), ...NUMBERS.map((key) => box(key))],
    acNow: shown(figures.ac),
    shpNow: figures.shp === null ? "" : `${system.shp?.value ?? figures.shp} / ${figures.shp}`,
    ac: shown(printed.ac),
    shp: shown(printed.shp),
    steps: printed.steps.map((step, index) => ({ index, own: system.engine?.steps?.[index] ?? {}, crew: shown(step.crew), shots: shown(step.shots), rounds: shown(step.rounds) })),
    cite: citeOf(ENGINE_DOC, RATINGS_TABLE) ?? loc("cite"),
  };
}
