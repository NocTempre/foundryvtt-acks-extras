/* global game, foundry, fromUuid, fromUuidSync, Item, RollTable, Folder, console */
/**
 * Template packages: a class's printed starting templates materialized as
 * repairable documents on the class's own shelf.
 *
 * Each printed row becomes a core `bundle` Item holding uuid links to real
 * documents: the abilities it grants (shared links, or specialized copies), its
 * gear, its spells and its coin. Gear that names its base plainly links the
 * base itself; gear that adds a printed descriptor or price links a description
 * (`descriptorData`: a variation naming the base it stands for) that is minted
 * once and shared by every class printing it, and arrives as a copy of the base
 * with that variation inside (`describedGoods`, lib/bundles.mjs). The class's
 * RollTable links the bundles by their bands; `starting-templates.mjs` reads them.
 *
 * A package lands beside its class: a class held on one of the library's
 * shelves writes its bundles and table to that line's Item and RollTable
 * shelves, filed `Class Templates / <Class>` (the table under `Class
 * Templates`); a class in the sidebar keeps them in the sidebar, out of Remove
 * Imports' reach. The shared descriptions and copies are minted on the same side,
 * under `Class Templates / Shared`, and reused by any class on that side. See
 * docs/classes/DECISIONS.md, "a package lands beside its class" and "A kit's
 * printed wording is a variation in the library's item".
 *
 * Ownership: the table keeps the band; the bundle owns the name, the class
 * option it belongs to and what the package contains; each linked item owns what
 * one piece of gear is. A printed cell nothing answers waits on the bundle under
 * its printed name, and `fillTemplates` puts a document behind it once the
 * library holds one.
 *
 * Identity of a bundle and a table lives on the document
 * (`flags["acks-extras"].templatePart`: `{classUuid, classKey, kind, band?}`). A shared
 * part carries `{kind, key}` instead, where the key (`sharedPartKey`) names
 * what it is and no class; a description adds the `base` it stands for and the
 * `cost` its cell printed. Documents this file creates carry an
 * `asImported` snapshot; a pass that would replace one compares the live
 * document against it first, and an edited document is skipped and reported.
 */
import { takeKeptId, underKeptId } from "../lib/kept-ids.mjs";
import { MODULE_ID, LANG_PREFIX, FLAG_STARTING_TEMPLATE, FLAG_TEMPLATE_PART } from "./constants.mjs";
import { findByRef, templatePartOf as partOf } from "./registry.mjs";
import { admitsSpell, rankedCopies, refOf, spellLanes, studiedLists } from "./grants.mjs";
import { ITEM_TYPE, SELECTION_VOCAB_SET, SLOT, nameVariants, selectionLabel, selectionVocabFor, singularsOf } from "../lib/vocab.mjs";
import { libraryItems, libraryDocs, libraryPacks, loadLibrary, cookbookId, pickCarrier, isLibraryPack, lineOfPack, openPacks } from "../lib/library.mjs";
import { ensureLibraryPack, ensureFolderIn } from "../lib/library-target.mjs";
import { equipmentClass, isUnidentifiedWeapon } from "../equipment/profiles.mjs";
import { isOffer } from "./pending-choices.mjs";
import { templateDie } from "./chargen-values.mjs";
import { classesSets } from "./rules.mjs";
import { foldName, plainNameMatch } from "../lib/name-match.mjs";
import { stripForCopy } from "../lib/doc-copy.mjs";
import { titleCaseHeading } from "../lib/printed-words.mjs";
import { unitsOfCount, wearableSlotsOf } from "../lib/item-model.mjs";
import { describedCopy, describedGoods } from "../lib/bundles.mjs";
import { handsOf } from "../equipment/weapon-sets.mjs";
import { COIN_NAMES, filled, flagOf, freePlace, kitOf, kitUpdate, readTemplates, placedAt, withRow } from "./starting-templates.mjs";
import { VARIATION_TYPE } from "../lib/constants.mjs";
import { DESCRIPTOR_KEY } from "../lib/storage-logic.mjs";

const fold = foldName;

/**
 * The shelves building a package reads whole before its first
 * library read: the parts and bases are Items, and the class table is looked
 * up among the roll tables. Nothing loads a shelf on a read, so each entry
 * point that reads them loads them first; one that reads only Items
 * (`findSource`, `resolveBaseDoc`) loads `SOURCE_SHELVES`.
 */
const PACKAGE_SHELVES = ["Item", "RollTable"];

/** The shelves a source or base lookup reads whole: Items only. */
const SOURCE_SHELVES = ["Item"];

/** Flag key (under `flags["acks-extras"]`) naming what a document is a part of; defined in `constants.mjs`. */
export const TEMPLATE_PART = FLAG_TEMPLATE_PART;

/** The sheet a starting template opens in, as Foundry names a registered one. */
export const TEMPLATE_SHEET = `${MODULE_ID}.StartingTemplateSheet`;

const loc = (key, data) => game.i18n?.format?.(`${LANG_PREFIX}.${key}`, data) ?? null;

/* ------------------------------------------------------------------ */
/*  Pure resolution helpers (Foundry-free, tested offline)             */
/* ------------------------------------------------------------------ */

/**
 * What one template equipment entry is called, in title case.
 *
 * The count lives on the quantity field, never as a numeral or a "pair of" in
 * the name (RR p. 46). The page that lists a package and the grant that materializes it
 * both read this rule.
 */
export function templateItemName(entry) {
  const printed = String(entry.name ?? "");
  return titleCaseHeading(entry.qty > 1 ? printed.replace(/^(?:\d+|pair of|brace of \d+)\s+/iu, "") : printed);
}

/**
 * Is a template entry just its base: named plainly, at no price other than the
 * base's? Such an entry links the base itself (the quantity rides the bundle
 * row); anything else is the base under a description.
 */
export function isPlainBase(entry, base) {
  if (!entry || !base) return false;
  if (!plainNameMatch(templateItemName(entry), base.name)) return false;
  return !(entry.cost > 0) || Number(entry.cost) === Number(base.system?.cost);
}

/** Where a descriptor's head noun ends: a mark, or the word that opens what qualifies it. */
const HEAD_END = /\s*[,(]|\s+(?:of|with|in|for|and|from|made)\s/iu;
/** Letters a base's name needs before it is looked for in a descriptor. */
const NAME_MIN = 3;

/**
 * What one unit of a printed kit entry is called, the name its description
 * carries. An entry that counts several prints its noun plural and each unit
 * takes the singular: the base's own name where the wording holds its plural,
 * else the word its head ends in. A base named in the plural (a week's rations)
 * keeps the print as it stands.
 * @param {object} entry a template equipment entry
 * @param {string} [baseName]
 * @returns {string}
 */
export function describedName(entry, baseName = "") {
  const printed = templateItemName(entry);
  if ((Number(entry.qty) || 1) <= 1 || /[^s]s\b/i.test(baseName)) return printed;
  const tails = nameVariants(baseName).map(fold).filter((f) => f.length >= NAME_MIN);
  for (const { 0: word, index } of printed.matchAll(/[\p{L}'’-]+/gu)) {
    const form = singularsOf(word).slice(1).find((one) => tails.some((t) => fold(printed.slice(0, index) + one).endsWith(t)));
    if (form) return printed.slice(0, index) + form + printed.slice(index + word.length);
  }
  const end = printed.search(HEAD_END);
  const head = end < 0 ? printed : printed.slice(0, end);
  return (/(?:[^aeiou]e|[^eius])s$/iu.test(head) ? head.slice(0, -1) : head) + (end < 0 ? "" : printed.slice(end));
}

/**
 * A pick of an ability, folded from the words the copy's name writes it with.
 * @param {{flags?: PartDoc["flags"]}} ability the definition, or a copy of it
 * @param {string} pick
 * @returns {string}
 */
const pickKey = (ability, pick) => {
  const { extras } = /** @type {{extras?: {category?: string}}} */ (ability.flags?.[MODULE_ID] ?? {});
  return fold(selectionLabel(selectionVocabFor(ability, extras?.category), pick));
};

/**
 * The key naming one shared kit part, stored on the part's flag and looked up
 * across the library so no class mints a second copy.
 *
 * Gear: where it came from (the base's own ref, else `root:<type>` for an item
 * built from the equipment root's classification), what one unit is called
 * (`describedName`, so two counts of one item share a part) and the printed price. An ability copy: the definition and the pick as
 * the copy's name writes it, so two spellings of one pick share a part. A spell copy: the definition it was copied from.
 * @param {object} parts
 * @param {"gear"|"ability"|"spell"} parts.kind
 * @param {object} [parts.entry] the template entry (gear)
 * @param {object} [parts.base] the gear's base document, when there is one
 * @param {string} [parts.rootType] the item type, for gear with no base
 * @param {object} [parts.source] the definition an ability or spell copies
 * @param {string} [parts.selection] the printed selection of an ability copy
 */
export function sharedPartKey({ kind, entry = null, base = null, rootType = "", source = null, selection = "" }) {
  if (kind === "gear") {
    const origin = base ? refOf(base) : `root:${rootType}`;
    return ["gear", origin, fold(describedName(entry, base?.name)), entry?.cost > 0 ? String(entry.cost) : ""].join("|");
  }
  if (kind === "ability") return ["ability", refOf(source), pickKey(source, selection)].join("|");
  if (kind === "spell") return ["spell", refOf(source)].join("|");
  return "";
}

/**
 * What one kit entry becomes: `link` (a plain entry whose base the library
 * holds: the base itself), `reuse` (a shared part already minted under this
 * key, found in the `existing` key-to-uuid map), or `mint` (nothing answers,
 * so the caller creates the part under this key).
 * @returns {{action: "link", doc: object}|{action: "reuse", uuid: string, key: string}|{action: "mint", key: string}}
 */
export function planKitEntry({ entry, base = null, linkable = false, existing = null, key = "" }) {
  if (base && linkable && isPlainBase(entry, base)) return { action: "link", doc: base };
  const uuid = key ? existing?.get(key) : null;
  if (uuid) return { action: "reuse", uuid, key };
  return { action: "mint", key };
}

/* ------------------------------------------------------------------ */
/*  Resolution — the world first, then the compendia                   */
/* ------------------------------------------------------------------ */

/** The three item types a piece of starting gear can be. */
const GEAR_TYPES = [ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item];

/** Index fields every pack lookup needs: the type, the importer's stamp, and
 *  this module's own part stamp, so a row says whether it is a part or an import. */
const INDEX_FIELDS = ["type", `flags.${MODULE_ID}.cookbook.id`, `flags.${MODULE_ID}.cookbook.merged`, `flags.${MODULE_ID}.${TEMPLATE_PART}`];

/** One pack's index, or null when it cannot be read (never fatal). */
async function packIndex(pack) {
  return pack.getIndex({ fields: INDEX_FIELDS }).catch((err) => {
    console.warn(`${MODULE_ID} | template packages: index of ${pack.metadata.id} unreadable`, err);
    return null;
  });
}

/**
 * The imports held in packs, and nothing else: a world-level Item pack whose
 * index carries the importer's stamp. Module- and system-level packs are never
 * read. See docs/classes/DECISIONS.md, "a package resolves through the
 * IMPORTS, and mints what it cannot find".
 */
async function importPacks() {
  const out = [];
  for (const pack of openPacks("Item")) {
    if (pack.metadata?.packageType !== "world") continue;
    const index = await packIndex(pack);
    if (!index) continue;
    const rows = [...index];
    if (!rows.some((r) => cookbookId(r))) continue;
    out.push({ pack, rows });
  }
  return out;
}

/**
 * Find a definition among the imports: by the importer's cookbook stamp
 * first, then by exact folded name among the wanted types. `findByRef` reads
 * only `game.items`, so a world importing into packs resolves through this.
 */
async function findInPacks({ ref = "", name = "", types = [] }) {
  const wanted = fold(name);
  for (const { pack, rows } of await importPacks()) {
    let row = pickCarrier(rows, ref);
    if (!row && wanted) {
      row = rows.find((r) => (!types.length || types.includes(r.type)) && fold(r.name) === wanted);
    }
    if (!row) continue;
    const doc = await pack.getDocument(row._id).catch(() => null);
    if (doc) return doc;
  }
  return null;
}

/**
 * The document a template entry names, and whether a package may LINK it.
 *
 * `linkable: true` means the caller may point at it — a document the sidebar
 * or one of the library's own shelves holds. A document in any other
 * compendium is copied onto the class's shelf instead.
 *
 * Read off the document (`doc.pack`), never assumed from which search found it.
 *
 * @param {object} [options]
 * @returns {Promise<{doc: object|null, linkable: boolean}>}
 */
export async function findSource({ ref = "", name = "", types = [] } = {}) {
  const found = (doc) => ({ doc, linkable: !doc.pack || isLibraryPack(doc.pack) });
  await loadLibrary(SOURCE_SHELVES);
  if (ref) {
    const byRef = findByRef(ref);
    if (byRef) return found(byRef);
  }
  const wanted = fold(name);
  if (wanted) {
    const byName = libraryItems().find((i) => (!types.length || types.includes(i.type)) && fold(i.name) === wanted);
    if (byName) return found(byName);
  }
  // The pack INDEX, for a library this session has not instantiated: the
  // searches above see only loaded documents.
  const indexed = await findInPacks({ ref, name, types });
  return indexed ? found(indexed) : { doc: null, linkable: false };
}

/**
 * Resolve a template item entry to its BASE world item (null = no base): by
 * the ref it states, else by its whole name. A name is never searched for
 * another inside it.
 *
 * A base is something the world imported or a Judge made, never a document
 * this feature minted.
 */
export function resolveBase(entry) {
  const eligible = (i) => GEAR_TYPES.includes(i.type) && !partOf(i);
  if (entry.ref) {
    if (entry.ref.startsWith("name:")) {
      const name = entry.ref.slice(5);
      return libraryItems().find((i) => eligible(i) && i.name.toLowerCase() === name.toLowerCase()) ?? null;
    }
    const doc = findByRef(entry.ref);
    if (doc) return doc;
  }
  return libraryItems().find((i) => eligible(i) && plainNameMatch(templateItemName(entry), i.name)) ?? null;
}

/**
 * The base a piece of gear is an instance of — the world's own imported gear
 * first, else the imports held in a pack, by the same two keys over its
 * index. The system's shipped equipment is never a base; see `importPacks`.
 * @param {object} entry a template equipment entry
 * @returns {Promise<object | null>}
 */
export async function resolveBaseDoc(entry) {
  await loadLibrary(SOURCE_SHELVES);
  const world = resolveBase(entry);
  if (world) return world;
  for (const { pack, rows } of await importPacks()) {
    // The same exclusion `resolveBase` applies: a part is never a base.
    const imports = rows.filter((r) => !partOf(r));
    let row = pickCarrier(imports, entry.ref);
    if (!row) row = imports.find((r) => GEAR_TYPES.includes(r.type) && plainNameMatch(templateItemName(entry), r.name));
    if (!row) continue;
    const doc = await pack.getDocument(row._id).catch(() => null);
    if (doc) return doc;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Payload builders                                                   */
/* ------------------------------------------------------------------ */

/**
 * The description one kit entry adds to its base: a variation item that moves
 * no figure, named as one unit is printed. Its part stamp names the base it
 * stands for and the price the cell printed, which `describedGoods` reads.
 * @param {object} entry
 * @param {Item} base
 * @param {{linkable?: boolean}} [options] false where no library read finds the base by its ref
 * @returns {{name: string, type: string, img: string, system: object, flags: object}}
 */
export function descriptorData(entry, base, { linkable = true } = {}) {
  return {
    name: describedName(entry, base.name),
    type: VARIATION_TYPE,
    img: base.img,
    system: { key: DESCRIPTOR_KEY, kind: "appearance" },
    flags: {
      [MODULE_ID]: {
        [TEMPLATE_PART]: {
          kind: "gear",
          key: sharedPartKey({ kind: "gear", entry, base }),
          base: linkable ? refOf(base) : `uuid:${base.uuid}`,
          ...(entry.cost > 0 ? { cost: entry.cost } : {}),
        },
      },
    },
  };
}

/**
 * Build the payload for one template equipment entry. Resolution ladder: the
 * entry's ref or whole name finds a base (a copy of it, at the printed price,
 * with the description that goes inside it), else the equipment root's strict
 * name classification (a typed item built from its stats), else a bare named
 * `item`.
 *
 * `options.base` is a base the caller already resolved (null: none answers);
 * left out, it is resolved here. `variations` is empty where the entry prints
 * nothing but the base's name.
 * @returns {Promise<{data: object, variations: object[], resolution: "base"|"root"|"bare"}>}
 */
export async function buildGearData(entry, { base: given } = {}) {
  const base = given !== undefined ? given : await resolveBaseDoc(entry);
  if (base) {
    const { data, variations } = describedCopy(base, descriptorData(entry, base));
    foundry.utils.setProperty(data, "system.quantity", unitsOfCount(entry.qty, data));
    return { data, variations, resolution: "base" };
  }
  const name = templateItemName(entry);
  const klass = equipmentClass(entry.name) ?? equipmentClass(name);
  // The cell's price is kept even when no base answers for the item.
  const priced = entry.cost > 0 ? { cost: entry.cost } : {};
  if (klass) {
    const system =
      klass.type === ITEM_TYPE.weapon
        ? {
            damage: klass.damage || "", // no die stated stays blank; the first attack asks for one
            melee: klass.melee ?? true,
            missile: klass.missile ?? false,
            bonus: 0,
            ...priced,
          }
        : { quantity: entry.qty || 1, ...priced };
    return { data: { name, type: klass.type, system }, variations: [], resolution: "root" };
  }
  return {
    data: { name, type: ITEM_TYPE.item, system: { quantity: entry.qty || 1, ...priced } },
    variations: [],
    resolution: "bare",
  };
}

/** A copy of a source document, stripped of what belongs to the original. */
function copyOf(source) {
  return stripForCopy(source.toObject());
}

/**
 * Build the specialized ability copy a template entry with a printed
 * selection needs (RR p. 25): the source's
 * data with the selection written where every consumer reads it and stamped
 * `grantedFrom`, so `ownsRef` recognises the copy against the base ref.
 * Null when the entry has no selection, or when neither the passed source nor
 * the entry's ref resolves.
 */
export function buildProfData(entry, sourceDoc = null) {
  if (!entry.selection) return null;
  const source = sourceDoc ?? (entry.ref ? findByRef(entry.ref) : null);
  if (!source) return null;
  const [data] = rankedCopies(source, { selection: entry.selection, ref: entry.ref || refOf(source) });
  return stripForCopy(data);
}

/* ------------------------------------------------------------------ */
/*  Materializing                                                      */
/* ------------------------------------------------------------------ */

/**
 * Has a document this module created been edited by hand since? Compared
 * against its `asImported` snapshot — the payload fields set at creation.
 * A document with no snapshot is treated as edited: it is someone's work.
 */
export function editedSinceImport(doc) {
  const snapshot = doc?.flags?.[MODULE_ID]?.asImported;
  if (!snapshot) return true;
  const plain = doc.toObject();
  const live = foundry.utils.filterObject({ ...plain, kit: plain.flags?.[MODULE_ID]?.[FLAG_STARTING_TEMPLATE] }, snapshot);
  return !(foundry.utils.equals ?? foundry.utils.objectsEqual)(live, snapshot);
}

/** The comparable creation snapshot for a payload: name, type, the system
 *  fields it set and what a starting template holds beside them (`kit`) — the
 *  surface a Judge's repair would touch. */
const snapshotOf = (data) => {
  const kit = data.flags?.[MODULE_ID]?.[FLAG_STARTING_TEMPLATE];
  return foundry.utils.deepClone({ name: data.name, type: data.type, system: data.system ?? {}, ...(kit ? { kit } : {}) });
};

/**
 * The shelves a class's package is written to: the caller's, else the library
 * shelves of the line the class itself sits on, else none — a Judge's own
 * sidebar class keeps its parts in the sidebar. A shelf the line lacks yet
 * (a RollTable pack for a line that has only imported Items) is opened here.
 * @returns {Promise<{items: string|null, tables: string|null}>} pack
 *   collection ids, null for the sidebar
 */
async function shelvesFor(classItem, { pack = null, tablePack = null } = {}) {
  const shelved = isLibraryPack(classItem?.pack);
  const line = shelved ? lineOfPack(classItem.pack) : null;
  const open = async (type) => (shelved ? ((await ensureLibraryPack(type, line))?.collection ?? null) : null);
  return { items: pack ?? (await open("Item")), tables: tablePack ?? (await open("RollTable")) };
}

/** The root every package folder hangs from, in the reader's language. */
const templatesRootName = () => game.i18n?.localize?.(`${LANG_PREFIX}.templates.folder`) ?? "Class Templates";

/** The folder shared kit parts are minted in, in the reader's language. */
const sharedFolderName = () => game.i18n?.localize?.(`${LANG_PREFIX}.templates.sharedFolder`) ?? "Shared";

/**
 * Where packages land when no caller supplies a folder (the sheet's own
 * build): `Class Templates / <leaf>` — the class's name for its bundles, the
 * shared folder's for shared parts — on the shelf the parts are written to,
 * inside the pack when there is one, else in the sidebar. The importer passes
 * its own cookbook folders and never reaches this.
 */
async function defaultFolder(leafName, packId = null) {
  const pack = packId ? game.packs?.get(packId) : null;
  return (await ensureFolderIn(pack, "Item", [templatesRootName(), leafName]).catch(() => null))?.id ?? null;
}

/**
 * A document a template links or is, as the shelves hold it.
 * @typedef {object} PartDoc
 * @property {string} id
 * @property {string} uuid
 * @property {string} type
 * @property {{itemList?: {uuid: string}[]}} system
 * @property {Record<string, {templatePart?: {kind: string, key?: string}, extras?: {selections?: string[], category?: string}}|undefined>} flags
 */

/**
 * The key a shared part on a shelf answers to, as `sharedPartKey` makes it now: an ability's pick by its label, and a
 * gear description's base by the good that holds it today, which may have taken in the one the key names.
 * @param {PartDoc} doc
 * @returns {string}
 */
function heldKeyOf(doc) {
  const { templatePart, extras } = doc.flags[MODULE_ID] ?? {};
  const key = templatePart?.key ?? "";
  if (templatePart?.kind === "gear") {
    const [kind, origin = "", ...rest] = key.split("|");
    const base = /^(?:root|uuid):/u.test(origin) ? null : findByRef(origin, null);
    return base ? [kind, refOf(base), ...rest].join("|") : key;
  }
  if (templatePart?.kind !== "ability") return key;
  const at = key.lastIndexOf("|") + 1;
  const printed = key.slice(at);
  // The key has no word breaks; the pick the copy stores has them, unless a Judge changed it.
  return `${key.slice(0, at)}${pickKey(doc, extras?.selections?.find((pick) => fold(pick) === printed) ?? printed)}`;
}

/** The kinds of part every template that prints one shares. */
const SHARED_KINDS = new Set(["ability", "gear", "spell"]);

/** Every item a document links, by id: in a field, a flag or its text, and not where it only says what it was copied from. */
const linkedItems = (/** @type {{toObject: () => object}} */ doc) =>
  [...JSON.stringify(doc.toObject(), (key, /** @type {unknown} */ value) => (key === "_stats" ? undefined : value)).matchAll(/Item\.(?<id>\w{16})/gu)].map(({ groups }) => groups?.["id"]);

/**
 * The shared parts a repair takes with its templates: those nothing that stays links, and nobody edited. Each comes with
 * the key the one made in its place is told by (`takeKeptId`).
 * @param {PartDoc[]} items the items the shelves hold
 * @param {{toObject: () => object}[]} staying every document the repair leaves
 * @returns {Promise<{doc: PartDoc, key: string}[]>}
 */
export async function sharedPartsLeft(items, staying) {
  await SELECTION_VOCAB_SET.load();
  const linked = new Set(staying.flatMap((doc) => linkedItems(doc)));
  return items.flatMap((doc) => {
    const part = doc.flags[MODULE_ID]?.templatePart;
    const spare = part?.key && SHARED_KINDS.has(part.kind) && !linked.has(doc.id) && !editedSinceImport(doc);
    return spare ? [{ doc, key: heldKeyOf(doc) }] : [];
  });
}

/**
 * The shared kit parts already minted on one side of Remove Imports, as a
 * key-to-uuid map: the library's shelves (`onShelf`, every line) or the
 * sidebar. A shelf not yet loaded answers `libraryItems` with less than it
 * holds, so the shelves' indexes are read too. Only a part carrying a `key`
 * is admitted; a part an earlier build stamped with a class is never shared.
 */
async function sharedPartKeys(onShelf) {
  const keys = new Map();
  const note = (part, uuid) => {
    if (part?.key && !keys.has(part.key)) keys.set(part.key, uuid);
  };
  for (const doc of libraryItems()) {
    const part = partOf(doc);
    if (!part?.key) continue;
    if (doc.pack ? onShelf && isLibraryPack(doc.pack) : !onShelf) note({ key: heldKeyOf(doc) }, doc.uuid);
  }
  if (onShelf) {
    for (const pack of libraryPacks("Item")) {
      for (const row of (await packIndex(pack)) ?? []) {
        note(partOf(row), row.uuid ?? `Compendium.${pack.collection}.Item.${row._id}`);
      }
    }
  }
  return keys;
}

/** The table's folder when no caller supplies one: the `Class Templates` root
 *  of the table shelf; a table written to the sidebar stays unfiled. */
async function defaultTableFolder(packId = null) {
  const pack = packId ? game.packs?.get(packId) : null;
  if (!pack) return null;
  return (await ensureFolderIn(pack, "RollTable", [templatesRootName()]).catch(() => null))?.id ?? null;
}

/** Stamp identity, snapshot and the caller's opaque flags onto a payload. */
function stampPart(data, part, stamp) {
  data.flags = foundry.utils.mergeObject(data.flags ?? {}, {
    [MODULE_ID]: { [TEMPLATE_PART]: part, asImported: snapshotOf(data) },
    ...(stamp ?? {}),
  });
  return data;
}

/**
 * Whether this seat may build a class's packages, by what the build writes.
 * Foundry tests Item creation against the ITEM_CREATE permission, and the
 * class's own update against ownership of it, so a class in the world is built
 * on those two. A write to a compendium shelf is the role's (a pack's manage
 * test), as are the Folder and RollTable the build also makes (Foundry tests
 * their creation against the Assistant role, which no permission grants).
 * @param {Item} classItem
 * @param {{pack?: string|null, tablePack?: string|null}} [options] the shelves a caller writes to
 * @returns {boolean}
 */
export function canBuildTemplates(classItem, { pack = null, tablePack = null } = {}) {
  if (pack || tablePack || isLibraryPack(classItem?.pack)) return !!game.user?.isGM;
  return !!game.user?.can?.("ITEM_CREATE") && !!classItem?.isOwner;
}

/**
 * The places a thing may start worn at, the likeliest first: a kit description
 * answers for the item it stands for, and a weapon is held, never hung.
 * @param {Item} doc
 * @returns {Promise<string[]>}
 */
export async function placesOf(doc) {
  if (!GEAR_TYPES.includes(doc?.type) && doc?.type !== VARIATION_TYPE) return [];
  return wearableSlotsOf((await describedGoods(doc))?.data ?? doc).map((slot) => (slot === SLOT.bothHands ? SLOT.mainHand : slot));
}

/**
 * Whether a thing needs both hands.
 * @param {Item} doc
 * @returns {Promise<boolean>}
 */
export async function isTwoHanded(doc) {
  const data = (await describedGoods(doc))?.data ?? doc;
  return data?.type === ITEM_TYPE.weapon && handsOf(data).both;
}

/**
 * Put each thing at its own place, in the order the template lists them. The
 * second thing for a place stays carried: one weapon in the main hand, and
 * nothing in the off hand beside one that needs both.
 * @param {import("./starting-templates.mjs").KitState} state
 * @param {Item[]} docs
 */
async function dressed(state, docs) {
  let out = state;
  const both = [];
  for (const doc of new Set(docs)) {
    const places = await placesOf(doc);
    const weapon = places[0] === SLOT.mainHand;
    const slot = freePlace(out, weapon ? places.slice(0, 1) : places);
    const wide = weapon && (await isTwoHanded(doc));
    const clash = slot === SLOT.offHand ? both.length > 0 : wide && out.worn.some(({ at }) => at === SLOT.offHand);
    if (!slot || clash) continue;
    out = placedAt(out, doc.uuid, slot);
    if (wide) both.push(doc);
  }
  return out;
}

/** How the printed cells of one row read as entries: its abilities, gear, spells and coin. The proficiencies the class's assumed Intellect bonus pays for, the last ones, are marked (RR p. 23); `markBonusSpells` marks the spells. */
function printedEntries(row, assumed) {
  const abilities = row.abilities ?? [];
  const coins = Object.entries(COIN_NAMES).filter(([key]) => Number(row[key]) > 0);
  /** @type {Map<string, number>} */
  const held = new Map();
  // A proficiency listed again one rank higher names the rank it reaches, not that many more.
  const ranks = abilities.map(({ name = "", ref = "", selection = "", rank = 1 }) => {
    const key = `${ref || name.trim().toLowerCase()} ${selection}`;
    const before = held.get(key) ?? 0;
    const gained = before > 0 && rank === before + 1 ? 1 : Math.max(1, rank || 1);
    held.set(key, before + gained);
    return gained;
  });
  return [
    ...abilities.map((entry, i) => ({ entry, kind: "ability", qty: ranks[i], extra: i >= abilities.length - assumed })),
    ...(row.items ?? []).map((entry) => ({ entry, kind: "gear", qty: entry.qty || 1, extra: false })),
    ...(row.spells ?? []).map((entry) => ({ entry, kind: "spell", qty: 1, extra: false })),
    ...coins.map(([key, name]) => ({ entry: { name: name.replace(/^\w/, (c) => c.toUpperCase()) }, kind: "coin", qty: Number(row[key]), extra: false })),
  ];
}

/**
 * Mark the spells the assumed Intellect bonus pays for: of each list the class studies, those after its first (RR p. 23).
 * A spell on several lists, or that no document stands for yet, counts for the first of them not yet at its share.
 * @param {Item} classItem
 * @param {{kind: string, entry: {choice?: {list?: string}}, doc?: Item, extra: boolean}[]} plans one row's entries, their documents found
 * @param {number} assumed
 */
function markBonusSpells(classItem, plans, assumed) {
  const spells = plans.filter(({ kind }) => kind === "spell");
  const lists = spellLanes(classItem, { casting: studiedLists(classItem.system) }).map((lane) => ({ lane, count: 0 }));
  if (lists.length === 0) lists.push({ lane: null, count: 0 });
  const share = Math.ceil(spells.length / lists.length);
  for (const plan of spells) {
    const { doc } = plan;
    const wanted = plan.entry.choice?.list;
    const on = lists.filter(({ lane }) => lane && (doc ? admitsSpell([lane], doc) : wanted && lane.tradition.key === wanted));
    const open = on.length ? on : lists;
    const list = open.find(({ count }) => count < share) ?? open[0];
    plan.extra = list.count > 0 && list.count <= assumed;
    list.count++;
  }
}

/** An entry no document stands for, as the bundle keeps it. */
const waitingRow = ({ entry, kind, qty, extra }) => ({
  kind,
  name: entry.name ?? "",
  qty,
  ...(entry.ref ? { ref: entry.ref } : {}),
  ...(entry.selection ? { selection: entry.selection } : {}),
  ...(entry.cost > 0 ? { cost: entry.cost } : {}),
  ...(extra ? { extra } : {}),
  ...(isOffer(entry) ? { offer: true, choice: foundry.utils.deepClone(entry.choice ?? {}) } : {}),
});

/** A report of a build, nothing done yet. */
const blankReport = () => ({ created: [], relinked: [], skippedEdited: [], unresolved: [], unidentified: [], tableLeft: false });

/** The class key a part is stamped with. */
const classKeyOf = (classItem) => classItem.system.key || fold(classItem.name);

/** Whether a document's part stamp names this class. */
const partOfClass = (classItem) => (doc) => {
  const part = partOf(doc);
  return part && (part.classUuid === classItem.uuid || part.classKey === classKeyOf(classItem));
};

/**
 * What finds or makes the documents behind printed entries on one side of
 * Remove Imports: `plan(kind, entry)` resolves one, `writeRow(plans)` creates
 * what a row's plans still lack.
 */
function partWriter(report, { shelves, sharedFolder, stamp }) {
  const itemOpts = shelves.items ? { pack: shelves.items } : {};

  // Shared parts are read on the side they are written to: a part on a shelf
  // survives a class on a shelf, a sidebar part a sidebar class, and Remove
  // Imports takes only the shelves. Built on first need, kept current by
  // `writeRow`.
  let sharedKeys = null;
  let sharedKeysLoad = null;
  const heldKeys = () =>
    (sharedKeysLoad ??= sharedPartKeys(!!shelves.items).then((keys) => {
      sharedKeys = keys;
      return keys;
    }));
  let sharedShelf = null;
  const sharedHome = () => (sharedShelf ??= Promise.resolve(sharedFolder ?? defaultFolder(sharedFolderName(), shelves.items)));

  /**
   * The outcome of `planKitEntry` as a plan: a `reuse` becomes the document its
   * uuid names, and a uuid that no longer resolves is dropped and falls to a
   * mint.
   */
  const settle = async (outcome) => {
    if (outcome.action === "link") return { doc: outcome.doc };
    if (outcome.action === "reuse") {
      const doc = await fromUuid(outcome.uuid).catch(() => null);
      if (doc) return { doc };
      (await heldKeys()).delete(outcome.key);
    }
    return { key: outcome.key };
  };

  /**
   * The gear document for one entry: its base when the entry names it plainly,
   * else the shared description of it, minted on first need; with no base, a
   * shared item built from the equipment root's classification.
   *
   * An entry nothing can answer for yields no document; it waits on
   * the bundle, printed.
   */
  const planGear = async (entry) => {
    const base = await resolveBaseDoc(entry);
    const linkable = !!base && (!base.pack || isLibraryPack(base.pack));
    const built = await buildGearData(entry, { base });
    if (built.resolution === "bare") {
      report.unresolved.push(entry.name);
      return {};
    }
    const data = base ? descriptorData(entry, base, { linkable }) : built.data;
    const key = sharedPartKey({ kind: "gear", entry, base, rootType: built.data.type });
    const plan = await settle(planKitEntry({ entry, base, linkable, existing: await heldKeys(), key }));
    if (plan.doc) return plan;
    // A weapon that resolved to a document but not to a weapon-table row is
    // reported here, where the descriptor and the base are both in hand.
    if (isUnidentifiedWeapon(built.data)) report.unidentified.push(templateItemName(entry));
    if (!base) {
      data.name = describedName(entry);
      foundry.utils.setProperty(data, "system.quantity", 1);
    }
    stampPart(data, partOf(data) ?? { kind: "gear", key }, stamp);
    return { data, key };
  };

  /**
   * The document one printed proficiency entry becomes.
   *
   * A definition that already exists is linked, wherever it lives: one shared
   * document, no second copy of an ability the GM imported.
   *
   * A printed selection becomes its own copy (JJ p. 450), since writing it onto
   * the shared definition would specialize it for everybody.
   *
   * A name nothing defines yields no document; the entry waits on
   * the bundle, printed.
   */
  const planAbility = async (entry) => {
    const { doc: source } = await findSource({
      ref: entry.ref,
      name: entry.name,
      types: [ITEM_TYPE.ability],
    });
    if (!source) {
      report.unresolved.push(entry.name || entry.ref);
      return {};
    }
    if (!entry.selection) return { doc: source };
    const key = sharedPartKey({ kind: "ability", source, selection: entry.selection });
    const plan = await settle(planKitEntry({ entry, existing: await heldKeys(), key }));
    if (plan.doc) return plan;
    const data = stampPart(buildProfData(entry, source), { kind: "ability", key }, stamp);
    return { data, key };
  };

  /** The spell for one spellbook entry: linked when the library holds it,
   *  copied onto the shelf when only a foreign compendium does, null when
   *  nothing answers. */
  const planSpell = async (entry) => {
    if (entry.uuid) {
      const linked = await fromUuid(entry.uuid).catch(() => null);
      if (linked) return { doc: linked };
    }
    const f = fold(entry.name);
    const spells = libraryItems().filter((i) => i.type === ITEM_TYPE.spell);
    // The printed name whole before a looser read, so a prefix does not win by sort order.
    const exact = f ? spells.find((i) => fold(i.name) === f) : null;
    const loose = exact ?? (f.length >= 6 ? spells.find((i) => fold(i.name).includes(f)) : null);
    if (loose) return { doc: loose };
    const { doc: source, linkable } = await findSource({ name: entry.name, types: [ITEM_TYPE.spell] });
    if (!source) return {};
    if (linkable) return { doc: source };
    const key = sharedPartKey({ kind: "spell", source });
    const plan = await settle(planKitEntry({ entry, existing: await heldKeys(), key }));
    if (plan.doc) return plan;
    // A copy an earlier build made carries no key; the name still finds it.
    const legacy = libraryItems().find((i) => i.type === ITEM_TYPE.spell && fold(i.name) === fold(source.name));
    if (legacy) return { doc: legacy };
    return { data: stampPart(copyOf(source), { kind: "spell", key }, stamp), key };
  };

  /**
   * Write one row's new documents in a single call, and hand each plan its
   * document back. A batch that fails is written singly. See
   * docs/classes/DECISIONS.md, "a template row resolves everything, then writes once".
   *
   * Plans are deduplicated by shared-part key first: two entries on one row can
   * name the same thing, and deferred writes mean neither sees the other's
   * document. Every plan with data is a shared part, filed in the shared
   * folder, and each document made joins the key map, so the next row and the
   * next class find it.
   */
  const writeRow = async (plans) => {
    const pending = [];
    const byKey = new Map();
    for (const plan of plans) {
      if (!plan.data) continue;
      const seen = plan.key ? byKey.get(plan.key) : null;
      if (seen) {
        plan.shareWith = seen;
        continue;
      }
      plan.data._id = takeKeptId(plan.key)._id ?? foundry.utils.randomID();
      pending.push(plan.data);
      byKey.set(plan.key, plan);
    }
    if (!pending.length) return;
    const home = await sharedHome();
    if (home) for (const data of pending) data.folder = home;
    const made = await Item.implementation.createDocuments(pending, { ...itemOpts, keepId: true }).catch((err) => {
      console.warn(`${MODULE_ID} | template row: batched create failed, writing singly`, err);
      return null;
    });
    // Core promises no order for the documents a batch returns, so each is matched by its id.
    const madeById = made ? new Map(made.map((doc) => [doc.id, doc])) : null;
    for (const plan of plans) {
      if (!pending.includes(plan.data)) continue;
      plan.doc = madeById ? madeById.get(plan.data._id) : await Item.implementation.create(plan.data, itemOpts).catch(() => null);
      if (!plan.doc) continue;
      report.created.push(plan.doc.name);
      sharedKeys?.set(plan.key, plan.doc.uuid);
    }
    for (const plan of plans) if (plan.shareWith) plan.doc = plan.shareWith.doc;
  };

  /** A coin is the library's own document of that name, else nothing. */
  const planCoin = async (entry) => ({ doc: (await findSource({ name: entry.name, types: [ITEM_TYPE.money] })).doc });

  const planners = { ability: planAbility, gear: planGear, spell: planSpell, coin: planCoin };
  return { plan: (kind, entry) => planners[kind](entry), writeRow, itemOpts };
}

/**
 * Write a class's printed template rows as bundles, their contents as items,
 * and the RollTable that links them. The one entry an import and a repair take.
 *
 * Each gear entry, specialized ability and foreign-compendium spell
 * resolves through `planKitEntry`: a plain gear entry links its base, anything
 * else is a shared part found by its key anywhere on the class's side of
 * Remove Imports (shelf with shelf, sidebar with sidebar) or minted once, so
 * no two classes hold a copy of the same thing. What nothing answers waits on
 * the bundle under its printed name. Gear starts at its own place where that is
 * free (`dressed`).
 *
 * A bundle this class already has for a band is rewritten where nobody edited
 * it, and otherwise left as it is and reported.
 *
 * @param {Item} classItem
 * @param {object[]} rows the printed rows: `{rollMin, rollMax, name, annotation, caste, abilities, items, spells, gp, sp, enc, alt}`
 * @param {object} [options]
 * @param {object} [options.stamp] opaque flags merged onto every created
 *   document (the importer's claim); this module never invents another
 *   module's flag itself
 * @param {string} [options.folder] folder id for the bundles — inside `pack`
 *   when one is given
 * @param {string} [options.sharedFolder] folder id for the shared parts this
 *   run mints; omitted, `Class Templates / Shared` on the same shelf
 * @param {string} [options.tableFolder] folder id for the RollTable
 * @param {string} [options.pack] collection id of the Item shelf the parts
 *   are written to; omitted, the class's own shelf (`shelvesFor`)
 * @param {string} [options.tablePack] collection id of the RollTable shelf
 * @returns {Promise<{created: string[], relinked: string[], skippedEdited: string[], unresolved: string[], unidentified: string[], tableLeft: boolean}>} `tableLeft` where the seat may not create the RollTable, which stands as it was
 */
export async function materializeTemplates(classItem, rows, { stamp = null, folder = null, sharedFolder = null, tableFolder = null, pack = null, tablePack = null } = {}) {
  const report = blankReport();
  if (!canBuildTemplates(classItem, { pack, tablePack }) || !rows?.length) return report;
  await Promise.all([loadLibrary(PACKAGE_SHELVES), SELECTION_VOCAB_SET.load()]);
  const shelves = await shelvesFor(classItem, { pack, tablePack });
  const shelf = folder ?? (await defaultFolder(classItem.name, shelves.items));
  const { plan, writeRow, itemOpts } = partWriter(report, { shelves, sharedFolder, stamp });
  const mine = partOfClass(classItem);
  const held = libraryItems().filter((i) => i.type === ITEM_TYPE.bundle && mine(i) && partOf(i).kind === "bundle");
  const links = [];

  for (const row of rows) {
    const index = held.find((b) => partOf(b).band === row.rollMin);
    const old = index ? await fromUuid(index.uuid).catch(() => null) : null;
    if (old && editedSinceImport(old)) {
      report.skippedEdited.push(old.name);
      links.push({ row, doc: old });
      continue;
    }
    // Every entry on this row is resolved first and written once at the end.
    const plans = [];
    for (const one of printedEntries(row, classItem.system.templatesAssumeIntBonus ?? 0)) {
      // An offer is a question for the player, not a document.
      plans.push({ ...one, ...(isOffer(one.entry) ? {} : await plan(one.kind, one.entry)) });
    }
    await writeRow(plans);
    markBonusSpells(classItem, plans, classItem.system.templatesAssumeIntBonus ?? 0);
    let state = { ...kitOf(null), classUuid: classItem.uuid, path: row.annotation || row.caste || "" };
    for (const one of plans) {
      if (one.doc) state = withRow(state, one.doc, one);
      else if (isOffer(one.entry) || one.entry.name) state = { ...state, waiting: [...state.waiting, waitingRow(one)] };
    }
    state = await dressed(state, plans.filter(({ doc, kind }) => doc && kind === "gear").map(({ doc }) => doc));
    const noteBits = [row.enc, row.alt].filter(Boolean);
    const data = stampPart(
      {
        name: row.name,
        type: ITEM_TYPE.bundle,
        img: old?.img ?? classItem.img,
        system: { itemList: state.list, description: noteBits.length ? `<p>${noteBits.join("</p><p>")}</p>` : "" },
        flags: { core: { sheetClass: TEMPLATE_SHEET }, [MODULE_ID]: { [FLAG_STARTING_TEMPLATE]: flagOf(state) } },
      },
      { classUuid: classItem.uuid, classKey: classKeyOf(classItem), kind: "bundle", band: row.rollMin },
      stamp,
    );
    if (old) {
      await old.update(data);
      report.relinked.push(old.name);
      links.push({ row, doc: old });
      continue;
    }
    if (shelf) data.folder = shelf;
    const created = await Item.implementation.create(underKeptId(data), { ...itemOpts, keepId: true });
    if (!created) continue;
    report.created.push(created.name);
    links.push({ row, doc: created });
  }

  // The table is rebuilt only by a seat Foundry lets create one (the role); another seat's build leaves it as it stands.
  report.tableLeft = !game.user?.isGM;
  if (report.tableLeft) return report;
  const table = await syncTemplateTable(classItem, links.map(({ row, doc }) => linkResult(doc, [row.rollMin, row.rollMax])), {
    stamp,
    tableFolder: tableFolder ?? (await defaultTableFolder(shelves.tables)),
    tablePack: shelves.tables,
  });
  if (table !== classItem.system.templateTable) await classItem.update({ "system.templateTable": table });
  return report;
}

/**
 * Put documents behind the names a class's templates still wait for, where the
 * library holds them now. The document-driven half of a build: it reads the
 * bundles alone, so it runs with no book connected.
 * @param {Item} classItem
 * @param {Parameters<typeof materializeTemplates>[2]} [options] as `materializeTemplates`
 */
export async function fillTemplates(classItem, { stamp = null, sharedFolder = null, pack = null, tablePack = null } = {}) {
  const report = blankReport();
  if (!canBuildTemplates(classItem, { pack, tablePack })) return report;
  await Promise.all([loadLibrary(PACKAGE_SHELVES), SELECTION_VOCAB_SET.load()]);
  const waits = (await readTemplates(classItem)).filter(({ bundle }) => bundle?.isOwner && kitOf(bundle).waiting.some((row) => !row.offer));
  if (!waits.length) return report;
  const { plan, writeRow } = partWriter(report, { shelves: await shelvesFor(classItem, { pack, tablePack }), sharedFolder, stamp });
  for (const { bundle } of waits) {
    const untouched = !editedSinceImport(bundle);
    const { waiting } = kitOf(bundle);
    const plans = [];
    for (const row of waiting) plans.push(row.offer ? {} : await plan(row.kind, row));
    await writeRow(plans);
    let state = kitOf(bundle);
    // From the last, so the places still to fill keep their numbers.
    for (let at = plans.length - 1; at >= 0; at--) if (plans[at].doc) state = filled(state, at, plans[at].doc);
    const made = plans.filter(({ doc }) => doc).length;
    if (!made) continue;
    state = await dressed(state, plans.filter(({ doc }, at) => doc && waiting[at].kind === "gear").map(({ doc }) => doc));
    // The snapshot follows an untouched bundle, so filling it does not read as a Judge's edit.
    await bundle.update({
      ...kitUpdate(state),
      ...(untouched ? { [`flags.${MODULE_ID}.asImported.system.itemList`]: state.list, [`flags.${MODULE_ID}.asImported.kit`]: flagOf(state) } : {}),
    });
    report.relinked.push(`${bundle.name} (${made})`);
  }
  return report;
}

/** One template as its table's result states it. */
export const linkResult = (doc, range) => ({ type: "document", documentUuid: doc.uuid, name: doc.name, ...(doc.img ? { img: doc.img } : {}), range });

/**
 * Add a bundle to a class's table on the band after its last, making the table
 * where the class has none, and mark the bundle as this class's template.
 * @param {Item} classItem
 * @param {Item.Stored} bundle
 * @returns {Promise<string>} the table's uuid
 */
export async function linkTemplate(classItem, bundle) {
  const table = classItem.system.templateTable ? await fromUuid(classItem.system.templateTable).catch(() => null) : null;
  const next = Math.max(0, ...[...(table?.results ?? [])].map(({ range }) => range[1])) + 1;
  await bundle.update({ "flags.core.sheetClass": TEMPLATE_SHEET, ...kitUpdate({ ...kitOf(bundle), classUuid: classItem.uuid }) });
  const result = linkResult(bundle, [next, next]);
  if (table) {
    await table.createEmbeddedDocuments("TableResult", [result]);
    return table.uuid;
  }
  const shelves = await shelvesFor(classItem);
  const uuid = await createTable(classItem, [result], { tableFolder: await defaultTableFolder(shelves.tables), tablePack: shelves.tables });
  await classItem.update({ "system.templateTable": uuid });
  return uuid;
}

/**
 * A blank template of a class, beside the class, linked by its table.
 * @param {Item} classItem
 * @returns {Promise<Item.Stored | null>}
 */
export async function newTemplate(classItem) {
  const shelves = await shelvesFor(classItem);
  const folder = await defaultFolder(classItem.name, shelves.items);
  const name = loc("templates.newName") ?? "New template";
  const doc = /** @type {Item.Stored | undefined} */ (await Item.implementation.create({ name, type: ITEM_TYPE.bundle, img: classItem.img, ...(folder ? { folder } : {}) }, shelves.items ? { pack: shelves.items } : {}));
  if (doc) await linkTemplate(classItem, doc);
  return doc ?? null;
}

/**
 * Bring the class's template RollTable in line with its bundles, rolled with
 * the imported template die (blank with none). A table this module created that
 * holds no die takes one once it is imported. A table a Judge added bands to
 * keeps them: only the bands this class's bundles were built for are written.
 * A table this module did not create is left alone.
 * @returns {Promise<string>} the table's uuid
 */
async function syncTemplateTable(classItem, results, options) {
  if (!results.length) return classItem.system.templateTable ?? "";
  await classesSets.chargen.load();
  const mine = partOfClass(classItem);
  const uuid = classItem.system.templateTable || (libraryDocs("RollTable").find((t) => partOf(t)?.kind === "table" && mine(t))?.uuid ?? "");
  // Loaded, never read off the index: an unloaded shelf's entry lacks the results and not always the flags.
  const table = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (!table) return createTable(classItem, results, options);
  if (!partOf(table)) return table.uuid;
  const held = [...(table.results ?? [])];
  const built = new Set(results.map(({ documentUuid }) => documentUuid));
  // A link whose bundle this build made keeps the band a Judge set; one whose bundle is gone leaves.
  const kept = held.filter(({ documentUuid }) => built.has(documentUuid));
  const stale = held.filter(({ documentUuid }) => !built.has(documentUuid) && !(documentUuid && fromUuidSync(documentUuid))).map(({ id }) => id);
  const missing = results.filter(({ documentUuid }) => kept.every((r) => r.documentUuid !== documentUuid));
  if (stale.length) await table.deleteEmbeddedDocuments("TableResult", stale);
  if (missing.length) await table.createEmbeddedDocuments("TableResult", missing);
  const die = templateDie();
  if (die && !table.formula) await table.update({ formula: die });
  return table.uuid;
}

/** Make a class's template RollTable. */
async function createTable(classItem, results, { stamp = null, tableFolder = null, tablePack = null } = {}) {
  await classesSets.chargen.load();
  const data = {
    name: loc("templates.tableName", { class: classItem.name }) ?? `${classItem.name} Templates`,
    formula: templateDie() ?? "",
    img: classItem.img,
    replacement: true,
    displayRoll: true,
    results,
    flags: foundry.utils.mergeObject(
      { [MODULE_ID]: { [TEMPLATE_PART]: { classUuid: classItem.uuid, classKey: classKeyOf(classItem), kind: "table" } } },
      stamp ?? {},
    ),
  };
  if (tableFolder) data.folder = tableFolder;
  const created = await RollTable.implementation.create(underKeptId(data), { keepId: true, ...(tablePack ? { pack: tablePack } : {}) });
  return created?.uuid ?? "";
}
