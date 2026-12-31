// @ts-check
/** The stretches of a map that have no trade route yet, listed on the All routes page for the Judge to pick from. */
import { automationOn } from "../../lib/automations.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { layWays, sceneFor } from "../engine/route-map.mjs";
import { legsWithout } from "../engine/new-route.mjs";
import { overRange } from "../engine/trade-routes.mjs";
import { markOf, routePane } from "./route-pane.mjs";

/**
 * @typedef {import("../engine/new-route.mjs").FoundLeg} FoundLeg
 * @typedef {{scene: Scene, legs: FoundLeg[], off: Set<string>}} Search what a press found, and the stretches the Judge unchecked
 */

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);

/** @returns {boolean} whether a map can be searched: one is there, and the switch is on */
export const canSearch = () => automationOn("marketsFindRoutes") && sceneFor(null) !== null;

/** @returns {Search | null} the stretches with no route on the map in view, each checked */
export function searchMap() {
  const scene = canSearch() ? sceneFor(null) : null;
  return scene && { scene, legs: legsWithout(scene), off: new Set() };
}

/** @type {(search: Search) => FoundLeg[]} */
export const wanted = ({ legs, off }) => legs.filter(({ key }) => !off.has(key));

/** What the page draws while a search is open: with nothing found, the map of the routes there are stays. */
export function foundPage(/** @type {Search} */ search) {
  const { scene, legs } = search;
  const n = wanted(search).length;
  const laid = legs.map(({ key, from, to, miles, water, points }) => {
    const over = overRange([from, to], { miles, water });
    return { key, water, drawn: true, picked: !search.off.has(key), over, stretches: [{ ends: /** @type {[typeof from, typeof to]} */ ([from, to]), miles, points, far: over !== null }] };
  });
  const { lines, ...rest } = layWays(scene, laid);
  return {
    // The list says the miles: over a whole map's lines they hide the names.
    ...(legs.length > 0 ? { map: routePane(scene, { ...rest, lines: lines.map((line) => ({ ...line, unsaid: true })) }, { framed: [] }) } : {}),
    found: {
      n, all: n === legs.length, count: loc("foundCount", { n, all: legs.length }), add: n === 1 ? loc("add") : loc("addMany", { n }),
      rows: legs.map(({ key, from, to, miles, water }, at) => {
        const over = laid[at]?.over ?? null;
        return { key, on: !search.off.has(key), name: loc("between", { from: from.name, to: to.name }), miles: loc("miles", { miles }), mark: markOf({ water, drawn: true, far: over !== null }), warn: over === null ? "" : loc("over", { range: over }) };
      }),
    },
  };
}
