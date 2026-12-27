// @ts-check
/**
 * A lair not yet rolled, over a mocked place and creature: no Foundry. The die
 * is offered where the creature's own in-lair line gives a number of bodies,
 * and refused, with its reason, where that line gives none.
 */
import { lairPending } from "../../scripts/lib/lair.mjs";
import { stage } from "../foundry-mock.mjs";
import { passed as pass, same } from "../suite.mjs";

/** @typedef {Record<string, unknown>} Bag */

/** @type {(id: string, name: string, type: string, flags: Bag) => Bag} */
const flagged = (id, name, type, flags) => ({
  id, uuid: `Actor.${id}`, name, img: "", type, system: {}, flags: { "acks-extras": flags },
  getFlag: (/** @type {string} */ _scope, /** @type {string} */ key) => flags[key],
});
const met = (/** @type {Bag} */ lair) => ({ encounter: { wilderness: { wandering: { number: "2d1" }, lair } } });
const hound = flagged("hound", "Reed Hound", "monster", { cookbook: { id: "zz.hound" }, extras: met({ number: "5d1" }) });
const loner = flagged("loner", "Reed Loner", "monster", { cookbook: { id: "zz.loner" }, extras: met({}) });
const said = (/** @type {string} */ key) => key;
stage({ game: { actors: [hound, loner], packs: [], i18n: { format: said, localize: said } } });

const denOf = (/** @type {string} */ of) => flagged("den", "Reed Den", "acks-extras.location", { lair: { of } });
/** @typedef {{canRoll?: boolean, monster?: {name?: string} | null}} Pending */
const pending = async (/** @type {string} */ of) => {
  const read = /** @type {(place: unknown) => Promise<Pending | null>} */ (lairPending);
  const { canRoll, monster } = (await read(denOf(of))) ?? {};
  return { canRoll, name: monster?.name };
};
same("a lair whose creature states an in-lair number can be rolled", await pending("zz.hound"), { canRoll: true, name: "Reed Hound" });
same("one whose creature states none cannot", await pending("zz.loner"), { canRoll: false, name: "Reed Loner" });

console.log(`lair plan: ${pass} checks passed`);
