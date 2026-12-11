/**
 * Importing runtime: adventure journals, points of interest, keyed places and factions; region rows and
 * markets are written by `region-places.mjs`, which this file routes to.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { bookText, entryText, entryTable, escapeText, sumsUpdate } from "../prose.mjs";
import { placePairs } from "../place-pair.mjs";
import { unstampedTwins } from "../refresh.mjs";
import {
  isPoiEntry, poiGroupOf, districtPlaceId, districtPlaceData, poiLocationData, isRegionSite, isRegionOverview, isMapPlace, regionGroupOf,
  keySpacesOf, isKeyedPlace, keyedParentId, occupantsOf, occupantFigures,
  adventurePlaceData, adventurePlaceId, CREATURE_REPLACEMENTS, replacementOf,
} from "../poi-binding.mjs";
import {
  isOrganisationRow, organisationData, organisationPlan, owedRelations, isStrengthGridRow, strengthPlan,
  strengthFromGrid, controlledRegions,
} from "../faction-binding.mjs";
import { printedNameOf, withoutKeyNumber } from "../printed-name.mjs";
import { isSceneExtraction, isRegionExtraction } from "../scene-binding.mjs";
import { FACTION_TYPE } from "../../factions/constants.mjs";
import { isPlaceRole } from "../../location/constants.mjs";
import { occupantRow } from "../../lib/place.mjs";
import { docOf } from "../../lib/util.mjs";
import { isWorldCopy } from "../../lib/library.mjs";
import { BOOKS, laterBook } from "../books.mjs";
import { executeEntry } from "../executor.mjs";
import { progressBar } from "../progress.mjs";
import { journalCookbookId } from "../adventure-binding.mjs";
import { nameKeys, creatureKeys } from "../../lib/vocab.mjs";
import { lineOf, bookOfCookbookId, data, ctx, bookLabel, ACTOR_KINDS, stampForEntry } from "./state.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import * as journalRecords from "../transforms/journal-records.mjs";
import * as factionRecords from "../transforms/faction-records.mjs";
import { rosterLinkRows } from "./roster-links.mjs";
import {
  packFor, rewriteScope, isRewriting, blockTarget, writeRowBlock, keepsJudgeFigure, blockDigestIn, writeJournalPage,
  wasRewritten, createDoc, claimActorImport, importedActor, ensureFolderPath, importedActorsOfType, heldDocs,
} from "./target.mjs";
import { bindNpc } from "./monster.mjs";
import {
  lazyActorFolder, pairRow, pairedPlace, joinPaired, siteBindPatch, writeRegionPlace,
  writeKeyedRegionPlace,
} from "./region-places.mjs";
import { isRegionKeyed } from "../transforms/region-places.mjs";
import { openRegionBook } from "../region-press.mjs";

/** The place a market stands on (`region-places.mjs`), re-exported for the domain step. */
export { marketPlaceId } from "./region-places.mjs";

/* -------------------------------------------- */
/*  Adventure binding (AX line)                 */
/* -------------------------------------------- */

/** The kinds that bind to a journal page: a keyed room, a setting-detail table, and a passage read whole. */
const JOURNAL_KINDS = new Set(["kind.location", "kind.settingTable", "kind.prose"]);

/**
 * A page's title. A keyed room and a table are named by their row; a passage
 * is named by what it is (`meta.title`), since its page prints a title as a
 * picture.
 */
const journalPageName = (e) => (e.kind === "kind.prose" ? (e.meta?.title ?? e.name) : e.name);

/** The journal pages' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
const JOURNAL_SPEC = Object.freeze({ label: "journals", noun: "journal page", serves: journalRecords.serves, node: journalRecords.nodeOf });

/**
 * A page-bound entry. A keyed place of a settlement's quarter, a region's site,
 * overview or map place, and an adventure's keyed area or key space, is a
 * location ACTOR or its notes (`cookbookImportPoiPlaces`) and is not a page as well.
 * `spaces` is the book's `keySpacesOf`.
 */
export const journalBound = (e, id, spaces) =>
  JOURNAL_KINDS.has(e.kind) && !isPoiEntry(e) && !isRegionSite(e) && !isRegionOverview(e) && !isMapPlace(e) && !isKeyedPlace(e, id, spaces);

/** A book's page-bound entries, as `[id, entry]`. */
const journalEntriesOf = (entries) => {
  const spaces = keySpacesOf(entries);
  return Object.entries(entries).filter(([id, e]) => journalBound(e, id, spaces));
};

/**
 * Journals: one JournalEntry per meta.group, one page per keyed entry. A
 * location's page body is the room's own text + creature names (the
 * seat-extracted creature lookups, deferring to the ACKS II entry when the
 * register maps one); a setting table's is the printed rows laid out as a
 * table under the register's header words; a passage's is its paragraphs.
 * Pages update in place on re-import. A page whose stored text holds a Judge's
 * prose, or an edit inside its stamped block, that differs from the build
 * keeps it (`writeJournalPage`) and is counted in `preserved`: outside a
 * repair always, and inside a merged repair unless its decision takes it, where
 * a page kept is listed as a held edit.
 * `books` scopes the run to those book ids; otherwise every open book is
 * written. `created.journals` lists the uuids of the journals this run made. A
 * run with nothing to write resolves null with no notice when it is scoped or
 * `quiet` (one step of a batch).
 */
export async function cookbookImportJournals({ books = null, quiet = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(`${MODULE_ID} | GM only (creates journals).`);
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!books || books.includes(b)));
  const created = { journals: [] };
  let made = 0;
  let updated = 0;
  let preserved = 0;
  let refused = 0;
  // Books with a page that could not be read at all, with the reason where there is one.
  const closed = new Map();
  let unread = 0;
  // Counted up front so the bar can say how far through the pages it is.
  const total = openBooks.reduce((n, b) => n + journalEntriesOf(data.books.get(b).entries).length, 0);
  if (!total && (quiet || books)) return null;
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressJournals`), total);
  try {
    for (const bookId of openBooks) {
      const cb = data.books.get(bookId);
      const locs = journalEntriesOf(cb.entries);
      if (!locs.length) continue;
      // The book is the folder, so a journal is named by its group alone.
      const folder = await ensureFolderPath("JournalEntry", [bookLabel(bookId)], lineOf(bookId));
      const groups = new Map();
      for (const [id, e] of locs) {
        const g = e.meta?.group ?? BOOKS[bookId]?.label ?? bookId;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push([id, e]);
      }
      // Journals go wherever imports go, so the presence lookup reads the same target.
      const journalPack = await packFor("JournalEntry", lineOf(bookId));
      const journals = journalPack ? await heldDocs(game.packs.get(journalPack)) : [...game.journal];
      for (const [group, list] of groups) {
        // The cookbook id is what a book's Adventure carries a document by.
        const journalId = journalCookbookId(bookId, group);
        let journal = journals.find((j) => j.getFlag(MODULE_ID, "cookbook")?.id === journalId);
        if (journal) {
          // Re-file and re-title a journal whose folder or name is not the book's current one.
          const move = {};
          if (journal.name !== group) move.name = group;
          if ((journal.folder?.id ?? null) !== folder.id) move.folder = folder.id;
          if (Object.keys(move).length) await journal.update(move);
        } else {
          journal = await createDoc(JournalEntry, {
            name: group,
            folder: folder.id,
            flags: { [MODULE_ID]: { cookbook: stampForEntry(null, { id: journalId, cite: "", book: bookId }) } },
          });
          if (journal?.uuid) created.journals.push(journal.uuid);
        }
        list.sort((a, b) => (a[1].pages[0] - b[1].pages[0]) || a[0].localeCompare(b[0]));
        let sort = 0;
        for (const [id, e] of list) {
          sort += 100;
          if (!listed(JOURNAL_SPEC, id)) {
            bar.step(e.name);
            continue;
          }
          const { node, reason, refusal } = await pressedNode(id, JOURNAL_SPEC);
          // No node is a box that no longer frames its room (a printing that
          // moved the text, a file read into the wrong slot, or a read that
          // threw), which is refused rather than written. A book whose file the
          // handle could not verify, or whose text is read from a picture with no
          // PDF here, is not read at all, and is counted apart.
          if (!node) {
            if (reason === "book-closed" || reason === "needs-pdf") {
              unread++;
              closed.set(bookId, reason === "book-closed" ? (refusal ?? "") : "");
            } else refused++;
            bar.step(e.name);
            continue;
          }
          const creatures = Object.values(node.fields?.creatures ?? {}).filter((c) => c && (c.ref || c.text));
          // The creature line is a cross-reference to the imported creatures, not prose.
          const creatureHtml = creatures.length
            ? `<p><strong>Creatures:</strong> ${creatures.map((c) => escapeText(c.text)).join(" · ")}</p>`
            : "";
          // `creatureHtml` stays what `CREATURE_LINE` matches, so an untouched page is never read as an edit.
          // A setting table's page holds the executor's label/text pairs as a table.
          const content =
            e.kind === "kind.settingTable" ? entryTable(node, id, e.cite, e.columns ?? []) : entryText(node, id, e.cite) + creatureHtml;
          const existing = journal.pages.find((p) => p.getFlag(MODULE_ID, "cookbook")?.id === id);
          if (existing) {
            if ((await writeJournalPage(existing, content, sort, e.cite ?? "")) === "kept") preserved++;
            else updated++;
          } else {
            await journal.createEmbeddedDocuments("JournalEntryPage", [
              {
                name: journalPageName(e),
                type: "text",
                sort,
                text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML },
                flags: { [MODULE_ID]: { cookbook: stampForEntry(e, { id, cite: e.cite ?? "", book: bookId, sum: blockDigestIn(content, id) }) } },
              },
            ]);
            made++;
          }
          bar.step(e.name);
        }
      }
    }
  } finally {
    bar.finish();
  }
  // A run that refused everything is a wrong file or an unread printing, not an empty book.
  const unreadBooks = [...closed].map(([b, why]) => `${bookLabel(b)} could not be read${why ? ` (${why})` : ""}`).join("; ");
  if (!made && !updated && !preserved && unread)
    return ui.notifications.warn(`${MODULE_ID} | journals: ${unreadBooks} — none written.`);
  if (!made && !updated && !preserved && refused)
    return ui.notifications.warn(`${MODULE_ID} | journals: ${refused} page(s) did not match the cookbook (different printing?) — none written.`);
  if (!made && !updated && !preserved) {
    if (quiet || books) return null;
    return ui.notifications.warn(`${MODULE_ID} | no journal pages in any open book — connect a book with keyed rooms, setting tables or passages.`);
  }
  ui.notifications.info(
    `${MODULE_ID} | journals: ${made} page(s) created, ${updated} refreshed${preserved ? `, ${preserved} kept (edited)` : ""}${refused ? `, ${refused} skipped (page did not match the cookbook)` : ""}${unread ? `, ${unread} not read (${unreadBooks})` : ""}, on each book's JournalEntry shelf.`,
  );
  return { made, updated, preserved, refused: refused + unread, created };
}

/**
 * Points of interest: the keyed places of a settlement's quarters, as
 * location ACTORS nested quarter → city, rather than as journal pages. Each
 * point is `poiLocationData`, named by the heading the Judge's page prints
 * under its key number (the cookbook ships only the number). Presence is
 * asked by cookbook id before the page is read. A journal page already
 * holding a point stays: nothing here deletes.
 * See docs/importer/DECISIONS.md, "A settlement's keyed places are actors,
 * nested quarter → city" and "A quarter's overview is the notes of the
 * quarter's place".
 *
 * A region's rows ride the same step (`writeRegionPlace`): its sites are places
 * under the region's own place, and its overview is that place's notes. So do
 * an adventure's key spaces and keyed areas (`importKeyedPlace`), each a place
 * under the one it sits inside, its stat lines its roster. A place another
 * book prints too is one place: a row whose pair already stands joins it
 * (`joinPaired`) instead of making a second. `books` scopes the run to those
 * book ids and `ids` to those rows; `created` lists the uuids of the keyed
 * and region places (the book's own place and the region's among them) and
 * stat-line creatures it made. With no place to write, a run scoped to books
 * or `quiet` (one step of a batch) resolves null with no notice.
 */
export async function cookbookImportPoiPlaces({ books = null, ids = null, quiet = false } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(`${MODULE_ID} | GM only (creates actors).`);
  const openBooks = [...data.books.keys()].filter((b) => openRegionBook(b) && (!books || books.includes(b)));
  const jobs = [];
  for (const bookId of openBooks) {
    const entries = data.books.get(bookId).entries;
    const spaces = keySpacesOf(entries);
    for (const [id, e] of Object.entries(entries)) {
      if (ids && !ids.includes(id)) continue;
      if (isPoiEntry(e)) jobs.push({ bookId, id, e, group: poiGroupOf(e.meta?.group) });
      else if (isRegionSite(e) || isRegionOverview(e) || isMapPlace(e)) jobs.push({ bookId, id, e, region: regionGroupOf(e.meta.group).kind });
      else if (isKeyedPlace(e, id, spaces)) jobs.push({ bookId, id, e, keyed: true });
    }
  }
  // A key space may sit in a point of interest, so those are made before it. A
  // region's rows come first: one may stand on the book's own settlement, which
  // another printing of the same place may already hold.
  jobs.sort((a, b) => (a.keyed ? 2 : a.region ? 0 : 1) - (b.keyed ? 2 : b.region ? 0 : 1));
  if (!jobs.length) {
    if (quiet || books) return null;
    return ui.notifications.warn(`${MODULE_ID} | no keyed places in any open book — connect a settlement or an adventure first.`);
  }
  let made = 0;
  let described = 0;
  let already = 0;
  let stamped = 0;
  let refused = 0;
  const tally = { made: 0, regions: 0, bound: 0, already: 0, stamped: 0, refused: 0, rostered: 0, creatures: 0, paired: 0 };
  const run = keyedRun(tally);
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressPoi`), jobs.length);
  try {
    for (const job of jobs) {
      const { bookId, id, e, group } = job;
      bar.step(e.name);
      if (job.region) {
        await writeRegionPlace(job, tally, run);
        continue;
      }
      if (job.keyed) {
        await run.placeFor(bookId, id);
        continue;
      }
      const overview = group.kind === "overview";
      const block = blockTarget(id);
      const held = overview || block || isRewriting(id) ? null : await importedActor(id, { copies: false });
      if (held) {
        // A role is structural, so a held place with no role is stamped without a
        // page read; a role the Judge set stands.
        if (isPlaceRole(e.meta?.role) && !held.system?.role) {
          await held.update({ "system.role": e.meta.role });
          stamped++;
        }
        already++;
        continue;
      }
      const cb = data.books.get(bookId);
      const label = bookLabel(bookId);
      const line = lineOf(bookId);
      // Two levels, which is all a pack allows: the book, then its places.
      const folder = (await ensureFolderPath("Actor", [label, "Places"], line))?.id ?? null;
      const city = await claimActorImport(adventurePlaceId(bookId), () =>
        createDoc(Actor, adventurePlaceData({ book: bookId, bookLabel: label, folderId: folder })));
      const district = await claimActorImport(districtPlaceId(bookId, group.district), () =>
        createDoc(Actor, districtPlaceData({
          book: bookId, bookLabel: label, district: group.district, parentUuid: city?.uuid ?? "", folderId: folder,
        })));
      // Notes that hold anything are the world's, asked before the page is read;
      // a repair writes the overview's own block over in place instead.
      if (overview && !block && (!district || district.system?.notes)) {
        already++;
        continue;
      }
      // The anchor proves the heading still titles this place.
      const node = await executeEntry(ctx.sessionDocs.get(bookId).doc, cb, data.registers, id).catch(() => null);
      if (!node?.ok) {
        refused++;
        continue;
      }
      if (block) {
        await writeRowBlock(block, pairRow(run.pairs, { id, name: printedNameOf(node, e.name), notes: entryText(node, id, e.cite), cite: e.cite ?? "" }, block));
        continue;
      }
      if (overview) {
        const notes = entryText(node, id, e.cite);
        await district.update({ "system.notes": notes, ...sumsUpdate(notes, "system.notes") });
        described++;
        continue;
      }
      // The entry ships a label built from the key number; the Judge's own page names the place.
      const place = await claimActorImport(id, () =>
        createDoc(Actor, poiLocationData({
          name: printedNameOf(node, e.name), entryId: id, notes: entryText(node, id, e.cite), book: bookId, bookLabel: label,
          district: group.district, parentUuid: district?.uuid ?? "", folderId: folder, role: e.meta?.role ?? "",
        })));
      if (place && !isRewriting(id)) made++;
    }
  } finally {
    bar.finish();
  }
  made += tally.made;
  already += tally.already;
  stamped += tally.stamped;
  refused += tally.refused;
  const { regions, bound, rostered, creatures, paired } = tally;
  if (!made && !described && !regions && !bound && !paired && !already && refused) {
    return ui.notifications.warn(`${MODULE_ID} | points of interest: ${refused} page(s) did not match the cookbook (different printing?) — none written.`);
  }
  const regionParts = [
    regions ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiRegionsDescribed`, { n: regions })}` : "",
    bound ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiSitesBound`, { n: bound })}` : "",
    rostered ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiOccupantsRostered`, { n: rostered })}` : "",
    tally.rosterWaiting ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiRosterWaiting`, { n: tally.rosterWaiting })}` : "",
    creatures ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiCreaturesMade`, { n: creatures })}` : "",
    paired ? `, ${game.i18n.format(`${LANG_PREFIX}.ui.poiPlacesPaired`, { n: paired })}` : "",
  ].join("");
  ui.notifications.info(
    `${MODULE_ID} | points of interest: ${made} place(s) created${described ? `, ${described} quarter(s) described` : ""}${regionParts}${already ? `, ${already} already held` : ""}${stamped ? `, ${stamped} given a role` : ""}${refused ? `, ${refused} skipped (page did not match the cookbook)` : ""}.`,
  );
  return { made, described, regions, bound, already, stamped, refused, rostered, rosterWaiting: tally.rosterWaiting ?? 0, creatures, paired, created: run.created };
}

/**
 * One run's keyed-place state: each place asked for once (`placeFor`, so a
 * room's parent is made before it whatever order the rows are listed in), each
 * book's own place, key spaces and occupant targets built once, the place
 * pairs every cookbook declares (`pairs`), and the uuids of the places and
 * creatures the run made (`created`).
 */
function keyedRun(tally) {
  const places = new Map();
  const bookPlaces = new Map();
  const spaces = new Map();
  const targets = new Map();
  const run = {
    tally,
    pairs: placePairs(data.books),
    created: { places: [], creatures: [] },
    spacesOf: (bookId) => {
      if (!spaces.has(bookId)) spaces.set(bookId, keySpacesOf(data.books.get(bookId)?.entries));
      return spaces.get(bookId);
    },
    targetsOf: (bookId) => {
      if (!targets.has(bookId)) targets.set(bookId, occupantTargets(bookId));
      return targets.get(bookId);
    },
    placeFor: (bookId, id) => {
      if (!places.has(id)) places.set(id, isRegionKeyed(id) ? writeKeyedRegionPlace(bookId, id, run) : importKeyedPlace(bookId, id, run));
      return places.get(id);
    },
    occupantRows: (bookId, id, node) => keyedOccupantRows(bookId, id, node, run),
    bookPlaceFor: (bookId) => {
      if (!bookPlaces.has(bookId)) bookPlaces.set(bookId, bookPlaceOf(bookId, run));
      return bookPlaces.get(bookId);
    },
  };
  return run;
}

/** The book's own place, the one its key spaces sit in: held, else made. */
async function bookPlaceOf(bookId, run) {
  const id = adventurePlaceId(bookId);
  const held = await importedActor(id, { copies: false });
  if (held) return held;
  const label = bookLabel(bookId);
  const folder = (await ensureFolderPath("Actor", [label, "Places"], lineOf(bookId)))?.id ?? null;
  const made = await claimActorImport(id, () => createDoc(Actor, adventurePlaceData({ book: bookId, bookLabel: label, folderId: folder })));
  if (made) run.created.places.push(made.uuid);
  return made;
}

/**
 * One key space or keyed area as a place inside the place it sits in
 * (`keyedParentId`: a keyed place, else the book's own), which is asked for
 * first. A held place, the library's own document and never a world copy, is
 * not read again; one with no parent, or one whose parent no longer exists, is
 * given it. One whose pair another book's place already stands as joins that
 * place (`joinPaired`). A new one is named by the heading its page prints,
 * takes the page's text as its notes, stat lines and all, and its roster is
 * `keyedOccupantRows`.
 * @returns {Promise<Actor|null>} the place, held, joined or made; null when its page did not match
 */
async function importKeyedPlace(bookId, id, run) {
  const { tally } = run;
  const cb = data.books.get(bookId);
  const e = cb.entries[id];
  const label = bookLabel(bookId);
  // A row's group is its folder beside the book's places: a scenario's rows file together.
  const folder = lazyActorFolder([label, e.meta?.group || "Places"], lineOf(bookId));
  const parentId = keyedParentId(e, bookId);
  const parent = isKeyedPlace(cb.entries[parentId], parentId, run.spacesOf(bookId))
    ? await run.placeFor(bookId, parentId)
    : (isPoiEntry(cb.entries[parentId]) && (await importedActor(parentId, { copies: false }))) || (await run.bookPlaceFor(bookId));
  // A place a repair holds is built again and written over (`withRewrite`);
  // one it writes this row's block onto is read for the block alone.
  const block = blockTarget(id);
  const held = isRewriting(id) || block ? null : await importedActor(id, { copies: false });
  if (held) {
    const patch = siteBindPatch(held, { parentUuid: parent?.uuid ?? "" });
    // A parent made again is a new document: the uuid the place names is then
    // nothing's, and is replaced. One that still resolves is the Judge's move.
    const was = held.system?.parentUuid;
    if (parent && was && was !== parent.uuid && !(await fromUuid(was).catch(() => null))) patch["system.parentUuid"] = parent.uuid;
    if (Object.keys(patch).length) await held.update(patch);
    tally.already++;
    return held;
  }
  const node = await executeEntry(ctx.sessionDocs.get(bookId).doc, cb, data.registers, id).catch(() => null);
  if (!node?.ok) {
    tally.refused++;
    return null;
  }
  const name = printedNameOf(node, e.name);
  const notes = entryText(node, id, e.cite);
  if (block) return writeRowBlock(block, pairRow(run.pairs, { id, name, notes, cite: e.cite ?? "" }, block));
  const paired = await pairedPlace(run.pairs, id);
  if (paired) {
    // Only a bind fills a roster, and only an empty one: the lines are not
    // made into creatures for a roster nothing writes.
    const fills = !paired.takesOver && !paired.place.system?.roster?.length;
    const roster = fills ? await keyedOccupantRows(bookId, id, node, run) : [];
    tally.paired++;
    return joinPaired(paired, { id, book: bookId, name, notes, parentUuid: parent?.uuid ?? "", region: label, roster });
  }
  const roster = await keyedOccupantRows(bookId, id, node, run);
  const place = await claimActorImport(id, async () =>
    createDoc(Actor, poiLocationData({
      name, entryId: id, notes, book: bookId, bookLabel: label, parentUuid: parent?.uuid ?? "", folderId: await folder(), roster,
      lairOf: data.books.get(bookId)?.entries?.[id]?.meta?.of ?? "",
    })));
  if (place && !isRewriting(id)) {
    tally.made++;
    run.created.places.push(place.uuid);
  }
  return place;
}

/**
 * What a room's occupant labels can link to, by `nameKeys` of each name.
 * `core`: the library's creatures of every other book, a name two books share
 * answered by the later-published (`laterBook`). `own`: the people and
 * creatures this book's rows were imported as. World copies answer neither.
 */
async function occupantTargets(bookId) {
  const bookOf = (a) => bookOfCookbookId(a?.flags?.[MODULE_ID]?.cookbook?.id ?? "");
  const core = new Map();
  for (const actor of await importedActorsOfType("monster")) {
    const book = bookOf(actor);
    if (!book || book === bookId || isWorldCopy(actor)) continue;
    for (const k of nameKeys(actor.name)) {
      const had = core.get(k);
      if (!had || laterBook(book, bookOf(had)) === book) core.set(k, actor);
    }
  }
  const own = new Map();
  for (const [rowId, e] of Object.entries(data.books.get(bookId)?.entries ?? {})) {
    if (!ACTOR_KINDS.has(e.kind) || e.kind === "kind.pregen") continue;
    const actor = await importedActor(rowId, { copies: false });
    if (actor) for (const k of nameKeys(actor.name)) if (!own.has(k)) own.set(k, actor);
  }
  return { core, own };
}

/**
 * A keyed place's roster: a hidden row per stat line its text prints, linked
 * to the creature the label names (the registered replacement first, then
 * `occupantTargets`: the register's own reference, then `core`, then `own`),
 * else to a creature made from the line itself (`statLineCreature`). A label
 * with a registered replacement answers to its ACKS II monster alone: where
 * that monster is not in the library the line is made, never bound to a
 * same-name row the replacement stands in for. The row's quantity is the
 * label's count, and its notes the count printed as dice and the hit points,
 * which the row also carries as its `formula` and `hp` figures. A
 * person of the book stands once, with no notes or figures, however the room
 * counts its line. The monster a place is the lair of (`meta.of`) is no row: the place
 * links it by its lair flag (`poiLocationData`). After the stat lines' rows
 * stands one hidden row per creature the place's row names in `meta.roster`
 * and no row above already links (`rosterLinkRows`).
 */
export async function keyedOccupantRows(bookId, id, node, run) {
  const { core, own } = await run.targetsOf(bookId);
  const pairs = data.registers?.tables?.[CREATURE_REPLACEMENTS];
  const rows = [];
  for (const occ of occupantsOf(node.fields)) {
    const keys = [...creatureKeys(occ.name.text)];
    const replacement = replacementOf(occ.name.text, pairs, bookId);
    const named = replacement || !occ.name.ref ? null : await importedActor(occ.name.ref, { copies: false });
    const replaced = replacement ? await importedActor(replacement, { copies: false }) : null;
    const library = replaced ?? named ?? (replacement ? null : keys.map((k) => core.get(k)).find(Boolean) ?? null);
    const ours = library || replacement ? null : (keys.map((k) => own.get(k)).find(Boolean) ?? null);
    const actor = library ?? ours ?? (await statLineCreature(bookId, id, occ, node, run));
    if (!actor) continue;
    const person = ours?.type === "character";
    const { quantity, countText, hp, formula } = occupantFigures(occ);
    const notes = person ? "" : [
      countText,
      hp.length ? game.i18n.format(`${LANG_PREFIX}.ui.poiOccupantHp`, { hp: hp.join(", ") }) : "",
    ].filter(Boolean).join("; ");
    rows.push(occupantRow(actor, {
      quantity: person ? 1 : quantity,
      notes,
      hidden: true,
      ...(person ? {} : { hp: hp.filter((n) => n >= 1), formula }),
    }));
    run.tally.rostered++;
  }
  rows.push(...(await rosterLinkRows(data.books.get(bookId)?.entries?.[id], rows, run.tally)));
  return rows;
}

/**
 * A creature made from a room's own stat line, for a label nothing else
 * answers: named as the label reads on the page, its figures bound the way a
 * person's line is (`bindNpc`), the line itself its biography. Claimed under
 * `<place id>-o<i>`, so a later run, and a rebuilt room, find it.
 */
async function statLineCreature(bookId, placeId, occ, node, run) {
  const oid = `${placeId}-o${occ.index}`;
  // A creature a repair holds is built again and written over (`withRewrite`).
  const held = isRewriting(oid) ? null : await importedActor(oid, { copies: false });
  if (held) return held;
  const folder = (await ensureFolderPath("Actor", [bookLabel(bookId), "Creatures"], lineOf(bookId)))?.id ?? null;
  const bound = bindNpc({ fields: { statline: occ.stats ?? {} } });
  // A held creature's items the build also makes and that carry no stamp are
  // stamped first, so the write below replaces them (`unstampedTwins`).
  const standing = rewriteScope?.held.get(oid);
  const twins = standing ? unstampedTwins(standing.toObject?.().items ?? [], bound.items) : [];
  if (twins.length) await standing.updateEmbeddedDocuments("Item", twins.map((_id) => ({ _id, [`flags.${MODULE_ID}.minted`]: true })));
  const line = String(occ.stats?.text ?? "").trim();
  const cite = data.books.get(bookId)?.entries?.[placeId]?.cite ?? "";
  const made = await claimActorImport(oid, () =>
    createDoc(Actor, {
      name: occ.name.text.trim(),
      type: "monster",
      folder,
      system: {
        ...bound.system,
        details: { ...(bound.system.details ?? {}), biography: line ? bookText([line], cite, { id: oid, book: bookId, page: node.page ?? null }) : "" },
      },
      items: bound.items ?? [],
      flags: { [MODULE_ID]: { cookbook: { id: oid, book: bookId, kind: "kind.npc", unaudited: true } } },
    }));
  if (made && !isRewriting(oid)) {
    run.tally.creatures++;
    run.created.creatures.push(made.uuid);
  }
  return made;
}

/**
 * Every world map carrying an extraction id, in the world's order: the imports,
 * where the world holds any (a twin, an import beside another, follows the
 * first), else the first copy (`isWorldCopy`). Empty where the world holds no
 * map for it.
 */
export const heldMapsOf = (sceneId) => {
  const mine = game.scenes.filter((s) => s.getFlag(MODULE_ID, "cookbook")?.id === sceneId);
  const imports = mine.filter((s) => !isWorldCopy(s));
  return imports.length ? imports : mine.slice(0, 1);
};

/**
 * The world's map for an extraction id: an import before any copy of one
 * (`isWorldCopy`), or null. The first of `heldMapsOf`.
 */
export const heldMapOf = (sceneId) => heldMapsOf(sceneId)[0] ?? null;

/**
 * The quarter place ids a settlement extraction draws, one per `extraction.districts`
 * row and in its order: the quarter the row's place sits in, as that quarter's
 * place id.
 * @returns {string[]}
 */
export function quarterPlaceIds(bookId, extraction) {
  const entries = data.books.get(bookId)?.entries ?? {};
  const quarterOf = (entryId) => poiGroupOf(entries[entryId]?.meta?.group)?.district ?? "";
  return (extraction.districts ?? []).map((d) => districtPlaceId(bookId, quarterOf(d.place)));
}

/**
 * Hand a map's quarters to the organisations that control them: every faction
 * of the book now in the world has its flagged quarter ids turned into the
 * regions this scene drew. A Region it held that no longer exists is dropped
 * in the same write; one on some other scene is kept. The single writer of the
 * claim: `claimHeldMaps` calls it for each map the world holds, which a
 * take-out and the organisations step both reach. A claim already in place
 * writes nothing.
 * @returns {Promise<number>} how many factions were written to
 */
export async function claimControlledQuarters(bookId, scene, extraction, districtIds) {
  const regionOf = new Map();
  for (const [i, district] of (extraction.districts ?? []).entries()) {
    const region = scene.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.place === district.place);
    if (region) regionOf.set(districtIds[i], region.uuid);
  }
  const exists = (uuid) => !!docOf(uuid);
  let written = 0;
  for (const faction of game.actors.filter((a) => a.type === FACTION_TYPE && a.getFlag(MODULE_ID, "cookbook")?.book === bookId)) {
    const quarterIds = faction.getFlag(MODULE_ID, "cookbook")?.controls ?? [];
    if (!quarterIds.length) continue;
    const next = controlledRegions([...(faction.system.controls ?? [])], quarterIds, regionOf, exists);
    if (!next) continue;
    await faction.update({ "system.controls": next });
    written++;
  }
  return written;
}

/**
 * The claim for every settlement map of a book that the world already holds,
 * so the organisations step hands quarters out whichever of the two steps ran
 * first. A region's map draws no quarters and is passed over; an extraction whose
 * map is not in the world waits until it is taken out.
 * @returns {Promise<number>} how many faction writes were made
 */
export async function claimHeldMaps(bookId) {
  let written = 0;
  for (const [id, row] of Object.entries(data.books.get(bookId)?.scenes ?? {})) {
    if (!isSceneExtraction(row) || isRegionExtraction(row.scene)) continue;
    const scene = heldMapOf(id);
    if (!scene) continue;
    written += await claimControlledQuarters(bookId, scene, row.scene, quarterPlaceIds(bookId, row.scene));
  }
  return written;
}

/** The organisations' and strength grids' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
const FACTION_SPEC = Object.freeze({ label: "organisations", noun: "organisation or strength grid", serves: factionRecords.serves, node: factionRecords.nodeOf });

/**
 * Organisations, as FACTION actors (`faction-binding.mjs` says which entries
 * are one, and of which sort): named and seated from the entry's `organisation`
 * block, at its own keyed place or its quarter's. Presence is asked by
 * cookbook id before the page is read, so a re-run tops up only what is
 * absent and never rewrites a row that is there. Relations are written
 * last, once every organisation they could name exists, and then the
 * strength grids: each read once, its columns written onto the factions they
 * belong to, and a faction already carrying figures keeps them. A settlement
 * map the world already holds hands the organisations their quarters here
 * (`claimHeldMaps`), as a take-out does for one it brings. See
 * docs/importer/DECISIONS.md, "An organisation the book introduces by name
 * is an authored row", "A body becomes a faction one way: a row that was
 * read" and "A body's unnamed people are a grid the page prints".
 */
export async function cookbookImportFactions({ books = null } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(`${MODULE_ID} | GM only (creates actors).`);
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!books || books.includes(b)));
  const authored = [];
  const grids = [];
  for (const bookId of openBooks) {
    const entries = data.books.get(bookId).entries;
    for (const [id, e] of Object.entries(entries)) {
      if (isOrganisationRow(e)) {
        if (listed(FACTION_SPEC, id)) authored.push({ bookId, id, e, plan: organisationPlan(bookId, e, entries) });
      } else if (isStrengthGridRow(e) && listed(FACTION_SPEC, id)) grids.push({ bookId, id, e, plan: strengthPlan(e) });
    }
  }
  const counts = { made: 0, already: 0, rostered: 0, missing: 0, refused: 0, related: 0, relationsKept: 0, counted: 0, figuresKept: 0, rewritten: 0, controlled: 0 };
  // Narrowed to books that print no organisation, the step has nothing to say.
  if (!authored.length) return books ? counts : ui.notifications.warn(`${MODULE_ID} | no organisations in any open book — connect AX3 first.`);

  // The quarter's own place, made the way the POI step makes it.
  const seatsOf = async (bookId, district) => {
    const label = bookLabel(bookId);
    const placeFolder = (await ensureFolderPath("Actor", [label, "Places"], lineOf(bookId)))?.id ?? null;
    const city = await claimActorImport(adventurePlaceId(bookId), () =>
      createDoc(Actor, adventurePlaceData({ book: bookId, bookLabel: label, folderId: placeFolder })));
    if (!district) return city;
    return claimActorImport(districtPlaceId(bookId, district), () =>
      createDoc(Actor, districtPlaceData({ book: bookId, bookLabel: label, district, parentUuid: city?.uuid ?? "", folderId: placeFolder })));
  };
  const rosterOnto = async (faction, members) => {
    const rows = (faction.system.members ?? []).map((m) => m.toObject?.() ?? m);
    const held = new Set(rows.map((m) => m.uuid));
    let added = 0;
    for (const { id, hidden } of members) {
      const found = await importedActor(id);
      // The lookup may answer with an index row; the roster row wants the document.
      const person = found?.system ? found : found?.uuid ? await fromUuid(found.uuid) : null;
      if (!person) {
        counts.missing++;
        continue;
      }
      if (held.has(person.uuid)) continue;
      rows.push(occupantRow(person, { hidden }));
      held.add(person.uuid);
      added++;
    }
    if (added) await faction.update({ "system.members": rows });
    counts.rostered += added;
  };

  const built = [];
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressFactions`), authored.length);
  try {
    for (const { bookId, id, e, plan } of authored) {
      bar.step(e.name);
      const label = bookLabel(bookId);
      const folder = (await ensureFolderPath("Actor", [label, "Factions"], lineOf(bookId)))?.id ?? null;
      const quarter = await seatsOf(bookId, plan.seatQuarter);
      const keyed = plan.seat ? await importedActor(plan.seat) : null;
      const leader = plan.leader ? await importedActor(plan.leader) : null;
      const holdings = [];
      for (const placeId of plan.holdings) {
        const place = await importedActor(placeId);
        if (place && !holdings.some((h) => h.uuid === place.uuid)) holdings.push({ uuid: place.uuid, name: place.name });
      }
      // A body a repair holds is built again and written over (`withRewrite`).
      // Presence and every write below ask the library's own document: a copy a
      // map brought across answers the links above, never this.
      let faction = isRewriting(id) ? null : await importedActor(id, { copies: false });
      if (faction) {
        counts.already++;
        const patch = {};
        if (keyed && faction.system.seatUuid === (quarter?.uuid ?? "")) patch["system.seatUuid"] = keyed.uuid;
        if (leader && !faction.system.leaderUuid) patch["system.leaderUuid"] = leader.uuid;
        const held = (faction.system.holdings ?? []).map((h) => h.toObject?.() ?? h);
        const owed = holdings.filter((h) => !held.some((row) => row.uuid === h.uuid));
        if (owed.length) patch["system.holdings"] = [...held, ...owed.map((h) => ({ ...h, note: "", hidden: false }))];
        if (Object.keys(patch).length) await faction.update(patch);
      } else {
        const { node } = await pressedNode(id, FACTION_SPEC);
        if (!node) {
          counts.refused++;
          continue;
        }
        const printed = printedNameOf(node, e.name);
        faction = await claimActorImport(id, () =>
          createDoc(Actor, organisationData({
            name: plan.namedAfterSeat ? withoutKeyNumber(printed) : printed, kind: plan.kind,
            gmNotes: entryText(node, id, e.cite), seatUuid: (keyed ?? quarter)?.uuid ?? "", leaderUuid: leader?.uuid ?? "",
            holdings, folderId: folder,
            stamp: stampForEntry(e, { id, cite: e.cite ?? "", book: bookId, kind: "kind.faction", ...(plan.controls.length ? { controls: plan.controls } : {}) }),
          })));
        if (!faction) continue;
        if (isRewriting(id)) counts.rewritten++;
        else counts.made++;
      }
      await rosterOnto(faction, plan.members);
      built.push({ id, faction, plan, cite: e.cite });
    }

    for (const { id, faction, plan, cite } of built) {
      if (!plan.relations.length) continue;
      const others = new Map();
      for (const r of plan.relations) {
        const other = others.has(r.to) ? null : await importedActor(r.to);
        if (other) others.set(r.to, { uuid: other.uuid, name: other.name });
      }
      const held = (faction.system.relations ?? []).map((r) => r.toObject?.() ?? r);
      const owed = owedRelations(held, plan.relations, others, cite);
      if (!owed.length) continue;
      // Under a decision, a held body that lacks relations the page gives holds the Judge's deletion: listed, not put back.
      if (isRewriting(id) && keepsJudgeFigure(faction, "system.relations", held, [...held, ...owed], cite ?? "")) {
        counts.relationsKept++;
        continue;
      }
      await faction.update({ "system.relations": [...held, ...owed] });
      counts.related += owed.length;
    }

    // The bodies' unnamed people. A grid is read once and its columns land on
    // the factions its block names; a faction that already carries figures keeps
    // them. A column disagreeing with the page's total row is warned on the console.
    for (const { bookId, id, e, plan } of grids) {
      if (!plan.owners.size) continue;
      const { node } = await pressedNode(id, FACTION_SPEC);
      const grid = node?.fields?.grids?.strength ?? null;
      if (!grid?.rows?.length) {
        counts.refused++;
        continue;
      }
      for (const [orgId, keys] of plan.owners) {
        const found = await importedActor(orgId, { copies: false });
        const faction = found?.system ? found : found?.uuid ? await fromUuid(found.uuid) : null;
        if (!faction) continue;
        if (faction.system.strength?.rows?.length && !wasRewritten(faction)) {
          counts.figuresKept++;
          continue;
        }
        const built = strengthFromGrid(grid, keys, { revenue: plan.revenue, note: e.cite ?? "" });
        if (!built) continue;
        for (const problem of built.problems) console.warn(`${MODULE_ID} | ${id}: ${problem}`);
        // Under a decision, figures a rewrite meets that no longer hold the grid's are an edit.
        const stored = faction.toObject?.().system?.strength ?? faction.system.strength;
        if (stored?.rows?.length && keepsJudgeFigure(faction, "system.strength", stored, built.strength, e.cite ?? "")) {
          counts.figuresKept++;
          continue;
        }
        await faction.update({ "system.strength": built.strength });
        counts.counted++;
      }
    }

    // Every faction of a book exists by now, so a map held from an earlier run
    // can hand them their quarters.
    for (const bookId of new Set(authored.map((a) => a.bookId))) counts.controlled += await claimHeldMaps(bookId);
  } finally {
    bar.finish();
  }
  if (!counts.made && !counts.already && counts.refused) {
    return ui.notifications.warn(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.repairMergedOrgsNoneWritten`, { n: counts.refused })}`);
  }
  const part = (key, n, always = false) => (n || always ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, { n }) : "");
  const parts = [
    part("repairMergedOrgsCreated", counts.made, true),
    part("repairMergedOrgsRewritten", counts.rewritten),
    part("repairMergedOrgsAlready", counts.already),
    part("repairMergedOrgsRostered", counts.rostered),
    part("repairMergedOrgsRelated", counts.related),
    part("repairMergedOrgsRelationsKept", counts.relationsKept),
    part("repairMergedOrgsCounted", counts.counted),
    part("repairMergedOrgsFiguresKept", counts.figuresKept),
    part("repairMergedOrgsMissing", counts.missing),
    part("repairMergedOrgsRefused", counts.refused),
  ].filter(Boolean);
  ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.repairMergedOrgsDone`, { parts: parts.join(", ") })}`);
  return counts;
}
