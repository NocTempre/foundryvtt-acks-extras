// @ts-check
/* global game */
/**
 * What the organisation whose ground a place is has to say of research there:
 * whether a researcher is one of its own, what work it bars, and what it is owed
 * when a project ends (`factions/terms.mjs`). Each is a switch of its own.
 */
import { groundHolder } from "../factions/standing.mjs";
import { barredWork, belongs, duesOwed } from "../factions/terms.mjs";
import { automationOn } from "../lib/automations.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { spellFacts } from "./cast-abilities.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { PROJECT_KIND } from "./research-kinds.mjs";
import { eligibleLevelOf } from "./research-people.mjs";

const ROOMS_PREFIX = `${LANG_PREFIX}.rooms`;
const loc = makeLoc(ROOMS_PREFIX);

/** @typedef {import("../factions/terms.mjs").Order} Order */
/** @typedef {Parameters<typeof groundHolder>[0]} Place */
/** @typedef {{kind: string, researcher: string, subject: {uuid: string}}} Work */

/**
 * The organisation whose ground a place is, or null.
 * @param {unknown} place
 */
export const orderOf = (place) => /** @type {Order | null} */ (/** @type {unknown} */ (groundHolder(/** @type {Place} */ (place))));

/**
 * How a researcher stands to a place's rooms.
 * @param {unknown} place
 * @param {string} uuid
 */
export function standingAt(place, uuid) {
  const order = orderOf(place);
  return { member: order !== null && belongs(order, uuid), level: eligibleLevelOf(/** @type {never} */ ({ kind: "", researcher: uuid })) };
}

/**
 * The same, or null while the world does not ask who may use a room.
 * @param {unknown} place
 * @param {string} uuid
 */
export const readerOf = (place, uuid) => (automationOn("automateLibraryAccess") ? standingAt(place, uuid) : null);

/**
 * The organisation that bars a project where it is worked, "" for none.
 * @param {unknown} place
 * @param {Work} project
 */
export function barringOrder(place, { kind, subject }) {
  const order = automationOn("automateBarredMagic") ? orderOf(place) : null;
  if (!order) return "";
  const spell = /** @type {{type?: string} | null} */ (docOf(subject.uuid));
  const { type, schools } = /** @type {{type: string, schools: string[]}} */ (spell?.type === ITEM_TYPE.spell ? spellFacts(spell) : { type: "", schools: [] });
  return barredWork(order.system.terms, { kind, type, schools }) === "" ? "" : order.name;
}

/**
 * What a member owes their organisation once a project of theirs succeeds there: lines of the result card.
 * @param {unknown} place
 * @param {Work} project
 * @param {boolean} newFormula whether the project wrote a formula its researcher did not know
 * @returns {string[]}
 */
export function owedLines(place, { kind, researcher }, newFormula) {
  const order = orderOf(place);
  if (!order || !belongs(order, researcher)) return [];
  const { terms } = order.system;
  const about = { order: order.name };
  const { gp } = duesOwed(order.system, researcher, game.time.worldTime);
  /** @type {[boolean, "automateOrderDues" | "automateOrderCopies" | "automateOrderShare", string][]} */
  const lines = [
    [gp > 0, "automateOrderDues", loc("card.dues", { ...about, gp: gpText(gp) })],
    [terms.copies && newFormula && kind !== PROJECT_KIND.copy, "automateOrderCopies", loc("card.copy", about)],
    [Boolean(terms.share) && kind === PROJECT_KIND.item, "automateOrderShare", loc("card.share", { ...about, n: terms.share })],
  ];
  return lines.filter(([holds, key]) => holds && automationOn(key)).map(([, , line]) => line);
}
