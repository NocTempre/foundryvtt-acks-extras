// @ts-check
/**
 * The magic items a book only lists: a potion that works as the spell it is named
 * after (JJ 142; TT 58), and an arm that is its bonus and nothing else. No page
 * describes them, so each is made from its row on the imported lists: a potion
 * from the imported spell of its name, an arm from the ordinary one where the
 * world holds one of that name. Prices come of the imported costs of an item by
 * its effects (RR 391; TT 18), blank where they are not in hand.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { DEFAULT_IMG } from "../../lib/constants.mjs";
import { isOwnImport } from "../../lib/imported-items.mjs";
import { byCookbookIdAsync, libraryDocsWhere } from "../../lib/library.mjs";
import { citeOf, ensure, optTable } from "../../lib/tables.mjs";
import { MAGIC_ITEM_DOC_ID } from "../../lib/rules/table-ids.mjs";
import { REF_TABLES } from "../../lib/rules/magic-item-lists.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { REGISTER_ORIGIN } from "../../lib/magic-vocab.mjs";
import { FLAG_SPELL } from "../../magic/constants.mjs";
import { FLAG_MAGIC_ITEM } from "../../magic/item-power.mjs";
import { cleanDesign, workDesign } from "../../magic/item-design.mjs";
import { readDesignTables } from "../../magic/research-aftermath.mjs";
import { BASE_FIELDS, plainArmOf, withBonus, withoutNotes, countOf } from "../../magic-items/rolled-item.mjs";
import { isArmsBaseRow } from "../../treasure/magic-deal-logic.mjs";
import { parseCite } from "../books.mjs";
import { pausePoint } from "../import-run.mjs";
import { categoryKey, ROW_ITEMS, withoutNoun } from "../item-links.mjs";
import { itemKey } from "../printed-name.mjs";
import { pressEntry } from "../entry-press.mjs";
import { REPAIR, countRepair, repairWrite, unrepaired } from "../refresh.mjs";
import * as magicItemRecords from "../transforms/magic-item-records.mjs";
import { importNotice, notice } from "../notice.mjs";
import { spellEntries } from "./state.mjs";
import { keysByBook, magicItemEntries, powersRead } from "./magic-items.mjs";
import { claimImport, createDoc, ensureItemFolder, importedItem, itemBatch } from "./target.mjs";

/** What the ids of the two kinds of row open with. */
const POTION = `${ROW_ITEMS}.potion-`;
const ARM = `${ROW_ITEMS}.arm-`;
/** What the id of a potion of a spell's reversed form ends with. */
const REVERSED = "-reversed";
const SPELL = "def.spell.";

/** The potions named after the reversed form of a spell, by that spell. */
const REVERSED_POTIONS = Object.freeze({ Depetrification: "petrification", Poison: "neutralizePoison", Shrinking: "growth" });

/** The document an item is priced from. */
const DESIGN_DOC = "itemDesign";

/** A repair of an item made from a row writes its price, its marks and its powers; every other figure is a person's to fill or to change. */
const ROW_REPAIR = { ...REPAIR.magicItem, keep: [...REPAIR.magicItem.keep, ...new Set(Object.values(BASE_FIELDS).flat()), "bonus", "weight", "description"] };

/**
 * @typedef {{id: string, name: string, column: string, cite: string, book: string, lot: boolean, grid: string}} Row `lot` where the row prints how many there are, `grid` the table its kind is rolled on
 * @typedef {{item?: string, ref?: string | null, arms?: {grid?: string}, sub?: Band[]}} Band
 * @typedef {{cap?: object, saveAs?: string, apparentValueGp?: number}} PotionRules what a book says of every potion that works as a spell
 * @typedef {{name: string, uuid: string, img: string, type: string, system: Record<string, unknown>, toObject: () => Plain, flags: Record<string, Record<string, {lists?: {level?: number | null}[]} | undefined> | undefined>}} Held
 * @typedef {{type: string, img: string, system: Record<string, unknown>}} Plain
 */

/**
 * The keys a list's rows find their items by (`keysByBook`), with the potion of each spell under its name; a potion a book describes stands before it.
 * @returns {Record<string, Record<string, string | null>>}
 */
export function rowKeys() {
  /** @type {Record<string, string | null>} */
  const potions = {};
  for (const [id, entry] of /** @type {Iterable<[string, {name: string}]>} */ (spellEntries())) potions[categoryKey("potions", itemKey(entry.name))] = `${POTION}${id.slice(SPELL.length)}`;
  for (const [name, spell] of Object.entries(REVERSED_POTIONS)) potions[categoryKey("potions", itemKey(name))] = `${POTION}${spell}${REVERSED}`;
  return Object.fromEntries(Object.entries(keysByBook()).map(([book, keys]) => [book, { ...potions, ...keys }]));
}

/**
 * The rows of the imported lists that stand for an item no page describes, each once.
 * @returns {Row[]}
 */
function listedRows() {
  /** @type {Map<string, Row>} */
  const rows = new Map();
  for (const table of REF_TABLES) {
    for (const [column, bands] of Object.entries(/** @type {Record<string, Band[]>} */ (optTable(MAGIC_ITEM_DOC_ID, table) ?? {}))) {
      for (const { ref, item = "", arms } of bands.flatMap((band) => band.sub ?? [band])) {
        if (!ref?.startsWith(`${ROW_ITEMS}.`) || rows.has(ref)) continue;
        const cite = citeOf(MAGIC_ITEM_DOC_ID, table, column) ?? "";
        rows.set(ref, { id: ref, name: withoutNotes(item), column, cite, book: parseCite(cite)?.book ?? "", lot: countOf(item) !== "", grid: arms?.grid ?? "" });
      }
    }
  }
  return [...rows.values()];
}

/**
 * What a book says of every potion that works as a spell, read with the first of its potions that casts one for a whole dose; null where no page of it is open here.
 * @param {string} book
 * @returns {Promise<PotionRules | null>}
 */
async function potionRules(book) {
  for (const [id, entry] of /** @type {Iterable<[string, {meta?: {category?: string}, fields?: {effects?: {specs?: {spend?: string}[]}}}]>} */ (magicItemEntries())) {
    if (!id.startsWith(`${book}.`) || entry.meta?.category !== "potions" || !entry.fields?.effects?.specs?.some((spec) => spec.spend === "item")) continue;
    const node = magicItemRecords.nodeOf(await pressEntry(id), id);
    const power = /** @type {(PotionRules & {spend?: string})[]} */ (node ? powersRead(node) : []).find((row) => row.spend === "item" && row.cap);
    if (!power) continue;
    const worth = /** @type {{fields: {values?: {field: string, amount?: number}[]}}} */ (/** @type {unknown} */ (node)).fields.values?.find(({ field }) => field === "apparentValueGp")?.amount;
    return { cap: power.cap ?? {}, ...(power.saveAs ? { saveAs: power.saveAs } : {}), ...(worth === undefined ? {} : { apparentValueGp: worth }) };
  }
  return null;
}

/**
 * The parts every item made from a row shares.
 * @param {Row} row
 * @param {number | null} cost
 * @param {Record<string, unknown>} system
 * @param {{figures?: object, [flag: string]: unknown}} flags `figures` what its markets flag holds beside its magic
 */
function rowItem({ id, name, cite, book }, cost, system, { figures = {}, ...flags }) {
  return {
    name,
    type: "item",
    img: DEFAULT_IMG.ITEM,
    system: { subtype: "item", quantity: 1, weight: 0, weight6: 0, ...system, ...(cost === null ? {} : { cost }) },
    flags: { [MODULE_ID]: {
      cookbook: sourceStamp({ id, kind: "kind.magicItem", book, cite, read: { ...(Object.keys(figures).length > 0 ? { markets: figures } : {}), ...(cost === null ? {} : { cost }) } }, { run: false }),
      markets: { magic: true, ...figures },
      ...flags,
    } },
  };
}

/**
 * @param {string} part
 * @param {Record<string, string>} data
 */
const said = (part, data) => game.i18n.format(`${LANG_PREFIX}.magicRows.${part}`, data);

/**
 * The potion of a spell: a dose that casts it, priced as the spell of the lowest level it is found at (JJ 142; TT 58).
 * @param {Row} row
 * @param {Held} spell
 * @param {PotionRules} rules
 */
export function potionData(row, spell, { apparentValueGp, ...rules }) {
  const { ref, mode } = spellOfRow(row.id);
  const levels = (spell.flags[MODULE_ID]?.[FLAG_SPELL]?.lists ?? []).map(({ level }) => Number(level)).filter((level) => level > 0);
  const level = levels.length > 0 ? Math.min(...levels) : null;
  const design = cleanDesign({ effects: [{ type: "oneUse", level }] });
  const cost = design && workDesign(design, readDesignTables()).cost;
  const named = withoutNoun(row.name, "potions") === row.name ? said("potion", { name: row.name }) : row.name;
  const link = `@UUID[${spell.uuid}]{${spell.name}}`;
  return rowItem({ ...row, name: named }, cost, { description: `<p>${said(mode, { spell: link, cite: row.cite })}</p>` }, {
    figures: { kind: "potion", ...(apparentValueGp === undefined ? {} : { apparentValueGp }) },
    [FLAG_MAGIC_ITEM]: { powers: [{ key: ref.slice(SPELL.length), spell: ref, mode, spend: "item", ...rules, origin: REGISTER_ORIGIN }] },
  });
}

/**
 * The spell a potion's id names, and the form of it.
 * @param {string} id
 * @returns {{ref: string, mode: "normal" | "reversed"}}
 */
function spellOfRow(id) {
  const name = id.slice(POTION.length);
  // ratchet-ok: the module's own id of the item, never page text
  return name.endsWith(REVERSED) ? { ref: `${SPELL}${name.slice(0, -REVERSED.length)}`, mode: "reversed" } : { ref: `${SPELL}${name}`, mode: "normal" };
}

/**
 * What an arm costs for its bonus alone; null where the costs are not in hand.
 * @param {{bonus: number, foe: number}} arm
 * @param {string} type the item's
 */
function armCost({ bonus, foe }, type) {
  const design = cleanDesign({ bonus, foe, ammunition: type === "item" ? "arrows" : "" });
  return design && workDesign(design, readDesignTables()).cost;
}

/**
 * The price of a find named as an ordinary arm with a bonus, 0 where the costs are not in hand; null for any other name.
 * @param {string} name
 * @param {string} type the ordinary arm's
 */
export async function bonusCost(name, type) {
  const arm = BASE_FIELDS[type] ? plainArmOf(name) : null;
  if (!arm) return null;
  await ensure(DESIGN_DOC);
  return armCost(arm, type) ?? 0;
}

/**
 * An arm that is its bonus: the ordinary one of its name with the bonus on it, or where the row names only a group of them the bonus alone, its other figures blank.
 * @param {Row} row
 * @param {Plain | null} base
 */
export function armData(row, base) {
  const arm = plainArmOf(row.name);
  if (!arm) return null;
  const type = armType(row, base);
  const cost = armCost(arm, type);
  const fields = BASE_FIELDS[type] ?? [];
  const taken = Object.fromEntries(fields.filter((key) => base?.system[key] !== undefined).map((key) => [key, structuredClone(base?.system[key])]));
  const blank = type === "weapon" && !base ? { damage: { base: { formula: "" } } } : {};
  const words = [type === "item" ? said("lot", { bonus: String(arm.bonus) }) : "", arm.foe ? said("foe", { bonus: String(arm.bonus + arm.foe) }) : ""].filter(Boolean);
  const item = rowItem(row, cost, withBonus({ ...blank, ...taken, description: words.map((text) => `<p>${text}</p>`).join("") }, type, arm.bonus), {});
  return { ...item, type, ...(base?.img ? { img: base.img } : {}) };
}

/**
 * What an arm's row makes: ammunition, the one arm found by the lot, is no weapon of its own.
 * @param {Row} row
 * @param {Plain | null} base
 */
function armType({ column, lot, grid }, base) {
  if (lot) return "item";
  if (base) return base.type;
  // ratchet-ok: the list's own id, never page text
  if (column.startsWith("armors") || grid === "armsArmor") return "armor";
  return "weapon";
}

/**
 * Price an item made before the costs were in hand, unless a person has priced it.
 * @param {{system: {cost?: number}, flags: Record<string, {cookbook?: {read?: {cost?: number}}} | undefined>, update: (changes: object) => Promise<unknown>}} held
 * @param {() => Promise<{system: Record<string, unknown>} | null>} build
 */
async function priceLate(held, build) {
  if (held.system.cost || held.flags[MODULE_ID]?.cookbook?.read?.cost !== undefined || readDesignTables().effects.length === 0) return;
  const cost = (await build())?.system["cost"];
  if (cost !== undefined) await held.update({ "system.cost": cost, [`flags.${MODULE_ID}.cookbook.read.cost`]: cost });
}

/**
 * GM: make the items the imported lists only name, those this world does not hold yet. A potion waits, and is made by a later run, while its spell or its book's pages are not in hand; an item made without the costs is priced by a later one.
 * @param {unknown} [_folder] the slot every table run keeps for a folder
 * @param {{repair?: object | null}} [options] `repair`, a tally, writes each held one over in place
 * @returns {Promise<{made: number, already: number, waiting: number}>}
 */
export async function importMagicRows(_folder, { repair = null } = {}) {
  const counts = { made: 0, already: 0, waiting: 0 };
  if (!game.user.isGM) {
    notifyGuidance("warn", notice("gmOnly"));
    return counts;
  }
  await Promise.all([ensure(MAGIC_ITEM_DOC_ID), ensure(DESIGN_DOC)]);
  const rows = listedRows();
  const present = /** @type {(id: string) => Promise<object | null>} */ (importedItem);
  const plain = /** @type {Held[]} */ (/** @type {unknown} */ (await libraryDocsWhere("Item", isArmsBaseRow))).filter((item) => isOwnImport(item));
  /** @type {Map<string, PotionRules | null>} */
  const rules = new Map();
  /** @param {Row} row */
  const build = async (row) => {
    // ratchet-ok: the module's own id of the item, never page text
    if (row.id.startsWith(ARM)) return armData(row, plain.find(({ name }) => name.toLowerCase() === plainArmOf(row.name)?.noun.toLowerCase())?.toObject() ?? null);
    if (!rules.has(row.book)) rules.set(row.book, await potionRules(row.book));
    const spell = /** @type {Held | null} */ (/** @type {unknown} */ (await byCookbookIdAsync("Item", spellOfRow(row.id).ref)));
    const own = rules.get(row.book);
    return spell && own ? potionData(row, spell, own) : null;
  };
  const batch = itemBatch();
  for (const row of rows) {
    await pausePoint(batch.drain);
    await batch.clear([row.id]);
    const held = await present(row.id);
    if (held) {
      counts.already++;
      if (!repair) {
        await priceLate(/** @type {never} */ (held), () => build(row));
        continue;
      }
      if (!unrepaired(repair, held)) continue;
      const data = await build(row);
      if (data) countRepair(repair, await repairWrite(held, data, ROW_REPAIR, repair));
      continue;
    }
    const data = await build(row);
    await batch.step([row.id], async () => {
      const made = /** @type {unknown} */ (data && (await claimImport(row.id, async () => /** @type {(cls: unknown, data: object) => Promise<unknown>} */ (createDoc)(Item, { ...data, folder: (await ensureItemFolder(/** @type {never} */ (row.id), /** @type {never} */ (row.book)))?.id ?? null }))));
      counts[made ? "made" : "waiting"]++;
    });
  }
  await batch.drain();
  if (counts.waiting > 0) notifyGuidance("warn", said("waiting", { n: String(counts.waiting) }));
  if (rows.length > 0) ui.notifications.info(importNotice("magicRows", counts.made, counts.already));
  return counts;
}
