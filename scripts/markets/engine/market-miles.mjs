// @ts-check
/**
 * How far apart two markets are, for a form to fill in: the Judge's own trade
 * route between them where one is listed, else the way drawn between their
 * markers on a map they share, else the straight line. Always a suggestion,
 * typed over freely.
 */
import { automationOn } from "../../lib/automations.mjs";
import { mapsOf, straightWay } from "./route-ways.mjs";
import { routesJoining } from "./trade-routes.mjs";

/** @typedef {{uuid: string}} Place */

/**
 * The miles to fill in for a trip between two markets.
 * @param {Place} from
 * @param {Place} to
 * @returns {{miles: number, water: boolean, source: "route" | "way" | "map"} | null}
 */
export function suggestedMiles(from, to) {
  const [listed] = routesJoining(from.uuid, to.uuid);
  if (listed) return { miles: listed.miles, water: listed.water, source: "route" };
  const [map] = automationOn("marketsRouteMap") ? mapsOf(from, to, { legs: false }) : [];
  if (!map) return null;
  const [way] = [...map.ways].sort((a, b) => a.miles - b.miles);
  const { miles, water, drawn } = way ?? straightWay(map.scene, map.ends, false);
  return miles > 0 ? { miles, water, source: drawn ? "way" : "map" } : null;
}
