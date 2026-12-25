// @ts-check
/* global game */
/**
 * What the party sheet draws of a voyage: the At sea tab's waters, wind and
 * course, and the journey's speed and day read off the vessel in place of a
 * march. Every figure a Judge may change is a control on the Judge's seat and a
 * reading on any other.
 */
import { mayFish } from "./fishing.mjs";
import { mealsOf } from "./sea-stores.mjs";
import { voyageOf } from "./sea.mjs";
import { GALES, NIGHTS } from "./sea-record.mjs";
import { compassOptions, headingName, headingOptions, paceLine, stepWords, strengthOptions, windFromName, windName } from "./sea-words.mjs";
import { scurvyNear } from "../lib/scurvy.mjs";
import { survivalStateOf } from "./provision-day.mjs";
import { makeLoc, tenths } from "../lib/util.mjs";
import { WATERS } from "../vehicles/navigation.mjs";
import { WAYS } from "../vehicles/sea-pace.mjs";

const LANG_PREFIX = "ACKS-FORMATION.sea";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./sea-words.mjs").Choice} Choice */
/** @typedef {Choice & {selected: boolean}} Option */

/** Each way of spending the day, by its glyph. */
const WAY_ICONS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ sail: "fa-solid fa-sailboat", oar: "fa-solid fa-water", anchor: "fa-solid fa-anchor" }));

/** A cell with no figure in it. */
const DASH = "—";

/**
 * Choices with the one that stands marked.
 * @param {Choice[]} choices
 * @param {string} current
 * @returns {Option[]}
 */
const picked = (choices, current) => choices.map((choice) => ({ ...choice, selected: choice.value === current }));

/**
 * A vocabulary's choices, named under one lang group.
 * @param {readonly string[]} words
 * @param {string} group
 * @param {string} current
 * @returns {Option[]}
 */
const named = (words, group, current) => picked(words.map((value) => ({ value, label: loc(`${group}.${value}`) })), current);

/**
 * The speed and the day a journey aboard is read at.
 * @param {unknown} formation
 * @param {unknown} feet  the party's own speed, carried along
 * @returns {{feet: unknown, mode: string, conditions: string[], said: number | null, camp: boolean, modeLabel: string, milesPerHour: number | null, milesPerDay: number | null, hexesPerDay: null, multiplier: number, parts: never[], budget: {hours: number | null, miles: number | null}, paceLine: string} | null} null for a party not at sea
 */
export function sailingReadout(formation, feet) {
  const voyage = voyageOf(formation);
  if (!voyage) return null;
  const { milesPerHour, milesPerDay, hours } = voyage.pace;
  return {
    feet,
    mode: "vessel",
    conditions: voyage.conditions,
    said: milesPerHour === null ? null : tenths(milesPerHour),
    camp: false,
    modeLabel: game.i18n.localize("ACKS-FORMATION.tab.sea"),
    milesPerHour,
    milesPerDay: milesPerDay === null ? null : tenths(milesPerDay),
    hexesPerDay: null,
    multiplier: 1,
    parts: [],
    budget: { hours, miles: milesPerDay },
    paceLine: paceLine(voyage.pace),
  };
}

/**
 * The lines of what makes her miles, as the Course table's rows.
 * @param {import("../vehicles/sea-pace.mjs").SeaPace} pace
 */
const paceRows = ({ steps }) => steps.map((step) => ({ ...stepWords(step), miles: step.milesPerDay === null ? DASH : tenths(step.milesPerDay) }));

/**
 * What stands in the way of a night's sailing, in words; "" where nothing does or she means to anchor.
 * @param {import("./sea.mjs").Voyage} voyage
 * @returns {string}
 */
function nightHint({ sea, night }) {
  if (sea.way !== "sail" || sea.night !== "sail" || night.allowed) return "";
  return loc("nightMissing", { list: night.missing.map((key) => loc(`nightNeeds.${key}`)).join(", ") });
}

/** @typedef {{mouths: number, forecast: {foodDays: number | null, waterDays: number | null}, foodTip: string, waterTip: string}} Supplies What the camp's figures say is carried. */

/**
 * The Crew and stores table: what is left for everyone aboard, the longest
 * anyone has gone without fresh food, and the crew's calamities.
 * @param {unknown} formation
 * @param {Supplies} supplies
 * @param {number} calamities
 */
function storesView(formation, { mouths, forecast: { foodDays, waterDays }, foodTip, waterTip }, calamities) {
  const states = mealsOf(formation).rows.filter(({ actor, bodies }) => actor && bodies > 0).map(({ actor }) => survivalStateOf(/** @type {never} */ (actor)));
  const staleDays = Math.max(0, ...states.map((state) => state.staleDays));
  const scurvy = states.some((state) => state.scurvy > 0);
  const near = !scurvy && scurvyNear(staleDays) ? "near" : "";
  return { mouths, food: foodDays ?? DASH, water: waterDays ?? DASH, foodTip, waterTip, staleDays, warn: scurvy ? loc("stores.scurvy") : near && loc("stores.near"), harm: scurvy, calamities };
}

/**
 * The At sea tab's context.
 * @param {unknown} formation
 * @param {{judge: boolean, supplies: Supplies}} seat  the seat it is drawn for, with what the camp says is carried
 * @returns {object | null} null for a party not at sea
 */
export function seaView(formation, { judge, supplies }) {
  const voyage = voyageOf(formation);
  if (!voyage) return null;
  const { ship, sea, wind, water, pace, crew } = voyage;
  return {
    judge,
    sub: loc("aboard", { ship: ship.name, crew }),
    waterLabel: game.i18n.localize(/** @type {Record<string, {label: string}>} */ (WATERS)[water]?.label ?? ""),
    waters: picked(Object.entries(WATERS).map(([value, { label }]) => ({ value, label: game.i18n.localize(label) })), water),
    wind: { strength: windName(wind), from: windFromName(sea.from) },
    usual: picked(headingOptions(), sea.usual),
    auto: sea.auto,
    strengths: picked(strengthOptions(), wind),
    froms: picked(compassOptions(loc("unsaid")), sea.from),
    carry: sea.carry,
    ways: WAYS.map((key) => ({ key, icon: WAY_ICONS[key], label: loc(`way.${key}`), pressed: key === sea.way })),
    way: loc(`way.${sea.way}`),
    sailing: sea.way === "sail",
    underWay: sea.way !== "anchor",
    heading: headingName(sea.heading),
    headings: picked(headingOptions(), sea.heading),
    nights: named(NIGHTS, "night", sea.night),
    gales: named(GALES, "galePlan", sea.gale),
    hold: sea.hold ?? "",
    nightHint: nightHint(voyage),
    rows: paceRows(pace),
    mayFish: mayFish(voyage),
    stores: storesView(formation, supplies, sea.calamities),
  };
}
