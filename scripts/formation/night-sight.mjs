// @ts-check
/**
 * What a night encounter is seen by (RR pp. 273, 281): the light the Judge set
 * on the sky, the party's own flame or fire, and who is asleep (RR p. 284).
 */
import { headOf } from "./camp-head.mjs";
import { CAMP_STATUS } from "./camp-sleep.mjs";
import { formationHasLight, getMemberActor, realMembers } from "./formation-model.mjs";
import { makeLoc } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The night's light as the imported visibility figures are keyed, each with its label. */
export const NIGHT_LIGHTS = Object.freeze({
  fullMoon: { label: "ACKS-FORMATION.travel.weather.moonlight.fullMoon" },
  halfMoon: { label: "ACKS-FORMATION.travel.weather.moonlight.halfMoon" },
  starlight: { label: "ACKS-FORMATION.travel.weather.moonlight.starlight" },
});

/** The key the day's light is imported under, and what a night with no light set is read by. */
const DAYLIGHT = "daylight";

/** @typedef {{weather: {moonlight?: string}, camp: {heads: Record<string, object>}}} NightTravel */
/** @typedef {{light: string, lit: boolean, asleep: string[], line: (feet: number|null, size: number) => string, unset: boolean}} EncounterSight */

/**
 * How an encounter is seen. `lit` is a party that shows a light after dark, or
 * a fire where it rests: it is seen from as far as the encounter opens, so its
 * own size caps nothing. `unset` is a night whose light nobody set.
 * @param {{members?: object[]}} formation
 * @param {unknown} travel  a `travelOf` result
 * @param {{night?: boolean, resting?: boolean}} [when]
 * @returns {EncounterSight}
 */
export function encounterSight(formation, travel, { night = false, resting = false } = {}) {
  const t = /** @type {NightTravel} */ (travel);
  const set = t.weather.moonlight ?? "";
  const light = night && Object.hasOwn(NIGHT_LIGHTS, set) ? set : DAYLIGHT;
  const members = /** @type {{actorId: string}[]} */ (realMembers(formation));
  const flame = Boolean(formationHasLight(formation));
  const fire = resting && members.some((m) => headOf(t.camp.heads[m.actorId]).fire);
  const lit = night && (flame || fire);
  const asleep = night && resting ? members.flatMap((m) => sleeperName(m)) : [];
  const line = (/** @type {number|null} */ feet, /** @type {number} */ size) => {
    if (lit) return loc("travel.enc.litLine");
    return feet === null ? "" : loc("travel.enc.visibleLine", { feet, size, light: loc(`travel.enc.light.${light}`) });
  };
  return { light, lit, asleep, line, unset: night && light === DAYLIGHT };
}

/**
 * The member's name where it sleeps, as a list of one or none.
 * @param {{actorId: string}} member
 * @returns {string[]}
 */
function sleeperName(member) {
  const actor = /** @type {{name: string, statuses?: Set<string>}|null} */ (getMemberActor(member));
  return actor?.statuses?.has(CAMP_STATUS) ? [actor.name] : [];
}

/**
 * The night's light a submitted form carries, as the record's own field; nothing where it carries none it knows.
 * @param {unknown} form  the form's `travel.weather`
 * @returns {{moonlight?: string}}
 */
export function nightLightIn(form) {
  /** @type {unknown} */
  const said = form !== null && typeof form === "object" ? Reflect.get(form, "moonlight") : undefined;
  return typeof said === "string" && (said === "" || Object.hasOwn(NIGHT_LIGHTS, said)) ? { moonlight: said } : {};
}
