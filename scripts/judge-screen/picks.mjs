// @ts-check
/* global game, Hooks */
/**
 * The modifiers a Judge picked on a page, handed to the throws that take them:
 * a term of the next attack made on this seat, and rows on every influence page
 * (reactions, hiring, morale, loyalty and obedience) it opens.
 */
import { addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { HOOKS } from "../influence/constants.mjs";
import { heldModifiers, takeHeld } from "./rolls.mjs";

/** @returns {{label: string, value: number}[]} */
const asTerms = () => heldModifiers().map(({ name, figure }) => ({ label: name, value: figure }));

/** Call once at `init`. */
export function installPicks() {
  addAttackContributor({
    /** @param {{terms: {label: string, value: number}[]}} ctx */
    prepare: (ctx) => {
      if (game.user.isGM) ctx.terms.push(...takeHeld().map(({ name, figure }) => ({ label: name, value: figure })));
      return Promise.resolve(true);
    },
  });
  Hooks.on(HOOKS.INFLUENCE_MODIFIERS, ({ modifiers }) => {
    if (game.user.isGM) modifiers.push(...asTerms());
  });
  // The page holds its own copy of the rows, which a change of target reads again, so they are spent by its throw.
  Hooks.on("acksExtras.influenceRollComplete", () => {
    takeHeld();
  });
}
