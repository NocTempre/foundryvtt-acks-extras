// @ts-check
/* global game */

/**
 * The four speeds a creature has, and the names the book gives them.
 *
 * ACKS measures movement at four scales, and they are not interchangeable:
 *
 *  - **combat speed** — feet per ROUND, what a fight is measured in;
 *  - **running speed** — feet per round at a sprint, scaled up outdoors from
 *    its dungeon value (RR ch. 6);
 *  - **exploration speed** — feet per TURN, the figure everything else is
 *    derived from;
 *  - **expedition speed** — MILES PER DAY, printed as a table against
 *    exploration speed and also given in hexes per day and miles per hour.
 *
 * The printed table is exactly linear, so the conversions below are
 * arithmetic rather than table lookup. See docs/lib/DECISIONS.md, "Expedition
 * speed is computed, not looked up".
 *
 * TRAVEL PACE is the other half of the same question — how a party spends
 * the day changes its expedition speed.
 *
 * **No figure ships.** The feet-to-miles ratio, each pace's hours of marching
 * and the wilderness scale of combat and running speed are printed (RR p. 272)
 * and arrive on the `travel` document's `expedition` table through the
 * importer; every reader here answers null for a figure that table does not
 * carry, and so does every speed derived from it. A pace's multiplier is not
 * a figure of its own: it is that pace's hours over the dedicated day's, which
 * is what the page prints it as.
 */
import { citeOf, expectTables, optTable } from "./tables.mjs";
import { positiveFigure } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { getMonsterExtras } from "./senses.mjs";

/** The registered document the expedition figures arrive in. */
export const TRAVEL_DOC = "travel";
/** Its table: `{feetPerMilePerDay, dedicatedHours, forcedHours, ancillaryHours, wildernessFactor}`. */
export const EXPEDITION_TABLE = "expedition";

/** The keys of the `expedition` table, each a positive number when read. */
export const EXPEDITION_KEYS = Object.freeze(/** @type {const} */ ([
  "feetPerMilePerDay",
  "dedicatedHours",
  "forcedHours",
  "ancillaryHours",
  "wildernessFactor",
]));

/** @typedef {Record<typeof EXPEDITION_KEYS[number], number|null>} ExpeditionFigures */

/** Declare the expedition table, so an import names it as missing until it lands. */
export function declareMovementTables() {
  expectTables(TRAVEL_DOC, [EXPEDITION_TABLE, "runPaceProse"]);
}

/**
 * The expedition figures the world's table gives (the Judge's override over
 * the import), each null where nothing registered says. Nothing is defaulted:
 * a world with no expedition table prices no day's march.
 * @returns {ExpeditionFigures}
 */
export function expeditionFigures() {
  const row = optTable(TRAVEL_DOC, EXPEDITION_TABLE);
  const read = isRecord(row) ? row : {};
  return /** @type {ExpeditionFigures} */ (Object.fromEntries(EXPEDITION_KEYS.map((key) => [key, positiveFigure(read[key])])));
}

/**
 * The combat speed a running speed goes with (RR p. 17), or null while its multiple is not imported.
 * @param {number} run
 * @returns {number | null}
 */
export function combatOfRun(run) {
  const row = optTable(TRAVEL_DOC, "runPaceProse");
  const times = positiveFigure(isRecord(row) ? row["times"] : null);
  return times === null ? null : Math.round(run / times);
}

/**
 * The page the expedition table was read from, or null when it is the Judge's
 * own or nothing is registered (`citeOf`).
 */
export function expeditionCite() {
  return citeOf(TRAVEL_DOC, EXPEDITION_TABLE);
}

/**
 * A creature's own movement, which no encumbrance moves: the speeds core
 * derives on every actor (`movement.base` per turn, which is also the run, and
 * `movement.encounter` per round, so an effect on the base reaches both), and
 * where one is blank the same cell of the land row of a monster's Speed table
 * (its first row where it has none). Each figure that is no positive number is
 * null, so a blank cell never reads as a stationary creature.
 *
 * @param {{system?: {movement?: {base?: unknown, encounter?: unknown} | null} | null} | null | undefined} actor
 * @returns {{exploration: number|null, combat: number|null, run: number|null}}
 *   exploration per turn, combat and run per round
 */
export function ownSpeeds(actor) {
  /** @type {unknown} */
  const extras = getMonsterExtras(actor);
  const rows = /** @type {Array<{type?: unknown, run?: unknown, combat?: unknown} | null> | undefined} */ (isRecord(extras) ? extras["speeds"] : undefined);
  const row = Array.isArray(rows) ? rows.find((r) => r?.type === "land") ?? rows[0] : null;
  /** @type {{base?: unknown, encounter?: unknown}} */
  const core = actor?.system?.movement ?? {};
  const run = positiveFigure(core.base) ?? positiveFigure(row?.run);
  return { exploration: run, combat: positiveFigure(core.encounter) ?? positiveFigure(row?.combat), run };
}

/** The scales, by the book's own names. */
export const SCALES = Object.freeze({
  combat: { label: "ACKS-LIB.scale.combat", unit: "ACKS-LIB.scale.feetPerRound" },
  running: { label: "ACKS-LIB.scale.running", unit: "ACKS-LIB.scale.feetPerRound" },
  exploration: { label: "ACKS-LIB.scale.exploration", unit: "ACKS-LIB.scale.feetPerTurn" },
  expedition: { label: "ACKS-LIB.scale.expedition", unit: "ACKS-LIB.scale.milesPerDay" },
});

/**
 * How a party can spend the day (RR ch. 6, Expedition Speed): the names, and
 * the `expedition` table key that holds each one's hours of marching
 * (`hoursKey`). What each costs the character belongs to exhaustion, not here.
 */
export const TRAVEL_PACE = /** @type {Readonly<Record<"dedicated" | "forced" | "ancillary", {label: string, hoursKey: "dedicatedHours" | "forcedHours" | "ancillaryHours"}>>} */ (Object.freeze({
  dedicated: { label: "ACKS-LIB.pace.dedicated", hoursKey: "dedicatedHours" },
  forced: { label: "ACKS-LIB.pace.forced", hoursKey: "forcedHours" },
  ancillary: { label: "ACKS-LIB.pace.ancillary", hoursKey: "ancillaryHours" },
}));

/**
 * The pace a key names, the dedicated one for an unknown key.
 * @param {string | null | undefined} pace a key of TRAVEL_PACE
 * @returns {typeof TRAVEL_PACE[keyof typeof TRAVEL_PACE]}
 */
function paceSpec(pace) {
  return Object.entries(TRAVEL_PACE).find(([key]) => key === pace)?.[1] ?? TRAVEL_PACE.dedicated;
}

/**
 * What one pace marches: `hours`, and `multiplier` on the dedicated day's
 * distance, each null where the table does not say. The dedicated day is the
 * table's own basis, so its multiplier is one whatever is imported; every other
 * pace's is its hours over the dedicated day's. An unknown pace answers as the
 * dedicated one.
 * @param {string | null | undefined} pace a key of TRAVEL_PACE
 * @returns {{hours: number|null, multiplier: number|null}}
 */
export function paceFigures(pace) {
  const spec = paceSpec(pace);
  const figures = expeditionFigures();
  const hours = figures[spec.hoursKey];
  let multiplier = null;
  if (spec === TRAVEL_PACE.dedicated) multiplier = 1;
  else if (hours !== null && figures.dedicatedHours !== null) multiplier = hours / figures.dedicatedHours;
  return { hours, multiplier };
}

/**
 * Expedition speed from exploration speed, at every unit the table prints.
 * Each answer is null while a figure it stands on is not imported: the miles
 * and the hexes need the feet-to-miles ratio (and the pace's hours, for a
 * pace other than the dedicated one), the miles per hour need the pace's hours
 * as well.
 *
 * @param {number | string | null | undefined} explorationFeetPerTurn
 * @param {object} [o]
 * @param {number} [o.multiplier] terrain, road and the like, already combined
 * @param {string} [o.pace] a key of TRAVEL_PACE
 * @param {number|null} [o.milesPerHex] the miles one hex of the map in use spans;
 *   without it the day is not stated in hexes
 * @returns {{milesPerDay: number|null, hexesPerDay: number|null, milesPerHour: number|null, explorationFeetPerTurn: number}}
 */
export function expeditionFrom(explorationFeetPerTurn, { multiplier = 1, pace = "dedicated", milesPerHex = null } = {}) {
  const { feetPerMilePerDay } = expeditionFigures();
  const spec = paceFigures(pace);
  const feet = Math.max(0, Number(explorationFeetPerTurn) || 0) * multiplier;
  const milesPerDay = feetPerMilePerDay != null && spec.multiplier != null
    ? (feet / feetPerMilePerDay) * spec.multiplier
    : null;
  return {
    explorationFeetPerTurn: round(feet),
    milesPerDay: milesPerDay == null ? null : round(milesPerDay),
    hexesPerDay: milesPerDay != null && milesPerHex !== null && milesPerHex > 0 ? round(milesPerDay / milesPerHex) : null,
    // Per hour of MARCHING, not per hour of the day — a forced march goes
    // longer, not faster, which dividing by that day's own hours keeps true.
    milesPerHour: milesPerDay != null && spec.hours != null ? round(milesPerDay / spec.hours) : null,
  };
}

/**
 * Exploration speed back out of a day's march — the table read rightwards;
 * null while the feet-to-miles ratio is not imported.
 * @param {number | string | null | undefined} milesPerDay
 * @returns {number | null}
 */
export const explorationFromExpedition = (milesPerDay) => {
  const { feetPerMilePerDay } = expeditionFigures();
  return feetPerMilePerDay == null ? null : Math.max(0, Number(milesPerDay) || 0) * feetPerMilePerDay;
};

/**
 * Combat and running speeds outdoors, where the ground is open; null while the wilderness scale is not imported.
 * @param {number | string | null | undefined} feetPerRound
 * @returns {number | null}
 */
export const inWilderness = (feetPerRound) => {
  const { wildernessFactor } = expeditionFigures();
  return wildernessFactor == null ? null : Math.max(0, Number(feetPerRound) || 0) * wildernessFactor;
};

/** @typedef {{i18n?: {has?: (key: string) => boolean, format?: (key: string, data?: Record<string, unknown>) => string, localize?: (key: string) => string}}} I18nHost */

/**
 * The game as far as its i18n goes, undefined before the game exists.
 * @returns {I18nHost | undefined}
 */
function i18nHost() {
  return typeof game === "undefined" ? undefined : /** @type {I18nHost} */ (/** @type {unknown} */ (game));
}

/**
 * A lang string from the scale keys, or the key itself where no i18n stands.
 * @param {string} key
 * @param {Record<string, unknown>} [data]
 * @returns {string}
 */
function scaleText(key, data) {
  const full = `ACKS-LIB.scale.${key}`;
  const i18n = i18nHost()?.i18n;
  try {
    return i18n?.has?.(full) ? i18n.format?.(full, data) ?? full : full;
  } catch {
    return full;
  }
}

/**
 * A pace's name, localized where i18n stands.
 * @param {string | null | undefined} pace a key of TRAVEL_PACE
 * @returns {string}
 */
function paceName(pace) {
  const spec = paceSpec(pace);
  try {
    return i18nHost()?.i18n?.localize?.(spec.label) ?? spec.label;
  } catch {
    return spec.label;
  }
}

/**
 * The tooltip for a figure derived through `expeditionFrom`: the parts it was
 * made of, read from the world's table, and the page that table came from.
 * Imported parts are named with their figure; a part the table does not carry
 * is left out, and with nothing imported the tip is empty.
 * @param {object} [o]
 * @param {string} [o.pace] a key of TRAVEL_PACE
 * @returns {string}
 */
export function expeditionTip({ pace = "dedicated" } = {}) {
  const { feetPerMilePerDay } = expeditionFigures();
  const { hours } = paceFigures(pace);
  /** @type {string[]} */
  const parts = [];
  if (feetPerMilePerDay != null) parts.push(scaleText("tip.ratio", { feet: feetPerMilePerDay }));
  if (hours != null) parts.push(scaleText("tip.pace", { pace: paceName(pace), hours }));
  const cite = expeditionCite();
  if (cite) parts.push(cite);
  return parts.join(" · ");
}

/**
 * Two decimals: a speed per hour is rarely whole.
 * @param {number} n
 * @returns {number}
 */
const round = (n) => Math.round(n * 100) / 100;
