// @ts-check
/* global fromUuid */
/**
 * What the Judge says the things of a place hold (`holds-logic.mjs`), made into
 * the sources a scene deals when it opens: a hoard by its treasure type, an
 * item by its uuid, a table by a draw.
 */
import { truthsOfDrop } from "../treasure/pot.mjs";
import { HOLD, dealtPatch, holdsToDeal } from "./holds-logic.mjs";

/** @typedef {(asked: {messageId: null, name: string, tableUuid: string}) => Promise<Truth[]|null>} DrawTable  Treasure's draw of a linked table. */
/** @typedef {import("../treasure/pot-logic.mjs").Truth} Truth */

/**
 * The truths one row deals, or null where what it names is gone.
 * @param {import("./holds-logic.mjs").Hold} hold
 * @param {DrawTable|null} drawTable
 * @returns {Promise<Truth[]|null>}
 */
async function truthsOfHold(hold, drawTable) {
  const doc = hold.uuid ? await fromUuid(hold.uuid) : null;
  if (!doc || !hold.uuid) return null;
  if (hold.kind === HOLD.TABLE) return drawTable ? drawTable({ messageId: null, name: hold.name, tableUuid: hold.uuid }) : null;
  return truthsOfDrop(doc, hold.count);
}

/**
 * The rows still to be dealt from every thing of a place, as sources, and the
 * state that marks them dealt. A row whose item or table is gone is left on the
 * list for the Judge to see.
 * @param {import("./holds-logic.mjs").Holder[]} things the place's list
 * @param {{drawTable?: DrawTable|null}} deps
 */
export async function holdSources(things, { drawTable = null }) {
  const sources = [];
  const dealt = [];
  for (const thing of things) {
    const spent = [];
    for (const hold of holdsToDeal(thing)) {
      const truths = hold.kind === HOLD.HOARD ? [] : await truthsOfHold(hold, drawTable);
      if (!truths) continue;
      sources.push({ thing: `thing:${thing.id}`, layer: hold.layer, letters: hold.letter ? [hold.letter] : [], truths });
      spent.push(hold);
    }
    if (spent.length) dealt.push({ id: thing.id, patch: dealtPatch(thing, spent) });
  }
  return { sources, dealt };
}
