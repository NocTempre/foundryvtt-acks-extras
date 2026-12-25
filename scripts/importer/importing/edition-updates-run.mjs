/* global game, ui */
/**
 * Importing runtime: the official ACKS I class updates as one GM step. It
 * presses stage 1 (each book's list reader, `books/<id>/class-updates.mjs`, and
 * its power-index reader, `books/<id>/power-index.mjs`, over the executed row
 * of the seat's own copy) and hands the staging records
 * to stage 2 (`edition-updates.mjs`). It holds neither half's work: it names
 * what to read, passes the records on and says what became of them.
 */
import { BOOK_CODE } from "../books/index.mjs";
import { cookbookEntry } from "./state.mjs";
import { readForImport } from "./read.mjs";
import { applyEditionUpdates } from "./edition-updates.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

/**
 * GM: add the official updates' awards to the stored ACKS I classes, from the
 * lists the connected books print. A list line that does not read is left out.
 * With no such book connected, or no list line that reads, nothing is written
 * and one line says so. A class repair rewrites a class's awards whole, so it
 * runs this after.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] inside the import chain: say nothing unless an award was written
 * @returns {Promise<number>} how many class documents were written
 */
export async function importEditionUpdates({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmUpdates"));
    return 0;
  }
  const records = [];
  let passed = 0;
  for (const reader of Object.values(BOOK_CODE).flatMap((book) => [book.classUpdates, book.powerIndex]).filter(Boolean)) {
    const found = cookbookEntry(reader.id);
    if (!found) continue;
    const { node } = await readForImport(reader.id);
    const read = node ? reader.read({ entry: found.entry, node }) : { records: [], refused: "unread" };
    if (read.refused) passed++;
    else records.push(...read.records);
  }
  const say = (/** @type {string} */ message, /** @type {boolean} */ show) => (show ? ui.notifications.info(message) : console.info(message));
  if (!records.length) {
    say(notice(passed ? "officialUnread" : "officialNone"), !quiet);
    return 0;
  }
  const { updated, present, matched, added, noted } = await applyEditionUpdates(records);
  say(notice("officialUpdated", { n: updated, matched, present, added, noted }), updated > 0 || !quiet);
  return updated;
}
