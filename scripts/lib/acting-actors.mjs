// @ts-check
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

/** @typedef {{testUserPermission: (user: User.Stored, level: "OWNER") => boolean}} Ownable an actor, read only for its ownership */

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * May `user` act as `actor`: the Judge for any, otherwise an owner.
 * @param {Ownable | null | undefined} actor
 * @param {User.Stored | null} [user]
 * @returns {boolean}
 */
export function mayActAs(actor, user = seatUser()) {
  if (!actor || !user) return false;
  return user.isGM || actor.testUserPermission(user, "OWNER");
}

/**
 * Every actor `user` may act as and that carries goods, sorted by name.
 * @param {User.Stored | null} [user]
 */
export function actingActors(user = seatUser()) {
  return game.actors
    .filter((a) => listsGoods(a) && mayActAs(a, user))
    .sort((a, b) => a.name.localeCompare(b.name));
}
