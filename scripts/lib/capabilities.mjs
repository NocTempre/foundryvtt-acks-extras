// @ts-check
/**
 * Capability matching — "does this actor hold an ability that provides X?"
 * See docs/lib/API.md, "Capabilities — the gate pattern".
 *
 * Matching on item NAME catches whichever spelling a sheet uses; matching on
 * a `kw:` capability token catches every route to the mechanic. Callers
 * generally want the union of both, since the capability register is only
 * as complete as its contents. The readers here (`holdsAbility`, `heldAbility`,
 * `abilitiesNamed`, `abilityRank`, `rankOf`) are the one place that asks which
 * proficiencies an actor holds: they read ability items only, never gear. Pure
 * reads; nothing here writes.
 */

import { ACTOR_TYPE, satisfies, slug, ITEM_TYPE, CAPABILITY_PREFIX } from "./vocab.mjs";
import { classLevel } from "./actor-read.mjs";
import { cookbookId } from "./library.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} AbilityItem an item, or a stand-in carrying only some of its fields */

/** @typedef {{items?: Iterable<AbilityItem>} | null | undefined} AbilityHolder an actor, or a stand-in carrying only its items */

/** @typedef {{id: string | null, provides: unknown[]}} AbilityRef an ability as `satisfies` reads it */

/** @typedef {RegExp | ((name: string) => boolean) | null} NameTest */

/**
 * `vocab.mjs`' `satisfies` with the shapes this file passes it.
 * @type {(abilities: AbilityRef[], token: string) => boolean}
 */
const satisfiesToken = satisfies;

/** The abilities feature's own flag scope, holding the abilities effect model. */
const ABILITIES_ID = "acks-extras";

/**
 * The register definition id stamped on an imported item ("def.power.longeval"),
 * or null for a hand-made one. Delegates to `library.mjs`'s `cookbookId`, the
 * ONE read of that stamp.
 * @param {AbilityItem | null | undefined} item
 * @returns {string | null}
 */
export function definitionId(item) {
  return cookbookId(item) || null;
}

/**
 * One ability item as the `{id, provides}` shape this module reasons over.
 * An item with neither is a hand-made ability and has no capability — a
 * caller's name path still covers it.
 * @param {AbilityItem | null | undefined} item
 * @returns {AbilityRef | null}
 */
function abilityRef(item) {
  const id = definitionId(item);
  const extras = item?.getFlag?.(ABILITIES_ID, "extras");
  const held = isRecord(extras) ? extras["provides"] : undefined;
  /** @type {unknown[]} */
  const provides = Array.isArray(held) ? held : [];
  if (!id && !provides.length) return null;
  return { id, provides };
}

/**
 * Every capability-bearing ability item on this actor.
 * @param {AbilityHolder} actor
 * @returns {AbilityRef[]}
 */
export function abilityRefs(actor) {
  /** @type {AbilityRef[]} */
  const out = [];
  for (const item of actor?.items ?? []) {
    if (item.type !== ITEM_TYPE.ability) continue;
    const ref = abilityRef(item);
    if (ref) out.push(ref);
  }
  return out;
}

/**
 * Does this actor hold an ability satisfying `token` (e.g. "kw:alertness")?
 * A falsy token matches nothing (checks without a capability use names only).
 * @param {AbilityHolder} actor
 * @param {string | null | undefined} token
 * @returns {boolean}
 */
export function hasCapability(actor, token) {
  if (!token) return false;
  return satisfiesToken(abilityRefs(actor), token);
}

/**
 * Does this specific item satisfy `token`? Used to pick roll candidates.
 * @param {AbilityItem | null | undefined} item
 * @param {string | null | undefined} token
 * @returns {boolean}
 */
export function itemHasCapability(item, token) {
  if (!token) return false;
  const ref = abilityRef(item);
  return ref ? satisfiesToken([ref], token) : false;
}

/**
 * The actor's ability items, never its gear: a gear item named like a proficiency is not one.
 * @param {AbilityHolder} actor
 * @returns {AbilityItem[]}
 */
const abilityItems = (actor) => [...(actor?.items ?? [])].filter((item) => item.type === ITEM_TYPE.ability);

/** Class powers the page counts as a proficiency of another name, by that proficiency's slug (RR 40). */
const POWERS_AS = Object.freeze(/** @type {Record<string, string[]>} */ ({ bargaining: ["Expert Bargaining", "Expert Bargainer"] }));

/**
 * Does this ability item's name read as `name`: the slug-folded bare name, or "Name (…)" or "Name: …"?
 * @param {AbilityItem} item
 * @param {string} name
 * @returns {boolean}
 */
function namedAs(item, name) {
  const n = (item.name ?? "").trim().toLowerCase();
  const head = name.trim().toLowerCase();
  return slug(n) === slug(head) || n.startsWith(`${head} (`) || n.startsWith(`${head}:`);
}

/**
 * The name test `heldAbility` takes (a RegExp, or a function of the name) as a function.
 * @param {NameTest | undefined} test
 * @returns {(name: string) => boolean}
 */
const nameTest = (test) => (typeof test === "function" ? test : (n) => Boolean(test?.test(n)));

/**
 * Does this one item answer to `token`, or to the name `test`, as an ability?
 * The per-item form of `heldAbility`, for a caller that already walks an
 * actor's items. Gear never answers.
 * @param {AbilityItem | null | undefined} item
 * @param {string | null | undefined} token
 * @param {NameTest} [test]
 * @returns {boolean}
 */
export function answersTo(item, token, test = null) {
  if (item?.type !== ITEM_TYPE.ability) return false;
  return Boolean(token && itemHasCapability(item, token)) || nameTest(test)(item.name ?? "");
}

/**
 * The first ability item this actor holds that answers to `token`, else the
 * first whose name `test` accepts (a RegExp, or a function of the name), or
 * null. The ONE reading of "does this actor hold that proficiency"; a
 * renamed import answers to its token, core's own proficiency to its name.
 * Gear never answers.
 * @param {AbilityHolder} actor
 * @param {string | null | undefined} token
 * @param {NameTest} [test]
 * @returns {AbilityItem | null}
 */
export function heldAbility(actor, token, test = null) {
  const items = abilityItems(actor);
  const accepts = nameTest(test);
  return items.find((item) => token && itemHasCapability(item, token))
    ?? items.find((item) => accepts(item.name ?? ""))
    ?? null;
}

/**
 * Does this actor hold an ability answering to `token` or to the name `test` (see `heldAbility`)?
 * @param {AbilityHolder} actor
 * @param {string | null | undefined} token
 * @param {NameTest} [test]
 * @returns {boolean}
 */
export const holdsAbility = (actor, token, test = null) => Boolean(heldAbility(actor, token, test));

/**
 * Whether an actor has the Adventuring proficiency: any character of a class has it, and a 0th level one only where it is held (RR p. 105).
 * @param {AbilityHolder & {type?: string, system?: unknown}} actor
 * @returns {boolean}
 */
export function hasAdventuring(actor) {
  return (actor.type === ACTOR_TYPE.character && classLevel(actor) > 0) || holdsAbility(actor, null, /^\s*adventuring\s*$/iu);
}

/**
 * Every ability item of this actor that answers to `name` (`namedAs`) or to
 * `token`, which defaults to the capability the name spells. A proficiency
 * taken three times is three items.
 * @param {AbilityHolder} actor
 * @param {string} name
 * @param {string | null | undefined} [token]
 * @returns {AbilityItem[]}
 */
export function abilitiesNamed(actor, name, token = `${CAPABILITY_PREFIX}${slug(name)}`) {
  const names = [name, ...(POWERS_AS[slug(name)] ?? [])];
  return abilityItems(actor).filter((item) => names.some((one) => namedAs(item, one)) || (token && itemHasCapability(item, token)));
}

/**
 * How many ranks of its proficiency one ability item counts as: the `amount` of
 * a `capability` row, for a class power the page equates with several, else one.
 * @param {AbilityItem} item
 * @returns {number}
 */
function ranksWorth(item) {
  const extras = item.getFlag?.(ABILITIES_ID, "extras");
  const effects = isRecord(extras) && Array.isArray(extras["effects"]) ? extras["effects"] : [];
  const stated = effects.filter(isRecord).find((row) => row["type"] === "capability" && Number(row["amount"]) > 0);
  return stated ? Number(stated["amount"]) : 1;
}

/**
 * The ranks a set of ability items comes to.
 * @param {AbilityItem[]} items
 * @returns {number}
 */
const ranksIn = (items) => items.reduce((sum, item) => sum + ranksWorth(item), 0);

/**
 * The actor's rank in the family `name`: the ranks of every item answering to it (`abilitiesNamed`).
 * @param {AbilityHolder} actor
 * @param {string} name
 * @param {string | null | undefined} [token]
 * @returns {number}
 */
export const abilityRank = (actor, name, token) => ranksIn(abilitiesNamed(actor, name, token));

/**
 * An actor's rank in the one ability `item` is: the ranks of the same-named
 * ability items it carries (each copy adds its own), at least 1.
 * @param {AbilityHolder} actor
 * @param {AbilityItem | null | undefined} item
 * @returns {number}
 */
export function rankOf(actor, item) {
  if (!actor || !item) return 1;
  const mine = slug(item.name);
  return Math.max(1, ranksIn([...(actor.items ?? [])].filter((i) => i.type === item.type && slug(i.name) === mine)));
}
