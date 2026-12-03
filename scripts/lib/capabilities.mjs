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

import { satisfies, slug, ITEM_TYPE, CAPABILITY_PREFIX } from "./vocab.mjs";
import { cookbookId } from "./library.mjs";

/** The abilities feature's own flag scope, holding the abilities effect model. */
const ABILITIES_ID = "acks-extras";

/**
 * The register definition id stamped on an imported item ("def.power.longeval"),
 * or null for a hand-made one. Delegates to `library.mjs`'s `cookbookId`, the
 * ONE read of that stamp.
 */
export function definitionId(item) {
  return cookbookId(item) || null;
}

/**
 * One ability item as the `{id, provides}` shape this module reasons over.
 * An item with neither is a hand-made ability and has no capability — a
 * caller's name path still covers it.
 */
function abilityRef(item) {
  const id = definitionId(item);
  const provides = item?.getFlag?.(ABILITIES_ID, "extras")?.provides ?? [];
  if (!id && !provides.length) return null;
  return { id, provides };
}

/** Every capability-bearing ability item on this actor. */
export function abilityRefs(actor) {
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
 */
export function hasCapability(actor, token) {
  if (!token) return false;
  return satisfies(abilityRefs(actor), token);
}

/** Does this specific item satisfy `token`? Used to pick roll candidates. */
export function itemHasCapability(item, token) {
  if (!token) return false;
  const ref = abilityRef(item);
  return ref ? satisfies([ref], token) : false;
}

/** The actor's ability items, never its gear: a gear item named like a proficiency is not one. */
const abilityItems = (actor) => [...(actor?.items ?? [])].filter((item) => item.type === ITEM_TYPE.ability);

/** Does this ability item's name read as `name`: the slug-folded bare name, or "Name (…)" or "Name: …"? */
function namedAs(item, name) {
  const n = String(item.name ?? "").trim().toLowerCase();
  const head = String(name).trim().toLowerCase();
  return slug(n) === slug(head) || n.startsWith(`${head} (`) || n.startsWith(`${head}:`);
}

/** The name test `heldAbility` takes (a RegExp, or a function of the name) as a function. */
const nameTest = (test) => (typeof test === "function" ? test : (n) => !!test?.test(n));

/**
 * Does this one item answer to `token`, or to the name `test`, as an ability?
 * The per-item form of `heldAbility`, for a caller that already walks an
 * actor's items. Gear never answers.
 */
export function answersTo(item, token, test = null) {
  if (item?.type !== ITEM_TYPE.ability) return false;
  return !!(token && itemHasCapability(item, token)) || nameTest(test)(String(item.name ?? ""));
}

/**
 * The first ability item this actor holds that answers to `token`, else the
 * first whose name `test` accepts (a RegExp, or a function of the name), or
 * null. The ONE reading of "does this actor hold that proficiency"; a
 * renamed import answers to its token, core's own proficiency to its name.
 * Gear never answers.
 */
export function heldAbility(actor, token, test = null) {
  const items = abilityItems(actor);
  const accepts = nameTest(test);
  return items.find((item) => token && itemHasCapability(item, token))
    ?? items.find((item) => accepts(String(item.name ?? "")))
    ?? null;
}

/** Does this actor hold an ability answering to `token` or to the name `test` (see `heldAbility`)? */
export const holdsAbility = (actor, token, test = null) => !!heldAbility(actor, token, test);

/**
 * Every ability item of this actor that answers to `name` (`namedAs`) or to
 * `token`, which defaults to the capability the name spells. A proficiency
 * taken three times is three items.
 */
export function abilitiesNamed(actor, name, token = `${CAPABILITY_PREFIX}${slug(name)}`) {
  return abilityItems(actor).filter((item) => namedAs(item, String(name)) || (token && itemHasCapability(item, token)));
}

/** How many ability items answer to `name` (`abilitiesNamed`): the actor's rank in the family. */
export const abilityRank = (actor, name, token) => abilitiesNamed(actor, name, token).length;

/**
 * An actor's rank in the one ability `item` is: the count of same-named
 * ability items it carries (rank N is N copies), at least 1.
 */
export function rankOf(actor, item) {
  if (!actor || !item) return 1;
  const mine = slug(item.name);
  return Math.max(1, [...actor.items].filter((i) => i.type === item.type && slug(i.name) === mine).length);
}
