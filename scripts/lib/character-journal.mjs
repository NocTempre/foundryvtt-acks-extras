// @ts-check
/* global CONST, JournalEntry, game */
/**
 * A character's own journal, which its players read: made with the first page
 * written to it, found again by the flag it carries. Only a Judge's client writes it.
 */
import { MODULE_ID } from "./constants.mjs";
import { keyedLanes } from "./lanes.mjs";
import { journalFolder } from "./ledger.mjs";

const FLAG = "characterJournal";
const FOLDER_FLAG = "characterJournals";
const LANG_PREFIX = "ACKS-LIB.characterJournal";
const writes = keyedLanes();

/** @typedef {{uuid: string, name: string, testUserPermission: (user: never, level: "OWNER") => boolean}} Character */

/**
 * The character's players, each as a reader of its journal.
 * @param {Character} actor
 * @returns {Record<string, number>}
 */
const readersOf = (actor) => Object.fromEntries(/** @type {{id: string, isGM: boolean}[]} */ (/** @type {unknown} */ (game.users.contents)).filter((user) => !user.isGM && actor.testUserPermission(/** @type {never} */ (user), "OWNER")).map((user) => [user.id, CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER]));

/**
 * Add a page at the end of a character's journal. A player new to the character may read it from
 * then on; whom a hand gave another level keeps it.
 * @param {Character} actor
 * @param {{name: string, content: string}} page `content` is HTML, its words already escaped
 */
export const writeCharacterPage = (actor, { name, content }) => writes(actor.uuid, async () => {
  const entry = game.journal.find((one) => one.getFlag(MODULE_ID, /** @type {never} */ (FLAG)) === actor.uuid);
  const sort = Math.max(0, ...(entry?.pages.map((page) => page.sort) ?? [])) + CONST.SORT_INTEGER_DENSITY;
  const page = { name, type: "text", sort, text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML } };
  if (!entry) {
    const data = {
      name: game.i18n.format(`${LANG_PREFIX}.name`, { name: actor.name }),
      folder: await journalFolder(FOLDER_FLAG, game.i18n.localize(`${LANG_PREFIX}.folder`)),
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, ...readersOf(actor) },
      flags: { [MODULE_ID]: { [FLAG]: actor.uuid } },
      pages: [page],
    };
    await JournalEntry.create(/** @type {never} */ (data));
    return;
  }
  const unread = Object.entries(readersOf(actor)).filter(([id]) => !(id in entry.ownership));
  if (unread.length) await entry.update(/** @type {never} */ ({ ownership: Object.fromEntries(unread) }));
  await entry.createEmbeddedDocuments("JournalEntryPage", /** @type {never} */ ([page]));
});
