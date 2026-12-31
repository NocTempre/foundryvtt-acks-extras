/* global Roll */
/**
 * Rolling a magic item from the imported tables: the registry read, where a
 * start list comes from, what a list is called and where it was read from, and
 * the Foundry roller. The walk itself is `chain-logic.mjs`.
 *
 * Nothing here holds a table, a caption or a page: every name and cite arrives
 * from the `magicItemTables` document the Judge's own copy filled, and a world
 * with nothing imported answers `not-imported` instead of a figure.
 */
import * as services from "../lib/services.mjs";
import { getDoc, hasDoc, citeOf, isOverridden } from "../lib/tables.mjs";
import { COOKBOOK_ITEMS_CONTRACT, MAGIC_ITEM_DOC } from "./constants.mjs";
import { armsTypeOf, listAt, walkFaced } from "./chain-logic.mjs";
import { lotOf } from "./rolled-item.mjs";
import { TRADITIONS, rollContents } from "./contents-logic.mjs";
import { FLAG_SPELL } from "../magic/constants.mjs";
import { levelUnder } from "../magic/spell-names.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { isWorldCopy, libraryDocsWhere } from "../lib/library.mjs";
import { magicItemSets, refuseRoll } from "./rules.mjs";

/**
 * The document's merged tables, or null while nothing is imported. A read made
 * where the `roll` set (`rules.mjs`) is not in hand throws `TableNotInHand`.
 */
export function readTables() {
  return hasDoc(MAGIC_ITEM_DOC) ? getDoc(MAGIC_ITEM_DOC).tables ?? null : null;
}

/**
 * Where a roll begins. `from` (a list id) wins. Otherwise the classic style
 * begins at its category lists (`category`, or the type list that picks one
 * when none is named), and the heroic and gritty styles, which share the
 * rarity lists, at the one named by `rarity`.
 *
 * @returns {{ok: true, from: string}|{ok: false, reason: string}} `reason` is
 *   `rarity-required` or `unknown-style`
 */
export function startOf({ from, style, rarity, category } = {}) {
  if (from) return { ok: true, from };
  if (style === "classic") return { ok: true, from: category ? `classic.${category}` : "classicType.bands" };
  if (style === "heroic" || style === "gritty") {
    return rarity ? { ok: true, from: `heroic.${rarity}` } : { ok: false, reason: "rarity-required" };
  }
  return { ok: false, reason: "unknown-style" };
}

/**
 * What a list is called and where it was read from: `{caption, cite,
 * overridden}`. A table a Judge has overridden has no page to point at (`cite`
 * null, `overridden` true). Otherwise the list's own pages (`citeOf` with the
 * list's key: the pages of the segments the list was read from, each book where
 * the Tome's version replaced the Journal's) and, when the import recorded none,
 * the page of its table.
 */
export function describeList(id, tables = readTables()) {
  const [table, column] = String(id ?? "").split(".", 2);
  const overridden = isOverridden(MAGIC_ITEM_DOC, table);
  const cite = overridden ? null : citeOf(MAGIC_ITEM_DOC, table, column);
  return { caption: tables?.captions?.[id] ?? null, cite, overridden };
}

/** @typedef {{key: string, id: string, caption: string | null, share?: number, cite?: string | null}} Start a list a roll may begin at */

/**
 * The lists a roll may begin at, labelled by their captions as imported:
 * `{classicType, classic: [{key, id, caption}], heroic: [...]}`. A list the
 * import did not read is absent, and `classicType` is null then. The type list
 * carries its page as `cite`, and a classic list its `share`: how many faces of
 * the type list's die name it, zero where none does or that list was not read.
 * @returns {{classicType: Start | null, classic: Start[], heroic: Start[]}}
 */
export function starts(tables = readTables()) {
  const entry = (table, key) => ({ key, id: `${table}.${key}`, caption: tables?.captions?.[`${table}.${key}`] ?? null });
  const keys = (table) => Object.keys(tables?.[table] ?? {}).filter((k) => listAt(tables, `${table}.${k}`));
  /** @type {{hop?: string, min: number, max: number}[] | null} */
  const types = listAt(tables, "classicType.bands");
  const share = (/** @type {string} */ id) => (types ?? []).reduce((sum, band) => (band.hop === id ? sum + band.max - band.min + 1 : sum), 0);
  return {
    classicType: types ? { ...entry("classicType", "bands"), cite: describeList("classicType.bands", tables).cite } : null,
    classic: keys("classic").map((k) => ({ ...entry("classic", k), share: share(`classic.${k}`) })),
    heroic: keys("heroic").map((k) => entry("heroic", k)),
  };
}

/**
 * The Foundry roller: `new Roll(expr).evaluate()`, answering `{total, sides,
 * roll}` with `sides` the faces of the first die. Each Roll is pushed on `rolls`,
 * for a chat card that shows the dice.
 */
export function foundryRoller(rolls = []) {
  return async (expr) => {
    const roll = await new Roll(expr).evaluate();
    rolls.push(roll);
    return { total: roll.total, sides: roll.dice?.[0]?.faces ?? null, roll };
  };
}

/**
 * The document a rolled row links to: `{uuid}` from the `cookbook-items`
 * provider's `documentOf(ref)`, or null when the row carries no `ref`, no
 * provider is registered, the provider answers no document or it throws. Only a
 * row with a `ref` asks.
 */
export async function linkedDocument(ref) {
  if (typeof ref !== "string" || !ref) return null;
  const provider = services.get(COOKBOOK_ITEMS_CONTRACT);
  if (typeof provider?.documentOf !== "function") return null;
  try {
    const doc = await provider.documentOf(ref);
    return typeof doc?.uuid === "string" && doc.uuid ? { uuid: doc.uuid } : null;
  } catch {
    return null;
  }
}

/** The library's spells as a scroll draws them, each with its level on every tradition's list. */
async function librarySpells() {
  const docs = await libraryDocsWhere("Item", (row) => row.type === "spell");
  return docs.filter((doc) => !isWorldCopy(doc)).map((doc) => {
    const extras = /** @type {{lists?: object[], ritual?: boolean} | undefined} */ (doc.flags?.[MODULE_ID]?.[FLAG_SPELL]);
    const listed = (/** @type {string} */ tradition) => ((extras?.lists ?? []).length ? levelUnder(extras, null, new Set([tradition])) : null);
    return { name: doc.name, uuid: doc.uuid, ritual: extras?.ritual === true, levels: Object.fromEntries(TRADITIONS.map((tradition) => [tradition, listed(tradition)])) };
  });
}

/**
 * Roll one magic item. A world with nothing imported, a start that cannot be
 * named and a list that cannot be rolled each answer `{ok: false, reason}`
 * with whatever was rolled before; nothing here throws on the tables' content.
 *
 * @param {object} [args]
 * @param {string} [args.from] a list id to begin at, over `style`
 * @param {"classic"|"heroic"|"gritty"} [args.style]
 * @param {string} [args.rarity] the heroic or gritty list's key
 * @param {string} [args.category] the classic category list's key
 * @param {string} [args.armsSetting] a setting column's key in the arms grids (`s1` and on); with it, a
 *   row that links to an arms grid is also typed (`item.armsType`), and without it nothing extra is rolled
 * @param {function} [args.roller] `roll(expr) -> {total, sides}`; the Foundry roller by default
 * @param {object} [args.tables] the document's tables; the registry's by default
 * @param {() => Promise<object[]>} [args.spells] the spells a scroll draws from; the library's by default
 * @returns {Promise<{ok: boolean, reason?: string, start: string|null,
 *   steps: object[], item: object|null, contents?: object, error?: object, rolls: Roll[]}>}
 *   Each step is a walk step with the list's `caption`, `cite` and `overridden`.
 *   The item's `uuid` is the linked document's where its `ref` names one the
 *   `cookbook-items` provider answers, else null. `item.arms` is the row's link to
 *   the grid or list that types an arm (`{grid}`, `{kind}` or `{name}`), present
 *   only on a row that has one. `item.armsType` is the type rolled on the setting's
 *   column, as the grid prints it: present only with `armsSetting`, a `{grid}` or
 *   `{kind}` link, and lists that roll. A `{name}` link rolls nothing, since the row's
 *   own noun names the arm. The type's dice are in `rolls` after the chain's, never in `steps`.
 *   `item.foe` is `{name, kind}` where the row left the creature an arm counts against open: `text` then names
 *   the one rolled, and its throws are the last of `steps`.
 *   `item.count` is how many the row says there are, thrown where it prints dice, present only on such a row.
 *   `contents` is what a scroll or a map holds (`contents-logic.mjs`), present only for one.
 *   The roll loads the document at its entry (`rules.mjs`) and answers reason `tables-unloaded` where it did not load.
 */
export const rollMagicItem = magicItemSets.roll.command(async ({ from, style, rarity, category, armsSetting, roller, tables, spells = librarySpells } = {}) => {
  const rolls = [];
  const refuse = (reason, extra = {}) => ({ ok: false, reason, start: null, steps: [], item: null, rolls, ...extra });
  const source = tables === undefined ? readTables() : tables;
  if (!source) return refuse("not-imported");
  const start = startOf({ from, style, rarity, category });
  if (!start.ok) return refuse(start.reason);
  const roll = roller ?? foundryRoller(rolls);
  const walked = await walkFaced({ tables: source, from: start.from, roll });
  const steps = walked.steps.map((s) => ({ ...s, ...describeList(s.list, source) }));
  if (walked.error) {
    return { ok: false, reason: walked.error.code, start: start.from, steps, item: null, error: walked.error, rolls };
  }
  const linked = await linkedDocument(walked.item?.ref);
  const item = linked ? { ...walked.item, uuid: linked.uuid } : walked.item;
  const armsType = await armsTypeOf({ tables: source, arms: item?.arms, setting: armsSetting, roll });
  const holds = item?.flag ? null : item?.holds;
  const contents = holds ? await rollContents(holds, { tables: source, roll, spells: holds.kind === "scroll" ? await spells() : [] }) : null;
  const found = item ? { ...item, ...(armsType ? { armsType } : {}), ...(await lotOf(holds ? "" : item.text, roll)) } : item;
  return { ok: true, start: start.from, steps, item: found, ...(contents ? { contents } : {}), rolls };
}, { refuse: refuseRoll });
