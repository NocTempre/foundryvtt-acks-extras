/**
 * Repair in place: an imported document written over from a fresh read of its
 * entry, keeping everything that makes it the Judge's.
 *
 * A rebuild deletes and imports again, which takes the document's id, folder,
 * ownership, name and every edit with it. A repair writes into the document
 * instead: the `system` fields its binder builds, the stamped prose block unless
 * a Judge wrote in it, the module flags its binder owns, and its minted embedded
 * documents, which keep their ids. Whatever the build does not write stays as
 * it is, except a retired stamp key.
 * `refreshPlan` decides all of that and reaches Foundry only for core's
 * forced-deletion operator (`unset`), so the harness can assert it with that
 * operator stubbed; `refreshImported` performs it. `REPAIR` says, per kind, which of a
 * build's fields the document keeps anyway. A forced repair (`repairTally({force:
 * true})`, `policyFor`) lifts the hand-written prose guard and a spell's held rows
 * and leaves (a Judge's own `_` rows stay), and nothing else.
 */
import { finishingPatch } from "./import-run.mjs";
import { MODULE_ID } from "./constants.mjs";
import { FLAG_ITEM_RUN, TEMPLATE_TYPE } from "../lib/constants.mjs";
import { PRINTED_ORIGIN, REGISTER_ORIGIN } from "../lib/magic-vocab.mjs";
import { blockSums, editedInBlocks, stripBookText } from "./prose.mjs";
import { readableText } from "../lib/book-prose.mjs";
import { bookTag } from "./books.mjs";
import { LOCATION_TYPE } from "../lib/place-kind.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { actorChange, asRead, coversFigure, decides, heldEdit, playStamp, readPath, sameValue } from "./held-edits.mjs";
import { describeSpellEffect } from "../magic/describe.mjs";
import { describePower } from "../magic/item-power.mjs";
import { describeRecipePart } from "../monsters/recipe-describe.mjs";
import { getPath as readAt, setPath } from "../lib/dotted-path.mjs";
import { flagsOver, storedOver } from "../lib/stored-form.mjs";
import { unset } from "../lib/util.mjs";
import { ALL_STAMP_KEYS } from "../lib/source-stamp.mjs";

/** The value at a dotted path, or undefined. */
const getPath = (node, path) =>
  String(path)
    .split(".")
    .reduce((n, key) => (n !== null && typeof n === "object" ? n[key] : undefined), node);

/** Remove the key at a dotted path; `*` stands for every element of an array. */
function dropPath(node, keys) {
  if (node === null || typeof node !== "object") return;
  const [head, ...rest] = keys;
  if (head === "*") {
    if (Array.isArray(node)) for (const el of node) dropPath(el, rest);
    return;
  }
  if (!rest.length) delete node[head];
  else dropPath(node[head], rest);
}

/**
 * Does this description hold something this module cannot prove it wrote?
 *
 * What the module wrote is a stamped block of imported book text, and nothing
 * else. Structure-only markup (the empty
 * paragraph an editor leaves behind) is empty; an image, a heading or a word of
 * text is someone's work and is offered before it is overwritten. Every rewrite
 * writes the stamped shape, so a second run passes over what the first settled.
 */
export function handWrittenProse(html) {
  return Boolean(stripBookText(html)
    .replaceAll(/<\/?(?:p|br|div|span)\b[^>]*>/gi, " ")
    .replaceAll(/&nbsp;|&#160;/gi, " ")
    .trim());
}

/**
 * The parts of a document's cookbook stamp its library name is read from.
 * @typedef {{book?: string, printed?: string}} Printing
 */

/**
 * Whether a field's stored text is a Judge's edit of what the import writes: it
 * holds words beside the stamped block, or a block changed since it was written
 * (`editedInBlocks`), and reads differently from the page's text. Markup alone,
 * such as the order an older version wrote its attributes in, is no edit.
 * @param {{have: unknown, page: unknown, sums: Record<string, string> | undefined, path: string}} field
 *   `path` as `sumKey` takes it
 * @returns {boolean}
 */
export function judgedProse({ have, page, sums, path }) {
  if (readableText(have) === readableText(page)) return false;
  return handWrittenProse(have) || editedInBlocks(sums, path, have);
}

/**
 * The name a repair holds a document to: the page's, under its book's tag where
 * the import gave it one to tell two books' items apart. An item records the
 * name it was printed under (`cookbook.printed`) only when it is tagged; a place
 * records it always and is never tagged.
 * @param {{type?: string}|null|undefined} source the document's stored data
 * @param {{name?: string}|null|undefined} built a fresh build of its entry
 * @returns {string|undefined}
 */
export function libraryName(source, built) {
  const stampAt = ["flags", MODULE_ID, "cookbook"];
  const held = /** @type {Printing|undefined} */ (readAt(source, stampAt));
  const book = held?.book ?? /** @type {Printing|undefined} */ (readAt(built, stampAt))?.book;
  const name = built?.name;
  if (!name || !book || held?.printed === undefined || source?.type === LOCATION_TYPE) return name;
  return `${name} ${bookTag(book)}`;
}

/**
 * The stat leaves a monster's binder writes only when its page yields them.
 * An update merges nested objects, so a leaf the re-read no longer produces
 * keeps its stale value unless it is reset here. Only binder-owned leaves are
 * listed. See docs/importer/DECISIONS.md, "A refill retracts only what its
 * entry claimed to fill".
 */
export const REFILL_STAT_PATHS = Object.freeze([
  "ac.value",
  "hp.hd",
  "hp.value",
  "hp.max",
  "saves.paralysis.value",
  "saves.death.value",
  "saves.blast.value",
  "saves.implements.value",
  "saves.spell.value",
  "details.morale",
  "details.xp",
  "details.alignment",
  "details.treasure.type",
  "details.appearing.d",
  "details.appearing.w",
  "movement.base",
  "attack.throw",
  "attacks",
  "damage.mod.melee",
  "damage.mod.missile",
]);

/** Where the Full Monster Sheet keeps a monster's prose, one stamped block per field. */
const MONSTER_PROSE = ["appearance", "combat", "ecology", "encounterText", "lore", "notes"].map(
  (field) => `extras.description.${field}`,
);

/** The `system` fields that hold a stamped block of imported text, by their path under `system`. */
const STAMPED_SYSTEM = ["description", "details.biography", "notes", "gmNotes"];

/** The digests of the stamped blocks in the fields of `node` at `paths`, keyed as `blockSums` keys them under `prefix`. */
function fieldSums(node, paths, prefix) {
  const out = {};
  for (const path of paths) {
    const text = getPath(node, path);
    if (typeof text === "string") Object.assign(out, blockSums(text, `${prefix}.${path}`));
  }
  return out;
}

/**
 * Creation data with the digests of the stamped blocks it holds recorded in
 * its cookbook stamp (`cookbook.sums`), so the first repair or re-import can
 * tell an edit inside a block from the block as written. The fields are
 * `system.description`, `system.details.biography`, `system.notes`, `system.gmNotes`, a
 * monster's prose flags and a roll table's `description`. Data with no
 * cookbook stamp is returned as it came.
 * @param {object} data a document's creation data
 * @returns {object} `data`, or a copy carrying the sums
 */
export function withBlockSums(data) {
  const mine = data?.flags?.[MODULE_ID];
  if (!mine?.cookbook) return data;
  const sums = {
    ...fieldSums(data.system, STAMPED_SYSTEM, "system"),
    ...fieldSums(mine, MONSTER_PROSE, "flags"),
    ...(typeof data.description === "string" ? blockSums(data.description, "description") : {}),
  };
  if (!Object.keys(sums).length) return data;
  return { ...data, flags: { ...data.flags, [MODULE_ID]: { ...mine, cookbook: { ...mine.cookbook, sums: { ...mine.cookbook.sums, ...sums } } } } };
}

/**
 * What a repair keeps of each kind's build, and what it replaces beyond
 * `system`. Paths are under `system` unless named otherwise.
 *
 * - `keep` — fields the binder writes that are the Judge's once imported: a
 *   trap's level in force, a vehicle's crew and its damage taken, a stack's
 *   quantity. An equipment item's `subtype`, `melee` and `missile` are kept
 *   too: the equipment annotation layer (`annotateItem`) settles them after
 *   creation, and a repair does not run it again. `*` stands for each element
 *   of an array.
 * - `prose` / `proseFlags` — stamped prose blocks (`system` paths / paths under
 *   the module's flags), each kept whole when a Judge wrote in it.
 * - `retract` — leaves reset to their initial value when the build no longer
 *   yields them.
 * - `flags` — keys under the module's flags the binder owns.
 * - `top` — document-level keys the binder owns besides `system`.
 * - `minted` — embedded collections whose minted documents are rewritten in
 *   place where the build holds a match, and deleted or created where it does
 *   not (`pairEmbedded`).
 * - `addMissing` — embedded collections (`effects`) where a build document the
 *   held document lacks is created and none is replaced or removed: an effect
 *   is present when one carries the build's cookbook id and condition, so a
 *   Judge's edit of it is left, and one a Judge deleted comes back (nothing
 *   records that it was made).
 * - `name` — write the build's name and image whenever it differs; every other
 *   kind keeps the document's own, except under a merged repair, where a library
 *   document's name and picture are edits like any other (`decidedPolicy`'s
 *   `library`).
 * - `rows: "replace"` — write array rows as built, without filling their
 *   unbuilt fields from the stored rows.
 * - `mergeByOrigin` — `{rows, retired, describe, root}` paths under the module's
 *   flags (a bare path is `rows` alone): rows with an `origin` and a `key`, the
 *   keys a Judge deleted (none where the kind draws no delete), and the name of
 *   the `ROW_DESCRIBERS` entry that reads a row as one line when a held edit is
 *   offered (`spellEffect` where none is named). `mergeRowsByOrigin` says how
 *   the build's rows meet the stored ones. `root: "system"` reads the path under
 *   `system` instead, where `*` segments walk keyed arrays (`keyedSites`) and
 *   no `retired` list is kept.
 * - `readStamped` — `{path, stamp}`: a node under the module's flags whose
 *   leaves the build wrote and recorded in the cookbook stamp at `stamp`
 *   (`read.spell`). A leaf a Judge changed since is held, not written over.
 * - `gone` — keys under the module's flags no build writes any more, taken off.
 * - `heldPrices` — `[{path, stamp}]`: a `system` price the build writes only
 *   where the held one is zero or still what the import last read (the leaf at
 *   `stamp` under the cookbook stamp); any other positive price is a Judge's
 *   and is not written over.
 */
export const REPAIR = Object.freeze({
  trap: { keep: ["level"], prose: ["description"] },
  door: { prose: ["description"] },
  variation: { prose: ["description"] },
  // The table's own figures are rewritten; the demand layers, aliases, loot
  // kinds and categories are not built by a table row and so are left alone.
  merchandise: { prose: ["description"] },
  vehicle: { keep: ["crew", "shp.value", "speeds.tiers.*.team"], prose: ["description"] },
  equipment: {
    keep: ["quantity", "equipped", "subtype", "melee", "missile"],
    prose: ["description"],
    // `gear` carries only what the page states of the item (how much it
    // holds); the rest of the stored declaration is merged, not replaced.
    flags: ["light", "shieldVariant", "gear"],
  },
  animal: { prose: ["details.biography"], flags: ["extras"] },
  // An item a book introduces: the place it is worn and its magic mark are
  // the binder's flags, its cost is the page's; how many a Judge holds is play's.
  // The effects its grants make are created where the item lacks them, and the charges left are play's.
  adventureItem: {
    keep: ["quantity", "equipped", "charges.value"],
    prose: ["description"],
    flags: ["gear", "markets", "magicItem"],
    mergeByOrigin: [{ rows: "magicItem.powers", retired: "magicItem.retired", describe: "itemPower" }],
    addMissing: ["effects"],
  },
  // A magic item a book prints: its description, its listed price (the located
  // base cost) and the located apparent value of the markets flag are the
  // build's, and a figure a Judge changed since the import is held
  // (`read.markets`), as a power a Judge changed or took off is. How many a
  // Judge holds, whether it is worn and the uses its powers spent are play's.
  magicItem: {
    keep: ["quantity", "equipped"],
    prose: ["description"],
    flags: ["markets", "magicItem", "gear"],
    mergeByOrigin: [{ rows: "magicItem.powers", retired: "magicItem.retired", describe: "itemPower" }],
    readStamped: [{ path: "markets", stamp: "read.markets" }],
    heldPrices: [{ path: "cost", stamp: "read.cost" }],
  },
  monster: {
    retract: REFILL_STAT_PATHS,
    proseFlags: MONSTER_PROSE,
    flags: ["extras", "moraleNA"],
    top: ["prototypeToken"],
    minted: ["items"],
    // An encounter recipe part the import wrote carries `origin: "register"`
    // and is rewritten; one a hand changed (origin blank) is held, and a part a
    // Judge added stays. No delete is drawn, so there is no retired list.
    mergeByOrigin: [{ rows: "extras.encounter.recipe", describe: "recipePart" }],
  },
  // A class write carries what the build names, and an array it names is
  // written whole. The update merges, so a field the build does not name stays,
  // the class's builder fields and race link among them
  // where the register states no build. Of what the build
  // does name, only a description a Judge wrote, an effect a Judge took over,
  // and a level's experience or title the build could not read and a Judge
  // typed stay.
  class: {
    prose: ["description"],
    flags: ["tongues"],
    gone: ["xpBuild"],
    minted: ["effects"],
    name: true,
    rows: "replace",
    fillUnread: [{ path: "levels", key: "level", fields: ["xp", "title"] }],
  },
  // A spell's cast counter, memorized mark and favourite star are play's;
  // the primitive is rewritten from the page, except the effect rows a Judge
  // made, edited or deleted and the `values` leaves a Judge changed, which are
  // held for the Judge's say.
  spell: {
    keep: ["cast", "memorized", "favorite"],
    prose: ["description"],
    flags: ["spell"],
    mergeByOrigin: [{ rows: "spell.effects", retired: "spell.retired", describe: "spellEffect" }],
    readStamped: [{ path: "spell", stamp: "read.spell" }],
  },
  // The rows a printed table builds: its figures, its page reference and the
  // heading it sits under are rewritten; what is worn, carried or
  // spent is play's.
  weapon: { keep: ["equipped", "quantity"], prose: ["description"], flags: ["weapon"] },
  armor: { keep: ["equipped"], prose: ["description"], flags: ["armor"] },
  // The equipment annotation layer settles an ammunition stack's subtype.
  ammunition: { keep: ["quantity", "subtype"], prose: ["description"] },
  priced: { keep: ["quantity"], flags: ["gear"] },
  // A poison's figures are the page's unless a Judge changed one.
  poison: { keep: ["quantity"], flags: ["poison"], readStamped: [{ path: "poison", stamp: "read.poison" }] },
  // A language's description is the library's or the Judge's, since the import writes none.
  language: {},
});

/** The `mergeByOrigin` entry for the encounter recipe each variant option of a template carries, rows paired by `key` at every level. */
const TEMPLATE_RECIPE_ENTRY = Object.freeze({
  rows: `axes.*.options.*.flags.${MODULE_ID}.extras.encounter.recipe`,
  root: "system",
  describe: "recipePart",
});

/**
 * The policy for an actor kind that is written whole from its build (a
 * template, a family, a person, a legacy block), derived from
 * what the build carries: the flags it stamps, its token, its embedded items,
 * and the biography it writes. Everything the build leaves out stays as the
 * document holds it.
 *
 * @param {object} built the kind's creation data
 * @returns {object} a policy `refreshPlan` takes
 */
export function actorPolicy(built) {
  const mine = built?.flags?.[MODULE_ID] ?? {};
  const flags = Object.keys(mine).filter((key) => key !== "cookbook" && key !== "minted");
  return {
    rows: "replace",
    prose: getPath(built?.system, "details.biography") !== undefined ? ["details.biography"] : [],
    proseFlags: flags.includes("extras") ? MONSTER_PROSE : [],
    flags,
    top: built?.prototypeToken ? ["prototypeToken"] : [],
    minted: Array.isArray(built?.items) && built.items.length ? ["items"] : [],
    // A template's variant options carry an encounter recipe each; a part a hand changed on one is held.
    ...(built?.type === TEMPLATE_TYPE ? { mergeByOrigin: [TEMPLATE_RECIPE_ENTRY] } : {}),
  };
}

/** A build's embedded document, stamped as the module's so the next repair rewrites it. */
export function asMinted(/** @type {unknown} */ built) {
  const doc = /** @type {{flags?: Record<string, object>}} */ (built);
  return { ...doc, flags: { ...doc.flags, [MODULE_ID]: { ...doc.flags?.[MODULE_ID], minted: true } } };
}

/**
 * Pair the held minted documents of a collection with the build's, so a repair
 * rewrites a held document in place and keeps its id (a hotbar macro or token
 * action holds an item by id). A pair is a held and a built document with the
 * same key (an item's type and name; a table result's range; an effect's name) and the same ordinal
 * among the documents sharing it, so duplicates pair one to one in order.
 * Documents with no partner are the `remove`s (held) and the `add`s (built).
 * Only the documents handed in take part: a Judge's own never take an ordinal.
 * @param {string} collection `items`, `effects` or `results`
 * @param {object[]} have the held minted documents (`toObject()`, with `_id`)
 * @param {object[]} want the build's documents that no held unminted one stands in for
 * @returns {{remove: string[], add: object[], update: {_id: string, data: object}[]}}
 */
export function pairEmbedded(collection, have = [], want = []) {
  const key = (d) => (collection === "items" ? `${d?.type ?? ""}|${d?.name ?? ""}` : String((collection === "results" ? d?.range : d?.name) ?? ""));
  const waiting = new Map();
  for (const d of have) waiting.set(key(d), [...(waiting.get(key(d)) ?? []), d]);
  const paired = new Set();
  const update = [];
  const add = [];
  for (const d of want) {
    const held = waiting.get(key(d))?.shift();
    if (held) {
      paired.add(held);
      update.push({ _id: held._id, data: d });
    } else add.push(d);
  }
  return { remove: have.filter((d) => !paired.has(d)).map((d) => d._id), add, update };
}

const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The update that turns `have` into `want`, key for key: a forced deletion
 * (`unset`, core's `ForcedDeletion`) for each key `have` carries that `want`
 * lacks, at any depth, and each value that differs; an array replaces whole.
 * Foundry merges an update's objects, so without the deletions a field the
 * build no longer carries would survive, and the document would differ from a
 * fresh create of the build.
 * @param {object} have a document's data
 * @param {object} want the data it is to equal
 * @returns {object} empty when they already agree
 */
export function rewriteDiff(have, want) {
  const out = {};
  for (const key of Object.keys(have)) if (!(key in want)) out[key] = unset();
  for (const [key, value] of Object.entries(want)) {
    if (isRecord(value) && isRecord(have[key])) {
      const inner = rewriteDiff(have[key], value);
      if (Object.keys(inner).length) out[key] = inner;
    } else if (!sameValue(value, have[key])) out[key] = structuredClone(value);
  }
  return out;
}

/** The activation fields the item-run `createItem` hook writes after an item is made (`stampConsumeItem`). */
const STAMPED_ACTIVATION = ["bearerUuid", "left", "leftFrom"];

/**
 * Carry the held item's activation stamp into the data it is rewritten to: the
 * hook that wrote it runs on create, not on update, so a rewrite that dropped
 * it would leave nothing to write it again. A field the build itself carries
 * stands.
 * @param {object} have the held item's data
 * @param {object} want the data the item is rewritten to; changed
 */
function keepActivationStamp(have, want) {
  const held = have?.flags?.[MODULE_ID]?.[FLAG_ITEM_RUN]?.activation;
  const into = want?.flags?.[MODULE_ID]?.[FLAG_ITEM_RUN]?.activation;
  if (!held || !into) return;
  for (const key of STAMPED_ACTIVATION) if (held[key] !== undefined && into[key] === undefined) into[key] = structuredClone(held[key]);
}

/**
 * Carry the held document's `system._schemaVersion` into the data it is
 * rewritten to where the build names none. The system stamps it at create
 * (`BaseDataModel#_preCreate`), and a document read through its class without
 * that hook takes the field's initial 0, which the system reads as data to
 * migrate.
 * @param {object} built the build's data for the document
 * @param {object} have the held document's data
 * @param {object} want the data the document is rewritten to; changed
 */
function keepSchemaVersion(built, have, want) {
  if (built?.system?._schemaVersion !== undefined || !want?.system) return;
  const held = have?.system?._schemaVersion;
  if (held !== undefined) want.system._schemaVersion = held;
}

const omit = (data, keys) => Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));

/**
 * The stored embedded documents with no `minted` stamp that are the build's
 * own: each has a build document of the same type and name whose `system` it
 * still holds (`coversFigure`). Stamped, a repair replaces them like any other
 * minted document; a document a Judge edited, or made under a name the build
 * does not use, differs or has no twin and is never returned.
 * @param {object[]} have the stored documents (`toObject()` of the embedded collection)
 * @param {object[]} built the build's documents for the same collection
 * @returns {string[]} the `_id`s to stamp
 */
export function unstampedTwins(have = [], built = []) {
  return have
    .filter((d) => !d?.flags?.[MODULE_ID]?.minted && built.some((b) => b.type === d.type && b.name === d.name && coversFigure(d.system, b.system)))
    .map((d) => d._id);
}

/**
 * The effects of a build a held document lacks, as creation data. One is the document's own once an effect
 * carries its cookbook id and condition; the rest are given unstamped, so a later repair never replaces them.
 * @param {{effects?: object[]}|null|undefined} source the document's stored data
 * @param {{effects?: object[]}|null|undefined} built
 * @returns {object[]}
 */
export function missingEffects(source, built) {
  const identity = (/** @type {{flags?: Record<string, {cookbook?: {id?: string}, condition?: string}>}} */ d) => `${d.flags?.[MODULE_ID]?.cookbook?.id ?? ""}|${d.flags?.[MODULE_ID]?.condition ?? ""}`;
  const present = new Set((source?.effects ?? []).map(identity));
  return structuredClone((built?.effects ?? []).filter((d) => !present.has(identity(d))));
}

/**
 * What one repair writes, as data; `refreshImported` performs it. Reaches
 * Foundry only for `unset`, where a stamp key is deleted.
 *
 * @param {object} source the document's stored data (`toObject()`), embedded
 *   documents included; not changed
 * @param {object} build a fresh build of its entry — the binder's creation data
 * @param {object} [policy] one of `REPAIR`; with `force` set (`policyFor`) a
 *   description or prose field a Judge wrote is rewritten like any other, and
 *   `keptProse` stays empty. Everything else the policy keeps is unchanged:
 *   fields the build does not produce, the play state in `keep`, and the
 *   embedded documents a Judge made.
 * @returns {{refused?: "type", update: object, retract: string[],
 *   replace: Object<string, {remove: string[], add: object[], update: {_id: string, data: object}[]}>,
 *   keptProse: string[], keptRows: object[], keptLeaves: object[]}}
 *   `update` is a document update; `retract` the `system` paths to reset to
 *   their initial value; `replace` the embedded documents per collection: the
 *   held minted ones to delete (`remove`), the build's to create (`add`) and
 *   the pairs written in place (`update`, the held `_id` and the build's data,
 *   `pairEmbedded`); `keptProse` the prose paths left as a Judge wrote them;
 *   `keptRows` the register rows a Judge took over or deleted
 *   (`mergeRowsByOrigin`'s `kept`, each with its `path`) and `keptLeaves` the
 *   `values` leaves a Judge changed (`{path, leaf, current, page}`), each left
 *   as it stands unless `policy.takeRows` (a `rowTakeKey`) / `policy.takeLeaves` names it.
 *   `refused` when the build is another document type: a field-by-field
 *   update cannot change a type, so the caller's retype writes it (`tally.recreate`).
 */
export function refreshPlan(source, build, policy = {}) {
  const built = storedOver(build, source);
  const { keep = [], prose = [], proseFlags = [], retract = [], flags: asked = [], top = [], minted = [], mergeByOrigin = [], readStamped = [] } = policy;
  const flags = flagsOver(asked, source);
  const keptProse = [];
  const keptRows = [];
  const keptLeaves = [];
  if (built?.type && source?.type && built.type !== source.type) {
    return { refused: "type", update: {}, retract: [], replace: {}, keptProse, keptRows, keptLeaves };
  }
  const stored = source?.system ?? {};
  const system = structuredClone(built?.system ?? {});
  for (const path of keep) dropPath(system, path.split("."));
  const sums = source?.flags?.[MODULE_ID]?.cookbook?.sums;
  // Prose a Judge wrote beside the block, or inside it since the import wrote it.
  const judged = (/** @type {unknown} */ have, /** @type {unknown} */ page, /** @type {string} */ path) => judgedProse({ have, page, sums, path });
  for (const path of policy.force ? [] : prose) {
    const page = getPath(system, path);
    if (page === undefined || !judged(getPath(stored, path), page, `system.${path}`)) continue;
    dropPath(system, path.split("."));
    keptProse.push(path);
  }
  // An array row is written whole, so a row field the build leaves out would
  // reset to its schema initial: the stored row at the same index fills it.
  if (policy.rows !== "replace") keepUnrenderedFields(system, stored);
  // A row field the build could not read (null or "") keeps the stored row's
  // value, matched by the row's key: a figure a Judge typed from the page
  // survives the repair, and one the build does read replaces it.
  for (const { path, key, fields } of policy.fillUnread ?? []) {
    const rows = getPath(system, path);
    const have = getPath(stored, path);
    if (!Array.isArray(rows) || !Array.isArray(have)) continue;
    const byKey = new Map(have.map((r) => [r?.[key], r]));
    const unread = (v) => v === null || v === undefined || v === "";
    for (const row of rows) {
      const old = byKey.get(row?.[key]);
      if (!old) continue;
      for (const field of fields) if (unread(row[field]) && !unread(old[field])) row[field] = old[field];
    }
  }

  // A price the page states is written over zero or over what the import last
  // read (`stamp`); a positive price that is neither is a Judge's, and stays.
  for (const { path, stamp: stampPath } of policy.force ? [] : policy.heldPrices ?? []) {
    const page = getPath(system, path);
    const have = Number(getPath(stored, path));
    if (page === undefined || !(have > 0) || sameValue(have, page)) continue;
    if (!sameValue(have, getPath(source?.flags?.[MODULE_ID]?.cookbook, stampPath))) dropPath(system, path.split("."));
  }

  const update = {};
  if (Object.keys(system).length) update.system = system;
  if ((policy.name || policy.takeName) && built?.name) update.name = libraryName(source, built);
  if ((policy.name || policy.takeImg) && built?.img) update.img = built.img;
  for (const key of top) if (built?.[key] !== undefined) update[key] = structuredClone(built[key]);

  // The provenance stamp is refreshed around its identity: which entry the
  // document answers for (`id`, `merged`), under which printed name
  // (`printed`, written by `printedBy`), and from which book (`book`) stay the library's record.
  // A stamp that names no book yet takes the build's, which is how an older import gains it.
  const mine = built?.flags?.[MODULE_ID] ?? {};
  const stamp = structuredClone(mine.cookbook ?? {});
  for (const key of ["id", "merged", "printed", "printedBy"]) delete stamp[key];
  if (source?.flags?.[MODULE_ID]?.cookbook?.book) delete stamp.book;
  // The update merges into the held stamp, so a retired key (one `STAMP_KEYS`
  // no longer lists) would stay: each is deleted. A listed key the build does
  // not carry stays, since another step writes it after the build (a
  // relation, `read`, the digests).
  for (const key of Object.keys(source?.flags?.[MODULE_ID]?.cookbook ?? {})) {
    if (!ALL_STAMP_KEYS.has(key) && !Object.hasOwn(mine.cookbook ?? {}, key)) stamp[key] = unset();
  }
  const flagUpdate = {};
  if (Object.keys(stamp).length) flagUpdate.cookbook = stamp;
  for (const key of flags) if (mine[key] !== undefined) flagUpdate[key] = structuredClone(mine[key]);
  for (const path of policy.force ? [] : proseFlags) {
    const page = getPath(flagUpdate, path);
    if (page === undefined || !judged(getPath(source?.flags?.[MODULE_ID], path), page, `flags.${path}`)) continue;
    dropPath(flagUpdate, path.split("."));
    keptProse.push(`flags.${path}`);
  }
  const heldFlags = source?.flags?.[MODULE_ID];
  for (const entry of mergeByOrigin) {
    const { rows: path, retired: retiredPath, root } = typeof entry === "string" ? { rows: entry } : entry;
    if (root === "system") {
      // Rows inside keyed arrays of `system`: each site merges as a flags entry does,
      // written into the update's own copy of the build.
      for (const site of keyedSites(path, system, stored)) {
        const fresh = getPath(site.built, site.tail);
        const have = getPath(site.stored, site.tail);
        // A site whose build rows are the stored ones (an option carried over from the held template) has nothing to merge.
        if (sameValue(fresh, have)) continue;
        const merged = mergeRowsByOrigin(have, fresh, { take: takenKeys(policy.takeRows, site.path), force: policy.force });
        keptRows.push(...merged.kept.map((held) => ({ ...held, path: site.path })));
        if (!merged.rows.length && !(Array.isArray(have) && have.length)) continue; // nothing stored, nothing built
        setPath(site.built, site.tail, structuredClone(merged.rows));
      }
      continue;
    }
    const fresh = getPath(flagUpdate, path);
    const have = getPath(heldFlags, path);
    const retiredHave = retiredPath ? getPath(heldFlags, retiredPath) : undefined;
    const merged = mergeRowsByOrigin(have, fresh, { retired: retiredHave, take: takenKeys(policy.takeRows, path), force: policy.force });
    keptRows.push(...merged.kept.map((held) => ({ ...held, path })));
    if (retiredPath && !sameValue(merged.retired, retiredHave ?? [])) setPath(flagUpdate, retiredPath.split("."), merged.retired);
    if (!merged.rows.length && !(Array.isArray(have) && have.length)) continue; // nothing stored, nothing built
    setPath(flagUpdate, path.split("."), structuredClone(merged.rows));
  }
  // A leaf the build wrote and a Judge changed since is not written over. The
  // stamp keeps what the build last wrote for it, so the next repair finds the
  // difference again.
  for (const { path, stamp: stampPath } of readStamped) {
    const page = getPath(flagUpdate, path);
    const now = getPath(flagUpdate.cookbook, stampPath);
    if (!page || !now) continue;
    const node = getPath(heldFlags, path);
    const was = getPath(heldFlags?.cookbook, stampPath);
    for (const key of Object.keys(now)) {
      const leaf = readPath(key);
      const have = getPath(node, leaf);
      if (policy.force || policy.takeLeaves?.has?.(leaf) || have === undefined || asRead(have, now[key])) continue;
      if (!was || !Object.hasOwn(was, key) || asRead(have, was[key])) continue; // unstamped, or still as the import wrote it
      keptLeaves.push({ path, leaf, current: have, page: now[key] });
      dropPath(page, leaf.split("."));
      now[key] = was[key];
    }
  }
  // What the write carries is what the stamp records: a field kept above was
  // dropped from the payload and keeps the sum of what the import last wrote.
  const sumsWritten = { ...fieldSums(system, STAMPED_SYSTEM, "system"), ...fieldSums(flagUpdate, MONSTER_PROSE, "flags") };
  if (Object.keys(sumsWritten).length) flagUpdate.cookbook = { ...flagUpdate.cookbook, sums: sumsWritten };
  for (const key of policy.gone ?? []) if (source?.flags?.[MODULE_ID]?.[key] !== undefined) flagUpdate[key] = unset();
  if (Object.keys(flagUpdate).length) update.flags = { [MODULE_ID]: flagUpdate };

  const kept = new Set(keep);
  const retracted = retract.filter(
    (path) => !kept.has(path) && getPath(built?.system, path) === undefined && getPath(stored, path) !== undefined,
  );

  const replace = {};
  for (const collection of minted) {
    const have = source?.[collection] ?? [];
    const isMinted = (doc) => Boolean(doc?.flags?.[MODULE_ID]?.minted);
    // A document without `minted` stays, and stands in for the build's
    // document it matches: an effect by the changes it carries (one a Judge
    // took over no longer carries `minted`, and a second effect carrying the
    // same changes would apply them twice), an embedded item by its type and
    // name (a second attack of one name is a twin).
    const kept = have.filter((d) => !isMinted(d));
    const keys = new Set(kept.flatMap((d) => (d.changes ?? []).map((c) => c.key)));
    const named = new Set(kept.filter((d) => d.type && d.name).map((d) => `${d.type}|${d.name}`));
    const standsIn = (d) =>
      (d.changes ?? []).some((c) => keys.has(c.key)) || (collection === "items" && named.has(`${d.type}|${d.name}`));
    // What stays is paired with what the build makes, so a held minted
    // document keeps its id; only the unpaired are deleted and created.
    replace[collection] = pairEmbedded(
      collection,
      have.filter(isMinted),
      (built?.[collection] ?? []).filter((d) => !standsIn(d)).map(asMinted),
    );
  }
  for (const collection of policy.addMissing ?? []) {
    if (collection !== "effects") continue;
    const add = missingEffects(source, built);
    if (add.length) replace[collection] = { remove: [], add, update: [] };
  }
  return { update, retract: retracted, replace, keptProse, keptRows, keptLeaves };
}

/**
 * The name a decision takes a held register row under (`policy.takeRows`): its
 * rows' path under the module's flags and its key, so two row lists that carry
 * the same key stay apart.
 * @param {string} path a `mergeByOrigin` entry's `rows`
 * @param {string} key a row's `key`
 * @returns {string}
 */
export const rowTakeKey = (path, key) => `${path}[${key}]`;

/**
 * The places a `mergeByOrigin` path with `*` segments names. Each `*` stands for
 * every row of a keyed array, and the walk is driven by the build's rows: a row
 * the build lacks has no site, and the stored row of the same `key` is its
 * counterpart (undefined where none holds that key). A site's `path` writes
 * each `*` as the row's key in brackets (`axes[a].options[o].rest`), so two
 * sites never share a take name, and `tail` is the plain path under the last
 * row, whose holder `built` is the row itself: a write sets only the tail and
 * never replaces an array the walk crossed.
 * @param {string} path a `mergeByOrigin` entry's `rows`
 * @param {object} built the object the path is read from in the build
 * @param {object} [stored] the same object as the document holds it
 * @returns {{path: string, built: object, stored: object|undefined, tail: string}[]}
 */
function keyedSites(path, built, stored) {
  const walk = (segs, b, s, prefix) => {
    const at = segs.indexOf("*");
    if (at === -1) return segs.length ? [{ path: prefix + segs.join("."), built: b, stored: s, tail: segs.join(".") }] : [];
    const head = segs.slice(0, at);
    const rest = segs.slice(at + 1);
    const rows = head.length ? getPath(b, head.join(".")) : b;
    const have = head.length ? getPath(s, head.join(".")) : s;
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row) => {
      const key = typeof row?.key === "string" ? row.key : "";
      if (!key || row === null || typeof row !== "object") return [];
      const twin = Array.isArray(have) ? have.find((r) => r?.key === key) : undefined;
      return walk(rest, row, twin, `${prefix}${head.join(".")}[${key}]${rest.length ? "." : ""}`);
    });
  };
  return walk(path.split("."), built, stored, "");
}

/** The keys `takeRows` holds for the rows at `path`. */
function takenKeys(takeRows, path) {
  const out = new Set();
  for (const name of takeRows ?? []) if (name.startsWith(`${path}[`) && name.endsWith("]")) out.add(name.slice(path.length + 1, -1));
  return out;
}

/** A row without the fields that say who wrote it, for comparing a Judge's row with the register's. */
/** Whether an import wrote a row of this origin: from its page, or from the build a book prints for its spell. */
const stamped = (/** @type {unknown} */ origin) => origin === REGISTER_ORIGIN || origin === PRINTED_ORIGIN;

const withoutMarks = ({ origin, unread, key, ...rest } = {}) => rest;

/**
 * Stored rows merged with a fresh build's. A fresh row is a register row: it
 * has a `key` and `origin: "register"`. Each stored row is one of four things.
 *
 * - A stamped row (`origin: "register"`, or `"printed"` from the build a book
 *   prints for its spell) gives way to the fresh row of its key,
 *   in its place; one with no key, or a key the build no longer has, is
 *   dropped.
 * - An edited register row (no `origin`, a key the build has) stands in for
 *   the fresh row, which is not added. Where it no longer covers the fresh
 *   one (`coversFigure`, the marks aside) it is held: listed in `kept`, left
 *   as it is. A key in `take` (or `force`) puts the fresh row in its place.
 * - Any other row (a Judge's own, keyed `_...`, or keyless) stays where it is.
 * - A key in `retired` is a register row a Judge deleted: the fresh row is
 *   skipped and listed in `kept` (`retired: true`, no `current`). A key in
 *   `take` (or `force`) writes it and clears it from `retired`.
 *
 * A fresh row no stored row answers for goes straight after the row that
 * precedes it in the build; with none placed before it, straight before the
 * first stored row of the build's, or at the place of the first stamped row.
 *
 * @param {object[]|undefined} stored the document's rows
 * @param {object[]|undefined} fresh the build's rows
 * @param {{retired?: string[], take?: Set<string>, force?: boolean}} [options]
 * @returns {{rows: object[], retired: string[], kept: {key: string, current?: object, page: object, retired?: true}[]}}
 */
export function mergeRowsByOrigin(stored, fresh, { retired = [], take = new Set(), force = false } = {}) {
  const have = Array.isArray(stored) ? stored : [];
  const built = Array.isArray(fresh) ? fresh : [];
  const gone = new Set(retired);
  const taken = (key) => force || Boolean(take?.has?.(key));
  const keyOf = (row) => (typeof row?.key === "string" ? row.key : "");
  const twins = new Map(built.filter((row) => keyOf(row)).map((row) => [keyOf(row), row]));
  const kept = [];
  const placed = new Set();
  const out = [];
  let slot = -1;
  for (const row of have) {
    const key = keyOf(row);
    const twin = key.startsWith("_") ? undefined : twins.get(key);
    if (stamped(row?.origin)) {
      if (slot < 0) slot = out.length;
      if (twin && !placed.has(key)) {
        out.push(twin);
        placed.add(key);
      }
    } else if (twin && !placed.has(key)) {
      placed.add(key);
      if (taken(key)) out.push(twin);
      else {
        if (!coversFigure(withoutMarks(row), withoutMarks(twin))) kept.push({ key, current: row, page: twin });
        out.push(row);
      }
    } else {
      out.push(row);
    }
  }
  // A fresh row no stored row answers for goes straight after the row that
  // precedes it in the build, so a returning row takes its recipe place.
  let after = -1;
  const ahead = out.findIndex((row) => placed.has(keyOf(row)));
  for (const row of built) {
    const key = keyOf(row);
    if (key && placed.has(key)) {
      const at = out.findIndex((r) => keyOf(r) === key);
      if (at !== -1) after = at;
      continue;
    }
    if (key && gone.has(key) && !taken(key)) {
      kept.push({ key, page: row, retired: true });
      continue;
    }
    const at = after >= 0 ? after + 1 : Math.max(ahead === -1 ? slot : ahead, 0);
    out.splice(at, 0, row);
    after = at;
  }
  return { rows: out, retired: [...gone].filter((key) => !(twins.has(key) && taken(key))), kept };
}

/** The Foundry document class name for an embedded collection. */
const EMBEDDED = { items: "Item", effects: "ActiveEffect", results: "TableResult" };

/**
 * Perform one collection's `replace` on a parent document: delete the unpaired
 * held documents, rewrite each pair in place, create the unpaired built ones.
 *
 * A pair keeps the held `_id` and `ownership` and is made equal to a fresh
 * create of the build in everything else.
 * The build is read through the held document's own class, so the schema's
 * defaults stand where the build is silent, and `rewriteDiff` against what is
 * held yields the update, forced deletions included (a merge update would keep a
 * field the build dropped, and another module's flag). A pair that already
 * agrees writes nothing. An item's own effects are paired the same way through
 * the item, since an update of an embedded collection by its parent's data
 * does not delete.
 *
 * @param {foundry.abstract.Document} parent the document holding the collection
 * @param {string} collection `items`, `effects` or `results`
 * @param {{remove: string[], add: object[], update?: {_id: string, data: object}[]}} replacement
 */
async function applyReplace(parent, collection, { remove, add, update = [] }) {
  const type = EMBEDDED[collection];
  if (!type) return;
  const made = [...add];
  const writes = [];
  const inner = [];
  // Never diff `ownership`: an embedded document takes its permissions from its
  // parent, and core refuses a forced deletion inside the user mapping.
  const OWN = ["_id", "_stats", "effects", "ownership"];
  for (const { _id, data } of update) {
    const held = parent[collection]?.get?.(_id);
    if (!held) {
      made.push(data);
      continue;
    }
    const fresh = new held.constructor(structuredClone(data)).toObject();
    const have = held.toObject();
    const want = omit(fresh, OWN);
    keepActivationStamp(have, want);
    keepSchemaVersion(data, have, want);
    const diff = rewriteDiff(omit(have, OWN), want);
    if (Object.keys(diff).length) writes.push({ _id, ...diff });
    if (collection === "items") {
      const wanted = (fresh.effects ?? []).map((e) => omit(e, ["_id", "_stats"]));
      inner.push([held, pairEmbedded("effects", have.effects ?? [], wanted)]);
    }
  }
  if (remove.length) await parent.deleteEmbeddedDocuments(type, remove);
  if (writes.length) await parent.updateEmbeddedDocuments(type, writes);
  for (const [held, effects] of inner) await applyReplace(held, "effects", effects);
  if (made.length) await parent.createEmbeddedDocuments(type, made);
}

/**
 * Write a fresh read's rows over a roll table's.
 * @param {{results: Iterable<{toObject: () => object}>}} table
 * @param {object[]} rows
 */
export async function writeRows(table, rows) {
  const held = Array.from(table.results, (row) => row.toObject());
  await applyReplace(/** @type {foundry.abstract.Document} */ (/** @type {unknown} */ (table)), "results", pairEmbedded("results", held, rows));
}

/**
 * Write a repair onto a document: the plan's update, each retracted leaf at its
 * schema's initial value, then the minted embedded documents rewritten in place
 * where the build holds a match (`applyReplace`), deleted or created where not.
 *
 * @param {foundry.abstract.Document} doc an imported document, in a pack or in the world
 * @param {object} built a fresh build of its entry
 * @param {object} [policy] one of `REPAIR`; its `beforeWrite`, where it has one, is called with the
 *   document just before the first write (a merged repair records what a library document held)
 * @returns {Promise<object>} the plan it wrote (`refreshPlan`'s shape); nothing
 *   is written when it is `refused`. A write Foundry rejects (a locked pack, an
 *   invalid value) is logged and answers `refused: "error"`, so one document
 *   never ends the run it is part of.
 */
export async function refreshImported(doc, built, policy = {}) {
  const plan = refreshPlan(doc.toObject(), built, policy);
  if (plan.refused) return plan;
  for (const path of plan.retract) {
    const field = doc.system?.schema?.getField?.(path);
    if (field) foundry.utils.setProperty(plan.update, `system.${path}`, field.getInitialValue());
  }
  try {
    await policy.beforeWrite?.(doc);
    if (Object.keys(plan.update).length) await doc.update(plan.update);
    for (const [collection, replacement] of Object.entries(plan.replace)) await applyReplace(doc, collection, replacement);
  } catch (error) {
    console.error(`${MODULE_ID} | repair of ${doc.name} failed`, error);
    return { ...plan, refused: "error" };
  }
  return plan;
}

/**
 * A tally of what a repair run did, for its report: `replaced` documents
 * written over, `keptProse` of those that kept a description a Judge wrote,
 * `refused` documents left untouched (their book is not open, or the page no
 * longer matched, or the build became another document type). `seen` holds
 * the documents already met (`unrepaired`).
 *
 * `force` makes the run a forced repair: every policy it writes under skips
 * the hand-written prose guard (`policyFor`), and `handMade` counts the
 * documents the import did not make that it left alone by name.
 *
 * A run that repairs the printed-table rows also carries `tables`, a Set of the
 * table importers (`weapons`, `armor`, `priced`) the equipment import runs in
 * repair mode; the run adds it, the tally starts without it.
 *
 * @param {{force?: boolean}} [options]
 */
export const repairTally = ({ force = false } = {}) => ({ replaced: 0, keptProse: 0, refused: 0, handMade: 0, force, seen: new Set() });

/**
 * The tally of the merged repair: no force, and a `decision` every writer
 * asks of a Judge's edit (`decides`; "keep" writes none over), the edits it
 * kept listed in `edits`, and `recreated` counting documents changed to
 * another type where they stand.
 */
export const mergedTally = (decision = "keep") => ({ ...repairTally(), decision, edits: [], recreated: 0 });

/** A tally's counts alone, for a report or a result; a forced run adds `handMade`, a merged one `held` and `recreated`. */
export const repairCounts = (tally) => ({
  replaced: tally.replaced,
  keptProse: tally.keptProse,
  refused: tally.refused,
  ...(tally.force ? { handMade: tally.handMade } : {}),
  ...("decision" in tally ? { held: tally.edits?.length ?? 0, recreated: tally.recreated ?? 0 } : {}),
});

/** The policy a run writes under: `policy`, forced when the tally is. */
export const policyFor = (policy, tally) => (tally?.force ? { ...policy, force: true } : policy);

/** How a held register row reads as one line in an offered edit, by the name a `mergeByOrigin` entry gives. */
const ROW_DESCRIBERS = Object.freeze({
  spellEffect: (row) => {
    const { kind, text } = describeSpellEffect(row);
    return `${kind}: ${text}`;
  },
  recipePart: describeRecipePart,
  itemPower: describePower,
});

/**
 * The policy a write runs under once a caller's decision has met the Judge's
 * edits: every prose field the unforced plan would keep as hand-written is an
 * edit (`heldEdit`), and stays guarded unless `decision` takes it (`decides`;
 * none keeps). Besides the prose guard, a spell's register row a Judge took
 * over or deleted (`keptRows`) and a `values` leaf a Judge changed
 * (`keptLeaves`) are edits, and a decision that takes one lets the write
 * through (`takeRows`, `takeLeaves`). The other figures a whole-build write
 * puts down carry no read stamp to compare with.
 *
 * @param {object} source the document's stored data (`toObject()`)
 * @param {object} built a fresh build of its entry
 * @param {object} policy the kind's policy (`REPAIR`, `actorPolicy`)
 * @param {{decision?: Parameters<typeof decides>[0], uuid?: string, cite?: string, library?: boolean}} [opts]
 *   `library` makes the document's name and picture edits too: each the build gives that the
 *   document does not hold is listed (paths `name` and `img`) and written only where the decision takes it
 * @returns {{policy: object, edits: ReturnType<typeof heldEdit>[]}} `policy` unforced, its guard
 *   narrowed to the kept edits; `edits` the edits left standing
 */
export function decidedPolicy(source, built, policy, { decision = null, uuid = "", cite = "", library = false } = {}) {
  const unforced = { ...policy, force: false };
  const taken = new Set();
  const edits = [];
  const identity = {};
  if (library) {
    for (const field of ["name", "img"]) {
      const page = field === "name" ? libraryName(source, built) : built?.[field];
      if (!page || source?.[field] === page) continue;
      const edit = heldEdit({ uuid, name: source?.name ?? "", path: field, current: source?.[field], page, cite });
      if (decides(decision, edit.key) === "take") identity[field] = true;
      else edits.push(edit);
    }
  }
  const plan = refreshPlan(source, built, unforced);
  for (const path of plan.keptProse) {
    const flag = path.startsWith("flags.");
    const rest = flag ? path.slice("flags.".length) : path;
    const [stored, page] = flag
      ? [source?.flags?.[MODULE_ID], built?.flags?.[MODULE_ID]]
      : [source?.system, built?.system];
    const edit = heldEdit({
      uuid, name: source?.name ?? "", path: flag ? `flags.${MODULE_ID}.${rest}` : `system.${rest}`,
      current: getPath(stored, rest), page: getPath(page, rest), cite,
    });
    if (decides(decision, edit.key) === "take") taken.add(path);
    else edits.push(edit);
  }
  // A register row a Judge took over or deleted, and a `values` leaf a Judge
  // changed, are edits the write holds too; a row reads as its one-line
  // description on both sides.
  const takeRows = new Set();
  const takeLeaves = new Set();
  // A kept row's path names its entry once each `[key]` of a keyed array is read as `.*`.
  const entryAt = (path) => {
    const plain = path.replaceAll(/\[[^\]]*\]/g, ".*");
    const entry = (policy.mergeByOrigin ?? []).find((e) => (typeof e === "string" ? e : e.rows) === plain);
    return typeof entry === "object" ? entry : {};
  };
  const describeAt = (entry) => {
    const read = ROW_DESCRIBERS[entry.describe ?? "spellEffect"] ?? ROW_DESCRIBERS.spellEffect;
    return (row) => (row ? read(row) : undefined);
  };
  for (const { path, key, current, page, retired } of plan.keptRows) {
    const entry = entryAt(path);
    const describe = describeAt(entry);
    const edit = heldEdit({
      uuid, name: source?.name ?? "", path: `${entry.root === "system" ? "system" : `flags.${MODULE_ID}`}.${path}[${key}]`,
      current: retired ? undefined : describe(current), page: describe(page), cite,
    });
    if (decides(decision, edit.key) === "take") takeRows.add(rowTakeKey(path, key));
    else edits.push(edit);
  }
  for (const { path, leaf, current, page } of plan.keptLeaves) {
    const edit = heldEdit({ uuid, name: source?.name ?? "", path: `flags.${MODULE_ID}.${path}.${leaf}`, current, page, cite });
    if (decides(decision, edit.key) === "take") takeLeaves.add(leaf);
    else edits.push(edit);
  }
  return {
    policy: {
      ...unforced,
      prose: (policy.prose ?? []).filter((p) => !taken.has(p)),
      proseFlags: (policy.proseFlags ?? []).filter((p) => !taken.has(`flags.${p}`)),
      takeRows,
      takeLeaves,
      ...(library ? { name: false, takeName: Boolean(identity.name), takeImg: Boolean(identity.img) } : {}),
    },
    edits,
  };
}

/** The actor types a merged repair puts to the Judge when one has changed: a creature, an NPC, and a template or family. */
const GATED_ACTORS = new Set(["monster", TEMPLATE_TYPE]);

/**
 * Whether a merged repair writes a library actor now. Pass one of a repair that
 * asks (`tally.asking`) holds back an actor that has changed since its import
 * (`actorChange`) and lists it in `tally.pregens`, with its edit count and
 * whether it has no stamp; an unchanged one is written. Pass two acts on each
 * actor pass one listed as the decision answers it (`decision.pregens`):
 * `leave` writes nothing; `rewrite` writes it in place; `restore` keeps a copy
 * first (`tally.keepCopy`, its uuid listed in `tally.kept`), then writes in
 * place, and where the copy is refused leaves the actor whole and counts it
 * `pregenRefused`. An actor pass one did not list is written. Any other
 * tally, document or actor type is written.
 * @param {foundry.abstract.Document} doc the held document
 * @param {object} built a fresh build of its entry
 * @param {object} policy the kind's policy
 * @param {object|null} tally
 * @param {string} [cite] the page the build reads
 * @returns {Promise<"write"|"skip">}
 */
export async function gateChangedActor(doc, built, policy, tally, cite = "") {
  if (!tally || !("decision" in tally) || doc?.documentName !== "Actor") return "write";
  if (!GATED_ACTORS.has(doc.type) || doc.flags?.[MODULE_ID]?.templatePart) return "write";
  const uuid = doc.uuid ?? "";
  if (tally.steps) {
    if (!tally.decision?.pregens?.has?.(uuid)) return "write";
    const answer = tally.decision.pregens.get(uuid);
    if (answer === "rewrite") {
      tally.rewritten = (tally.rewritten ?? 0) + 1;
      return "write";
    }
    if (answer !== "restore") return "skip";
    const copy = await tally.keepCopy?.(doc);
    if (!copy) {
      tally.pregenRefused = (tally.pregenRefused ?? 0) + 1;
      return "skip";
    }
    (tally.kept ??= []).push(copy.uuid);
    tally.restored = (tally.restored ?? 0) + 1;
    return "write";
  }
  if (!tally.asking) return "write";
  const source = doc.toObject();
  const { edits } = decidedPolicy(source, built, policy, { decision: "keep", uuid, cite, library: true });
  const change = actorChange({ stamp: doc.flags?.[MODULE_ID]?.playStamp, data: source, edits });
  if (!change.changed) return "write";
  (tally.pregens ??= []).push({
    uuid, name: doc.name, id: doc.flags?.[MODULE_ID]?.cookbook?.id ?? "", changed: true, moved: change.moved, edits: change.edits,
    ...(change.unstamped ? { unstamped: true } : {}),
  });
  return "skip";
}

/** The plan a write a merged repair holds back reports: nothing written, and `countRepair` counts nothing. */
const DEFERRED = Object.freeze({ deferred: true, update: {}, retract: [], replace: {}, keptProse: [], keptRows: [], keptLeaves: [] });

/**
 * Record a document's play stamp (`playStamp`) after the last write to it, so a
 * later repair tells an actor changed since from one as written.
 * @param {foundry.abstract.Document|null} doc
 */
export async function stampPlay(doc, { last = true } = {}) {
  if (!doc?.update || !doc.toObject) return;
  await doc.update({ [`flags.${MODULE_ID}.playStamp`]: playStamp(doc.toObject()), ...(last ? finishingPatch(doc) : {}) });
}

/**
 * Run an import's further write to a document it already made, and move the
 * document's play stamp with it. A stamp that no longer matched before the
 * write stays as it is, so a change made since the import still shows.
 * @param {foundry.abstract.Document} doc
 * @param {() => Promise<unknown>} write
 */
export async function writeAsImport(doc, write) {
  const untouched = doc.flags?.[MODULE_ID]?.playStamp === playStamp(doc.toObject());
  await write();
  if (untouched) await stampPlay(doc);
}

/**
 * Write a fresh build over a held document under a repair's tally. A tally
 * that carries a `decision` writes through `decidedPolicy` and lists the
 * edits it keeps in `tally.edits`; one without writes under `policyFor`. A
 * build of another document type is handed to `tally.recreate` where the
 * tally carries one (the document's type changed where it stands), and is a refusal
 * otherwise.
 *
 * @param {object} doc the held document
 * @param {object} built a fresh build of its entry
 * @param {object} policy the kind's policy (`REPAIR`, `actorPolicy`)
 * @param {object|null} tally a `repairTally`, or null for an unforced write
 * @returns {Promise<object>} the written plan, as `refreshImported` returns it
 */
export async function repairWrite(doc, built, policy, tally) {
  let plan;
  if (!tally || !("decision" in tally)) plan = await refreshImported(doc, built, policyFor(policy, tally));
  else {
    const cite = built?.flags?.[MODULE_ID]?.cookbook?.cite ?? doc.flags?.[MODULE_ID]?.cookbook?.cite ?? "";
    if ((await gateChangedActor(doc, built, policy, tally, cite)) === "skip") return DEFERRED;
    const decided = decidedPolicy(doc.toObject(), built, policy, { decision: tally.decision, uuid: doc.uuid ?? "", cite, library: true });
    if (decided.edits.length) (tally.edits ??= []).push(...decided.edits);
    plan = await refreshImported(doc, built, { ...decided.policy, beforeWrite: tally.snapshot });
  }
  if (plan?.refused === "type" && typeof tally?.recreate === "function") return tally.recreate(doc, built);
  return plan;
}

/**
 * Is this the first time the tally meets `doc`? A document another entry was
 * merged into answers to both ids, and is written once. False without a tally.
 */
export function unrepaired(tally, doc) {
  const key = doc?.uuid ?? doc?.id;
  if (!tally || !key || tally.seen.has(key)) return false;
  tally.seen.add(key);
  return true;
}

/**
 * Count one thing a repair left unwritten, and name it on the console, where the repair's notice sends the reader.
 * @param {{refused: number, seen?: Set<string>}} tally
 * @param {unknown} what the document, or a cookbook id; without one, the last document the tally met
 * @param {unknown} reason a word, or a write's result that carries one as `refused`
 */
export function countLeft(tally, what, reason) {
  tally.refused++;
  const doc = typeof what === "string" ? null : /** @type {{name?: string, uuid?: string}|null|undefined} */ (what);
  const id = typeof what === "string" ? what : [...(tally.seen ?? [])].at(-1);
  const why = typeof reason === "string" ? reason : /** @type {{refused?: string}|null|undefined} */ (reason)?.refused;
  const named = doc?.name === undefined ? String(id) : `${doc.name} (${String(doc.uuid)})`;
  console.warn(`${MODULE_ID} | repair left as it was: ${named}: ${why ?? "error"}`);
}

/** Count one `refreshImported` result, or a refusal given as a string, into a tally; `what` names it where it is left (`countLeft`). */
export function countRepair(tally, result, /** @type {unknown} */ what = null) {
  if (!tally || result?.deferred) return;
  if (!result || typeof result === "string" || result.refused) countLeft(tally, what, result);
  else {
    tally.replaced++;
    if (result.keptProse?.length) tally.keptProse++;
  }
}
