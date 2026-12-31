/**
 * Importing runtime: import targets: the world or a compendium, the item shelves, the library name index.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { UNFINISHED, heldUnfinished, markedUnfinished, runStands } from "../import-run.mjs";
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { blockDigest, bookTextBlock } from "../prose.mjs";
import { rowBlockPatch } from "../place-pair.mjs";
import { answersFor, claimIds, stampOf, withRun } from "../../lib/source-stamp.mjs";
import { isOwnImport, ourPacksOfType, sidebarImports, underOwnId } from "../../lib/imported-items.mjs";
import {
  actorPolicy, decidedPolicy, handWrittenProse, judgedProse, refreshImported, policyFor, countLeft, countRepair, unrepaired, withBlockSums,
  gateChangedActor,
} from "../refresh.mjs";
import { coversFigure, decides, heldEdit } from "../held-edits.mjs";
import { libraryPackLabel, findLibraryPack, shelfIndex } from "../../lib/library.mjs";
import { ensureLibraryPack, ensureFolderIn } from "../../lib/library-target.mjs";
import { stableDocId } from "../adventure-binding.mjs";
import { storedForm } from "../../lib/stored-form.mjs";
import { nameKeys, PHYSICAL_ITEM_TYPES } from "../../lib/vocab.mjs";
import { takeKeptGood } from "../../lib/kept-ids.mjs";
import { getPath } from "../../lib/dotted-path.mjs";
import { TEMPLATE_PART } from "../../classes/template-packages.mjs";
import {
  lineOf, bookOfCookbookId, lineOfClaim, lineOfData, data, ctx, cookbookEntry, bookOf, bookLabel,
  claimedId, actorKindOf, ENGINE_GROUP, isActorEntry, isAnimalEntry, cookbookEquipmentIds, statLinePlace,
} from "./state.mjs";
import { notifyFault } from "../../lib/notify.mjs";
import { newItemBatch, standingBatch } from "./item-batch.mjs";

/* -------------------------------------------- */
/*  Import target folders (one tree per type)   */
/* -------------------------------------------- */

/**
 * Every import lands in a two-level tree: the book label, then the entry's
 * `meta.group`. The pack is the container; entries without a group sit in the
 * book folder, and content-type items (abilities, equipment) use their own top
 * level instead of a book. Folders are cached for the session, by type, pack,
 * parent and name, as promises so concurrent callers share one create, and are
 * pre-created before any concurrent import starts. `ensureFolderPath` walks the
 * tree through lib's `ensureFolderIn`, which cuts a deeper path. See
 * docs/importer/DECISIONS.md, "The pack is the container: compendium-only,
 * two levels deep".
 */
export const folderCache = new Map();

/* -------------------------------------------- */
/*  Import target: world documents or compendium */
/* -------------------------------------------- */

/**
 * Imports land in world compendiums, one per document type and line, created on
 * first use and cached. `createDoc` passes `{pack}` at creation and
 * `ensureFolderPath` builds the tree inside the pack. See
 * docs/importer/DECISIONS.md, "The pack is the container: compendium-only,
 * two levels deep".
 */
export const packCache = new Map();

/**
 * The visible name of a pack: what every import message names and what
 * `cookbookRemoveImports` recognises its own packs by. Every label keeps the
 * `FOLDER_NAME` prefix. See
 * docs/importer/DECISIONS.md, "The prefix is load-bearing."
 */
export const packLabel = libraryPackLabel;

/**
 * The pack collection id imports of this type and line go to, or null if it
 * cannot be opened. A null line is the ACKS library's own pack. The cached
 * answer is confirmed against `game.packs` before it is handed out, since a
 * pack can be deleted under a running session; re-resolving creates it again.
 * Writers only: a presence check reads through `ourPacksOfType` or
 * `findLibraryPack`, which open nothing.
 */
export async function packFor(type, line = null) {
  const cacheKey = `${type}|${line ?? ""}`;
  let pending = packCache.get(cacheKey);
  if (pending) {
    const id = await pending;
    if (id && !game.packs.get(id)) {
      packCache.delete(cacheKey);
      forgetImportedIndex(); // its documents went with the pack
      // A recreated pack takes the same collection id, so the folder cache would hand back the old pack's folders.
      for (const key of [...folderCache.keys()]) if (key.startsWith(`${type}|`)) folderCache.delete(key);
      pending = null;
    }
  }
  if (!pending) {
    pending = (async () => {
      // The shelf is the lib's to open (`library-target.mjs`), shared with the class templates and the rules tables.
      const pack = await ensureLibraryPack(type, line);
      if (!pack) throw new Error(`no ${packLabel(type, line)} compendium`);
      return pack.collection;
    })().catch((error) => {
      // The fall-back to the sidebar is announced, since it splits the library across two targets.
      console.error(`${MODULE_ID} | could not open the ${type} compendium — those documents land in the sidebar.`, error);
      notifyFault("error", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.packFailed`, { type })}`);
      return null;
    });
    packCache.set(cacheKey, pending);
  }
  return pending;
}

/**
 * `{pack}` option for document creation, or `{}` if the pack could not be
 * opened. Exported for the bulk `createDocuments`/`updateDocuments`/
 * `deleteDocuments` calls that cannot go through `createDoc`.
 */
export const packOptsFor = async (type, line = null) => packOpts(type, line);

/** `{pack}` option for document creation, or `{}` if the pack could not be opened. */
const packOpts = async (type, line = null) => {
  const pack = await packFor(type, line);
  return pack ? { pack } : {};
};

/**
 * The rewrite in progress, or null: `held` maps the cookbook id of each
 * document a forced or ordinary repair writes in place to that document, and
 * `tally` counts what is written. While it stands, the create an importer
 * would make for a held id is a write over the held document instead
 * (`createDoc`, `claimActorImport`), so one importer body serves both its
 * first import and its repair.
 */
export let rewriteScope = null;

/**
 * Run `run` with the given documents written in place by the importers it
 * calls. The held documents not written when it ends (their page no longer
 * matched, or the build failed) are counted as left, each named on the console with why. Scopes do not nest.
 *
 * @param {{held: Map<string, foundry.abstract.Document>, tally: object, retract?: string[],
 *   blocks?: Map<string, foundry.abstract.Document>}} scope
 *   `retract` names `system` fields the build does not carry that a write
 *   returns to their initial value (a place's roster, a body's relations), so a
 *   field the import fills after the create is rebuilt rather than topped up.
 *   `blocks` maps a row's cookbook id to a place it writes text onto but does
 *   not build (a place two books print, a market or settlement a site is bound
 *   onto, a quarter or region its overview describes): the row's own block is
 *   written over in place (`writeRowBlock`) and the place is never built again.
 *   `decision`, where the scope carries the key, is the caller's word on the
 *   Judge's edits (`decides`): an edit it does not take is left standing and
 *   listed in `tally.edits`, and the tally's force is not read. A scope
 *   without it writes as the tally's force says.
 * @param {() => Promise<unknown>} run
 */
export async function withRewrite(scope, run) {
  rewriteScope = scope;
  unwritten.clear();
  try {
    return await run();
  } finally {
    rewriteScope = null;
    /** @typedef {{uuid?: string, id: string, name: string}} HeldDoc */
    const { held, blocks, tally } = /** @type {{held: Map<string, HeldDoc>, blocks?: Map<string, HeldDoc>, tally: {seen: Set<string>}}} */ (/** @type {unknown} */ (scope));
    const rows = [...(blocks ?? []), ...held].map(([id, doc]) => ({ id, uuid: doc.uuid ?? doc.id, name: doc.name }));
    const written = new Set(rows.filter(({ uuid }) => tally.seen.has(uuid)).map(({ id }) => id));
    const left = new Map(rows.filter(({ uuid }) => !tally.seen.has(uuid)).map((row) => [row.uuid, row]));
    for (const { id, uuid, name } of left.values()) countLeft(tally, { name, uuid }, leftReason(id, written));
  }
}

/**
 * Why an importer wrote nothing for an entry since the last rewrite began, by cookbook id (`noteUnwritten`).
 * @type {Map<string, string>}
 */
const unwritten = new Map();

/** Note why entry `id` was not built, for the line a rewrite writes of each document it leaves. */
export function noteUnwritten(/** @type {string} */ id, /** @type {string} */ reason) {
  unwritten.set(id, reason);
}

/**
 * Why a rewrite left the document held for `id`: what its importer noted, else, for a creature of a place that was
 * itself written, that the place makes it no more.
 * @param {string} id
 * @param {Set<string>} written the ids the rewrite wrote
 * @returns {string}
 */
function leftReason(id, written) {
  const noted = unwritten.get(id);
  if (noted) return noted;
  const place = statLinePlace(id);
  return written.has(place) ? `a spare: ${place} was written and no longer makes this sheet, its people and creatures have sheets of their own` : `nothing was built for ${id}`;
}

/** Whether a rewrite holds the document for this cookbook id: the importers skip their "already imported" read and their art for it. */
export const isRewriting = (id) => Boolean(rewriteScope?.held.has(id));

/** A rewrite scope's `decision`, taken from a tally whose caller set one, else nothing. */
export const decisionOf = (tally) => (tally && "decision" in tally ? { decision: tally.decision } : {});

/** The place a rewrite writes row `id`'s block onto (`withRewrite`'s `blocks`), or null. */
export const blockTarget = (id) => rewriteScope?.blocks?.get(id) ?? null;

/**
 * Write a row's fresh build over its own block on a place it shares
 * (`rowBlockPatch`), and count the place once in the rewrite's tally, at the
 * first row that settles it. A Judge's edit the rewrite's `decision` does not
 * take is left standing and listed in the tally's `edits`; a row whose only
 * differences are such edits settles nothing, so a later row of the same place
 * still counts it. A place that already holds the build counts as written; a
 * write Foundry rejects is logged and counted as left.
 * @param {Actor} target the place `blockTarget` answered
 * @param {{id: string, notes?: string, name?: string, after?: string, cite?: string}} row
 * @returns {Promise<Actor>} the place
 */
export async function writeRowBlock(target, row) {
  const tally = rewriteScope?.tally ?? null;
  const first = unrepaired(tally, target);
  const { update: patch, edits } = rowBlockPatch({ ...target.toObject(), uuid: target.uuid }, row, { decision: rewriteScope?.decision ?? null });
  if (tally && edits.length) (tally.edits ??= []).push(...edits);
  const written = Object.keys(patch).length > 0;
  const heldOnly = !written && edits.length > 0;
  // The places a held-only first row left uncounted, for a later row to settle.
  const unsettled = tally ? (tally.unsettled ??= new Set()) : null;
  const key = target.uuid ?? target.id;
  const counts = first || Boolean(unsettled?.has(key));
  try {
    if (written) await target.update(patch);
    if (counts && !heldOnly) {
      unsettled.delete(key);
      tally.replaced++;
    } else if (first && heldOnly) unsettled.add(key);
  } catch (error) {
    console.error(`${MODULE_ID} | repair of ${target.name} failed`, error);
    if (counts) {
      unsettled.delete(key);
      tally.refused++;
    }
  }
  return target;
}

/** The held document a create of `data` writes over, or null. */
function rewriteTarget(cls, data) {
  const held = rewriteScope?.held.get(data?.flags?.[MODULE_ID]?.cookbook?.id);
  return held && held.documentName === cls.documentName ? held : null;
}

/**
 * Thrown by a write over an actor a merged repair holds back (`gateChangedActor`),
 * so the importer that asked for the create stops before its later writes reach
 * the held document. A caller that runs importers under a rewrite lets it end
 * the entry quietly (`isDeferral`).
 */
export class DeferredActor extends Error {
  constructor() {
    super("actor held back by the repair");
    this.name = "DeferredActor";
  }
}

/** Whether `err` is a write held back for the Judge's answer (`DeferredActor`). */
export const isDeferral = (err) => err instanceof DeferredActor;

/**
 * Write `data`, the build an importer was about to create, over the document
 * that already holds its id, and count it. A document met twice is written
 * once; one whose write is refused stays as it was. A build of another
 * document type (a held creature whose entry is now a character) changes the
 * held document's type where the tally can (`tally.recreate`), after the
 * gate a changed actor passes (`gateChangedActor`), and the document is
 * returned. Its `system` is replaced whole, so no edit of the held one is
 * listed: the Judge's answer for the actor (`decision.pregens`) is what
 * settles it.
 */
async function rewriteHeld(held, data) {
  const tally = rewriteScope.tally;
  const policy = { ...actorPolicy(data), retract: rewriteScope.retract ?? [] };
  if (!unrepaired(tally, held)) return held;
  const retype = Boolean(data?.type) && Boolean(held.type) && data.type !== held.type && typeof tally.recreate === "function";
  let plan;
  // A scope with a decision writes a Judge's edit only where it takes it; one without follows the tally's force.
  if (!("decision" in rewriteScope)) plan = retype ? await tally.recreate(held, data) : await refreshImported(held, data, policyFor(policy, tally));
  else {
    // A place's build stamps no cite; its row's own is the page a held edit names.
    const stamp = data?.flags?.[MODULE_ID]?.cookbook;
    const cite = stamp?.cite || (stamp?.id ? cookbookEntry(stamp.id)?.entry?.cite : "") || "";
    // A place's notes, and a body's or a domain's, are its prose: text a Judge wrote beside the stamped block is an edit.
    const guarded = { ...policy, prose: [...policy.prose, ...["notes", "gmNotes"].filter((field) => getPath(data, ["system", field]) !== undefined)] };
    if ((await gateChangedActor(held, data, guarded, tally, cite)) === "skip") throw new DeferredActor();
    if (retype) plan = await tally.recreate(held, data);
    else {
      const { build, retract } = heldRoster(held, data, guarded.retract, cite);
      const decided = decidedPolicy(held.toObject(), build, { ...guarded, retract }, { decision: rewriteScope.decision, uuid: held.uuid, cite, library: true });
      if (decided.edits.length) (tally.edits ??= []).push(...decided.edits);
      plan = await refreshImported(held, build, { ...decided.policy, beforeWrite: tally.snapshot });
    }
  }
  countRepair(tally, plan);
  // The held document stands as it did, and the importer that asked for the create must not write its later figures onto it.
  if (retype && !plan?.recreated) throw new Error(`${held.name} could not be made a ${data.type}`);
  return plan?.recreated ?? held;
}

/**
 * A place's roster under a rewrite that carries a `decision`, where the scope
 * retracts it: a stored roster that no longer holds the build's
 * (`coversFigure`) is an edit, marked `unstamped`, and one the decision does
 * not take stays as it is, listed in the tally's `edits`, with the roster
 * left out of the build and of `retract`. An empty roster takes the build's.
 * @returns {{build: object, retract: string[]}}
 */
function heldRoster(held, data, retract = [], cite = "") {
  if (!retract.includes("roster")) return { build: data, retract };
  const stored = held.toObject().system?.roster ?? [];
  const page = data?.system?.roster ?? [];
  if (!stored.length || coversFigure(stored, page)) return { build: data, retract };
  const edit = heldEdit({ uuid: held.uuid ?? "", name: held.name ?? "", path: "system.roster", current: stored, page, cite, unstamped: true });
  if (decides(rewriteScope.decision, edit.key) === "take") return { build: data, retract };
  (rewriteScope.tally.edits ??= []).push(edit);
  const { roster: _roster, ...system } = data?.system ?? {};
  return { build: { ...data, system }, retract: retract.filter((f) => f !== "roster") };
}

/**
 * Whether a write an importer makes after its create keeps `current`, a
 * figure no read stamp covers (a strength table, a body's relations), instead of `page`: true
 * under a rewrite that carries a `decision`, where `current` no longer holds
 * the page's (`coversFigure`) and the decision does not take it; the edit,
 * marked `unstamped`, is then listed in the tally's `edits`. False anywhere else.
 */
export function keepsJudgeFigure(doc, path, current, page, cite = "") {
  if (!rewriteScope || !("decision" in rewriteScope) || !doc || coversFigure(current, page)) return false;
  const edit = heldEdit({ uuid: doc.uuid ?? "", name: doc.name ?? "", path, current, page, cite, unstamped: true });
  if (decides(rewriteScope.decision, edit.key) === "take") return false;
  (rewriteScope.tally.edits ??= []).push(edit);
  return true;
}

/**
 * Whether a write an importer makes after its create keeps `current`, what
 * the held `doc` stores at `path`, instead of `page`: true under a rewrite
 * that carries a `decision`, where the stored text is a Judge's edit
 * (`judgedProse`) and the decision does not take it; the edit is then listed in
 * the tally's `edits`. False anywhere else. A caller that writes `page` records
 * its digests with `sumsUpdate`.
 * @param {foundry.abstract.Document.Any | null | undefined} doc
 * @param {string} path
 * @param {unknown} current
 * @param {unknown} page
 * @param {string} [cite]
 * @returns {boolean}
 */
export function keepsJudgeProse(doc, path, current, page, cite = "") {
  if (!rewriteScope || !("decision" in rewriteScope) || !doc) return false;
  const sums = /** @type {Record<string, string>|undefined} */ (getPath(doc, ["flags", MODULE_ID, "cookbook", "sums"]));
  if (!judgedProse({ have: current, page, sums, path })) return false;
  const edit = heldEdit({ uuid: doc.uuid ?? "", name: doc.name ?? "", path, current, page, cite });
  if (decides(rewriteScope.decision, edit.key) === "take") return false;
  (rewriteScope.tally.edits ??= []).push(edit);
  return true;
}

/** The creature line a location page carries beside its stamped block: the import's own text, never a Judge's. */
const CREATURE_LINE = /<p><strong>Creatures:<\/strong>[^<]*<\/p>/g;

/**
 * Whether a journal page's stored text holds what a Judge wrote. The stamped
 * block and the creature line are the import's own, so a page of nothing else
 * is never an edit.
 */
const judgedPage = (stored) => handWrittenProse(String(stored ?? "").replaceAll(CREATURE_LINE, " "));

/** The page's cookbook stamp: its entry id and the digest of the block the import last wrote. */
const pageStamp = (page) => page?.flags?.[MODULE_ID]?.cookbook ?? {};

/** The digest of entry `id`'s stamped block in a page's text, or "" where the text holds none. */
export const blockDigestIn = (html, id) => {
  const block = id ? bookTextBlock(html, id) : "";
  return block ? blockDigest(block) : "";
};

/**
 * Whether a Judge edited inside the page's own stamped block: the page records
 * the digest of the block the import wrote (`pageStamp`), and the stored block
 * no longer reads as it did. A page with no recorded digest, or none left of
 * the block, is not an edit of this kind.
 */
function editedInBlock(page, stored) {
  const { id, sum } = pageStamp(page);
  return Boolean(sum) && Boolean(blockDigestIn(stored, id)) && blockDigestIn(stored, id) !== sum;
}

/**
 * Whether a journal page write keeps the stored text (`current`) instead of the
 * build's (`built`): true where the page holds hand-written prose
 * (`judgedPage`) or an edit inside its stamped block (`editedInBlock`) that
 * differs from the build, and nothing takes it. Outside a
 * rewrite it is kept. Under a rewrite that carries a `decision` it is kept
 * unless the decision takes it, and a kept page is listed in the tally's
 * `edits`; a rewrite without one follows the tally's force.
 */
function keepsJudgePage(page, current, built, cite) {
  if (current === built || !(judgedPage(current) || editedInBlock(page, current))) return false;
  if (!rewriteScope) return true;
  if (!("decision" in rewriteScope)) return !rewriteScope.tally?.force;
  const edit = heldEdit({ uuid: page.uuid ?? "", name: page.name ?? "", path: "text.content", current, page: built, cite });
  if (decides(rewriteScope.decision, edit.key) === "take") return false;
  (rewriteScope.tally.edits ??= []).push(edit);
  return true;
}

/**
 * Write a journal page the import already made: `sort` always, its text
 * (`content`) unless the stored text holds a Judge's prose or an edit inside
 * the import's block that differs from it (`keepsJudgePage`). A written page
 * records the digest of its block (`blockDigest`) in its stamp, which is what
 * a later run reads an edit inside the block against.
 * @param {JournalEntryPage} page
 * @param {string} content the page text the build gives
 * @param {number} sort
 * @param {string} [cite] the page reference a held edit names
 * @returns {Promise<"written"|"kept">}
 */
export async function writeJournalPage(page, content, sort, cite = "") {
  const kept = keepsJudgePage(page, page.text?.content ?? "", content, cite);
  const patch = kept ? {} : { "text.content": content };
  const { id, sum } = pageStamp(page);
  const written = kept ? "" : blockDigestIn(content, id);
  if (written && written !== sum) patch[`flags.${MODULE_ID}.cookbook.sum`] = written;
  if (!kept || page.sort !== sort) patch.sort = sort;
  if (Object.keys(patch).length) await page.update(patch);
  return kept ? "kept" : "written";
}

/** Whether the rewrite in progress has already written this document over (its build was accepted). */
export const wasRewritten = (doc) => Boolean(rewriteScope) && Boolean(doc) && rewriteScope.tally.seen.has(doc.uuid ?? doc.id);

/** The document types already reported as created with no stamp, so the report is one line per type and never one per document. */
const unstampedTold = new Set();

/**
 * The creation data with the module version as `cookbook.run` (`withRun`): the
 * write that makes a document records which version made it. Data with no
 * `cookbook` stamp is returned as it came, and reported once per document
 * type (a document with no stamp is invisible to presence checks, Remove
 * Imports and the library index).
 */
function stamped(type, data) {
  if (!stampOf(data)) {
    if (!unstampedTold.has(type)) {
      unstampedTold.add(type);
      console.warn(`${MODULE_ID} | a ${type} was created with no source stamp (flags["${MODULE_ID}"].cookbook); the library cannot find it.`);
    }
    return data;
  }
  return withRun(data);
}

/**
 * Create a document in this type's compendium, on its own line's shelf. The
 * line is read off the document's OWN cookbook flag rather than passed in;
 * `opts.line` answers only for a document with no flag to read. Every import
 * path must write through here — a second creator calling `Actor.create`
 * directly puts the document in the sidebar, where the presence checks do not
 * look. See docs/importer/DECISIONS.md, "The shelf is derived from the
 * document's own cookbook flag, not passed in." The
 * document is created with the module version in `cookbook.run` (`stamped`);
 * a write over a held document (a rewrite) leaves `run` as it stands.
 * `unfinished` marks a document that takes later writes until its last one
 * (`import-run.mjs`). An item made in a batch's step waits there (`itemBatch`).
 */
export const createDoc = async (cls, data, { unfinished = false, ...given } = {}) => {
  const held = rewriteTarget(cls, data);
  if (held) return rewriteHeld(held, data);
  const type = String(cls.documentName);
  const batch = type === "Item" && Object.keys(given).length === 0 ? standingBatch() : null;
  if (batch) return batch.add(data, unfinished);
  const { line = null, ...opts } = given;
  data = markedUnfinished(stamped(type, storedForm(data)), unfinished);
  const packOptions = await packOpts(type, lineOfData(data) ?? line);
  warnStrayFolder(type, data, packOptions.pack ?? null);
  // A new document records the digest of each block it is written with (`withBlockSums`).
  const [row] = itemIds([withBlockSums(data)], { type, pack: packOptions.pack ?? null, keepId: Boolean(opts.keepId) });
  return heldUnfinished(remembered(await cls.create(row, { ...opts, keepId: true, ...packOptions })));
};

/** Whether the collection a write lands in already holds a document id: the pack's index, else the sidebar's. */
const holdsIn = (type, pack) => (id) =>
  pack ? Boolean(game.packs.get(pack)?.index?.has(id)) : Boolean(game.collections?.get(type)?.has(id));

/**
 * Imported documents' creation data under the ids they are written with
 * `keepId`: the one its cookbook id derives (`stableDocId`), which is how the
 * import knows its own (`isOwnImport`) and how a repair keeps every uuid that
 * pointed at it. An id the target already
 * holds, or that an earlier row of the same write took, is passed over, and
 * the row gets core's own: one duplicate id rejects a whole
 * write. A caller's `_id` stands only under its own `keepId`; otherwise it is
 * dropped, as a write without `keepId` drops it. Named for the Items it was
 * written for; every type `createDoc` writes goes through it. See
 * docs/importer/DECISIONS.md, "A rebuilt Item keeps its id" and "Every
 * rebuilt document keeps its id".
 *
 * @param {object[]} dataList creation data, one per document
 * @param {{type?: string, pack?: string|null, keepId?: boolean, has?: (id: string) => boolean}} [opts]
 *   `type` is the document type (Item), `pack` names the target (null: the
 *   sidebar), `has` overrides the lookup in it, `keepId` is the caller's own option.
 * @returns {object[]} new creation data, in input order
 */
export function itemIds(dataList, { type = "Item", pack = null, keepId = false, has = holdsIn(type, pack) } = {}) {
  const taken = new Set();
  return dataList.map((data) => {
    if (keepId && data?._id) {
      taken.add(data._id);
      return data;
    }
    const { _id: _dropped, ...row } = data ?? {};
    const claim = row.flags?.[MODULE_ID]?.cookbook?.id;
    if (!claim) return row;
    const _id = stableDocId(claim);
    if (taken.has(_id) || has(_id)) return row;
    taken.add(_id);
    return { ...row, _id };
  });
}

/**
 * Warns when a folder is handed to a write into another pack: core drops it
 * silently and the document lands at the pack's root. The folder rule and the
 * shelf rule read the same claim, so this fires only when they were given
 * different books.
 */
function warnStrayFolder(type, data, pack) {
  const folderId = data?.folder;
  if (!folderId) return;
  const holder = ourPacksOfType(type).find((p) => p.folders?.get?.(folderId));
  const where = holder?.collection ?? (game.folders?.get(folderId) ? "world" : null);
  if (!where || where === (pack ?? "world")) return;
  console.warn(`${MODULE_ID} | ${data?.flags?.[MODULE_ID]?.cookbook?.id ?? data?.name}: folder is in ${where}, the write goes to ${pack ?? "world"} — the folder is dropped.`);
}

/**
 * Teach the dedup index about a document the moment it exists, keyed off the
 * document's own cookbook flag. Items only: the index is an Item index. See
 * docs/importer/DECISIONS.md, "Every create teaches the dedup index".
 */
function remembered(doc) {
  if (doc?.documentName !== "Item") return doc;
  const id = doc.getFlag(MODULE_ID, "cookbook")?.id;
  if (id) rememberImported(id, doc);
  return rememberName(doc);
}

/**
 * Create many documents in chunked writes, so a rejected batch does not take
 * the rest down. See
 * docs/importer/DECISIONS.md, "Writes are batched, because a write costs
 * what the shelf already holds".
 */
export const WRITE_CHUNK = 50;
/** Creates documents in chunks per line, each with `cookbook.run` (`stamped`), and returns one slot per input, null where none was created. */
export async function createDocs(cls, dataList, opts = {}) {
  if (!dataList.length) return [];
  const type = String(cls.documentName);
  dataList = dataList.map((data) => stamped(type, storedForm(data)));
  // One slot per input, null where not created; paired by cookbook id, never by
  // position. See docs/importer/DECISIONS.md, "A batched write files by
  // identity, never by position".
  const out = new Array(dataList.length).fill(null);

  // Grouped by line: one resolved pack for a mixed list would write everything to one shelf.
  const byLine = new Map();
  dataList.forEach((data, i) => {
    const line = lineOfData(data) ?? opts.line ?? null;
    const key = line ?? "";
    if (!byLine.has(key)) byLine.set(key, { line, entries: [] });
    byLine.get(key).entries.push({ data, i });
  });

  const { line: _ignored, ...callerOpts } = opts;
  const createOpts = { ...callerOpts, keepId: true };
  for (const { line, entries: given } of byLine.values()) {
    const packOptions = await packOpts(type, line);
    // Ids are settled over the whole line at once, so no two chunks hand out the same one.
    const rows = itemIds(given.map((e) => withBlockSums(e.data)), { type, pack: packOptions.pack ?? null, keepId: Boolean(callerOpts.keepId) });
    const entries = given.map((e, n) => ({ ...e, data: rows[n] }));
    for (const row of rows) warnStrayFolder(type, row, packOptions.pack ?? null);
    for (let i = 0; i < entries.length; i += WRITE_CHUNK) {
      const chunk = entries.slice(i, i + WRITE_CHUNK);
      const made = await cls
        .createDocuments(chunk.map((e) => e.data), { ...createOpts, ...packOptions })
        .catch((error) => {
          // Falls back to one write per document, isolating the offender.
          console.warn(`${MODULE_ID} | batched create of ${chunk.length} ${cls.documentName}(s) failed — retrying singly`, error);
          return null;
        });
      if (made) {
        // `createDocuments` drops an invalid document rather than throwing, so
        // `made` can be shorter than `chunk`: match by id; an unidentifiable one takes the first free slot.
        const slotsById = new Map();
        for (const e of chunk) {
          const key = e.data?.flags?.[MODULE_ID]?.cookbook?.id;
          if (!key) continue;
          if (!slotsById.has(key)) slotsById.set(key, []);
          slotsById.get(key).push(e.i);
        }
        const spare = chunk.map((e) => e.i);
        const take = (slot) => {
          const at = spare.indexOf(slot);
          if (at !== -1) spare.splice(at, 1);
          return slot;
        };
        for (const doc of made) {
          const key = doc.getFlag(MODULE_ID, "cookbook")?.id;
          const queue = key ? slotsById.get(key) : null;
          const slot = queue?.length ? take(queue.shift()) : spare.shift();
          if (slot !== undefined) out[slot] = remembered(doc);
          else remembered(doc); // created, but nothing to pair it to — still indexed
        }
      } else {
        for (const { data, i: slot } of chunk) {
          const one = await cls
            .create(data, { ...createOpts, ...packOptions })
            .catch((error) => (console.error(`${MODULE_ID} | create "${data?.name}"`, error), null));
          if (one) out[slot] = remembered(one);
        }
      }
      for (const e of chunk) if (!out[e.i]) noteLost(e.data?.flags?.[MODULE_ID]?.cookbook?.id ?? e.data?.name);
    }
  }
  return out;
}

/**
 * Saves the items a loop makes up to `WRITE_CHUNK` at a time (`newItemBatch`): what `createDoc` is handed inside a `step` waits there.
 */
export const itemBatch = () => newItemBatch(WRITE_CHUNK, async (rows) => {
  /** @type {unknown[]} */
  const docs = await createDocs(Item, rows.map((row) => markedUnfinished(/** @type {object} */ (row.data), row.unfinished)));
  return docs.map((doc) => heldUnfinished(doc));
});

/** A pack's documents as the collection's own instances, the ones a later server write updates; `query` is `getDocuments`'. */
export const heldDocs = async (collection, ...query) => (await collection.getDocuments(...query)).map((doc) => collection.get?.(doc.id) ?? doc);
/** `heldDocs`, with a pack that cannot be read answering as an empty one. */
const readPack = (collection, ...query) => heldDocs(collection, ...query).catch(() => []);

/**
 * Every Item this module has imported, indexed by cookbook id: the packs a
 * write lands on and the sidebar ones carrying the cookbook flag
 * (`sidebarImports`). Excludes the class templates' own copies. Cached for the
 * session; `rememberImported` adds new creations.
 */
export let importedCache = null;
/** Resolves the imported-Item index, building it on first use. */
export async function importedIndex() {
  if (importedCache) return importedCache;
  // Every Item shelf this module owns, whatever line: items are shared across books.
  const collections = ourPacksOfType("Item");
  const docs = [
    ...(await Promise.all(collections.map((c) => readPack(c)))).flat(),
    ...sidebarImports("Item"), // packs first: the write's own shelf wins when a world holds both
  ];
  const byId = new Map();
  for (const doc of docs) {
    // A class template's part is a copy that kept its definition's claim and never answers
    // for the id ("A template part is not an import", docs/importer/DECISIONS.md).
    if (doc.getFlag(MODULE_ID, TEMPLATE_PART) || !isOwnImport(doc)) continue;
    const flag = doc.getFlag(MODULE_ID, "cookbook");
    // Every id the document answers for: its own and any it absorbed on merge.
    for (const key of [flag?.id, ...(flag?.merged ?? [])]) if (key && !byId.has(key)) byId.set(key, doc);
  }
  importedCache = byId;
  return byId;
}

/** Record a freshly created import so the next dedup sees it. */
export function rememberImported(id, doc) {
  if (id && doc && importedCache && !importedCache.has(id)) importedCache.set(id, doc);
  return doc;
}

/**
 * Move a held document's answer from the cookbook id it was stamped with to the
 * one it now carries, so the next dedup asks for the new id and finds it, and
 * the old id finds nothing.
 */
export function reidentifyImported(oldId, newId, doc) {
  if (!importedCache) return doc;
  if (oldId && importedCache.get(oldId) === doc) importedCache.delete(oldId);
  if (newId && doc) importedCache.set(newId, doc);
  return doc;
}

/**
 * Imports for a cookbook id that are still being built, keyed by id. The claim
 * is the promise, as `ensureFolderPath` claims a folder: the second caller
 * waits for the first one's document. Shared by every item importer. See
 * docs/importer/DECISIONS.md, "One dedup rule for every importer: ask the
 * shelf you write to, and claim before you build".
 */
const inflightImports = new Map();

/**
 * The item for a cookbook id: the one already imported, the one another caller
 * is importing right now, or a fresh one from `build`. `build` runs at most
 * once per id per session; a build that yields nothing releases the claim so
 * a later attempt can try again.
 */
export async function claimImport(id, build) {
  return claimed(id, importedItem, rememberImported, build);
}

/**
 * The actor-side claim: the same rule against the actor collection. Nothing is
 * remembered, since actors are found by their flag. A world copy answers no
 * claim (`isWorldCopy`).
 */
export async function claimActorImport(id, build) {
  return claimed(id, (claimId) => importedActor(claimId, { copies: false }), (_id, doc) => doc, build);
}

async function claimed(id, present, remember, build) {
  // A document held for rewriting is built again, and the create under `build` writes over it.
  if (isRewriting(id)) return remember(id, await build());
  const inflight = inflightImports.get(id);
  if (inflight) {
    // The one being built may wait in the batch its asker is worked in.
    await standingBatch()?.write();
    return /** @type {unknown} */ (inflight);
  }
  // Claimed before the look, which waits: a build that ends during another caller's look would be missed by both of its checks.
  const pending = (async () => (await present(id)) ?? remember(id, await build()))();
  inflightImports.set(id, pending);
  try {
    return await pending;
  } finally {
    // The claim covers the in-flight window only. See docs/importer/DECISIONS.md, "a claim is a window, not a cache."
    inflightImports.delete(id);
  }
}

/** Drop the cache — after a bulk delete, or when the target may have changed. */
export function forgetImportedIndex() {
  importedCache = null;
  nameIndexCache = null;
  inflightImports.clear();
}

/**
 * The imported item for a cookbook id, or null: what a binding outside this
 * file asks before it points at a document.
 */
export const importedItemFor = (id) => importedItem(id);

/**
 * The key a lock lists for the imported item of a cookbook id, one a place made for itself included, or null where the world holds none. The item is the original: a copy names it as its source.
 * @param {string|undefined} id
 * @returns {Promise<{uuid: string, name: string, source: string|null}|null>}
 */
export async function importedKey(id) {
  if (!id) return null;
  const item = /** @type {{uuid: string, name: string}|null} */ (await importedItem(id)) ?? (await placeGoodUnder(id));
  return item && { uuid: item.uuid, name: item.name, source: null };
}

/** What an item made for a place is a part of (`templatePart`): no shop, deal or typed name reads it as the library's own. */
export const PLACE_GOOD = "placeGood";

/** @typedef {{_id: string, name: string, flags?: Record<string, {cookbook?: {id?: string}, templatePart?: {kind?: string, name?: string}}>}} PartRow */
/** @typedef {{id: string, uuid: string, name: string, pack: string|null, toObject: () => object}} PartDoc */
/** @typedef {{collection: string, getDocument: (id: string) => Promise<PartDoc|null>, getDocuments: (query?: object) => Promise<PartDoc[]>}} PartShelf */

/**
 * The items made for places, each with its shelf and the printed name it was made under.
 * @returns {Promise<{shelf: PartShelf, row: PartRow, claim: string, printed: string}[]>}
 */
export async function placeGoods() {
  const shelves = /** @type {PartShelf[]} */ (/** @type {unknown} */ (ourPacksOfType("Item")));
  const read = await Promise.all(shelves.map(async (shelf) => {
    const index = /** @type {Iterable<PartRow>} */ (/** @type {unknown} */ ((await shelfIndex(/** @type {never} */ (shelf))).values()));
    return [...index].flatMap((row) => {
      const { cookbook, templatePart } = row.flags?.[MODULE_ID] ?? {};
      return templatePart?.kind === PLACE_GOOD && cookbook?.id ? [{ shelf, row, claim: cookbook.id, printed: templatePart.name ?? row.name }] : [];
    });
  }));
  return read.flat();
}

/**
 * The item a place already made from the printed name `name`, with the id it was made under, or null. One the place's
 * own list names comes first, whatever its ordinal: an ordinal moves when a good before it is found in the library.
 * Without one it is the item under `id`, the one its import derives before any other, and where a repair deleted it, the
 * id it stood under.
 * @param {{id: string, listed: string, taken: Set<string>}} place its id, its own list as text, and the items this pass has given out, which this adds to
 * @param {string} id
 * @param {string} name
 * @returns {Promise<{claim: string, doc: PartDoc|null}|null>}
 */
export async function placeGoodHeld(place, id, name) {
  const held = (await placeGoods()).filter(({ claim, printed, row }) => underOwnId(row) && printed === name && isPlaceClaim(place.id, claim) && !place.taken.has(row._id));
  const under = held.filter(({ claim }) => claim === id);
  const listed = (/** @type {{row: PartRow}} */ { row }) => place.listed.includes(row._id);
  const one = under.find(listed) ?? held.find(listed) ?? under.find(({ row }) => row._id === stableDocId(id)) ?? under[0];
  if (!one) {
    const claim = takeKeptGood(place.id, name);
    return claim === null ? null : { claim, doc: null };
  }
  place.taken.add(one.row._id);
  return { claim: one.claim, doc: await one.shelf.getDocument(one.row._id) };
}

/** Whether `claim` is one a place gives the items it makes for itself: its id and an ordinal. */
const isPlaceClaim = (/** @type {string} */ place, /** @type {string} */ claim) => claim.startsWith(`${place}-t`) && /^\d+$/u.test(claim.slice(place.length + 2));

/**
 * The document ids of the items a place made for itself.
 * @param {string} place its cookbook id
 * @returns {Promise<Set<string>>}
 */
export const placeGoodIds = async (place) => new Set((await placeGoods()).filter(({ claim, row }) => underOwnId(row) && isPlaceClaim(place, claim)).map(({ row }) => row._id));

/**
 * The item a place made under `id`, whatever its name.
 * @param {string} id
 * @returns {Promise<PartDoc|null>}
 */
export async function placeGoodUnder(id) {
  const one = (await placeGoods()).find(({ claim, row }) => claim === id && underOwnId(row));
  return one ? one.shelf.getDocument(one.row._id) : null;
}

/**
 * The imported ACTOR for a cookbook id, or null — the same question against the
 * collection an actor importer writes to. `opts` is `importedActor`'s.
 */
export const importedActorFor = (id, opts) => importedActor(id, opts);

/**
 * Every document of a type the library holds: the packs', loaded, and the
 * sidebar's (`sidebarImports`). The one way to enumerate imports. See docs/importer/DECISIONS.md, "The library is the packs AND the
 * sidebar this module stamped".
 *
 * `query` narrows the answer to documents whose top-level fields equal its
 * values, each a primitive stored and prepared alike (`{ type: CLASS_TYPE }`
 * for an Item sub-type): each pack is asked for that alone, every answer is
 * held to the same equality, and a held library already holding the whole type
 * is filtered rather than read again. The answer is the type's documents the
 * query matches, in the same order as the unqueried one.
 */
export async function importedDocs(type, query = null) {
  if (!heldLibrary) return readLibrary(type, query);
  if (heldLibrary.has(type)) return matching(await heldLibrary.get(type), query);
  const key = query ? `${type}|${JSON.stringify(query)}` : type;
  if (!heldLibrary.has(key)) heldLibrary.set(key, readLibrary(type, query));
  return [...(await heldLibrary.get(key))];
}

/** The documents whose top-level fields equal every value of `query`, a copy; all of them with no query. */
const matching = (docs, query) => (query ? docs.filter((d) => Object.entries(query).every(([k, v]) => d[k] === v)) : [...docs]);

/** The library's documents of a type, read now from every pack and the sidebar; `query` is `importedDocs`'. */
async function readLibrary(type, query) {
  const packed = (await Promise.all(ourPacksOfType(type).map((c) => (query ? readPack(c, query) : readPack(c))))).flat();
  // The server's answer is held to the same test, so a query it reads otherwise (a key it drops) widens nothing.
  return matching([...packed.filter((doc) => underOwnId(doc)), ...sidebarImports(type)], query);
}

/** One reading of the library per type, or per type and query, while `holdingLibrary` runs, else null. */
let heldLibrary = null;

/**
 * Run `pass` with one reading of the library per type: every `importedDocs`
 * inside it answers from the first read of its type, copied, and a queried one
 * from a held read of its whole type, else from the first read of its type and
 * query. Only for a pass that writes nothing. A hold already standing is used.
 */
export async function holdingLibrary(pass) {
  if (heldLibrary) return pass();
  heldLibrary = new Map();
  try {
    return await pass();
  } finally {
    heldLibrary = null;
  }
}

/**
 * Whether a document a list was made of still stands, for a loop that may have waited since: a Judge may delete one
 * while an import is paused.
 * @param {unknown} given
 * @returns {boolean}
 */
export function stillHeld(given) {
  if (!runStands()) return true;
  const doc = /** @type {{id: string, pack?: string|null, documentName: string, parent?: {items?: {has: (id: string) => boolean}}|null}} */ (given);
  if (doc.parent) return stillHeld(doc.parent) && Boolean(doc.parent.items?.has(doc.id));
  return holdsIn(doc.documentName, doc.pack ?? null)(doc.id);
}

/** Forget what this seat remembers of the library, which may have changed under a paused import. */
export function forgetLibrary() {
  forgetImportedIndex();
  folderCache.clear();
  packCache.clear();
}

/**
 * The marked documents of the module's own shelves whose making was cut off, by type.
 * @type {(type: string) => Promise<object[]>}
 */
async function cutOff(type) {
  const found = await Promise.all(ourPacksOfType(type).map(async (pack) => {
    const index = await pack.getIndex({ fields: [UNFINISHED] });
    const ids = [...index].filter((row) => row.flags?.[MODULE_ID]?.cookbook?.unfinished === true).map((row) => row._id);
    return Promise.all(ids.map((id) => pack.getDocument(id)));
  }));
  return found.flat().filter(Boolean);
}

/**
 * Removes what a closed browser left half made, so the import makes it again under the id it had. A world copy is never one.
 * @returns {Promise<number>} how many went
 */
export async function removeUnfinished() {
  let gone = 0;
  for (const type of ["Actor", "Item"]) {
    const removed = /** @type {number} */ (await deleteImported(type, await cutOff(type)));
    gone += removed;
  }
  if (gone) forgetImportedIndex();
  return gone;
}

/** Delete imported documents of a type from wherever the library lives. */
export async function deleteImported(type, docs) {
  if (!docs.length) return 0;
  // Grouped by the pack each document is on: the list can span lines.
  const byPack = new Map();
  for (const doc of docs) {
    const key = doc.pack ?? "";
    if (!byPack.has(key)) byPack.set(key, []);
    byPack.get(key).push(doc.id);
  }
  const cls = foundry.utils.getDocumentClass(type);
  for (const [pack, ids] of byPack) {
    await cls
      .deleteDocuments(ids, pack ? { pack } : {})
      .catch((error) => {
        console.warn(`${MODULE_ID} | delete ${ids.length} ${type}(s) from ${pack || "the sidebar"}`, error);
      });
  }
  return docs.length;
}

/**
 * Every imported item keyed by lower-cased name, for the lookup an id cannot
 * answer: a printed list that names an ability in words. Built once and handed
 * to a loop, since the index is a compendium read.
 */
export async function importedItemsByName() {
  const byName = new Map();
  for (const doc of (await importedIndex()).values()) {
    const key = doc.name?.toLowerCase();
    if (key && !byName.has(key)) byName.set(key, doc);
  }
  return byName;
}

/**
 * Shelf re-reads in flight, keyed by pack collection id (see `liveCopy`), so
 * concurrent workers share one re-read of an evicted pack.
 */
const shelfReloads = new Map();

/**
 * The live document behind a cached one, or null once it is really gone.
 * Presence is asked of a compendium's index, which survives an eviction, and
 * the document is re-read only once the index says yes. A world document
 * answers from its own collection. See docs/importer/DECISIONS.md, "A compendium is a
 * cache; presence is asked of its index".
 */
async function liveCopy(doc) {
  if (!doc.pack) return doc.collection?.get?.(doc.id) ?? null;
  const pack = game.packs.get(doc.pack);
  if (!pack?.index?.has(doc.id)) return null;
  if (pack.has(doc.id)) return pack.get(doc.id);
  let pending = shelfReloads.get(doc.pack);
  if (!pending) {
    // The whole shelf: the eviction dropped every id the caller's loop will ask for.
    pending = pack.getDocuments().catch(() => []);
    shelfReloads.set(doc.pack, pending);
    pending.finally(() => shelfReloads.delete(doc.pack));
  }
  await pending;
  return pack.get(doc.id) ?? null;
}

/**
 * The already-imported item for this cookbook id, or null. A cached hit is
 * confirmed by `liveCopy` before it is trusted, and a stale one is dropped.
 */
export const importedItem = async (id) => {
  const cached = (await importedIndex()).get(id) ?? null;
  if (!cached) return null;
  const live = await liveCopy(cached);
  // A re-read after an eviction builds new instances; the index takes the pack's current one.
  if (live && live !== cached) importedCache?.set(id, live);
  if (live) return live;
  importedCache?.delete(id);
  return null;
};

/**
 * Of the rows or documents that answer for one cookbook id, the one under the
 * id its import derives, else the first: a world that holds a creature twice
 * links to the same one whatever order its shelf lists them in.
 * @template {{_id?: string|null}} T
 * @param {T[]} rows
 * @param {string} id
 * @returns {T|undefined}
 */
const firstMade = (rows, id) => rows.find((r) => r._id === stableDocId(id)) ?? rows[0];

/**
 * The already-imported actor for this cookbook id, or null: the actor-side
 * counterpart of `importedItem`, not indexed. The world answers first, copies
 * included, so a scene's places link to one another; `copies: false` asks for
 * the library's own document (`isWorldCopy`). A group's base actor (`templateFor`)
 * carries the stamp of the creature it was made from and answers in neither case.
 *
 * A read, never a write: the own shelf is found (`findLibraryPack`), never
 * opened through `packFor`, which mints the pack it is asked for.
 *
 * @param {string} id
 * @param {{ copies?: boolean }} [options]
 * @returns {Promise<Actor.Implementation | null>}
 */
export async function importedActor(id, { copies = true } = {}) {
  // A place another book took over answers for the id it was made under too (`merged`).
  const world = firstMade(game.actors.filter(
    (a) => answersFor(a.getFlag(MODULE_ID, "cookbook"), id) && !a.flags?.[MODULE_ID]?.templateFor && (copies || isOwnImport(a)),
  ), id);
  if (world) return world;
  // Its own shelf first (where `createDoc` put it), then the others.
  const own = findLibraryPack("Actor", lineOf(bookOfCookbookId(id)));
  const others = ourPacksOfType("Actor").filter((p) => p !== own);
  const collections = own ? [own, ...others] : others;
  for (const collection of collections) {
    // The cookbook flag is not a default index field, so it is asked for.
    const index = await collection.getIndex({ fields: [`flags.${MODULE_ID}.cookbook.id`, `flags.${MODULE_ID}.cookbook.merged`] }).catch(() => null);
    const row = firstMade([...(index ?? [])].filter((r) => isOwnImport(r) && answersFor(r.flags?.[MODULE_ID]?.cookbook, id)), id);
    if (row) return collection.getDocument(row._id);
  }
  return null;
}

/**
 * The imported roll table for a cookbook id — the world's own first, then the
 * shelves — or null. A link (a scene's incident list, a zone's table) takes
 * whichever answers; `copies: false` asks for the library's own table and
 * passes over a copy (`isOwnImport`), which is what a write wants.
 */
export async function importedTable(id, { copies = true } = {}) {
  const world = game.tables.find((t) => t.getFlag(MODULE_ID, "cookbook")?.id === id && (copies || isOwnImport(t)));
  if (world) return world;
  for (const collection of ourPacksOfType("RollTable")) {
    const index = await collection.getIndex({ fields: [`flags.${MODULE_ID}.cookbook.id`] }).catch(() => null);
    const row = /** @type {{_id: string, flags?: Record<string, {cookbook?: {id?: string}}>}[]} */ ([...(index ?? [])]).find((r) => r.flags?.[MODULE_ID]?.cookbook?.id === id && isOwnImport(r));
    if (row) return collection.getDocument(row._id);
  }
  return null;
}

/**
 * The library's own creature for an id a place's row names, or for the later printing that is imported in its stead (`deferTarget`).
 * @param {string} id
 * @returns {Promise<Actor.Implementation | null>}
 */
export async function creatureHeld(id) {
  const held = /** @type {Actor.Implementation | null} */ (await importedActor(id, { copies: false }));
  const later = /** @type {{entry?: {meta?: {revisedBy?: string}}} | null} */ (held ? null : cookbookEntry(id))?.entry?.meta?.revisedBy;
  return later ? /** @type {Promise<Actor.Implementation | null>} */ (importedActor(later, { copies: false })) : held;
}

/**
 * Resolves the folder at the end of a path of at most two names in the type's pack for a line, creating each
 * missing level, or null when a path has no name. The walk is lib's `ensureFolderIn`, claiming each level in
 * `folderCache` and stamping a sidebar folder as a pack's.
 */
export async function ensureFolderPath(type, names, /** @type {unknown} */ line = null) {
  const pack = await packFor(type, line);
  return ensureFolderIn(pack ? (game.packs.get(pack) ?? null) : null, type, names, { claims: folderCache, stampSidebar: true });
}

/**
 * The folder an entry of this kind belongs in, created as needed inside its
 * book's line pack.
 */
export const targetFolder = (type, bookId, group) =>
  ensureFolderPath(type, [bookLabel(bookId), group], lineOf(bookId));

/**
 * Every cookbook id already held for one document type: the sidebar collection
 * plus every owned pack's index (no document is loaded). Every presence
 * question routes through here. See
 * docs/importer/DECISIONS.md, "One dedup rule for every importer: ask the
 * shelf you write to, and claim before you build".
 */
export async function importedIdsOfType(type, worldCollection) {
  // Never a class template's part (it inherits the definition's id) and never a
  // copy of an import (`isWorldCopy`), which would stop a rebuild restoring the library's own.
  const part = (flags) => Boolean(flags?.[MODULE_ID]?.[TEMPLATE_PART]);
  // Every id a document answers for, a merged one included (`claimIds`).
  const ids = new Set(
    [...worldCollection]
      .filter((d) => !part(d.flags) && isOwnImport(d))
      .flatMap((d) => claimIds(d.getFlag(MODULE_ID, "cookbook"))),
  );
  // Every shelf: a batch mixes lines.
  for (const collection of ourPacksOfType(type)) {
    // A failed index read is loud: an empty set reads as "nothing imported yet".
    const index = await collection
      .getIndex({ fields: [`flags.${MODULE_ID}.cookbook.id`, `flags.${MODULE_ID}.cookbook.merged`, `flags.${MODULE_ID}.${TEMPLATE_PART}`] })
      .catch((error) => {
        console.warn(
          `${MODULE_ID} | importedIdsOfType: index of ${collection.collection} unreadable — imported ${type}s may be recreated`,
          error,
        );
        return null;
      });
    for (const row of index ?? []) {
      if (part(row.flags) || !underOwnId(row)) continue;
      for (const id of claimIds(row.flags?.[MODULE_ID]?.cookbook)) ids.add(id);
    }
  }
  return ids;
}

/**
 * Cookbook ids already held as actors, wherever imports go. A monster import
 * always creates, so every actor import path filters through this.
 */
export const importedIdSet = () => importedIdsOfType("Actor", game.actors);

/** Whether an actor is a creature made from an adventure's own line, and so holds that line's figures and not the creature's. */
const isFromLine = (/** @type {unknown} */ actor) => {
  const { type, flags } = /** @type {{type?: string, flags?: Record<string, {cookbook?: {kind?: string}} | undefined>}} */ (actor);
  return type === "monster" && flags?.[MODULE_ID]?.cookbook?.kind === "kind.npc";
};

/**
 * Imported actors of one type, wherever imports live (sidebar and packs). Never
 * one that carries no claim, which a person made, never a copy
 * dragged out of the library (`isWorldCopy`), which is the Judge's, and never a
 * creature made from a room's own stat line (`statLinePlace`) or an adventure's
 * (`isFromLine`), which answers for it and not for its name. Of two under one claim, `firstMade`'s alone.
 */
export async function importedActorsOfType(type) {
  const docs = (await Promise.all(ourPacksOfType("Actor").map((c) => readPack(c, { type })))).flat();
  const imports = [...game.actors.filter((a) => a.type === type), ...docs].filter((a) => isOwnImport(a) && !statLinePlace(claimedId(a)) && !isFromLine(a));
  const byClaim = Map.groupBy(imports, claimedId);
  return imports.filter((a) => a === firstMade(byClaim.get(claimedId(a)) ?? [], claimedId(a)));
}

/**
 * Monster type key → folder name, following the stat block's own taxonomy.
 */
const TYPE_FOLDER = {
  animal: "Animals",
  beastman: "Beastmen",
  construct: "Constructs",
  enchanted: "Enchanted",
  giant: "Giants",
  humanoid: "Humanoids",
  incarnation: "Incarnations",
  monstrosity: "Monstrosities",
  ooze: "Oozes",
  plant: "Plants",
  undead: "Undead",
  vermin: "Vermin",
};

/**
 * Type keys in filing priority: when a block prints several, the first listed
 * here wins.
 */
const TYPE_PRIORITY = ["beastman", "incarnation", "undead", "construct", "ooze", "plant", "giant", "vermin", "monstrosity", "animal", "humanoid", "enchanted"];
/** The one type key a node files under: the first in priority order among its type keys, else its first. */
export function primaryTypeOf(node) {
  const t = node?.fields?.stats?.type;
  const keys = (t?.keys ?? (t?.key ? [t.key] : [])).map((k) => String(k).toLowerCase());
  if (!keys.length) return null;
  for (const p of TYPE_PRIORITY) if (keys.includes(p)) return p;
  return keys[0];
}

/** Folder name for a type key, or null. */
const typeFolderOf = (key) => (key ? TYPE_FOLDER[String(key).toLowerCase()] ?? null : null);

/**
 * The display group an actor-kind entry files under: the book's authored
 * section group, else its stat-block TYPE, else a bucket for the kinds that
 * have no type at all (generator templates, NPCs, vehicles).
 */
function actorGroupOf(found, id, { type = null } = {}) {
  const authored = found?.entry?.meta?.group;
  if (authored === ENGINE_GROUP) return "Vehicles";
  if (authored) return authored;
  const kind = found?.entry?.kind;
  // A family or monster template is a generator with no stat block to type.
  if (kind === "kind.monsterFamily" || kind === "kind.monsterTemplate") return "Templates";
  // A vehicle is a table row with no type either.
  if (kind === "kind.vehicle") return "Vehicles";
  const byType = typeFolderOf(type);
  if (byType) return byType;
  if (kind === "kind.npc") return "NPCs";
  if (kind === "kind.pregen") return "Pregenerated";
  return null;
}

/**
 * The one destination rule for a cookbook actor; every actor importer asks it.
 */
export function actorFolderFor(id, found = cookbookEntry(id), opts = {}) {
  // The Animals shelf is cross-book but built in the pack the entry's own book writes to.
  const path = isAnimalEntry(found?.entry) ? ["Animals"] : [bookLabel(bookOf(found)), actorGroupOf(found, id, opts)];
  // The claim's line, as the write takes it: an engine stands on its series' open shelf, not the Judge's.
  return ensureFolderPath("Actor", path, lineOfClaim(id, bookOf(found)));
}

/** Pre-create every folder a batch will need, before the workers fan out. */
export async function prepareFolders(type, ids) {
  const seen = new Set();
  for (const id of ids) {
    const found = cookbookEntry(id);
    const group = type === "Actor" ? actorGroupOf(found, id) : (found?.entry?.meta?.group ?? null);
    const key = `${bookOf(found)}|${isAnimalEntry(found?.entry) ? "@animal" : (group ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (type === "Actor") await actorFolderFor(id, found);
    else await targetFolder(type, bookOf(found), group);
  }
}

/** How many entries a bulk import works on at once. */
export const IMPORT_CONCURRENCY = 4;

/**
 * Actor-kind entry ids across every open book, in book then page order.
 */
export function actorEntriesAcrossBooks() {
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b));
  const rows = [];
  for (const bookId of openBooks) {
    const cb = data.books.get(bookId);
    for (const [id, e] of Object.entries(cb.entries)) {
      if (actorKindOf(e)) rows.push({ id, entry: e, bookId });
    }
    // Families ride the same list as synthesized rows; their members stay listed too.
    for (const id of Object.keys(cb.families ?? {})) {
      rows.push({ id, entry: cookbookEntry(id).entry, bookId });
    }
  }
  rows.sort((a, b) => a.bookId.localeCompare(b.bookId) || a.entry.pages[0] - b.entry.pages[0] || a.id.localeCompare(b.id));
  return { openBooks, rows };
}

/** Every entry id that is a MEMBER of some family in the given cookbook set. */
export function familyMemberIds() {
  const members = new Set();
  for (const cb of data.books.values()) {
    for (const fam of Object.values(cb.families ?? {})) for (const m of fam.members) members.add(m.id);
  }
  return members;
}

/** A plain copy of a document's system data. */
export const sysObject = (doc) =>
  typeof doc?.system?.toObject === "function" ? doc.system.toObject() : foundry.utils.deepClone(doc?.system ?? {});

/** The shelf of the magic items made from the books' lists. */
export const LISTED_SHELF = "Listed Magic Items";

/**
 * Items are filed by content type, not by book. The id's namespace picks the
 * shelf.
 */
export const ITEM_SHELF = {
  "def.prof": "Proficiencies",
  "def.power": "Class Powers",
  // Drawbacks are `kind.power` items with their own id namespace.
  "def.drawback": "Drawbacks",
  "def.skill": "Skills",
  "def.language": "Languages",
  "def.class": "Classes",
  "def.equip": "Equipment",
  "def.weapon": "Weapons",
  "def.armor": "Armor",
  "def.trap": "Traps",
  "def.spell": "Spells",
  "def.variation": "Variations",
  "def.merchandise": "Merchandise",
  // The price list's own rows cannot join the described entries' group shelves (see importPriceList).
  "def.priced": "Equipment",
  // Potions and arms the books only list by name; no entry describes one.
  "def.magicrow": LISTED_SHELF,
  // Races are `acks-extras.race` items the class builder binds.
  "def.race": "Races",
};

/**
 * Sub-shelf a whole namespace takes, read before the entry's own group since a
 * priced row has no entry to ask.
 */
const SHELF_SUB = { "def.priced": "Price List" };

/** The first two segments of a cookbook id, which pick its Item shelf. */
export const shelfKeyOf = (id) => String(id ?? "").split(".").slice(0, 2).join(".");
const itemShelfFor = (id) => {
  const key = shelfKeyOf(id);
  const shelf = ITEM_SHELF[key] ?? null;
  // An unmapped namespace is a missing ITEM_SHELF row: say which.
  if (!shelf && key) console.warn(`${MODULE_ID} | no item shelf for id namespace "${key}" — filing at the top level.`);
  return shelf;
};

/**
 * Sub-shelves under a top shelf, from the entry's own `meta.group`; a group
 * nobody declared lands on the top shelf. Titles are folder display strings.
 */
const GROUP_SHELF = {
  gear: "Adventuring Gear",
  shield: "Shields",
  clothing: "Clothing",
  animal: "Animals",
  provisions: "Provisions",
  lodging: "Lodging",
  structure: "Structures",
  vehicle: "Vehicles",
};

/** Sub-shelf of the classes shelf for a class printed in an earlier edition (`meta.edition`). */
const EDITION_SHELF = { acks1: "ACKS I" };

/**
 * Alphabet bands for a shelf whose source is a flat alphabetical list (the JJ
 * class powers declare no taxonomy).
 */
const LETTER_BANDS = [["A", "D"], ["E", "H"], ["I", "L"], ["M", "P"], ["Q", "T"], ["U", "Z"]];
const letterBand = (name) => {
  const c = String(name ?? "").trim().charAt(0).toUpperCase();
  const band = LETTER_BANDS.find(([a, z]) => c >= a && c <= z);
  return band ? `${band[0]}–${band[1]}` : null;
};

/** The one destination rule for a cookbook item: shelf, then sub-shelf. */
function itemShelfPath(id) {
  const shelf = itemShelfFor(id);
  if (!shelf) return [];
  const fixed = SHELF_SUB[shelfKeyOf(id)];
  if (fixed) return [shelf, fixed];
  const entry = cookbookEntry(id)?.entry;
  // Proficiencies split general / class / combat, from `meta.general` and the kind.
  if (shelf === "Proficiencies") {
    const sub
      = entry?.kind === "kind.combatProficiency" ? "Combat"
        : entry?.meta?.general === true ? "General"
          : entry?.meta?.general === false ? "Class"
            : null;
    return [shelf, sub];
  }
  // Class powers have no authored grouping: file by letter.
  if (shelf === "Class Powers") return [shelf, letterBand(entry?.name ?? "")];
  // A class printed in an earlier edition sits in a sub-shelf of its own.
  if (shelf === "Classes") return [shelf, EDITION_SHELF[entry?.meta?.edition] ?? null];
  return [shelf, GROUP_SHELF[entry?.meta?.group] ?? null];
}

/**
 * The folder a definition id's item files under, created on demand; every item
 * importer asks this. The shelf comes from the id's first two segments alone,
 * so an id with no register entry still lands on its shelf. The pack the shelf
 * is built in is the claim's line (`lineOfClaim`). See docs/importer/DECISIONS.md, "Organize is deleted, because destination
 * has one author".
 */
export async function ensureItemFolder(id = null, book = bookOf(cookbookEntry(id))) {
  return ensureFolderPath("Item", itemShelfPath(id), lineOfClaim(id, book));
}

/** Create every item shelf (and equipment sub-shelf) before parallel imports. */
export async function prepareItemShelves() {
  for (const shelf of new Set(Object.values(ITEM_SHELF))) await ensureFolderPath("Item", [shelf]);
  // Only groups the shipped cookbook uses, so no empty folder is created.
  const groups = new Set();
  for (const id of cookbookEquipmentIds()) {
    const entry = cookbookEntry(id)?.entry;
    // Animals and artillery file under Actors when the world can hold them (`isActorEntry`).
    if (isActorEntry(entry)) continue;
    const g = entry?.meta?.group;
    if (GROUP_SHELF[g]) groups.add(GROUP_SHELF[g]);
  }
  for (const g of groups) await ensureFolderPath("Item", [ITEM_SHELF["def.equip"], g]);
}

/* -------------------------------------------- */
/*  Same name, two books                        */
/* -------------------------------------------- */

/**
 * Whether the name index holds an item: gear alone, since a trap or an ability of the same name is another thing; and no
 * class's copy, which is not a definition.
 * @param {unknown} doc
 * @returns {boolean}
 */
const isNamedGear = (doc) => {
  const { type, flags } = /** @type {{type: string, flags?: Record<string, {templatePart?: object}|undefined>}} */ (doc);
  return /** @type {readonly string[]} */ (PHYSICAL_ITEM_TYPES).includes(type) && !flags?.[MODULE_ID]?.templatePart;
};

/**
 * The library's gear keyed by every printed form of its name. Cached beside
 * `importedIndex` and dropped by the same `forgetImportedIndex`; `rememberName`
 * keeps it current as documents arrive.
 */
let nameIndexCache = null;
/** The imported gear grouped by name key, built once and shared by the run. */
export async function libraryNameIndex() {
  if (nameIndexCache) return nameIndexCache;
  const map = new Map();
  for (const doc of await importedDocs("Item")) {
    if (!isNamedGear(doc)) continue;
    for (const k of nameKeys(printedName(doc))) {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(doc);
    }
  }
  nameIndexCache = map;
  return map;
}

/** Teach the name index about a document, so the next import sees it. */
function rememberName(doc) {
  if (!nameIndexCache || !doc?.name) return doc;
  if (!isNamedGear(doc)) return doc;
  for (const k of nameKeys(printedName(doc))) {
    if (!nameIndexCache.has(k)) nameIndexCache.set(k, []);
    if (!nameIndexCache.get(k).includes(doc)) nameIndexCache.get(k).push(doc);
  }
  return doc;
}

/**
 * The name a document was printed under, before any book tag was added; kept
 * on the flag to judge collisions. See docs/importer/DECISIONS.md, "Same
 * name, two books: merge unless they differ beyond their source".
 */
export const printedName = (doc) => doc.getFlag(MODULE_ID, "cookbook")?.printed ?? doc.name;
