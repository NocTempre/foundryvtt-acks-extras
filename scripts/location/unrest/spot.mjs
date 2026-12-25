// @ts-check
/** Where a noise in a place is made: the spot a hand picked, else where the party stands. */
import { getPartyToken } from "../../formation/formation-model.mjs";
import { tokenCentre } from "../../lib/token-centre.mjs";
import { partyIn } from "./acts.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */

/**
 * The noise as it is measured: from the spot picked, else from where the party stands.
 * @param {UnrestPlace} place
 * @param {Pick<import("./fields.mjs").Unrest, "noise">} unrest
 */
export function noiseNow(place, { noise }) {
  if (noise.spot.scene) return noise;
  const party = partyIn(place);
  const token = /** @type {TokenDocument.Stored | null} */ (party ? getPartyToken(party) : null);
  return token?.parent ? { ...noise, spot: { scene: token.parent.id ?? "", ...rounded(tokenCentre(token, token.parent)) } } : noise;
}

/** @param {{x: number, y: number}} point */
const rounded = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
