// @ts-check
/**
 * How far apart two markets are, for a form to fill in: the Judge's own trade
 * route between them where one is listed, else the straight line between their
 * markers on a map they share. Always a suggestion, typed over freely.
 */
import { journeyMilesBetween } from "../../formation/journey.mjs";
import { tradeRoutes } from "./trade-routes.mjs";

/**
 * @typedef {{uuid: string}} Place
 * @typedef {{scene: Scene, point: {x: number, y: number}}} Spot
 */

/** @type {(place: Place) => Spot[]} */
const spotsOf = (place) => {
  /** @type {unknown} */
  const api = Reflect.get(globalThis, "acksExtras");
  const { location } = /** @type {{location?: {reach?: {standingSpots?: (actor: Place) => Spot[]}}}} */ (api);
  return location?.reach?.standingSpots?.(place) ?? [];
};

/**
 * The miles in a straight line between two markets' markers, the shortest where they share several maps.
 * @param {Place} from
 * @param {Place} to
 * @returns {number} 0 where they share none
 */
export function mapMiles(from, to) {
  const there = spotsOf(to);
  const miles = spotsOf(from).flatMap(({ scene, point }) => there.filter((spot) => spot.scene.id === scene.id).map((spot) => journeyMilesBetween(scene, point, spot.point))).filter((n) => n > 0);
  return miles.length ? Math.round(Math.min(...miles)) : 0;
}

/**
 * The miles to fill in for a trip between two markets.
 * @param {Place} from
 * @param {Place} to
 * @returns {{miles: number, water: boolean, source: "route" | "map"} | null}
 */
export function suggestedMiles(from, to) {
  const listed = tradeRoutes(from).find(({ owner, other }) => owner.uuid === to.uuid || other?.uuid === to.uuid);
  if (listed) return { miles: listed.miles, water: listed.water, source: "route" };
  const miles = mapMiles(from, to);
  return miles > 0 ? { miles, water: false, source: "map" } : null;
}
