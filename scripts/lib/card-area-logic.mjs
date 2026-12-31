// @ts-check
/* global CONST */
/**
 * The area a use that acts once was read in, as its card keeps it
 * (`card-areas.mjs` draws it): the shapes, heights and levels of the very
 * Region its bodies were tested against (`reachSnapshot`), and whether the
 * Judge alone is shown it.
 */
import { FLAG_CARD_AREA, MODULE_ID } from "./constants.mjs";
import { safeKey } from "./item-run-card-logic.mjs";
import { messageModeOr } from "./roll-audience.mjs";

/** @typedef {{type: string} & Record<string, unknown>} Shape */
/** @typedef {{bottom: number | null, top: number | null}} Elevation */
/** @typedef {{sceneId: string, shapes: Shape[], elevation: Elevation, levels: string[]}} Area  what `reachSnapshot` tested against */
/** @typedef {Area & {secret: boolean}} CardArea */
/** @typedef {{uuid?: string, state?: string, immune?: boolean}} Row  a body or a vehicle on a card */
/** @typedef {{kind?: string, direct?: boolean, area?: CardArea | null, title?: string, subjects?: Record<string, Row>, vehicles?: Record<string, Row>, entries?: Record<string, {state?: string}>}} Card */
/** @typedef {{hidden?: boolean} | null | undefined} Bearer */
/** @typedef {{hasPlayerOwner?: boolean} | null | undefined} Owned */

/** The shapes `reachSnapshot` tests with; a post naming another is not drawn. */
const SHAPES = new Set(["circle", "emanation", "polygon"]);
/** The states of a card's row nothing more is owed on. */
const DONE = new Set(["applied", "judge", "closed"]);
/** The chat modes that keep a throw from the table. */
const PRIVATE_MODES = new Set(["gm", "blind", "self"]);
/** An area's colour: the style board's ink for harm, and its plain ink for a power used once, which may be a help. */
const [HARM_COLOR, PLAIN_COLOR] = ["#b01015", "#231f20"];

/**
 * An area as its card keeps it. The Judge alone is shown one whose bearer is
 * hidden or whose seat throws in private, and one that touches nobody a player owns.
 * @param {Area | null | undefined} area
 * @param {{bearer?: Bearer, actors?: Owned[], mode?: string | null, shown?: boolean}} by  `actors` who acts and who stands in it; `shown` a row's own "Players see the ring", which speaks in their place
 * @returns {CardArea | null}
 */
export function areaFor(area, { bearer = null, actors = [], mode = null, shown }) {
  if (!area) return null;
  const open = shown ?? actors.some((actor) => actor?.hasPlayerOwner === true);
  return { ...area, secret: !open || bearer?.hidden === true || PRIVATE_MODES.has(messageModeOr(mode)) };
}

/**
 * A posted area read back, or null where it is none: only what the Region is drawn from is kept.
 * @param {unknown} raw
 * @returns {CardArea | null}
 */
export function readArea(raw) {
  const { sceneId, shapes, elevation, levels, secret } = /** @type {Partial<CardArea>} */ (raw ?? {});
  if (typeof sceneId !== "string" || !Array.isArray(shapes) || shapes.length !== 1 || !SHAPES.has(shapes[0]?.type ?? "")) return null;
  const { bottom = null, top = null } = elevation ?? {};
  return { sceneId, shapes, elevation: { bottom, top }, levels: Array.isArray(levels) ? levels.map(String) : [], secret: secret !== false };
}

/**
 * The Region a card's area is drawn as. Locked, so what is seen stays what
 * acted; a locked Region is drawn only where it states its visibility.
 * @param {CardArea} area
 * @param {{name: string, messageId: string, harms: boolean}} card
 */
export function areaRegionData({ shapes, elevation, levels, secret }, { name, messageId, harms }) {
  const { ALWAYS, GAMEMASTER } = CONST.REGION_VISIBILITY;
  return { name, color: harms ? HARM_COLOR : PLAIN_COLOR, shapes, elevation, levels, locked: true, visibility: secret ? GAMEMASTER : ALWAYS, flags: { [MODULE_ID]: { [FLAG_CARD_AREA]: messageId } } };
}

/**
 * The id of the card a Region was drawn for, or null for any other Region.
 * @param {{flags?: Record<string, Record<string, unknown> | undefined>} | null | undefined} region
 * @returns {string | null}
 */
export function cardOfArea(region) {
  const id = region?.flags?.[MODULE_ID]?.[FLAG_CARD_AREA];
  return typeof id === "string" ? id : null;
}

/**
 * Whether nothing more is owed on a card: every body still there has its
 * result, and every vehicle in the area was handed on.
 * @param {Card} card
 * @param {(uuid: string) => boolean} stands  whether a body is still on its scene
 * @returns {boolean}
 */
export function isCardSettled({ direct, subjects, vehicles, entries }, stands) {
  if (direct) return true;
  const isDone = (/** @type {Row} */ { uuid = "", immune }, /** @type {string} */ state) => immune === true || DONE.has(state) || !stands(uuid);
  return Object.values(subjects ?? {}).every((row) => isDone(row, entries?.[safeKey(row.uuid ?? "")]?.state ?? "")) && Object.values(vehicles ?? {}).every((row) => row.state !== "open" || !stands(row.uuid ?? ""));
}
