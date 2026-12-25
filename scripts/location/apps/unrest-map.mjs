// @ts-check
/**
 * The piece of a place's map its noise is drawn on: the scene's own picture,
 * the rooms that may hear, and where the noise was made. A press on it moves
 * that spot.
 */
import { backgroundSrc } from "../../battlemap/scene-image.mjs";
import { regionRings } from "../../lib/regions.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LAIR } from "../unrest/fields.mjs";
import { lairRegion, noiseScene } from "../unrest/ground.mjs";
import { UNREST_PREFIX } from "../unrest/store.mjs";

/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Spot} Spot */
/** @typedef {import("../unrest/logic.mjs").Heard} Heard */

const loc = makeLoc(UNREST_PREFIX);
/** The map's width in letters of its labels. */
const LETTERS = 30;
/** How far under its middle a letter's foot stands, and the size of the noise's mark, in letters. */
const FOOT = 0.35;
const MARK = 0.9;
/** How many squares it shows each way round the noise. */
const ROUND = 9;
/** The panel's width against its height. */
const SHAPE = 0.95;

/** The longest name a room's label holds, in letters. */
const LONGEST = 12;

/**
 * A room as its map labels it: the key a page numbers it by, with its own number where several share one, else its name cut short.
 * @param {string} name
 */
function shortName(name) {
  const { key, nth = "" } = /^(?<key>\S{1,5})[.:]\s.*?(?:, (?<nth>\d+))?$/u.exec(name)?.groups ?? {};
  if (key) return nth ? `${key}-${nth}` : key;
  return name.length > LONGEST ? `${name.slice(0, LONGEST).trim()}…` : name;
}

/**
 * What the map panel draws, null where the place has no scene with a picture.
 * @param {UnrestPlace} place
 * @param {Heard[]} heard
 * @param {Spot} spot
 */
export function mapView(place, heard, spot) {
  const scene = noiseScene(place);
  const src = scene ? /** @type {string | null} */ (backgroundSrc(scene)) : null;
  if (!scene || !src) return null;
  const { sceneX, sceneY, sceneWidth, sceneHeight, size } = /** @type {{sceneX: number, sceneY: number, sceneWidth: number, sceneHeight: number, size: number}} */ (/** @type {unknown} */ (scene.dimensions));
  const placed = spot.scene === scene.id;
  const height = placed ? Math.min(sceneHeight, ROUND * 2 * size) : sceneHeight;
  const width = height * SHAPE;
  const [cx, cy] = placed ? [spot.x, spot.y] : [sceneX + sceneWidth / 2, sceneY + sceneHeight / 2];
  const letter = width / LETTERS;
  const rooms = heard.flatMap(({ lair, needs }) => {
    const rings = regionRings(lairRegion(lair, scene));
    const xs = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 0));
    const ys = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 1));
    if (!xs.length) return [];
    const hears = needs !== null && lair.state === LAIR.asleep;
    return [{
      rings: rings.map((ring) => ring.join(" ")), hears, up: lair.state !== LAIR.asleep,
      x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 + letter * FOOT,
      label: hears ? loc("mapNeeds", { name: shortName(lair.name), needs }) : shortName(lair.name),
    }];
  });
  return {
    src, box: [cx - width / 2, cy - height / 2, width, height].map(Math.round).join(" "), x: sceneX, y: sceneY, width: sceneWidth, height: sceneHeight,
    letter: Math.round(letter), rooms, spot: placed ? { x: spot.x, y: spot.y, r: Math.round(letter * MARK), at: Math.round(spot.y + letter * FOOT) } : null,
  };
}

/**
 * Where a press on the map falls on the scene.
 * @param {MouseEvent} event
 * @returns {{x: number, y: number} | null}
 */
export function pointOnMap(event) {
  const svg = /** @type {Element} */ (event.target).closest("svg");
  const matrix = svg?.getScreenCTM();
  if (!matrix) return null;
  const { a, b, c, d, e, f } = matrix.inverse();
  const { clientX: x, clientY: y } = event;
  return { x: Math.round(a * x + c * y + e), y: Math.round(b * x + d * y + f) };
}
