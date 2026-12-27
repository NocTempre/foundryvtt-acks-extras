// @ts-check
/**
 * Ledgers of any length, each a journal of its own with a page for each month.
 *
 * A row is saved first beside the change it records, in that change's own write,
 * and waits there. The active Judge's client then moves it into the journal by its
 * id, so a move cut off half way neither loses a row nor doubles one. A journal is
 * found by the flag it carries, and one deleted is made again by the next row.
 */
import { MODULE_ID } from "./constants.mjs";
import { keyedLanes } from "./lanes.mjs";
import { laidOut, wholeLedger } from "./ledger-logic.mjs";
import { isPrimaryGM } from "./util.mjs";
import { dateLabel, monthStart, secondsPerDay } from "./world-time.mjs";

/** The journal page sub-type a ledger's rows are held in. */
export const LEDGER_TYPE = `${MODULE_ID}.ledger`;

const FLAG = "ledger";

/**
 * @typedef {import("./ledger-logic.mjs").LedgerRow} LedgerRow
 * @typedef {import("./ledger-logic.mjs").LedgerPage} LedgerPage
 * @typedef {{key: string, label: string, edit?: "text" | "number", value: (row: LedgerRow) => string | number}} LedgerColumn `edit` where a Judge may write it on the page
 * @typedef {object} LedgerKind
 * @property {(owner: string) => string} title the journal's name; blank where the owner is gone
 * @property {() => string[]} owners everything that may have rows waiting
 * @property {(owner: string) => LedgerRow[]} waiting the rows still kept beside the owner, oldest first
 * @property {(owner: string, change: (rows: LedgerRow[]) => LedgerRow[]) => Promise<unknown>} rewrite writes the waiting rows anew, read inside the owner's own write queue
 * @property {number} [keep] how many of the newest stay beside the owner
 * @property {LedgerColumn[]} columns
 * @typedef {{id: string, name: string, pages: Iterable<{id: string, type: string, system: {start: number, rows: LedgerRow[]}}>, getFlag: (scope: string, key: string) => unknown, updateEmbeddedDocuments: (name: string, data: object[]) => Promise<unknown>, createEmbeddedDocuments: (name: string, data: object[]) => Promise<unknown>, testUserPermission: (user: unknown, level: string) => boolean, sheet: {render: (force: boolean, options: object) => unknown}}} Entry
 */

/** @type {Map<string, LedgerKind>} */
const kinds = new Map();
const moves = keyedLanes();

/** @type {Map<string, string> | null} each ledger's journal by kind and owner; null until read, and again when a journal comes or goes */
let found = null;

/** Forget which journal is whose. */
export const forgetLedgers = () => {
  found = null;
};

/** @type {(kind: string, owner: string) => string} */
const keyOf = (kind, owner) => `${kind}|${owner}`;

/** @returns {Iterable<Entry> & {get(id: string): Entry | undefined} | undefined} absent in a bare harness */
const journals = () => /** @type {{game?: {journal?: never}}} */ (/** @type {unknown} */ (globalThis)).game?.journal;

/**
 * Set up one kind of ledger, at load.
 * @param {string} kind
 * @param {LedgerKind} definition
 */
export function registerLedger(kind, definition) {
  kinds.set(kind, definition);
}

/** @type {(kind: string) => LedgerColumn[]} */
export const ledgerColumns = (kind) => kinds.get(kind)?.columns ?? [];

/**
 * The journal a ledger is kept in.
 * @param {string} kind
 * @param {string} owner
 * @returns {Entry | null}
 */
export function ledgerEntry(kind, owner) {
  const entries = journals();
  if (!entries) return null;
  if (!found) {
    found = new Map();
    for (const entry of entries) {
      const flag = /** @type {{kind: string, owner: string} | undefined} */ (entry.getFlag(MODULE_ID, FLAG));
      if (flag) found.set(keyOf(flag.kind, flag.owner), entry.id);
    }
  }
  return entries.get(found.get(keyOf(kind, owner)) ?? "") ?? null;
}

/**
 * A journal's ledger pages, oldest first.
 * @param {Entry | null} entry
 * @returns {LedgerPage[]}
 */
function pagesOf(entry) {
  return [...(entry?.pages ?? [])].filter(({ type }) => type === LEDGER_TYPE)
    .map(({ id, system }) => ({ id, start: system.start, rows: system.rows }))
    .sort((a, b) => a.start - b.start);
}

/**
 * A ledger read whole, oldest first, the rows still beside its owner last.
 * @param {string} kind
 * @param {string} owner
 * @param {LedgerRow[]} waiting
 * @returns {LedgerRow[]}
 */
export function ledgerRows(kind, owner, waiting) {
  return wholeLedger(pagesOf(ledgerEntry(kind, owner)).flatMap(({ rows }) => rows), waiting);
}

/** @type {(time: number) => number} a calendar with no months keeps one run of pages */
const startOf = (time) => monthStart(time) ?? 0;

/**
 * A folder of journals the module writes, found by its flag and made when there is none.
 * @param {string} flag
 * @param {string} name
 * @returns {Promise<string | null>}
 */
export async function journalFolder(flag, name) {
  const held = game.folders.find((folder) => folder.type === "JournalEntry" && Boolean(folder.getFlag(MODULE_ID, /** @type {never} */ (flag))));
  if (held) return held.id;
  const made = await Folder.create({ name, type: "JournalEntry", flags: { [MODULE_ID]: { [flag]: true } } });
  return made?.id ?? null;
}

/**
 * Write rows into a ledger's journal, making the journal or a page where one is wanting.
 * @param {string} kind
 * @param {string} owner
 * @param {LedgerRow[]} rows
 * @param {string} name
 */
async function writeRows(kind, owner, rows, name) {
  const entry = ledgerEntry(kind, owner);
  const pages = pagesOf(entry);
  const held = new Set(pages.flatMap((page) => page.rows.map(({ id }) => id)));
  const laid = laidOut(rows.filter(({ id }) => !held.has(id)), pages, startOf);
  const made = laid.filter(({ id }) => !id).map(({ start, rows: own }) => ({
    name: game.i18n.format("ACKS-LIB.ledger.page", { date: dateLabel(start) }), type: LEDGER_TYPE, sort: Math.round(start / secondsPerDay()), system: { kind, start, rows: own },
  }));
  if (!entry) {
    const data = { name, folder: await journalFolder("ledgers", game.i18n.localize("ACKS-LIB.ledger.folder")), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { [MODULE_ID]: { [FLAG]: { kind, owner } } }, pages: made };
    await JournalEntry.create(/** @type {never} */ (data));
    return;
  }
  const grown = laid.filter(({ id }) => id).map(({ id, rows: own }) => ({ "_id": id, "system.rows": own }));
  if (grown.length) await entry.updateEmbeddedDocuments("JournalEntryPage", grown);
  if (made.length) await entry.createEmbeddedDocuments("JournalEntryPage", made);
}

/** @type {(row: LedgerRow) => LedgerRow} */
const named = (row) => (row.id ? row : { ...row, id: foundry.utils.randomID() });

/**
 * Move a ledger's waiting rows into its journal. Only the active Judge's client moves any.
 * @param {string} kind
 * @param {string} owner
 */
export async function settleLedger(kind, owner) {
  const ledger = kinds.get(kind);
  if (!ledger || !isPrimaryGM()) return;
  const keep = ledger.keep ?? 0;
  if (ledger.waiting(owner).length <= keep) return;
  await moves(keyOf(kind, owner), async () => {
    if (ledger.waiting(owner).some(({ id }) => !id)) await ledger.rewrite(owner, (rows) => rows.map(named));
    const rows = ledger.waiting(owner);
    const going = rows.slice(0, Math.max(0, rows.length - keep));
    const name = ledger.title(owner);
    if (!going.length || !name) return;
    await writeRows(kind, owner, going, name);
    const moved = new Set(going.map(({ id }) => id));
    await ledger.rewrite(owner, (left) => left.filter(({ id }) => !moved.has(id)));
  });
}

/** Move every row left waiting while no Judge was here. */
export async function settleLedgers() {
  for (const [kind, ledger] of kinds) {
    for (const owner of ledger.owners()) {
      try {
        // One at a time: each move writes several documents, and a world may hold many ledgers.
        await settleLedger(kind, owner);
      } catch (error) {
        console.error(`${MODULE_ID} | the ledger of ${owner} could not be moved to its journal`, error);
      }
    }
  }
}

/**
 * What a sheet draws of the way to a ledger's journal.
 * @param {string} kind
 * @param {string} owner
 * @returns {{kind: string, owner: string} | null} null where there is none this seat may read
 */
export function ledgerLink(kind, owner) {
  return ledgerEntry(kind, owner)?.testUserPermission(game.user, "OBSERVER") ? { kind, owner } : null;
}

/**
 * Open a ledger's journal at its newest page.
 * @param {string} kind
 * @param {string} owner
 */
function openLedger(kind, owner) {
  const entry = ledgerEntry(kind, owner);
  entry?.sheet.render(true, { pageId: pagesOf(entry).at(-1)?.id });
}

/**
 * The press that opens a ledger, for any sheet that draws `templates/lib/ledger-link.hbs`.
 * @param {Event} _event
 * @param {HTMLElement} target
 */
export function onOpenLedger(_event, target) {
  openLedger(target.dataset["ledgerKind"] ?? "", target.dataset["ledgerOwner"] ?? "");
}
