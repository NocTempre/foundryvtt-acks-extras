/* global game */
/**
 * Who a user may act as when a window asks "which actor does this" (a buyer at
 * a market, a hiring employer, an identifier, who takes a pot's goods). The
 * answer is Foundry's own: an actor the user owns, and for a Judge every
 * actor. Nothing narrows it by hireling status, by whether a player owns the
 * actor, or by character versus monster; the one cut is capability, an actor
 * whose sheet lists no goods (`listsGoods`) has nothing to buy with or take
 * into.
 */
import { listsGoods } from "./bundles.mjs";

/**
 * May `user` act as `actor`: the Judge for any, otherwise an owner.
 * @param {Actor|null|undefined} actor
 * @param {User} [user]
 * @returns {boolean}
 */
export function mayActAs(actor, user = game.user) {
  if (!actor || !user) return false;
  return !!user.isGM || !!actor.testUserPermission(user, "OWNER");
}

/**
 * Every actor `user` may act as and that carries goods, sorted by name.
 * @param {User} [user]
 * @returns {Actor[]}
 */
export function actingActors(user = game.user) {
  return game.actors
    .filter((a) => listsGoods(a) && mayActAs(a, user))
    .sort((a, b) => a.name.localeCompare(b.name));
}
