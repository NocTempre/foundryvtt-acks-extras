// @ts-check
/* global canvas, game */
/**
 * A creature's Reaction button (RR p. 286): the roll is made on the Influence
 * page, for whoever speaks for the party. The page holds the modifiers and the
 * unmodified 2 and 12; this file says who speaks, and when the page answers.
 */
import { INFLUENCE_DOC, INFLUENCE_RESULTS, INFLUENCE_TONE, TONE_PAGES } from "./constants.mjs";
import { toneBands } from "./printed.mjs";
import { influenceSets } from "./rules.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import * as services from "../lib/services.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

/** @typedef {Actor.Implementation} Speaker */
/** @typedef {{members: (id: string) => Array<{actor?: Speaker | null, down?: boolean}>, partyOf: (token: unknown) => string | null}} PartyRoster */
/** @typedef {{label: string, value: number, tip?: string}} Row */
/** @typedef {{rollAsFilled: () => Promise<void>, render: (force: boolean) => unknown}} ReactionPage */

/**
 * @param {Array<Speaker | null | undefined>} actors
 * @returns {Speaker | null} the character among them with the best Charisma
 */
function mostCharismatic(actors) {
  const characters = actors.filter((actor) => actor?.type === ACTOR_TYPE.character);
  return characters.reduce((/** @type {Speaker | null} */ best, actor) => (actor && (!best || abilityMod(actor, "cha") > abilityMod(best, "cha")) ? actor : best), null);
}

/** @returns {Array<Speaker | null | undefined>} the party on the viewed scene, those who are down left out */
function partyHere() {
  const roster = /** @type {PartyRoster | null | undefined} */ (/** @type {unknown} */ (services.get("party-roster")));
  const ids = new Set((canvas.scene?.tokens.contents ?? []).map((token) => roster?.partyOf(token) ?? null));
  return [...ids].flatMap((id) => (id ? (roster?.members(id) ?? []) : [])).filter((member) => !member.down).map((member) => member.actor);
}

/**
 * The party's face before a creature: a selected character, else the user's
 * own, else the party's most charismatic. Null where nobody speaks, and the
 * roll then takes no modifier from one.
 * @param {unknown} creature
 * @returns {Speaker | null}
 */
function faceBefore(creature) {
  const selected = canvas.ready ? canvas.tokens.controlled.map((token) => token.actor) : [];
  const groups = [selected, [game.user.character], partyHere()];
  return groups.map((group) => mostCharismatic(group.filter((actor) => actor !== creature))).find(Boolean) ?? null;
}

/** @returns {Promise<boolean>} whether the page can name a result: its reaction table is imported */
async function ready() {
  await influenceSets["roller"]?.load();
  return Boolean(toneBands(TONE_PAGES[INFLUENCE_TONE.DIPLOMACY].reaction, INFLUENCE_RESULTS.map((result) => result.key), INFLUENCE_DOC));
}

/**
 * The provider of the `reaction-roll` contract.
 * @param {(actor: unknown, options: {targetActor: unknown, modifiers: Row[]}) => ReactionPage} page  builds the Influence page
 * @returns {{open: (creature: unknown, options: {event?: object | null, modifiers?: Row[]} | null) => unknown, ready: () => Promise<boolean>}}
 */
export function reactionPress(page) {
  return {
    async open(creature, options) {
      const build = () => page(faceBefore(creature), { targetActor: creature, modifiers: options?.modifiers ?? [] });
      if (asksBoard(options?.event)) return build().render(true);
      // A table nobody imported names no result, and the system's roll does.
      return (await ready()) ? build().rollAsFilled() : false;
    },
    ready,
  };
}
