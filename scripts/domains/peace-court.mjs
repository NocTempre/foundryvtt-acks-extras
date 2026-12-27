// @ts-check
/**
 * Who a vagary of peace may touch (VOP 1): the ruler and those in the ruler's
 * service, vassals who rule a domain of their own left out, and how one of them
 * is drawn. The kinds of courtier are the article's own list, read by the place
 * of each on it; a kind the world keeps nobody of is the Judge's to name.
 */
import { choiceAt, choicesIn } from "./peace-logic.mjs";
import { vassalsOf } from "./domains.mjs";
import { workedLedger } from "./month.mjs";
import { sittingSenateOf } from "../factions/senate-realm.mjs";
import { hirelingsOf } from "../lib/actor-read.mjs";
import { wholeDoc } from "../lib/util.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {{ruler: Actor.Stored | null, henchmen: Actor.Stored[], hirelings: Actor.Stored[], others: Actor.Stored[], all: Actor.Stored[]}} Court `others` is everybody but the ruler. */

/** The faces that name the ruler, a henchman and another hireling on the article's list. */
const FACES = Object.freeze({ ruler: 1, henchmen: 4, hirelings: 6 });

/** @type {(domain: DomainActor) => DomainActor[]} The domains that name this one as their liege. */
export const vassalsUnder = (domain) => /** @type {(domain: unknown) => DomainActor[]} */ (/** @type {unknown} */ (vassalsOf))(domain);

/** @type {(domain: DomainActor) => Court} */
export function courtOfDomain(domain) {
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  const away = new Set(vassalsUnder(domain).map(({ system: { rulerUuid } }) => rulerUuid));
  const { henchmen, specialists } = /** @type {{henchmen: Actor.Stored[], specialists: Actor.Stored[]}} */ (/** @type {unknown} */ (hirelingsOf(/** @type {never} */ (ruler))));
  const here = (/** @type {Actor.Stored[]} */ people) => people.filter(({ uuid }) => !away.has(uuid));
  const [near, hirelings] = [here(henchmen), here(specialists)];
  const others = [...near, ...hirelings];
  return { ruler, henchmen: near, hirelings, others, all: [...(ruler ? [ruler] : []), ...others] };
}

/** @type {(domain: DomainActor) => {peasant: number, urban: number}} */
export function ledgerFamilies(domain) {
  const { families } = /** @type {{families: {peasant?: number | null, urban?: number | null}}} */ (/** @type {unknown} */ (workedLedger(domain)));
  return { peasant: families.peasant ?? 0, urban: families.urban ?? 0 };
}

/**
 * Up to two of these at random, never one twice.
 * @template T
 * @param {T[]} from
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<T[]>}
 */
export async function pickTwo(from, throwOne) {
  const left = [...from];
  /** @type {T[]} */
  const picked = [];
  while (picked.length < 2 && left.length > 0) picked.push(...left.splice((left.length === 1 ? 1 : await throwOne(`1d${left.length}`)) - 1, 1));
  return picked;
}

/**
 * A courtier at random: the kind by the article's die, then one of that kind.
 * @param {{domain: DomainActor, court: Court, figures: import("./vagary-logic.mjs").Figures, throwOne: (formula: string) => Promise<number>}} ctx
 * @param {(Actor.Stored | null)[]} but who was drawn already
 * @returns {Promise<{actor: Actor.Stored | null, thrown: number | null, kind: string}>}
 */
export async function pickCourtier({ domain, court, figures, throwOne }, but) {
  const drawn = new Set(but.map((actor) => actor?.uuid));
  const [list] = choicesIn(String(figures["courtiers"] ?? ""));
  const free = (/** @type {Actor.Stored[]} */ people) => people.filter(({ uuid }) => !drawn.has(uuid));
  if (!list) {
    const [actor = null] = await pickTwo(free(court.all), throwOne);
    return { actor, thrown: null, kind: "" };
  }
  const thrown = await throwOne(sittingSenateOf(/** @type {never} */ (domain)) ? list.die : list.less);
  const pools = /** @type {Record<number, Actor.Stored[]>} */ ({ [FACES.ruler]: court.ruler ? [court.ruler] : [], [FACES.henchmen]: court.henchmen, [FACES.hirelings]: court.hirelings });
  const [actor = null] = await pickTwo(free(pools[thrown] ?? []), throwOne);
  return { actor, thrown, kind: choiceAt(list, thrown)?.text ?? "" };
}
