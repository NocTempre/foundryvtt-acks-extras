// @ts-check
/* global fromUuid, fromUuidSync */
/**
 * A spell book's Contents: the formulas in it as an inventory of spells, by level. In edit mode a drop writes a spell
 * in, the X takes its page out, and each row's pages are a figure to change. A spell no document stands for keeps its name.
 */
import { MODULE_ID } from "../constants.mjs";
import { spellbookSpells, setSpellbookSpells, spellRowOf } from "../spellbook.mjs";
import { bindSockets, socketListView } from "../../lib/document-socket.mjs";
import { byCookbookIdAsync, libraryRows } from "../../lib/library.mjs";
import { sourceOf, spellMark } from "../../lib/magic-sources.mjs";
import { foldName } from "../../lib/spell-sources.mjs";
import { countKey, makeLoc } from "../../lib/util.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { isBookOnly } from "../../magic/cast-capacity.mjs";
import { DOC_UUID } from "../../magic/item-spell.mjs";
import { powersOf } from "../../magic/item-power.mjs";

const PREFIX = "ACKS-EQUIPMENT.spellbook";
const loc = makeLoc(PREFIX);
/** The bucket's key. */
const KEY = "spellbook";
const PAGES = `modules/${MODULE_ID}/templates/equipment/item-sheet/formula-pages.hbs`;

/** @typedef {{name: string, lvl: number, uuid?: string}} Row */
/** @typedef {{uuid: string, name: string, type: string, img: string, documentName: string, system?: {lvl?: number|string, class?: string}, flags?: Record<string, Record<string, object>|undefined>}} Doc */
/** @typedef {{parent: {items: Iterable<Doc>}|null}} Book */

/** The rows as shown, by level and name. */
function rowsOf(/** @type {unknown} */ book) {
  /** @type {Row[]} */
  const kept = spellbookSpells(book);
  return kept.toSorted((a, b) => a.lvl - b.lvl || a.name.localeCompare(b.name));
}
const pages = (/** @type {number} */ n) => game.i18n.format(countKey(`${PREFIX}.rowPages`, n), { n: String(n) });

/**
 * The formulas as `templates/lib/bucket.hbs` draws them.
 * @param {unknown} item  the book
 * @param {{editing: boolean, total: string, over: boolean, tip: string}} seat  `total` is the pages used, worded
 */
export function formulaBucket(item, { editing, total, over, tip }) {
  const book = /** @type {Book} */ (item);
  const held = /** @type {Doc[]} */ ([...(book.parent?.items ?? [])]).filter((one) => one.type === ITEM_TYPE.spell);
  const rows = rowsOf(book).map((row, at) => {
    const own = held.find((one) => foldName(one.name) === foldName(row.name));
    const doc = /** @type {Doc | null} */ (/** @type {unknown} */ (row.uuid ? fromUuidSync(/** @type {never} */ (row.uuid)) : null)) ?? own ?? null;
    const mark = doc && { ...spellMark(doc.flags?.[MODULE_ID]?.["spell"], sourceOf({ label: doc.system?.class ?? "" })), level: row.lvl, levelTip: `${game.i18n.localize("ACKS.spells.Level")} ${row.lvl}` };
    return {
      uuid: doc?.uuid ?? "", name: row.name, img: doc?.img ?? "", glyph: doc ? "" : "fa-scroll", mark,
      caption: editing ? "" : pages(row.lvl),
      ...(editing ? { extra: { partial: PAGES, at, lvl: row.lvl, label: loc("pagesOf", { spell: row.name }) } } : {}),
      chips: own && !isBookOnly(own) ? [{ text: loc("inRepertoire") }] : [],
    };
  });
  return { ...socketListView({ key: KEY, legend: loc("formulas"), icon: "", hint: loc("drop"), editable: editing, listed: editing, rows }), head: { status: over ? "short" : "", text: total, tip } };
}

/** The spell a dropped document writes in: itself, or the one a scroll casts. */
async function spellIn(/** @type {Doc} */ doc) {
  if (doc.type === ITEM_TYPE.spell) return doc;
  const ref = powersOf(/** @type {never} */ (doc)).map((power) => power.spell).find(Boolean);
  if (!ref) return null;
  return /** @type {Doc | null} */ (/** @type {unknown} */ (DOC_UUID.test(ref) ? await fromUuid(/** @type {never} */ (ref)) : await byCookbookIdAsync("Item", ref)));
}

/**
 * Wire the formulas a book's sheet draws.
 * @param {{element: HTMLElement, item: unknown}} sheet
 * @param {{editing: boolean}} seat
 */
export function bindFormulas({ element, item }, { editing }) {
  bindSockets(element, {
    [KEY]: {
      takes: (doc) => /** @type {{type?: string}} */ (doc).type === ITEM_TYPE.spell || powersOf(/** @type {never} */ (doc)).some((power) => Boolean(power.spell)),
      refusal: loc("refused"),
      choices: async () => {
        const isSpell = (/** @type {{type?: string | undefined}} */ row) => row.type === ITEM_TYPE.spell;
        const found = /** @type {Doc[] & {pending?: Promise<unknown>}} */ (/** @type {unknown} */ (libraryRows("Item", isSpell)));
        if (found.pending) await found.pending;
        const all = found.pending ? /** @type {Doc[]} */ (/** @type {unknown} */ (libraryRows("Item", isSpell))) : found;
        return all.map(({ uuid, name, img }) => ({ uuid, name, img })).sort((a, b) => a.name.localeCompare(b.name));
      },
      write: async (uuid, doc) => {
        const spell = await spellIn(/** @type {Doc} */ (/** @type {unknown} */ (doc && "type" in doc ? doc : await fromUuid(/** @type {never} */ (uuid)))));
        if (!spell || rowsOf(item).some((row) => foldName(row.name) === foldName(spell.name))) return;
        await setSpellbookSpells(item, [...rowsOf(item), spellRowOf(spell)]);
      },
      remove: (at) => setSpellbookSpells(item, rowsOf(item).toSpliced(at, 1)),
    },
  }, { editable: editing });
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-formula-pages]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation(); // a flag write, not a form submit
      const at = Number(box.dataset["formulaPages"]);
      setSpellbookSpells(item, rowsOf(item).map((row, i) => (i === at ? { ...row, lvl: Math.max(0, Math.trunc(box.valueAsNumber) || 0) } : row))).catch(console.error);
    });
  }
}
