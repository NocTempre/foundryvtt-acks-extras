// @ts-check
/**
 * A piece of artillery as a vehicle of the kind `engine` (RR p. 137): the
 * types it is built as, and its figures. Each figure is the engine's own
 * field; a blank one takes the imported figure of its type, and stays null
 * where nothing is imported.
 */
import { VEHICLE_TYPE } from "./constants.mjs";
import { ensure, inHand, optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";

/** `system.kind` of a piece of artillery. */
export const ENGINE_KIND = "engine";
/** The role a crew member is attached in, which is also their station. */
export const ENGINE_CREW = "crew";

/** The registry document of the war machines, and its table of what each engine is. */
export const ENGINE_DOC = "warMachines";
export const RATINGS_TABLE = "artilleryRatings";

/** @typedef {"ballista" | "catapult" | "trebuchet" | "siphon"} EngineFamily  how it throws, which its accuracy and what it shoots follow from */

/**
 * What an engine can be built as. `repeats` marks the one whose fumble jams it.
 * @type {Readonly<Record<string, {label: string, family: EngineFamily, repeats?: boolean}>>}
 */
export const ENGINE_TYPES = Object.freeze({
  lightBallista: { label: "ACKS-VEHICLES.engine.type.lightBallista", family: "ballista" },
  repeatingBallista: { label: "ACKS-VEHICLES.engine.type.repeatingBallista", family: "ballista", repeats: true },
  mediumBallista: { label: "ACKS-VEHICLES.engine.type.mediumBallista", family: "ballista" },
  heavyBallista: { label: "ACKS-VEHICLES.engine.type.heavyBallista", family: "ballista" },
  harpoonBallista: { label: "ACKS-VEHICLES.engine.type.harpoonBallista", family: "ballista" },
  lightCatapult: { label: "ACKS-VEHICLES.engine.type.lightCatapult", family: "catapult" },
  mediumCatapult: { label: "ACKS-VEHICLES.engine.type.mediumCatapult", family: "catapult" },
  heavyCatapult: { label: "ACKS-VEHICLES.engine.type.heavyCatapult", family: "catapult" },
  fireSiphon: { label: "ACKS-VEHICLES.engine.type.fireSiphon", family: "siphon" },
  lightTrebuchet: { label: "ACKS-VEHICLES.engine.type.lightTrebuchet", family: "trebuchet" },
  mediumTrebuchet: { label: "ACKS-VEHICLES.engine.type.mediumTrebuchet", family: "trebuchet" },
  heavyTrebuchet: { label: "ACKS-VEHICLES.engine.type.heavyTrebuchet", family: "trebuchet" },
});

/** The shapes an engine's area takes. */
export const AREA_SHAPES = Object.freeze({
  line: { label: "ACKS-VEHICLES.engine.shape.line" },
  diameter: { label: "ACKS-VEHICLES.engine.shape.diameter" },
});

/** What each family's shot does to a body, by a `DAMAGE_TYPES` key. */
const FAMILY_DAMAGE = Object.freeze({ ballista: "piercing", catapult: "bludgeoning", trebuchet: "bludgeoning", siphon: "fire" });

/** The three crews a type lists: the hands, and the shots they make in how many rounds. */
const CREW_STEPS = Object.freeze(["1", "2", "3"]);

/** @typedef {{crew: number | null, shots: number | null, rounds: number | null}} CrewStep */

/**
 * An engine's figures, the ones its sheet edits and its shot reads. `wood` and
 * `stone` are the share of its damage a structure of each takes.
 * @typedef {object} EngineFigures
 * @property {number | null} ac
 * @property {number | null} shp  the most it has
 * @property {number | null} costGp
 * @property {number | null} weightStone
 * @property {number | null} ammoStone  one shot's weight
 * @property {number | null} rangeMinFt
 * @property {number | null} rangeMaxFt
 * @property {string} damage
 * @property {string} damageType
 * @property {number | null} areaFt
 * @property {number | null} areaWideFt  a line's width
 * @property {string} areaShape
 * @property {string} pitchDamage  burning pitch's, blank where it shoots none
 * @property {number | null} wood
 * @property {number | null} stone
 * @property {CrewStep[]} steps
 */

/** @typedef {{type?: string, hands?: number, artillerist?: boolean, jammed?: boolean, readyRound?: number | null, readyCombat?: string} & Partial<EngineFigures>} EngineFields */

/** @typedef {{kind: string, ac?: number | null, shp?: {value: number | null, max: number | null}, engine?: EngineFields}} EngineSystem */

/**
 * @param {{type?: unknown, system: unknown} | null | undefined} actor
 * @returns {boolean} whether it is a piece of artillery
 */
export const isEngine = (actor) => actor?.type === VEHICLE_TYPE && servesAsEngine(actor.system);

/** Whether a vehicle's `system` is a piece of artillery's. */
export const servesAsEngine = (/** @type {unknown} */ system) => /** @type {{kind?: unknown} | null | undefined} */ (system)?.kind === ENGINE_KIND;

/**
 * @param {{system: unknown}} actor
 * @returns {EngineSystem}
 */
const systemOf = (actor) => /** @type {EngineSystem} */ (actor.system);

/** Load what each engine is, before a read that must not see it missing. */
export const ratingsReady = () => ensure(ENGINE_DOC, [RATINGS_TABLE]);

/** A share printed as a part of so many, null where there is none. */
const shareOf = (/** @type {unknown} */ part, /** @type {unknown} */ of) => {
  const whole = numOrNull(part);
  return whole === null ? null : whole / (numOrNull(of) ?? 1);
};

const textOf = (/** @type {unknown} */ value) => (typeof value === "string" ? value : "");

/**
 * The imported figures of a type, each null or blank where none is in hand.
 * @param {string | undefined} type
 * @returns {EngineFigures}
 */
export function printedEngine(type) {
  const rows = /** @type {Record<string, Record<string, unknown>> | null} */ (inHand(ENGINE_DOC, [RATINGS_TABLE]) ? optTable(ENGINE_DOC, RATINGS_TABLE) ?? null : null);
  const row = rows?.[type ?? ""] ?? {};
  const figure = (/** @type {string} */ key) => numOrNull(row[key]);
  const family = ENGINE_TYPES[type ?? ""]?.family;
  return {
    ac: figure("ac"),
    shp: figure("shp"),
    costGp: figure("costGp"),
    weightStone: figure("weightStone"),
    ammoStone: shareOf(row["ammoStone"], row["ammoStoneIn"]),
    rangeMinFt: figure("rangeMinFt"),
    rangeMaxFt: figure("rangeMaxFt"),
    damage: textOf(row["damage"]),
    damageType: family ? FAMILY_DAMAGE[family] : "",
    areaFt: figure("areaFt"),
    areaWideFt: figure("areaWideFt"),
    areaShape: textOf(row["areaShape"]),
    pitchDamage: textOf(row["pitchDamage"]),
    wood: shareOf(row["wood"], row["woodIn"]),
    stone: shareOf(row["stone"], row["stoneIn"]),
    steps: CREW_STEPS.map((n) => ({ crew: figure(`crew${n}`), shots: figure(`shots${n}`), rounds: figure(`rounds${n}`) })),
  };
}

/** A step's own figure, else the printed one. */
const stepOver = (/** @type {CrewStep} */ printed, /** @type {Partial<CrewStep> | undefined} */ own) => ({ crew: own?.crew ?? printed.crew, shots: own?.shots ?? printed.shots, rounds: own?.rounds ?? printed.rounds });

/**
 * An engine's figures: its own, and the imported one of its type for each it leaves blank.
 * @param {{system: unknown}} actor
 * @returns {EngineFigures}
 */
export function engineFigures(actor) {
  const { ac, shp, engine = {} } = systemOf(actor);
  const printed = printedEngine(engine.type);
  const own = /** @type {Record<string, unknown>} */ (engine);
  const merged = Object.fromEntries(Object.entries(printed).map(([key, figure]) => [key, own[key] === "" ? figure : own[key] ?? figure]));
  return /** @type {EngineFigures} */ ({ ...merged, ac: ac ?? printed.ac, shp: shp?.max ?? printed.shp, steps: printed.steps.map((step, i) => stepOver(step, engine.steps?.[i])) });
}

/**
 * How often a crew of so many shoots: the largest listed crew they fill, or null for too few.
 * @param {CrewStep[]} steps
 * @param {number} hands
 * @returns {{shots: number, rounds: number} | null}
 */
export function paceOf(steps, hands) {
  const filled = steps.filter(({ crew }) => crew !== null && crew <= hands).sort((a, b) => (b.crew ?? 0) - (a.crew ?? 0))[0];
  return filled && filled.shots !== null && filled.rounds !== null ? { shots: filled.shots, rounds: filled.rounds } : null;
}

/**
 * What an engine weighs as freight, in stone; null where neither it nor its type says.
 * @param {EngineSystem} system
 * @returns {number | null}
 */
export const engineStone = (system) => system.engine?.weightStone ?? printedEngine(system.engine?.type).weightStone;
