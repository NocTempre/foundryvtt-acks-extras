// @ts-check
/* global game */
/** A search in words, the same on its board, its card and the place. */
import { localSegment, offerOf } from "./rules/offers.mjs";
import { peopleHere } from "./rules/board-reach.mjs";
import { wageTroopType } from "./rules/wages.mjs";
import { HUMAN } from "../lib/peoples.mjs";
import { locOr, makeLoc } from "../lib/util.mjs";

/** @typedef {import("./rules/searches.mjs").Spec} Spec */
/** @typedef {import("./rules/offers.mjs").OfferMarket & {compositeVariant?: string, people?: string, place?: object}} Market */

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const loc = makeLoc(LANG_PREFIX);

/**
 * A troop as this market has it: one of the two bows, where the table prints them as one.
 * @param {string} type
 * @param {Market | null | undefined} market
 */
export const troopLabel = (type, market) => game.i18n.localize(`ACKS-HENCHMEN.troop.${wageTroopType(type, market?.compositeVariant ?? "composite", peopleHere(market))}`);

/**
 * A body of troops in words, with its people where that is not human.
 * @param {string} type
 * @param {string} [people]
 * @returns {string}
 */
export function troopTitle(type, people = HUMAN) {
  const troop = locOr(`ACKS-HENCHMEN.troop.${type}`, type);
  return people === HUMAN ? troop : game.i18n.format("ACKS-HENCHMEN.troopOfPeople", { troop, people: peopleName(people) });
}

/** @type {(people: string) => string} */
export const peopleName = (people) => game.i18n.localize(`ACKS-LIB.people.${people}`);

/**
 * What a search looks for.
 * @param {Spec} spec
 * @param {Market | null | undefined} market
 * @returns {string}
 */
export function specLabel(spec, market) {
  const { kind, general, level, classKey = "", proficiencyName = "", proficiencyRanks, troopType = "", specialistType = "", localId } = spec;
  if (localId) return offerOf(market, localSegment(localId)).name;
  if (kind === "mercenary") return troopLabel(troopType, market);
  if (kind === "specialist") return game.i18n.localize(`ACKS-HENCHMEN.specialist.${specialistType}`);
  if (kind === "henchman") return general ? loc("everyKind") : loc("ofLevel", { level: String(level ?? 0) });
  if (kind === "henchmanByClass") return level ? loc("classLevel", { name: classKey, level: String(level) }) : loc("classAny", { name: classKey });
  const rank = loc("rank", { name: proficiencyName, rank: String(proficiencyRanks ?? 1) });
  return classKey ? loc("ofClass", { name: rank, class: classKey }) : rank;
}
