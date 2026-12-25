/* global game, ui */
/**
 * Importing runtime: the starting age (RR 19) written on each stored class. It
 * reads the imported `chargen.startingAge` table (`transforms/starting-age.mjs`
 * plans the writes from it) and the class documents of the library, matched by
 * their own names; it opens no book. A class of an earlier edition or of a
 * community post carries its edition in its flags and is never matched. A class
 * whose `startingAge` already holds a formula is left as it is, so a hand-typed
 * formula survives a second run.
 */
import { MODULE_ID } from "../constants.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { ensure, optTable } from "../../lib/tables.mjs";
import { planStartingAge } from "../transforms/starting-age.mjs";
import { importedDocs } from "./target.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

/** The ruledata document and table the starting ages are read from. */
const TABLE = ["chargen", "startingAge"];

/**
 * GM: write the printed starting-age formula on each stored class the table
 * names. With the table not imported, nothing is written and one line says so;
 * a label no class document carries is named in the console.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] inside the import chain: say nothing unless a class was written
 * @returns {Promise<number>} how many class documents were written
 */
export async function importStartingAge({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmStartingAge"));
    return 0;
  }
  const say = (/** @type {string} */ message, /** @type {boolean} */ show) => (show ? ui.notifications.info(message) : console.info(message));
  await ensure(TABLE[0], [TABLE[1]]);
  const table = optTable(...TABLE);
  if (!table) {
    say(notice("ageNoTable"), !quiet);
    return 0;
  }
  const items = (await importedDocs("Item", { type: CLASS_TYPE })).filter((i) => !i.flags?.[MODULE_ID]?.cookbook?.edition);
  const classes = items.map((i) => ({ id: i.uuid, name: i.name, startingAge: String(i.system?.startingAge ?? "") }));
  const { patches, held, unmatched, read } = planStartingAge({ table, classes });
  for (const { id, startingAge } of patches) await items.find((i) => i.uuid === id).update({ "system.startingAge": startingAge });
  say(notice("ageWritten", { n: patches.length, held, unmatched: unmatched.length, read }), patches.length > 0 || !quiet);
  if (unmatched.length) console.info(`${MODULE_ID} | starting age: no class document is named ${unmatched.join(", ")}`);
  return patches.length;
}
