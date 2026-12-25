// @ts-check
/**
 * The piece of a place's map its noise is drawn on: the scene's own picture,
 * the rooms that may hear, and where the noise was made. A press on it moves
 * that spot.
 */
import { mapPane, paneDimensions } from "../../battlemap/map-pane.mjs";
import { regionRings } from "../../lib/regions.mjs";
import { lairRegion, noiseScene } from "../unrest/ground.mjs";

/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Spot} Spot */
/** @typedef {{uuid: string, label: string, hears: boolean, up: boolean}} Mark a room on the map: filled where it `hears`, plain once it is `up` */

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
export function shortName(name) {
  const { key, nth = "" } = /^(?<key>\S{1,5})[.:]\s.*?(?:, (?<nth>\d+))?$/u.exec(name)?.groups ?? {};
  if (key) return nth ? `${key}-${nth}` : key;
  return name.length > LONGEST ? `${name.slice(0, LONGEST).trim()}…` : name;
}

/** The box round some outlines, each a run of x and y. */
function edgeOf(/** @type {number[][]} */ rings) {
  const xs = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 0));
  const ys = rings.flatMap((ring) => ring.filter((_, i) => i % 2 === 1));
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/**
 * What the map panel draws, null where the place has no scene with a picture.
 * @param {UnrestPlace} place
 * @param {Mark[]} marks
 * @param {Spot} spot what it is drawn around; one of another scene shows every room marked, or the whole map where none is
 */
export function mapView(place, marks, spot) {
  const scene = noiseScene(place);
  if (!scene) return null;
  const { sceneX, sceneY, sceneWidth, sceneHeight, size } = paneDimensions(scene);
  const placed = spot.scene === scene.id;
  const drawn = marks.flatMap(({ uuid, label, hears, up }) => {
    const rings = regionRings(lairRegion({ uuid }, scene));
    return rings.length ? [{ rings: rings.map((ring) => ring.join(" ")), hears, up, label, edge: edgeOf(rings) }] : [];
  });
  const all = drawn.length ? edgeOf(drawn.map(({ edge: { left, top, right, bottom } }) => [left - size, top - size, right + size, bottom + size])) : { left: sceneX, top: sceneY, right: sceneX + sceneWidth, bottom: sceneY + sceneHeight };
  const height = placed ? Math.min(sceneHeight, ROUND * 2 * size) : all.bottom - all.top;
  const width = placed ? height * SHAPE : all.right - all.left;
  const [cx, cy] = placed ? [spot.x, spot.y] : [(all.left + all.right) / 2, (all.top + all.bottom) / 2];
  const pane = mapPane(scene, { x: cx - width / 2, y: cy - height / 2, width, height }, { letters: LETTERS });
  if (!pane.src) return null;
  const { letter } = pane;
  const rooms = drawn.map(({ edge: { left, top, right, bottom }, ...room }) => ({ ...room, x: (left + right) / 2, y: (top + bottom) / 2 + letter * FOOT }));
  return {
    // One drawn round a spot fills the panel, one of every room shows them whole.
    ...pane, fit: placed ? "slice" : "meet", rooms, spot: placed ? { x: spot.x, y: spot.y, r: Math.round(letter * MARK), at: Math.round(spot.y + letter * FOOT) } : null,
  };
}
