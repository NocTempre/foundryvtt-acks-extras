/**
 * Rolling a dealt hoard's magic cards on the imported magic-item tables, on
 * plain data and injected seams, Foundry-free. `deal.mjs` binds the seams: the
 * lists a roll may begin at, the roll itself, and the document a rolled item
 * links to.
 *
 * A magic placeholder (`hoard-map.mjs` `truthsFromCards`) carries the noun the
 * hoard cell printed as its `tableRef`. The noun is matched against the
 * captions of the lists the import read, never against a name written here: a
 * noun that names no list, or two lists alike, rolls nothing. A placeholder
 * whose noun the cell printed before its count carries `typeList`; in classic
 * one that names no list begins at the type list instead (`startFor`). One
 * whose clause names several lists carries them as `lists`, by id, and begins
 * at the one a throw picks (`pickList`). Every
 * placeholder that matches is rolled once. A card never invents: where nothing
 * could be rolled it stays the placeholder it was, and an error entry says so.
 *
 * A rolled item is a dealt find, unknown whatever its source document's own
 * marks say: undetected, unidentified, its curse not known.
 *
 * A rolled arm also stores what it ranks by while undetected (`apparentOf`): its
 * non-magical base's cost and the masterwork cost, found by the base's import
 * stamp. A row linked by name finds its base with or without the pot's arms
 * column; a row linked to a grid or to the weapon-kind list needs the column's
 * rolled type. Bands freeze at open, so the figures are
 * read at the deal. A find with no base or no cost stores nothing and ranks as it
 * did.
 */
import { ARMS_GRIDS } from "../lib/rules/table-ids.mjs";
import { creatureKeys, leadingNameHit, nameKeys } from "../lib/vocab.mjs";
import { keyForName } from "../lib/weapons.mjs";
import { FLAG_MAGIC } from "../magic/constants.mjs";
import { STORED_KEY, cleanStored } from "../magic/research-project.mjs";
import { MODULE_ID, POOL } from "./constants.mjs";
import { asRolled, kindNamed } from "./find-logic.mjs";
import { parseDice } from "./hoard-logic.mjs";
import { normalizeTruth } from "./pot-logic.mjs";

/**
 * @typedef {import("./hoard-map.mjs").Truth} Truth
 * @typedef {import("../magic-items/roll-service.mjs").Start} Start
 * @typedef {{classicType?: Start | null, classic?: Start[], heroic?: Start[]} | null} Lists `starts()`' shape
 * @typedef {(expr: string) => {total: number} | Promise<{total: number}>} Die
 * @typedef {{expr: string, sides: number, min: number, max: number, total: number}} Pick
 * @typedef {{html: string, spells: Array<{uuid: string, name: string}>}} Written
 * @typedef {import("../magic-items/contents-logic.mjs").Contents} Contents
 * @typedef {import("./hoard-logic.mjs").AuditRow} AuditRow
 * @typedef {{text?: string, uuid?: string | null, flag?: unknown, armsType?: string, foe?: {name: string, kind: string}, count?: number}} RolledRow `count` where the row prints how many there are
 * @typedef {{ok: boolean, reason?: string, item?: RolledRow | null, contents?: Contents}} Rolled
 * @typedef {{name?: string, system?: {description?: string}, flags?: Record<string, Record<string, Record<string, unknown[]> | undefined> | undefined>}} ItemData
 */

/** The error code a deal carries for magic that could not be rolled; its `reason` says why. */
export const MAGIC_ERROR = "magic-not-rolled";

/**
 * Why a card was not rolled, beside the roll service's own reasons
 * (`not-imported`, `rarity-required` and a walk's error codes, passed through).
 */
export const MAGIC_REASON = Object.freeze({
  noNoun: "no-noun",
  noMatch: "no-match",
  ambiguous: "ambiguous",
  compound: "compound",
  noRoller: "no-roller",
  unlisted: "not-imported",
  noItem: "no-item",
  failed: "roll-failed",
});

/** Whether two key sets share a member. */
const overlaps = (a, b) => [...a].some((k) => b.has(k));

/**
 * Whether a noun is several in one: a list of lists, or a count of each of a
 * list, written with a comma, a semicolon or a parenthetical. Matching such a
 * noun by its leading words names one list where the cell named several, so
 * it is refused before matching.
 */
const isCompound = (noun) => /[,;()]/.test(noun);

/**
 * The names a list goes by: its caption as imported, and its own key in the
 * imported tables. A noun printed without a word every caption of its group
 * carries meets the list's key where it misses the caption.
 */
const listKeys = (entry) => new Set([...creatureKeys(entry.caption ?? ""), ...creatureKeys(entry.key ?? "")]);

/**
 * The list a noun names, among the lists a roll may begin at for a style.
 * Classic begins at its category lists; heroic and gritty at the rarity lists.
 * A list and a noun are the same word when the noun's name keys meet the
 * list's caption's or its key's, a plural last word standing for its singular
 * (`creatureKeys`); whole keys only, so a word inside a longer name never
 * stands for it. A compound noun (`isCompound`) names no single list.
 *
 * A noun the hoard cell printed before its count (`typeList`) is a generic
 * term for the type list, which picks the category. Where it names no list and
 * the style is classic, the roll begins at the imported type list
 * (`lists.classicType`); a list it does name still wins, and two stay
 * ambiguous. Heroic and gritty have no type list, so there the noun stays
 * unmatched. A classic hoard with no type list imported is `not-imported`,
 * the reason the roll service itself gives for a table it has not read.
 *
 * @param {string|null} noun the hoard cell's printed noun
 * @param {"classic"|"heroic"|"gritty"} style
 * @param {Lists} lists `[{key, id, caption}]` per group, and the type list's one entry
 * @param {{typeList?: boolean}} [opts] `typeList` marks a noun printed before its count
 * @returns {{ok: true, id: string}|{ok: false, reason: string}}
 */
export function startFor(noun, style, lists, { typeList = false } = {}) {
  const mine = creatureKeys(noun);
  if (!mine.size) return { ok: false, reason: MAGIC_REASON.noNoun };
  if (isCompound(String(noun))) return { ok: false, reason: MAGIC_REASON.compound };
  const entries = (style === "classic" ? lists?.classic : lists?.heroic) ?? [];
  const hits = entries.filter((e) => e?.id && (e.caption || e.key) && overlaps(listKeys(e), mine));
  if (hits.length > 1) return { ok: false, reason: MAGIC_REASON.ambiguous };
  if (hits.length) return { ok: true, id: hits[0].id };
  if (typeList && style === "classic") {
    const id = lists?.classicType?.id;
    return id ? { ok: true, id } : { ok: false, reason: "not-imported" };
  }
  return { ok: false, reason: entries.length ? MAGIC_REASON.noMatch : "not-imported" };
}

/**
 * One of the lists a clause names, picked by a throw. The page states no way to
 * pick, so each list weighs what the imported type list gives it (`share`, its
 * faces there), and all weigh alike where that list gives none of them any. A
 * list that was not imported cannot be picked; one alone is picked unthrown.
 *
 * @param {string[]} ids the lists' own ids, as the clause names them
 * @param {Lists} lists
 * @param {Die | null} die
 * @returns {Promise<{list: Start, thrown?: Pick, reason?: undefined} | {reason: string, list?: undefined, thrown?: undefined}>}
 */
export async function pickList(ids, lists, die) {
  const named = ids.map((id) => (lists?.classic ?? []).find((e) => e.key === id)).filter((e) => e !== undefined);
  if (named.length !== ids.length) return { reason: MAGIC_REASON.unlisted };
  if (named.length === 1) return { list: named[0] };
  if (typeof die !== "function") return { reason: MAGIC_REASON.noRoller };
  const weighed = named.some((e) => (e.share ?? 0) > 0);
  const shares = named.map((e) => (weighed ? e.share ?? 0 : 1));
  const top = shares.reduce((a, b) => a + b, 0);
  if (top === 1) return { list: named[0] };
  const { total } = await die(`1d${top}`);
  const list = named.find((_, i) => total <= shares.slice(0, i + 1).reduce((a, b) => a + b, 0));
  return list ? { list, thrown: { expr: `1d${top}`, sides: top, min: 1, max: top, total } } : { reason: MAGIC_REASON.failed };
}

/**
 * What a rolled find passes for: its document's own disguise where it carries
 * one (`truthsFromItem` reads it as `mask`), else the placeholder it replaced,
 * by name. An undetected magic find is ranked and drawn as what it passes for,
 * so it never shows its true name; a cost comes only from a disguise, and
 * without one the find ranks as the placeholder did.
 */
const passesFor = (truth, placeholder) => truth.mask ?? (placeholder?.label ? { name: placeholder.label } : null);

/**
 * A rolled document's truth as a dealt find: magic, undetected, unidentified,
 * wearing what it passes for, with the snapshot marked magic and its own
 * identification and curse-known marks cleared, so a claim cannot create an
 * item that knows more than the card does. A coin truth (a bundle that
 * delivers coin) is left as it is.
 * @param {object} truth a truth of the rolled document
 * @param {object} [placeholder] the placeholder it replaces
 */
export function unknownTruth(truth, placeholder = null) {
  if (truth.coin) return truth;
  const data = truth.source?.data ? structuredClone(truth.source.data) : null;
  if (data) {
    data.flags = { ...data.flags };
    data.flags[MODULE_ID] = { ...data.flags[MODULE_ID] };
    const markets = { ...data.flags[MODULE_ID].markets, magic: true, identified: "none", detected: false };
    delete markets.curseKnown;
    data.flags[MODULE_ID].markets = markets;
  }
  return normalizeTruth({ ...truth, source: { uuid: truth.source?.uuid ?? null, data, variations: truth.source?.variations }, pool: POOL.magic, magical: true, detected: false, identified: "none", mask: passesFor(truth, placeholder) });
}

/**
 * A rolled scroll's or map's truth with what it holds in its own snapshot: the
 * words under its description, and a scroll's spells in the list a stored
 * effect is kept in (`STORED_KEY`).
 * @param {Truth} truth
 * @param {Written} written
 * @returns {Truth}
 */
function inscribed(truth, { html, spells }) {
  if (!truth.source.data) return truth;
  const data = /** @type {ItemData} */ (structuredClone(truth.source.data));
  data.system = { ...data.system, description: `${data.system?.description ?? ""}${html}` };
  if (spells.length > 0) {
    const own = data.flags?.[MODULE_ID];
    const magic = own?.[FLAG_MAGIC];
    data.flags = { ...data.flags, [MODULE_ID]: { ...own, [FLAG_MAGIC]: { ...magic, [STORED_KEY]: cleanStored([...(magic?.[STORED_KEY] ?? []), ...spells]) } } };
  }
  return { ...truth, source: { ...truth.source, data } };
}

/**
 * Whether a truth of a rolled document is the magic part of it: the document
 * itself (the first truth, the one `truthsFromItem` reads its magic from), or
 * a delivered good its own data marks magic. A bundle's other goods stay as
 * they were dealt.
 */
const isMagicPart = (truth, i) => i === 0 || truth.magical === true || truth.source?.data?.flags?.[MODULE_ID]?.markets?.magic === true;

/** The masterwork tier (the equipment feature's `MASTERWORK` key) a base of each kind takes: a weapon's both, an armour's or a shield's AC. */
export const ARMS_TIER = Object.freeze({ weapon: "weaponBoth", armor: "armorAC", shield: "armorAC" });

/** The prefix of the cookbook id the importer stamps on a minted weapon row and on a minted armour row. */
const WEAPON_STAMP = "def.weapon.";
const ARMOR_STAMP = "def.armor.";

/**
 * Is this truth a magic placeholder, a card waiting for its roll: a magic truth
 * that carries `tableRef` (the noun printed in the hoard cell, null where none
 * was)?
 */
const isPlaceholder = (truth) => truth?.pool === POOL.magic && "tableRef" in truth;

/**
 * Whether any of a deal's truths is a magic placeholder, and so whether rolling
 * the deal's magic has anything to read the library for.
 * @param {object[]} [truths]
 */
export const holdsMagicPlaceholder = (truths) => (truths ?? []).some(isPlaceholder);

/**
 * Is this library row (`type` and the import stamp, as an index row carries
 * them) a minted weapon or a minted armour, the two kinds `armsBases` takes a
 * base from? The stamp `armsBases` refuses (ammunition, helmets, barding) is not
 * on an index row and is refused later, on the loaded document.
 */
export const isArmsBaseRow = (row) => {
  const id = String(row?.flags?.[MODULE_ID]?.cookbook?.id ?? "");
  return (row?.type === "weapon" && id.startsWith(WEAPON_STAMP)) || (row?.type === "armor" && id.startsWith(ARMOR_STAMP));
};

/**
 * The documents a rolled arm's base can be, from the library's own items and
 * by their import stamps, never by name: a minted weapon (type `weapon` under
 * `def.weapon.*`) and a minted armour or shield (type `armor` under
 * `def.armor.*`), kind `weapon`, `armor` or `shield`. Barding and helmets are
 * not bases, nor is ammunition, which is minted as plain gear. A weapon
 * carries `key`, the key the weapon seam files it under (`keyOf`).
 *
 * @param {object[]} items library items, each reduced to a mint (no world copies)
 * @param {(item: object) => string} keyOf the weapon seam's key of a minted weapon item
 * @returns {Array<{uuid: string|null, name: string, kind: string, costGp: number, key?: string}>}
 */
export function armsBases(items, keyOf) {
  const out = [];
  for (const item of items ?? []) {
    const stamp = item?.flags?.[MODULE_ID];
    const id = String(stamp?.cookbook?.id ?? "");
    const base = { uuid: item.uuid ?? null, name: String(item.name ?? ""), costGp: Number(item.system?.cost) };
    if (item.type === "weapon" && id.startsWith(WEAPON_STAMP)) out.push({ ...base, kind: "weapon", key: keyOf(item) });
    else if (item.type === "armor" && id.startsWith(ARMOR_STAMP) && !stamp?.armor?.piece && !stamp?.armor?.helmet && !stamp?.armor?.barding) out.push({ ...base, kind: item.system?.type === "shield" ? "shield" : "armor" });
  }
  return out;
}

/**
 * The base a written arm name is, among `armsBases`, or null. In order: a
 * weapon through the weapon seam (`keyForName` over the name's forms), a base
 * whose own name shares a form with it, and last the leading-words rule
 * (`leadingNameHit`), which needs exactly one base to fit.
 */
export function findBase(name, bases) {
  const list = bases ?? [];
  const forms = nameKeys(name ?? "");
  if (!forms.size || !list.length) return null;
  for (const form of forms) {
    const key = keyForName(form);
    const weapon = key ? list.find((b) => b.kind === "weapon" && b.key === key) : null;
    if (weapon) return weapon;
  }
  const named = list.find((b) => [...nameKeys(b.name)].some((k) => forms.has(k)));
  if (named) return named;
  const at = leadingNameHit(name, list.map((b) => b.name));
  return at == null ? null : list[at];
}

/**
 * The arm a walked item names: the type rolled on the pot's column
 * (`item.armsType`), or for a row linked by name the words before its first
 * signed figure, the noun naming the arm itself. Null where the row is no arm.
 */
const armsNameOf = (item) => {
  if (typeof item?.armsType === "string" && item.armsType.trim()) return item.armsType;
  if (item?.arms?.name !== true) return null;
  const text = String(item.text ?? "").trim();
  return text.slice(0, Math.max(0, text.search(/\s[+\-−–]\s*\d/u))).trim() || null;
};

/**
 * The figures an undetected arm ranks by: `{baseUuid, baseGp, masterworkGp}`
 * and, where a type was rolled for it, `type` (the grid's cell), or null. The arm's name is looked up among the bases (`findBase`) and the base's
 * kind picks the masterwork tier (`ARMS_TIER`). Nothing is returned, and nothing
 * stored, unless the base's cost and the tier's cost are both positive: a row that
 * is no arm (a ring, a cloak) finds no base, and a world with no masterwork
 * document imported has no tier cost.
 *
 * @param {object} item a roll result's item
 * @param {object} deps
 * @param {object[]} deps.bases `armsBases`'
 * @param {(tier: string) => number|null|undefined} deps.masterwork the masterwork tier's added cost in gp
 */
export function apparentOf(item, { bases, masterwork }) {
  const base = findBase(armsNameOf(item), bases);
  const baseGp = Number(base?.costGp);
  if (!(baseGp > 0)) return null;
  const masterworkGp = Number(masterwork?.(ARMS_TIER[base.kind]));
  if (!(masterworkGp > 0)) return null;
  const type = typeof item?.armsType === "string" ? item.armsType.trim() : "";
  return { baseUuid: base.uuid, baseGp, masterworkGp, ...(type ? { type } : {}) };
}

/** The base kinds a core item type can be the magic form of: a weapon of a weapon, a suit or a shield of armour. */
const BASE_KINDS = Object.freeze({ weapon: ["weapon"], armor: ["armor", "shield"] });

/**
 * A magic arm held outside a pot, valued as the plain arm it is plus the
 * variation it carries, in gp, or null. Only a core weapon or armour item
 * qualifies, so a ring that shares a word with a base finds none. The base is the
 * one `findBase` names from the item's own name (the leading-words rule needs
 * exactly one fit), and it must be a base of the item's own kind. The added
 * cost is `held`'s where the item holds a variation (the one its text states),
 * and otherwise the masterwork tier's (`ARMS_TIER`), since a magic arm is
 * masterwork unless it states another. A base without a positive cost, or an
 * added cost that is missing or not positive, leaves it null: nothing stands in
 * for a part the world does not hold.
 *
 * @param {{name?: string, type?: string}} item the item or its plain data
 * @param {object} deps
 * @param {object[]} deps.bases `armsBases`'
 * @param {(tier: string) => number|null|undefined} deps.masterwork a masterwork tier's added cost in gp
 * @param {{costAdd: number|null}|null} [deps.held] `heldCostAdd`'s answer for the item
 * @returns {number|null}
 */
export function derivedApparentOf(item, { bases, masterwork, held = null }) {
  const kinds = BASE_KINDS[item?.type];
  if (!kinds) return null;
  const base = findBase(item?.name, (bases ?? []).filter((b) => kinds.includes(b.kind)));
  const baseGp = Number(base?.costGp);
  if (!(baseGp > 0)) return null;
  const addGp = Number(held ? held.costAdd : masterwork?.(ARMS_TIER[base.kind]));
  return addGp > 0 ? baseGp + addGp : null;
}

/**
 * The setting columns of the imported arms grids, in column order:
 * `[{key, label}]`, a key (`s1` and on) with the label the import read for it.
 * A column counts only where it is named and some arms grid has rows under it,
 * so a world with no grid imported has none (the pot's select is then off).
 * The labels are the Judge's own imported text.
 *
 * @param {object|null|undefined} tables the magic-item document's tables
 * @returns {Array<{key: string, label: string}>}
 */
export function armsColumns(tables) {
  const grids = ARMS_GRIDS.map((name) => tables?.[name]).filter((g) => g && typeof g === "object");
  const names = tables?.armsSettings && typeof tables.armsSettings === "object" ? tables.armsSettings : {};
  return Object.keys(names)
    .filter((key) => /^s\d+$/.test(key) && typeof names[key] === "string" && names[key].trim() && grids.some((g) => Array.isArray(g[key]) && g[key].length))
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    .map((key) => ({ key, label: names[key].trim() }));
}

/**
 * The deal panel's arms column field as the template reads it. `options` lists
 * "(none)" first, then one option per imported column; `selected` marks the
 * pot's own column, or "(none)" where the pot has none or a column the import no
 * longer has. With no column imported the field is `off` and its tooltip is the
 * page reference alone; otherwise the tooltip names the selected column and the
 * page, or is the page alone where none is picked.
 *
 * @param {object} args
 * @param {Array<{key: string, label: string}>} args.columns `armsColumns`'
 * @param {string} args.chosen the pot's `deal.armsSetting`
 * @param {string} args.cite the page reference
 * @param {(key: string, data?: object) => string} args.loc the treasure lang formatter
 */
export function armsField({ columns, chosen, cite, loc }) {
  const picked = columns.find((c) => c.key === chosen) ?? null;
  return {
    off: columns.length === 0,
    options: [{ key: "", label: loc("deal.armsNone"), selected: !picked }, ...columns.map((c) => ({ key: c.key, label: c.label, selected: c === picked }))],
    tip: picked ? loc("deal.tip.arms", { column: picked.label, cite }) : cite,
  };
}

/**
 * The parts of an arm's rank worded for its band's tooltip, named with the
 * world's own figures: the type rolled where there is one, its base's cost, the
 * masterwork cost, and the page. `parts` is `armsParts`' answer.
 *
 * @param {{type: string, baseGp: number, masterworkGp: number}} parts
 * @param {object} args
 * @param {string} args.cite the arms page reference
 * @param {(key: string, data?: object) => string} args.loc the treasure lang formatter
 * @param {(gp: number) => string} args.gp a gp figure as text
 */
export function armsBandParts(parts, { cite, loc, gp }) {
  const figures = { base: gp(parts.baseGp), masterwork: gp(parts.masterworkGp), cite, masterworkCite: loc("cite.masterwork") };
  return parts.type ? loc("tip.armsParts", { ...figures, type: parts.type }) : loc("tip.armsPartsBare", figures);
}

/**
 * One walk as audit rows in the hoard's shape (`where`, `expr`, `sides`,
 * `min`, `max`, `total`, `cite`), one per die thrown, each also naming the
 * list it was thrown on, its caption and where the roll began. The last row
 * names the item reached, where there is one.
 */
function auditRows(result, where, item) {
  const rows = [];
  for (const step of result?.steps ?? []) {
    const row = (die, total, extra) => {
      const p = parseDice(die);
      return { where, expr: die ?? null, sides: p?.sides ?? null, min: p?.min ?? null, max: p?.max ?? null, total, cite: step.cite ?? null, magic: true, start: result.start ?? null, list: step.list ?? null, caption: step.caption ?? null, ...extra };
    };
    rows.push(row(step.die, step.total, {}));
    if (step.inner) rows.push(row(step.inner.die, step.inner.total, { inner: true }));
  }
  if (rows.length && item?.text) rows.at(-1).item = item.text;
  return rows;
}

/**
 * Roll every magic placeholder among `truths` once and put what was rolled in
 * its place; every other truth passes through.
 *
 * A matched placeholder is rolled through `roll({from, style})`, a result's
 * item resolved through `resolve(uuid)` to the truths of its document. Where
 * the item names a document the card is that document, a dealt find whose
 * magic part alone is made unknown (`isMagicPart`); where it does not, the
 * card is a placeholder named for the item. Either is named for the kind of arm
 * and of creature rolled with it (`asRolled`) and wears what it passes for
 * (`passesFor`), never its true name. A roll the
 * service refused or could not finish, an item no row of the list reached
 * (`item.flag`, no name), a noun that names no list or two, and a missing
 * roller or list set leave the card as it was and add one error entry
 * `{code: MAGIC_ERROR, reason, noun}`. Nothing throws.
 *
 * @param {object} args
 * @param {Truth[] | null | undefined} args.truths a deal's truths; a placeholder is a magic truth carrying `tableRef`, and `typeList` where its noun was printed before its count
 * @param {"classic"|"heroic"|"gritty"} args.style
 * @param {string} args.where the audit rows' place, e.g. `<letter>.magic`
 * @param {Lists} args.lists
 * @param {((args: {from: string, style: string, armsSetting?: string}) => Promise<Rolled>)|null} args.roll the roll service's `roll`, with its roller bound
 * @param {Die | null} [args.die] the die that picks among a card's `lists`
 * @param {((uuid: string, row: RolledRow) => Promise<Truth[]|null>)|null} args.resolve the truths of the document a uuid names, as the find the row says it is, or null
 * @param {string} [args.armsSetting] the pot's arms column (a setting key); blank rolls no type, so only a row that names its base stores `apparent`
 * @param {object[]} [args.bases] `armsBases`', read once for the deal
 * @param {(tier: string) => number|null|undefined} [args.masterwork] a masterwork tier's added cost in gp
 * @param {((contents: Contents, at: number) => Written)|null} [args.write] what one of a rolled scroll's or map's items is written with
 * @returns {Promise<{truths: Truth[], errors: {code: string, reason: string, noun: string | null}[], audit: AuditRow[]}>}
 */
export async function rollMagicTruths({ truths, style, where, lists, roll, die = null, resolve, armsSetting = "", bases = [], masterwork = null, write = null }) {
  /** @type {Truth[]} */
  const out = [];
  /** @type {{code: string, reason: string, noun: string | null}[]} */
  const errors = [];
  /** @type {AuditRow[]} */
  const audit = [];
  /** @type {Map<string, ReturnType<typeof startFor>>} */
  const starts = new Map();
  for (const dealt of truths ?? []) {
    if (!isPlaceholder(dealt)) {
      out.push(dealt);
      continue;
    }
    let truth = dealt;
    const noun = truth.tableRef ?? null;
    const keep = (/** @type {string} */ reason) => {
      out.push(truth);
      errors.push({ code: MAGIC_ERROR, reason, noun });
    };
    if (typeof roll !== "function") { keep(MAGIC_REASON.noRoller); continue; }
    const typeList = truth.typeList === true;
    const memo = `${typeList ? 1 : 0}|${noun}`;
    let start = starts.get(memo) ?? startFor(noun, style, lists, { typeList });
    if (truth.lists) {
      const { list, thrown, reason = MAGIC_REASON.failed } = await pickList(truth.lists, lists, die).catch(() => ({ reason: MAGIC_REASON.failed, list: undefined, thrown: undefined }));
      if (list?.caption) truth = { ...truth, label: list.caption };
      if (thrown) audit.push({ where, ...thrown, cite: lists?.classicType?.cite ?? null, magic: true, pick: true, caption: list?.caption ?? list?.key });
      start = list ? { ok: true, id: list.id } : { ok: false, reason };
    } else starts.set(memo, start);
    if (!start.ok) { keep(start.reason); continue; }

    let result;
    try {
      result = await roll({ from: start.id, style, ...(armsSetting ? { armsSetting } : {}) });
    } catch {
      result = null;
    }
    audit.push(...auditRows(result, where, result?.ok && result.item ? { text: kindNamed(result.item.text ?? "", result.item.armsType) } : null));
    const last = audit.at(-1);
    if (result?.contents && last) last.contents = result.contents;
    if (!result?.ok) { keep(result?.reason ?? MAGIC_REASON.failed); continue; }
    const item = result.item;
    if (!item || item.flag || typeof item.text !== "string" || !item.text.trim()) { keep(MAGIC_REASON.noItem); continue; }

    let found = null;
    if (typeof item.uuid === "string" && item.uuid) {
      try {
        found = await resolve?.(item.uuid, item);
      } catch {
        found = null;
      }
    }
    let apparent = null;
    try {
      apparent = apparentOf(item, { bases, masterwork });
    } catch {
      apparent = null;
    }
    const worn = (/** @type {Truth} */ t) => (apparent && !t.coin ? normalizeTruth({ ...t, apparent }) : t);
    const deal = (/** @type {Written | undefined} */ own) => {
      if (Array.isArray(found) && found.length) out.push(...found.map((t, i) => (isMagicPart(t, i) ? worn(unknownTruth(i === 0 && own ? inscribed(t, own) : t, truth)) : t)));
      else out.push(worn(normalizeTruth({ pool: POOL.magic, label: item.text.trim(), magical: true, detected: false, mask: passesFor({}, truth) })));
    };
    const first = out.length;
    const { contents } = result;
    if (contents) {
      for (const at of contents.parts.keys()) deal(write?.(contents, at));
    } else deal(undefined);
    const lead = out[first];
    if (lead) out[first] = asRolled(lead, item);
  }
  return { truths: out, errors, audit };
}
