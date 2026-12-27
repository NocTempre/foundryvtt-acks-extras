// @ts-check
/**
 * The inventories of a class, a race and a magic type: each list of abilities,
 * spells or languages the item stores by reference, drawn as the documents
 * themselves (`lib/document-socket.mjs`). A list states where it is stored and
 * what it takes; `listViews` draws it and `listSockets` wires it.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { refOf } from "./grants.mjs";
import { offeredLanguages, resolveLanguage } from "./languages.mjs";
import { refRow, templatePartOf } from "./registry.mjs";
import { confirmRemoval } from "./sheet-helpers.mjs";
import { socketListView } from "../lib/document-socket.mjs";
import { askOne } from "../lib/ask.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { libraryRows } from "../lib/library.mjs";
import { rowListUpdate } from "../lib/sheet-rows.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ABILITY_CATEGORIES, ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("../lib/document-socket.mjs").Socket} Socket */
/** @typedef {import("../lib/document-socket.mjs").Choice} Choice */
/** @typedef {import("../lib/document-socket.mjs").LinkRow} LinkRow */
/** @typedef {{uuid: string, name: string, img?: string | null}} Held the document a stored reference answers with */
/**
 * One row of a list as stored: its reference, the name it prints where nothing answers, its place in `path`
 * (the list's own path unless stated), and what the row draws beside the name.
 * @typedef {{ref: string, at: number, name?: string, path?: string, held?: Held | null, rank?: number, extra?: {partial: string}, chips?: LinkRow["chips"]}} StoredRow
 */
/**
 * @typedef {object} RefList
 * @property {string} key names the list in its window
 * @property {string} path where it is stored, inside `system`
 * @property {string} legend
 * @property {string} icon
 * @property {string | string[]} type the item type it takes, or each of them
 * @property {string} what the word for what it takes (`sheet.what.<key>`)
 * @property {StoredRow[]} rows
 * @property {(ref: string, doc: Partial<Held>) => unknown} [fresh] the row a drop adds, or its promise; the bare reference unless stated
 * @property {(ref: string, doc: Partial<Held>) => object} [filled] what a drop writes on a row nothing answered for
 * @property {(system: Record<string, unknown>, ref: string) => void} [removed] what else goes with a row taken away
 * @property {() => Promise<Choice[]>} [choices] what its list button offers
 * @property {(name: string) => {path: string, row: unknown}} [named] where a name nothing in the library answers yet is written, and as what; the list then has a plus that asks for one
 * @property {boolean} [sorted] whether it is drawn by rank and name (`inOrder`) and not as stored
 * @property {boolean} [repeats] whether one document may stand on it more than once
 * @property {string} [confirm] the kind of row asked about before it goes (`confirmRemoval`)
 */
/** @typedef {{item: {toObject: () => object, update: (changes: object) => Promise<unknown>}, isEditable: boolean, submit: () => Promise<unknown>}} RefSheet */

const SHEET_PREFIX = `${LANG_PREFIX}.sheet`;
const loc = /** @type {(key: string, data?: Record<string, string>) => string} */ (makeLoc(SHEET_PREFIX));

/**
 * The document a reference answers with, off the index; null while none does.
 * @param {string} ref
 * @param {object} sheet drawn again once the index has landed
 */
const answers = (ref, sheet) => /** @type {Held | null} */ (refRow(ref, sheet));

/**
 * The document one stored row stands for.
 * @param {StoredRow} row
 * @param {object} sheet
 */
const heldBy = ({ ref, held }, sheet) => (held === undefined ? answers(ref, sheet) : held);

/**
 * The lists as they are drawn: each `sorted` one by its rows' `rank`, then by name; the rest as stored.
 * @param {RefList[]} lists
 * @param {object} sheet
 * @returns {RefList[]}
 */
export function inOrder(lists, sheet) {
  /** @type {(row: StoredRow) => string} */
  const nameOf = (row) => heldBy(row, sheet)?.name ?? row.name ?? row.ref;
  return lists.map((list) => (list.sorted
    ? { ...list, rows: list.rows.toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || nameOf(a).localeCompare(nameOf(b), game.i18n.lang)) }
    : list));
}

/**
 * One stored row as the inventory draws it: the document, or a dashed row under the name it was printed by.
 * @param {StoredRow} row
 * @param {RefSheet} sheet
 * @returns {LinkRow}
 */
function linkRow(row, sheet) {
  const { ref, name = "", extra, chips = [] } = row;
  const doc = heldBy(row, sheet);
  const own = extra ? { extra } : {};
  if (doc) return { uuid: doc.uuid, name: doc.name, img: doc.img ?? "", chips, ...own };
  const absent = { text: loc("notHeld"), tip: loc("notHeldTip") };
  return { uuid: "", name: name || ref || loc("notHeld"), missing: sheet.isEditable, chips: [absent, ...chips], ...own };
}

/**
 * Every list as `templates/lib/bucket.hbs` draws it, by its key.
 * @param {RefList[]} lists
 * @param {RefSheet} sheet
 */
export function listViews(lists, sheet) {
  return Object.fromEntries(lists.map(({ key, legend, icon, what, rows, choices, named }) => [key, socketListView({
    key, legend, icon, editable: sheet.isEditable, listed: Boolean(choices), makeLabel: named ? loc("addName") : "",
    hint: loc("dropOne", { what: loc(`what.${what}`) }),
    rows: rows.map((row) => linkRow(row, sheet)),
  })]));
}

/**
 * Every list's socket, by its key, for `bindSockets`. A field still being typed in is submitted before a list is written.
 * @param {RefList[]} lists
 * @param {RefSheet} sheet
 * @returns {Record<string, Socket>}
 */
export function listSockets(lists, sheet) {
  return Object.fromEntries(lists.map((list) => [list.key, listSocket(list, sheet)]));
}

/**
 * The reference a stored row holds: the row itself, or its `ref`.
 * @param {unknown} row
 */
const refIn = (row) => (typeof row === "string" ? row : /** @type {{ref?: string} | null} */ (row)?.ref ?? "");

/**
 * A plain copy of the sheet's system data as stored.
 * @param {RefSheet} sheet
 */
const storedSystem = (sheet) => /** @type {{system: Record<string, unknown>}} */ (sheet.item.toObject()).system;

/**
 * Ask for a name nothing in the library answers yet, and stand it on the list as a row to drop the document on.
 * @param {(name: string) => {path: string, row: unknown}} named
 * @param {RefSheet} sheet
 */
async function writeName(named, sheet) {
  const name = await askOne({ title: loc("addName"), label: loc("addNameField"), hint: loc("addNameHint"), trim: true });
  if (!name) return;
  const { path, row } = named(name);
  await sheet.submit();
  const update = rowListUpdate(storedSystem(sheet), path, (stored) => stored.push(row));
  if (update) await sheet.item.update(update);
}

/**
 * @param {RefList} list
 * @param {RefSheet} sheet
 * @returns {Socket}
 */
function listSocket(list, sheet) {
  const { path, type, what, rows, fresh = (ref) => ref, filled = (ref) => ({ ref }), removed, choices, named, confirm, repeats = false } = list;
  /** @type {(row: StoredRow | undefined) => boolean} */
  const open = (row) => row !== undefined && !heldBy(row, sheet);
  return {
    takes: (doc) => [type].flat().includes(/** @type {{type?: string}} */ (/** @type {unknown} */ (doc)).type ?? ""),
    refusal: loc("takes", { what: loc(`what.${what}`) }),
    ...(choices ? { choices } : {}),
    ...(named ? { make: () => writeName(named, sheet).then(() => null) } : {}),
    write: async (uuid, doc, at) => {
      const ref = refOf(doc ?? { uuid });
      const dropped = doc ?? {};
      const onto = open(rows[at]) ? rows[at] : undefined;
      await sheet.submit();
      const system = storedSystem(sheet);
      const present = /** @type {unknown[]} */ (foundry.utils.getProperty(system, path) ?? []);
      const listed = !repeats && (present.some((row) => refIn(row) === ref) || rows.some((row) => heldBy(row, sheet)?.uuid === uuid));
      if (listed && !onto?.path) {
        notifyGuidance("info", loc("alreadyListed", { name: doc?.name ?? "" }));
        return;
      }
      const elsewhere = onto?.path && onto.path !== path ? rowListUpdate(system, onto.path, (stored) => stored.splice(onto.at, 1)) : {};
      const added = await fresh(ref, dropped);
      const update = rowListUpdate(system, path, (into) => {
        if (listed) return;
        const place = onto && !(onto.path && onto.path !== path) ? onto.at : into.length;
        const was = into[place];
        into[place] = was && typeof was === "object" ? { ...was, ...filled(ref, dropped) } : added;
      });
      if (update) await sheet.item.update({ ...elsewhere, ...update });
    },
    remove: async (at) => {
      const row = rows[at];
      if (!row || !(await confirmRemoval(confirm, loc("ctl.remove", { what: loc(`what.${what}`) })))) return;
      await sheet.submit();
      const system = storedSystem(sheet);
      removed?.(system, row.ref);
      const update = rowListUpdate(system, row.path ?? path, (stored) => stored.splice(row.at, 1));
      if (update) await sheet.item.update(update);
    },
  };
}

/** @typedef {import("../lib/library.mjs").LibraryRow} LibraryRow */

/**
 * The library's items of one type as a list offers them, by name; a kit's own copies are left out.
 * @param {(row: LibraryRow) => boolean} match
 * @param {(row: LibraryRow) => string} [captionOf]
 * @returns {Promise<Choice[]>}
 */
export async function itemChoices(match, captionOf = () => "") {
  await libraryRows("Item", match).pending;
  return libraryRows("Item", match)
    .filter((row) => !templatePartOf(row))
    .map((row) => ({ uuid: row.uuid ?? "", name: row.name ?? "", img: /** @type {{img?: string | null}} */ (row).img ?? "", caption: captionOf(row) }))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/**
 * The category an ability's index row states.
 * @param {LibraryRow} row
 */
const categoryOf = (row) => /** @type {{flags?: Record<string, {extras?: {category?: string}} | undefined>}} */ (/** @type {unknown} */ (row)).flags?.[MODULE_ID]?.extras?.category ?? "";

/** @param {LibraryRow} row */
const categoryWord = (row) => /** @type {Record<string, {label: string} | undefined>} */ (ABILITY_CATEGORIES)[categoryOf(row)]?.label ?? "";

/**
 * The abilities a list offers: those of the named categories, or every one, each under its category's word unless `captionOf` says otherwise.
 * @param {string[]} [categories]
 * @param {(row: LibraryRow) => string} [captionOf]
 */
export const abilityChoices = (categories = [], captionOf = categoryWord) => () =>
  itemChoices((row) => row.type === ITEM_TYPE.ability && (!categories.length || categories.includes(categoryOf(row))), captionOf);

/** Every ability and spell of the library, an ability under its category's word and a spell under its type's. */
export const awardChoices = () => itemChoices((row) => row.type === ITEM_TYPE.ability || row.type === ITEM_TYPE.spell, (row) => (row.type === ITEM_TYPE.spell ? game.i18n.localize("TYPES.Item.spell") : categoryWord(row)));

/** Every spell of the library, as a list offers them. */
export const spellChoices = () => itemChoices((row) => row.type === ITEM_TYPE.spell);

/**
 * A dropped language as a class or a race keeps it: by its name, as a book prints it, unless the name answers with another document.
 * @param {string} ref
 * @param {Partial<Held>} doc
 * @returns {Promise<string>}
 */
async function spokenAs(ref, { name = "", uuid }) {
  const answer = /** @type {Held | null} */ (/** @type {unknown} */ (await resolveLanguage(name)));
  return answer?.uuid === uuid ? name : ref;
}

/**
 * The list of the languages a class or a race speaks. An entry is a reference or a language's bare name, and either answers with the document; a name no language answers is typed.
 * @param {string[]} granted
 * @returns {Promise<RefList>}
 */
export async function languageList(granted) {
  const docs = await Promise.all(granted.map((entry) => /** @type {Promise<Held | null>} */ (resolveLanguage(entry))));
  return {
    key: "languages", path: "languages.granted", legend: loc("languages"), icon: "fa-comments", type: "language", what: "language", sorted: true,
    rows: granted.map((ref, at) => ({ ref, at, name: ref, held: docs[at] ?? null })),
    fresh: spokenAs,
    choices: offeredLanguages,
    named: (name) => ({ path: "languages.granted", row: name }),
  };
}
