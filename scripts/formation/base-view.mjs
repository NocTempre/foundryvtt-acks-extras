// @ts-check
/**
 * The Base part of the party sheet: who keeps the base, what is left there and
 * who has gone back for something. A tab in a delve always, and on any
 * other while a base stands or somebody is still away.
 */
import { STONE, stackCountOf, sumWeight6 } from "../lib/item-model.mjs";
import { tokenGapFeet } from "../lib/distance-units.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";
import { bodyCount, isGroupActor } from "../lib/group-logic.mjs";
import { EPSILON, daysCarried } from "./provisions.mjs";
import { FOOD_SOURCES } from "./provision-day.mjs";
import { awayOf, errandAt } from "./base-logic.mjs";
import { BASE_PREFIX } from "./constants.mjs";
import { baseOf, thingsAt } from "./base-errands.mjs";
import { getMemberActor, getPartyToken, isMemberDeployed } from "./formation-model.mjs";

const loc = makeLoc(BASE_PREFIX);

/** How many things the Stores line names before it only counts them. */
const NAMED = 6;

/** @typedef {import("./base-errands.mjs").Party} Party */
/** @typedef {import("./base-logic.mjs").Cell} Cell */
/** @typedef {{actorId: string, name: string, img: string, uuid: string, owned: boolean, out: boolean}} Keeper */

/**
 * @param {string} key
 * @param {number} n
 */
const counted = (key, n) => loc(countKey(key, n), { n });

/**
 * @param {Cell} member
 * @returns {{actor: Actor.Stored|null, row: Keeper}}
 */
function keeperOf(member) {
  const actor = /** @type {Actor.Stored|null} */ (getMemberActor(member));
  return { actor, row: { actorId: member.actorId ?? "", name: actor?.name ?? "", img: actor?.img ?? "", uuid: actor?.uuid ?? "", owned: Boolean(actor?.isOwner), out: isMemberDeployed(member) } };
}

/**
 * The flame somebody at the base keeps lit, in words, or "" for a dark base.
 * @param {Party} formation
 * @param {Set<string>} keepers
 * @returns {string}
 */
function lightOf(formation, keepers) {
  const lit = (formation.lights ?? []).filter(({ lit: burns, bearerId }) => burns && keepers.has(bearerId));
  if (lit.length === 0) return "";
  const left = Math.max(...lit.map(({ remaining }) => remaining ?? Infinity));
  return Number.isFinite(left) ? counted("lit", left) : loc("litOnly");
}

/**
 * @param {Actor.Stored} place
 * @returns {{summary: string, stone: string}}
 */
function storesOf(place) {
  const items = thingsAt(place);
  const names = items.slice(0, NAMED).map((item) => {
    const n = stackCountOf(item) ?? 1;
    return n > 1 ? loc("things", { n, name: item.name }) : item.name;
  });
  if (items.length > NAMED) names.push(loc("more", { n: items.length - NAMED }));
  const stone = Math.round(sumWeight6(/** @type {never} */ (items)) / STONE);
  return { summary: names.join(", ") || loc("storesNone"), stone: stone > 0 ? loc("stone", { n: stone }) : "" };
}

/**
 * The whole days of food whoever keeps the base has there, or null with nobody to feed.
 * @param {(Actor.Stored|null)[]} keepers
 * @param {Actor.Stored} place
 * @returns {number|null}
 */
function rationDays(keepers, place) {
  const bodies = keepers.filter((actor) => actor !== null).reduce((n, actor) => n + (isGroupActor(actor) ? bodyCount(actor) : 1), 0);
  if (bodies === 0) return null;
  const food = [...keepers, place].reduce((n, actor) => n + (actor ? daysCarried(actor, FOOD_SOURCES) : 0), 0);
  return Math.floor(food / bodies + EPSILON);
}

/** @type {(party: Party) => boolean} In a dungeon or only kept together, where the party may set a base up. */
const maySetUp = (party) => !["journey", "settlement"].includes(party.travel?.mode ?? "");

/**
 * Whether the party sheet has a Base page: always in a dungeon and where the party is kept together, elsewhere while a base stands or somebody keeps one.
 * @param {unknown} party a `Party`
 * @returns {boolean}
 */
export function baseShown(party) {
  const formation = /** @type {Party|null} */ (party);
  return formation !== null && (maySetUp(formation) || Boolean(baseOf(formation)) || awayOf(formation).length > 0);
}

/**
 * @param {unknown} party a `Party`
 * @returns {object|null} null where the tab draws no Base part
 */
export function baseView(party) {
  const formation = /** @type {Party} */ (party);
  const base = baseOf(formation);
  const away = awayOf(formation);
  if (!base && away.length === 0) return maySetUp(formation) ? { stands: false, canSetUp: Boolean(getPartyToken(formation)) } : null;

  const keepers = away.filter((member) => !member.base?.errand).map(keeperOf);
  const errands = away.flatMap((member) => {
    const errand = member.base?.errand;
    if (!errand) return [];
    const { fetch } = errand;
    const at = errandAt(errand, formation.clock.turnsTotal);
    return [{
      ...keeperOf(member).row,
      doing: fetch.length > 0 ? loc("fetching", { what: fetch.map(({ n, name }) => (n > 1 ? loc("things", { n, name }) : name)).join(", ") }) : loc("goingBack"),
      when: counted("backIn", at.left),
      pct: at.pct,
    }];
  });
  const feet = base ? tokenGapFeet(base.token, /** @type {TokenDocument|null} */ (/** @type {unknown} */ (getPartyToken(formation)))) : null;
  const days = base ? rationDays(keepers.map(({ actor }) => actor), base.place) : null;
  return {
    stands: true,
    missing: !base,
    name: base?.name ?? "",
    note: feet === null ? "" : loc("feetBack", { n: Math.round(feet) }),
    light: lightOf(formation, new Set(keepers.map(({ row }) => row.actorId))),
    place: base ? { uuid: base.place.uuid, name: base.place.name, img: base.place.img, ...storesOf(base.place) } : null,
    keepers: keepers.map(({ row }) => row),
    keepersOut: keepers.some(({ row }) => row.out),
    rations: days === null ? "" : counted("rations", days),
    errands,
  };
}
