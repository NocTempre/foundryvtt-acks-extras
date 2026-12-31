// @ts-check
/**
 * Trade routes drawn on a piece of their map inside a window: what
 * `templates/markets/routes/map.hbs` lays over the scene's picture.
 */
import { boxAround, mapPane } from "../../battlemap/map-pane.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { lineLength, pointAt } from "../rules/route-line.mjs";

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);

/**
 * @typedef {import("../engine/route-map.mjs").Line} Line
 * @typedef {import("../engine/route-map.mjs").Stretch} Stretch
 * @typedef {import("../engine/route-map.mjs").Mark} Mark
 * @typedef {{lines: Line[], stretches: Stretch[], marks: Mark[]}} Laid
 * @typedef {{x: number, y: number}} Point
 * @typedef {{caravans: {uuid: string, name: string, img: string, point: Point, picked: boolean}[], trail: Point[], days: {point: Point, label: string}[]}} TripLayer caravans on a route, the road behind the open one and where its days end
 */

/** The map's width in letters of its labels, its width against its height, and the fewest cells it is high. */
const LETTERS = 46;
const SHAPE = 1.06;
const LEAST = 6;
/** Sizes in letters: a market's badge, a portrait, how far a label stands off its line, and a letter's foot under its middle. */
const BADGE = 0.95;
const FACE = 1.9;
const OFF = 0.9;
const FOOT = 0.35;
/** A caravan's portrait and the dot where a day ends, in letters. */
const CARAVAN = 2.4;
const DAY = 0.4;
/** The most portraits beside one stretch; the rest are counted. */
const FACES = 3;
/** The part of a line its label leans along. */
const LEAN = Object.freeze({ from: 0.42, to: 0.58 });
/** How far under a badge a market's name stands, and the degrees of a half turn. */
const UNDER = 1.1;
const HALF_TURN = 180;

/** The key under the map, in its order; a map shows the kinds it holds. */
export const LEGEND = Object.freeze(["road", "water", "far", "trader", "none", "walked", "caravan", "day"]);
/** @type {(keys?: readonly string[]) => {key: string, label: string}[]} */
export const legendOf = (keys = LEGEND) => keys.map((key) => ({ key, label: loc(`legend.${key}`) }));

/** How a line is drawn, as `route-mark.hbs` draws its short piece in a list. */
export const markOf = (/** @type {{water: boolean, drawn: boolean, far: boolean}} */ { water, drawn, far }) => {
  if (far) return water && drawn ? "far-water" : "far";
  if (!drawn) return "none";
  return water ? "water" : "road";
};

/** @type {(line: Line, letter: number) => {x: number, y: number, turn: number, text: string}} the miles, over the middle of the line and leaning along it */
function labelOf({ points, middle, miles, kept }, letter) {
  const whole = lineLength(points);
  const [from, to] = [LEAN.from, LEAN.to].map((share) => pointAt(points, whole * share));
  const [dx, dy] = [(to?.x ?? 0) - (from?.x ?? 0), (to?.y ?? 0) - (from?.y ?? 0)];
  const [x, y] = dx < 0 ? [-dx, -dy] : [dx, dy];
  const long = Math.hypot(x, y) || 1;
  return {
    x: Math.round(middle.x + y / long * letter * OFF), y: Math.round(middle.y - x / long * letter * OFF),
    turn: Math.round(Math.atan2(y, x) * HALF_TURN / Math.PI), text: miles > 0 ? loc(kept ? "milesByHand" : "miles", { miles }) : "",
  };
}

/** What a trip lays over its route: the road behind it, each day's end, and the caravans, the open one last. */
function tripMarks(/** @type {TripLayer | null} */ trip, /** @type {number} */ letter) {
  if (!trip) return {};
  const at = (/** @type {Point} */ { x, y }) => ({ x: Math.round(x), y: Math.round(y) });
  const side = Math.round(letter * CARAVAN);
  return {
    side, dot: Math.round(letter * DAY), trail: trip.trail.map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`).join(" "),
    days: trip.days.map(({ point, label }) => ({ ...at(point), label, under: Math.round(point.y + letter * (DAY + UNDER)) })),
    caravans: trip.caravans.toSorted((a, b) => Number(a.picked) - Number(b.picked)).map(({ point, ...caravan }) => ({ ...caravan, left: Math.round(point.x - side / 2), top: Math.round(point.y - side / 2) })),
  };
}

/**
 * The map with routes on it, or null for a scene with neither a picture nor a market.
 * @param {Scene} scene
 * @param {Laid} laid
 * @param {{framed: {x: number, y: number}[], seen?: boolean, press?: boolean, trip?: TripLayer | null}} o `framed` is what the piece shown must hold, the whole map where empty; `seen` false draws the routes on bare paper; `press` lets a line be picked
 */
export function routePane(scene, { lines, stretches, marks }, { framed, seen = true, press = true, trip = null }) {
  const pane = mapPane(scene, boxAround(scene, framed, { shape: SHAPE, least: LEAST }), { letters: LETTERS });
  const { letter } = pane;
  const face = Math.round(letter * FACE);
  const shown = new Set([...lines.flatMap((line) => [markOf({ ...line, far: false }), ...(line.far ? ["far"] : [])]), ...(stretches.length ? ["trader"] : []), ...(trip?.trail.length ? ["walked"] : []), ...(trip?.caravans.length ? ["caravan"] : []), ...(trip?.days.length ? ["day"] : [])]);
  return {
    ...pane, src: seen ? pane.src : "", title: loc("title"), legend: legendOf(LEGEND.filter((key) => shown.has(key))), foot: Math.round(letter * FOOT), badge: Math.round(letter * BADGE), press,
    ...tripMarks(trip, letter),
    lines: lines.map((line) => ({
      key: line.key, picked: line.picked, kind: markOf({ ...line, far: false }), far: line.far, points: line.points.map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`).join(" "),
      middle: line.middle, label: line.steady || line.unsaid ? null : labelOf(line, letter),
    })),
    faces: stretches.map(({ middle, beside, traders, picked }) => {
      const near = traders.slice(0, FACES);
      const wide = face * near.length;
      const [x, y] = [middle.x + beside.x * (letter + wide / 2) - wide / 2, middle.y + beside.y * (letter + face / 2) - face / 2];
      const more = traders.length - near.length;
      return {
        picked, x: Math.round(x), y: Math.round(y), wide, face, names: traders.map(({ name }) => name).join(", "),
        people: near.map(({ img }, at) => ({ img, x: Math.round(x + at * face), y: Math.round(y) })), more: more ? `+${more}` : "", moreX: Math.round(x + wide + letter * FOOT), moreY: Math.round(y + face / 2 + letter * FOOT),
      };
    }),
    marks: marks.map(({ name, cls, point: { x, y }, picked }) => ({ name, cls, picked, x: Math.round(x), y: Math.round(y), at: Math.round(y + letter * FOOT), under: Math.round(y + letter * (BADGE + UNDER)) })),
  };
}
