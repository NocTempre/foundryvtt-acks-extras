// @ts-check
/* global game, foundry, fromUuid */
/**
 * The repair of a world imported before the reader read a symbol font's list
 * marks: the stored text gets its bullets. Each record of what the import
 * wrote moves with the text it covers, and only where it still matched, so a
 * Judge's edit still shows and the repair itself never reads as one.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { openPacks } from "../lib/library.mjs";
import { makeLoc } from "../lib/util.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { fixEach, registerRepairCheck } from "../lib/repair.mjs";
import { columnsDigest, columnsOf, rowDigest } from "../lib/table-codecs.mjs";
import { bookAdventureState } from "./adventure-binding.mjs";
import { playStamp } from "./held-edits.mjs";
import { progressBar } from "./progress.mjs";
import { holdsMarks, plainMarks } from "./printed-marks.mjs";
import { withBlockSums } from "./refresh.mjs";

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{uuid: string, name?: string | null, compendium?: {locked: boolean} | null, _stats?: {modifiedTime?: number | null}, toObject: () => Data, update: (changes: object) => Promise<unknown>, getEmbeddedCollection: (name: string) => Map<string, Doc>, constructor: {metadata?: {embedded?: Record<string, string>}}}} Doc */

const loc = makeLoc(LANG_PREFIX);
/** @type {(name: string) => string} */
const key = (name) => `${LANG_PREFIX}.repair.check.marks.${name}`;

const KINDS = ["Actor", "Item", "RollTable", "JournalEntry", "Adventure"];

/** @type {(value: unknown) => Data} */
const recordOf = (value) => (isRecord(value) ? value : {});
/** @type {(data: Data) => Data} */
const mineOf = (data) => recordOf(recordOf(data["flags"])[MODULE_ID]);
/** @type {(data: Data) => Data} */
const stampOf = (data) => recordOf(mineOf(data)["cookbook"]);
/** @type {(data: Data) => Data} The digest of each stamped block as the text stands. */
const blocksOf = (data) => recordOf(stampOf(/** @type {Data} */ (withBlockSums(data)))["sums"]);

/**
 * Moves the records in `next`, the mended copy of `was`, that matched before.
 * @param {Data} was
 * @param {Data} next
 */
function moveStamps(was, next) {
  const mine = mineOf(next);
  if (mine["playStamp"] !== undefined && mine["playStamp"] === playStamp(was)) mine["playStamp"] = playStamp(next);
  const stamp = stampOf(next);
  if (isRecord(stamp["sums"])) {
    const [before, after] = [blocksOf(was), blocksOf(next)];
    for (const [field, sum] of Object.entries(stamp["sums"])) if (sum === before[field]) stamp["sums"][field] = after[field];
  }
  if (!Array.isArray(was["results"]) || !Array.isArray(next["results"])) return;
  const [had, has] = [columnsOf(was), columnsOf(next)];
  if (stamp["sum"] !== undefined && stamp["sum"] === columnsDigest(had)) stamp["sum"] = columnsDigest(has);
  /** @type {unknown[]} */
  const rows = was["results"];
  for (const [i, row] of next["results"].map(recordOf).entries()) {
    const own = stampOf(row);
    if (own["sum"] !== undefined && own["sum"] === rowDigest(recordOf(rows[i]), had)) own["sum"] = rowDigest(row, has);
  }
}

/**
 * A document's stored data with every mark plain, and its records of what the import wrote moved with it.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function mended(value) {
  /** @type {unknown} */
  let out = value;
  if (typeof value === "string") out = plainMarks(value);
  else if (Array.isArray(value)) out = value.map(mended);
  else if (isRecord(value)) {
    const next = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mended(v)]));
    if (isRecord(value["flags"])) moveStamps(value, next);
    out = next;
  }
  return /** @type {T} */ (out);
}

/**
 * Writes what a document and the documents embedded in it need to equal `next`. The document goes last, its
 * records with it, so a write cut short leaves a difference the next scan finds.
 * @param {Doc} doc
 * @param {Data} next
 */
async function writeMended(doc, next) {
  const was = doc.toObject();
  const fields = Object.entries(doc.constructor.metadata?.embedded ?? {});
  for (const [kind, field] of fields) {
    const rows = next[field];
    for (const row of Array.isArray(rows) ? rows.map(recordOf) : []) {
      const child = doc.getEmbeddedCollection(kind).get(String(row["_id"]));
      if (child && holdsMarks(child.toObject())) await writeMended(child, row);
    }
  }
  const own = (/** @type {Data} */ data) => Object.fromEntries(Object.entries(data).filter(([k]) => fields.every(([, field]) => field !== k)));
  await doc.update(foundry.utils.diffObject(own(was), own(next)));
}

/**
 * Mends one document. A book's Adventure is told from an edited one by the time of its last write, so its
 * record of that time moves too.
 * @param {Doc} doc
 */
async function mendDoc(doc) {
  const was = doc.toObject();
  const stamp = stampOf(was);
  const unedited = stamp["writtenAt"] !== undefined
    && bookAdventureState({ stamp, modifiedTime: doc._stats?.modifiedTime ?? null, sourcesHash: String(stamp["sourcesHash"]) }) !== "edited";
  await writeMended(doc, mended(was));
  if (unedited) await doc.update({ [`flags.${MODULE_ID}.cookbook.writtenAt`]: doc._stats?.modifiedTime ?? Date.now() });
}

/**
 * Every document of `KINDS` that holds a mark, in the sidebar and the world's compendiums, under a progress
 * bar that names the compendium being read.
 * @returns {Promise<Doc[]>}
 */
async function markedDocs() {
  const { collections } = /** @type {{collections: Map<string, Iterable<unknown>>}} */ (/** @type {unknown} */ (game));
  const marked = (/** @type {Iterable<unknown>} */ docs) => /** @type {Doc[]} */ ([...docs]).filter((doc) => holdsMarks(doc.toObject()));
  const packs = KINDS.flatMap(openPacks).filter((pack) => pack.metadata.packageType === "world");
  const bar = progressBar(loc("repair.check.marks.scanning"), packs.length);
  try {
    const found = KINDS.flatMap((kind) => marked(collections.get(kind) ?? []));
    for (const pack of packs) {
      bar.note(pack.title);
      found.push(...marked(await pack.getDocuments()));
      bar.step(pack.title);
    }
    return found;
  } finally {
    bar.finish();
  }
}

/**
 * What the check says of a document that holds a mark.
 * @param {Doc} doc
 */
function findingOf(doc) {
  const locked = doc.compendium?.locked === true;
  return { key: doc.uuid, uuid: doc.uuid, name: doc.name ?? "", detail: loc("repair.check.marks.detail"), fixable: !locked, reason: locked ? loc("repair.check.marks.locked") : null };
}

/** Registers the importer's repair check. Called once, at `init`. */
export function registerMarksRepairCheck() {
  registerRepairCheck({
    id: "importer.marks",
    label: key("label"),
    hint: key("hint"),
    order: 10,
    scan: async () => (await markedDocs()).map(findingOf),
    // The scan reads every compendium of the world, so a fix reads again only what it mends.
    recheck: async (keys) => {
      const docs = /** @type {(Doc | null)[]} */ (/** @type {unknown} */ (await Promise.all(keys.map((uuid) => fromUuid(uuid)))));
      return docs.filter((doc) => doc !== null && holdsMarks(doc.toObject())).map((doc) => findingOf(/** @type {Doc} */ (doc)));
    },
    fix: (findings) => {
      const bar = progressBar(loc("repair.check.marks.fixing"), findings.length);
      return fixEach(findings, async (f) => {
        bar.step(f.name);
        const doc = /** @type {Doc | null} */ (/** @type {unknown} */ (await fromUuid(String(f.uuid))));
        if (!doc) throw new Error(loc("repair.check.marks.gone"));
        await mendDoc(doc);
        return loc("repair.check.marks.done");
      }).finally(() => {
        bar.finish();
      });
    },
  });
}
