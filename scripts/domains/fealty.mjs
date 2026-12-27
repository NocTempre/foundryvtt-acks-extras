// @ts-check
/* global game */
/**
 * How a vassal stands to its lord (RR 347): whether its ruler is the lord's
 * henchman, else how far the vassal's land lies from the lord's largest
 * settlement, against that settlement's range of trade (JJ 203), and the
 * loyalty its ruler starts from.
 */
import DEFINITIONS from "./rule-sets.mjs";
import { paintedHexesOf } from "./domain-map.mjs";
import { domainsRuledBy, placeFamilies } from "./domains.mjs";
import { fealtyFrom } from "./fealty-logic.mjs";
import { sittingSenateOf } from "../factions/senate-realm.mjs";
import { journeyMilesBetween } from "../formation/journey.mjs";
import { inService } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import * as services from "../lib/services.mjs";
import { clampScore, loyaltyBounds } from "../lib/score-bounds.mjs";
import { optTable } from "../lib/tables.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { docOf, wholeDoc } from "../lib/util.mjs";
import { mapsOf, worldScenes } from "../markets/engine/route-ways.mjs";
import { reachOf, routesJoining } from "../markets/engine/trade-routes.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./fealty-logic.mjs").Way} Way */
/** @typedef {import("./fealty-logic.mjs").Typed} Typed */
/** @typedef {import("../markets/engine/trade-routes.mjs").Place} Place */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{uuid: string, name: string, families: number | null, marketClass: number | null, hidden: boolean}} Holding */
/** @typedef {{name: string, families: number, marketClass: number | null, place: Place | null}} Seat the settlement a lord's trade is measured from */
/** @typedef {import("./fealty-logic.mjs").Fealty & {henchman: boolean, seat: Seat | null, senate: boolean, lordMods: number, score: number | null}} Standing `score` is the loyalty with all the lord adds, inside the range a score is held to */

/** The tables a vassal's standing is read from. */
export const fealtySet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["fealty"]);

/** @type {(domain: DomainActor) => Holding[]} the places the seat is shown */
const holdingsOf = ({ system }) => /** @type {Holding[]} */ (/** @type {{holdings?: unknown}} */ (system).holdings ?? []).filter(({ hidden }) => game.user.isGM || !hidden);

/**
 * A lord's largest urban settlement, by its families and then its market, over every domain the same ruler holds.
 * @param {DomainActor} lord
 * @returns {Seat | null}
 */
export function seatOf(lord) {
  const own = [lord, .../** @type {DomainActor[]} */ (/** @type {unknown} */ (domainsRuledBy(lord.system.rulerUuid))).filter(({ uuid }) => uuid !== lord.uuid)];
  const seats = own.flatMap(holdingsOf).flatMap(({ uuid, name, families, marketClass }) => {
    const place = /** @type {Place | null} */ (/** @type {unknown} */ (wholeDoc(uuid)));
    const count = place ? Number(placeFamilies(uuid) ?? 0) : families ?? 0;
    const held = place ? place.system.marketClass ?? null : marketClass;
    return count > 0 || held !== null ? [{ name: place?.name ?? name, families: count, marketClass: held, place }] : [];
  });
  return seats.toSorted((a, b) => b.families - a.families || (a.marketClass ?? Infinity) - (b.marketClass ?? Infinity))[0] ?? null;
}

/**
 * Where a domain stands on one map: its own marker, those of the places it holds, and its painted hexes.
 * @param {DomainActor} domain
 * @param {Scene} scene
 * @param {ReturnType<typeof paintedHexesOf>} painted
 * @returns {Point[]}
 */
function pointsOn(domain, scene, painted) {
  const ids = new Set([domain.id, ...holdingsOf(domain).map(({ uuid }) => /** @type {{id?: string} | null} */ (docOf(uuid))?.id)]);
  const tokens = [...scene.tokens].filter((token) => ids.has(token.actorId ?? "")).map((token) => tokenCentre(/** @type {never} */ (token), scene));
  const hexes = painted.filter(({ sceneUuid }) => sceneUuid === scene.uuid).map(({ key }) => {
    const [i = 0, j = 0] = key.split(":").map(Number);
    return /** @type {Point} */ (scene.grid.getCenterPoint({ i, j }));
  });
  return [...tokens, ...hexes];
}

/**
 * The ways from a settlement to a domain: the routes listed and the roads and rivers drawn to its markets, else the
 * straight line to the nearest of its land.
 * @param {Place} seat
 * @param {DomainActor} domain
 * @returns {Way[]}
 */
function waysTo(seat, domain) {
  const held = holdingsOf(domain).flatMap(({ uuid }) => (uuid ? [{ uuid }] : []));
  const listed = held.flatMap((place) => routesJoining(seat.uuid, place.uuid)).map(({ miles, water }) => ({ miles, water, source: /** @type {const} */ ("route") }));
  const drawn = held.flatMap((place) => mapsOf(seat, place, { legs: false })).flatMap(({ ways }) => ways).map(({ miles, water }) => ({ miles, water, source: /** @type {const} */ ("way") }));
  if (listed.length + drawn.length > 0) return [...listed, ...drawn];
  const painted = paintedHexesOf(domain);
  const seatId = /** @type {{id?: string}} */ (seat).id;
  const straight = worldScenes().flatMap((scene) => {
    const token = [...scene.tokens].find((one) => (one.actorId ?? "") === seatId);
    const from = token && tokenCentre(/** @type {never} */ (token), scene);
    return from ? pointsOn(domain, scene, painted).map((to) => Math.round(journeyMilesBetween(scene, from, to))) : [];
  });
  return straight.length > 0 ? [{ miles: Math.min(...straight), water: false, source: "map" }] : [];
}

/**
 * Whether the domain's ruler serves the ruler of its lord as a henchman.
 * @param {DomainActor} domain
 * @param {DomainActor | null} lord
 */
export function servesLord(domain, lord) {
  const [ruler, over] = [domain, lord].map((held) => (held ? /** @type {Actor.Stored | null} */ (wholeDoc(held.system.rulerUuid)) : null));
  return Boolean(ruler && over && inService(ruler) && /** @type {{system: {retainer?: {managerid?: string}}}} */ (/** @type {unknown} */ (ruler)).system.retainer?.managerid === over.id);
}

/** @typedef {{of: (actor: unknown) => number | null, lordMods: (lord: unknown) => number, stranger: (lord: unknown, vassal: {actor: unknown, name: string, img: string}, roll: {loyalty: number, reason: string}) => void, press: (actor: unknown, opts: {reason: string}) => void}} LoyaltyService */

/** The henchmen's part of a loyalty: a hireling's score, what a lord adds, and the throw itself. */
export const loyalty = () => /** @type {LoyaltyService | null} */ (/** @type {unknown} */ (services.get("hireling-loyalty")));

/** @type {(start: number | null, lordMods: number, ruler: Actor.Stored | null) => number | null} a stranger's score, held to the system's range */
const heldScore = (start, lordMods, ruler) => (start === null ? null : clampScore(start + lordMods, loyaltyBounds(ruler?.type ?? "character")));

/**
 * How a vassal stands to its lord, null with no lord in the world.
 * @param {DomainActor} domain
 * @param {DomainActor | null} lord
 * @param {Typed} [typed] in place of what the domain keeps
 * @returns {Standing | null}
 */
export function standingOf(domain, lord, typed = domain.system.fealty) {
  if (!lord) return null;
  const henchman = servesLord(domain, lord);
  const seat = seatOf(lord);
  const { vassalLoyalty = null } = /** @type {{vassalLoyalty?: number | null}} */ (sittingSenateOf(domain) ? optTable("senate", "figures") ?? {} : {});
  const worked = !henchman && seat?.place && typed.miles === null && automationOn("automateVassalRange");
  const fealty = fealtyFrom({
    ways: worked && seat.place ? waysTo(seat.place, domain) : [],
    reachBy: (water) => (seat ? reachOf(/** @type {Place} */ ({ system: { marketClass: seat.marketClass } }), water) : null),
    typed, printed: /** @type {{near?: number, far?: number}} */ (optTable("domain", "strangerVassal") ?? {}), senate: vassalLoyalty,
  });
  const lordMods = loyalty()?.lordMods(docOf(lord.system.rulerUuid)) ?? 0;
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  return { ...fealty, henchman, seat, senate: vassalLoyalty !== null, lordMods, score: henchman ? loyalty()?.of(ruler) ?? null : heldScore(fealty.loyalty, lordMods, ruler) };
}
