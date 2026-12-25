// @ts-check
/* global game */
/** The Travel tab's Sailing choice: how a vessel is sailed, and the voyage day that comes of it (RR p. 322). */
import { LANG_PREFIX } from "./constants.mjs";
import { fractionLabel } from "../lib/util.mjs";
import { voyageDay } from "./voyage.mjs";

/** The ways a vessel is sailed, in the order the tab offers them: by day, round the clock, or round the clock at one pace. */
const SAILINGS = Object.freeze(["day", "clock", "even"]);

/**
 * @param {string} chosen
 * @returns {{value: string, label: string, selected: boolean}[]}
 */
export const sailingOptions = (chosen) => SAILINGS.map((value) => ({ value, label: game.i18n.localize(`${LANG_PREFIX}.voyage.sailing.${value}`), selected: value === chosen }));

/**
 * A voyage day under sail with its tooltip: the share of her speed each watch keeps, then the page.
 * @param {object} vehicle the vehicle's `system` data
 * @param {{wind: string, roles: object[], sailing: string, cite: string}} at `cite` the page of a vessel's day
 * @returns {ReturnType<typeof voyageDay> & {tip: string}}
 */
export function sailedDay(vehicle, { wind, roles, sailing, cite }) {
  const voyage = voyageDay(vehicle, { wind, underSail: true, roles, roundTheClock: sailing !== "day", evenPace: sailing === "even" });
  /** @type {[string, number|null][]} */
  const watches = [["watchDay", voyage.factor], ["watchNight", voyage.nightFactor]];
  const parts = watches.flatMap(([key, factor]) => (factor === null || (!voyage.doubled && factor === 1) ? [] : [game.i18n.format(`${LANG_PREFIX}.tip.${key}`, { factor: fractionLabel(factor) })]));
  return { ...voyage, tip: [...parts, cite].join(" · ") };
}
