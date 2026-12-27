/**
 * Importing runtime: roll tables, adventure items, scenes, zones and links, the Adventure document.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX, DEFAULT_IMG } from "../constants.mjs";
import { editedInBlocks, entryText, linkedText, sumsUpdate } from "../prose.mjs";
import { handWrittenProse, writeRows, REPAIR, countRepair, unrepaired } from "../refresh.mjs";
import { decides, heldEdit } from "../held-edits.mjs";
import {
  isRegionSite, regionPlaceId, keySpacesOf, isKeyedPlace, keyedParentId, adventurePlaceId,
} from "../poi-binding.mjs";
import { printedNameOf } from "../printed-name.mjs";
import {
  GRID_SCENE_PADDING, zoneMovedBy, isSceneExtraction, sceneFrame, sceneData, districtRegionData, placeRegionData, placeTokenAt,
  worldCopySource, afterDarkShift, OPEN_REACH, bandOfSection, rangesOfSection, isZoneRow, gridScale,
  wallSources, isRegionExtraction, storeyCrops, storeyLevelId, isLinkRow,
  linkBoxOnFirstStorey, linkEndKey, linkRect, linkRegionData, compassOf, spanOf, linkQuestion, lightSources,
  isRegionOutput, regionCarriers, outputExtraction, partMark,
} from "../scene-binding.mjs";
import { onFirstDrawing } from "../wall-storeys.mjs";
import { regionColors } from "../region-colors.mjs";
import { LIGHT_DOC, lightTableFigures, LIGHT_SOURCES } from "../../lib/light.mjs";
import { ensure } from "../../lib/tables.mjs";
import { lightBorrow } from "../../lib/light-kinds.mjs";
import { feetToUnits } from "../../lib/distance-units.mjs";
import { answersFor, claimIds } from "../place-pair.mjs";
import { FACTION_TYPE } from "../../factions/constants.mjs";
import { DOMAIN_TYPE } from "../../domains/constants.mjs";
import { LOCATION_TYPE } from "../../location/constants.mjs";
import { DISTRICT_TYPE } from "../../formation/district-find.mjs";
import { sceneIncidents, writeSceneIncidents, hexProbe, sceneTravelSystem, writeSceneSetup } from "../../battlemap/scene-setup.mjs";
import { hexAlignment } from "../../battlemap/hex-fit.mjs";
import { gridTypeFor } from "../../battlemap/constants.mjs";
import { coverTiles } from "../../battlemap/map-covers.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { BOOKS, bookIsJudges, citeFor } from "../books.mjs";
import { executeEntry, isPixelMiss, joinContinuation } from "../executor.mjs";
import { progressBar } from "../progress.mjs";
import { findLibraryPack, cookbookId, isWorldCopy, libraryPacks, shelfIndex, seatOpens } from "../../lib/library.mjs";
import { ensureLibraryPack } from "../../lib/library-target.mjs";
import { docOf } from "../../lib/util.mjs";
import {
  ADVENTURE_TYPE, BOOK_ADVENTURE_KIND, adventureCookbookId, bookAdventureCookbookId, bookAdventureId, withWorldIds,
  withAdventureLinks, colourRegions, priorScenes, zonesFromRows, adventureRefs, linkFields, seatsLeft, adventureFolderSources, sourcesHashOf, bookAdventureState,
  standInsByClaim, mapRows, placeMapRow,
} from "../adventure-binding.mjs";
import { adventureItemShape, adventureItemEffects } from "../adventure-item-binding.mjs";
import { statedItemShape } from "../transforms/item-shape.mjs";
import { figureFields, bookSpells } from "../transforms/item-figures.mjs";
import { outfitItem } from "./item-outfit.mjs";
import { rowCoreType, powersRead } from "./magic-items.mjs";
import { FLAG_MAGIC_ITEM } from "../../magic/item-power.mjs";
import { ITEM_FLAGS } from "../../equipment/constants.mjs";
import { importFill } from "../book-adventure.mjs";
import { lineOf, bookOfCookbookId, isContentId, data, ctx, cookbookEntry, bookLabel, stampForEntry } from "./state.mjs";
import { wallsWithDoors } from "./door-types.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { repairFromEntry, noticingOwed, owePictures } from "./read.mjs";
import { listed as listsEntry, pressedNode } from "./entry-import.mjs";
import * as rolltableRecords from "../transforms/rolltable-records.mjs";
import {
  packLabel, ourPacksOfType, createDoc, claimImport, importedItem, targetFolder, importedIdsOfType, heldDocs,
} from "./target.mjs";
import { heldMapOf, heldMapsOf, quarterPlaceIds, claimHeldMaps } from "./adventure-places.mjs";
import { carousingRows, fillCarousing } from "./carousing.mjs";
import { fillGames } from "./games.mjs";
import { fillScenery, linkMapPages, noteMaps } from "./scenery.mjs";
import { fillSchools } from "./schools.mjs";
import { fillLibraries } from "./libraries.mjs";
import { fillUnrest } from "./unrest.mjs";
import { fillPictures } from "./portraits.mjs";
import { fillPools } from "./place-pools.mjs";
import { regionSiteClaim } from "./region-places.mjs";
import { laySludges } from "./sludge.mjs";
import {
  regionRoute, regionZone, outputFacts, pictureQueue, regionPins, regionLinkPlace, servesMap, pictureOf, wallsOf,
} from "../transforms/region-scene.mjs";
import {
  openRegionBook, pressMapCovers, pressOutputItem, pressRegionPicture, pressRegionZone, pressSceneWalls, artDirectoryListing, regionRasterHeld, regionRasterPlacement,
} from "../region-press.mjs";
import { outputTerrain } from "./region-terrain.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { importNotice, notice, said, tallied } from "../notice.mjs";

/** The roll table entries' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
const ROLLTABLE_SPEC = Object.freeze({ label: "roll tables", noun: "roll table", serves: rolltableRecords.serves, node: rolltableRecords.nodeOf });

/**
 * Roll tables: ranges are shipped structure (r<lo> / r<lo>-<hi> sections);
 * row TEXT materializes from the seat's book at import and persists in the
 * world — the GM's hand-typed-table equivalence, like imported stat values.
 * The formula comes from the page (dice locator) or, when the rows start at
 * 1, mechanically from the shipped range structure. `repair`, a tally
 * (`repairTally`), writes each table this world already holds over in place
 * (`rewriteTable`) instead of passing it over. A row the compiler marked `open`
 * (its die printed bounded on one side) has its range widened on that side
 * AFTER the formula is read off the printed ranges, so a roll modified past the
 * bound lands on it and the die is still the printed one.
 */
export async function cookbookImportRollTables({ books = null, repair = null } = {}) {
  if (!game.user.isGM) return ui.notifications.warn(notice("gmTables"));
  const wanted = books ? new Set(books) : null;
  const openBooks = /** @type {string[]} */ ([...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!wanted || wanted.has(b))));
  const present = await importedIdsOfType("RollTable", game.tables);
  let made = 0;
  let skipped = 0;
  const bar = progressBar(
    game.i18n.localize(`${LANG_PREFIX}.ui.progressRollTables`),
    openBooks.reduce((n, b) => n + Object.values(data.books.get(b).entries).filter((e) => e.kind === "kind.rolltable").length, 0),
  );
  try {
    for (const bookId of openBooks) {
      const cb = data.books.get(bookId);
      const tables = Object.entries(cb.entries).filter(([, e]) => e.kind === "kind.rolltable");
      for (const [id, e] of tables) {
        // Stepped before any branch, so every outcome counts toward the bar.
        bar.step(e.name);
        // A held table is passed over, or under a repair read again and written over.
        const held = present.has(id);
        if (held && !repair) {
          skipped++;
          continue;
        }
        if (!listsEntry(ROLLTABLE_SPEC, id)) continue;
        const { node } = await pressedNode(id, ROLLTABLE_SPEC);
        if (!node) {
          ui.notifications.warn(notice("pageMismatch", { name: e.name }));
          continue;
        }
        const folder = held ? null : await targetFolder("RollTable", bookId, e.meta?.group);
        // Rows arrive as section-labelled paragraphs; a row that wrapped columns
        // has several paras under one section, joined here in order. A detail
        // paragraph (the row's explanation printed elsewhere on the page) stands
        // under the row as a paragraph of its own: the result's text is HTML.
        const rowText = new Map();
        for (const p of node.fields.rows ?? []) {
          const key = p.section ?? "";
          const prev = rowText.get(key);
          if (p.detail) rowText.set(key, `${prev ?? ""}<p>${p.text}</p>`);
          else rowText.set(key, prev === undefined ? p.text : joinContinuation(prev, p.text));
        }
        // The executor does not carry a row's `open` mark, so it is read off the
        // compiled paragraphs, by section.
        const openSide = new Map((e.fields?.rows?.paras ?? []).filter((p) => p.open).map((p) => [p.section, p.open]));
        const results = [];
        const opened = new Map();
        for (const [sec, printed] of rowText) {
          const ranges = rangesOfSection(sec);
          if (!ranges.length) continue;
          // The row is HTML already, so its words are linked and not escaped again.
          const text = linkedText(String(printed), bookId, { escape: String });
          // A section may carry several ranges ("r<a>,<b>,<c>"); each becomes its own result row.
          for (const { from, to } of ranges) {
            const result = { type: CONST.TABLE_RESULT_TYPES.TEXT, text, range: [from, to] };
            results.push(result);
            if (openSide.has(sec)) opened.set(result, openSide.get(sec));
          }
        }
        if (!results.length) continue;
        results.sort((a, b) => a.range[0] - b.range[0]);
        const lows = results.map((r) => r.range[0]);
        const his = results.map((r) => r.range[1]);
        const formula
          = (typeof node.fields.roll === "string" && node.fields.roll)
            || (Math.min(...lows) === 1 ? `1d${Math.max(...his)}` : "");
        for (const [result, side] of opened) result.range = openRange(result.range, side);
        const entry = /** @type {{cite: string, book?: string}} */ (e);
        const description = entryText(node, id, entry.cite);
        const rows = await carousingRows(bookId, id, entry, results);
        if (held) {
          skipped++;
          // The library's own table, never a copy a Judge dragged out of it.
          await rewriteTable(await importedTable(id, { copies: false }), { formula, description, results: rows }, repair);
          continue;
        }
        await createDoc(RollTable, {
          // A table anchored by a hash of its heading ships a neutral name and
          // takes the printed one from the page it was read off.
          name: printedNameOf(node, e.name),
          folder: folder?.id ?? null,
          formula,
          description,
          results: rows,
          flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id, cite: entry.cite, book: bookId }) } },
        });
        made++;
      }
      await fillPlaceTools(bookId);
    }
  } finally {
    bar.finish();
  }
  if (!made && !skipped) {
    // Narrowed to books that print no roll table, the step has nothing to say.
    if (books) return { made, skipped };
    // The books that carry roll tables are derived from the cookbook, never named.
    const carriers = [...data.books.keys()]
      .filter((b) => Object.values(data.books.get(b).entries).some((e) => e.kind === "kind.rolltable"))
      .map((b) => BOOKS[b]?.label ?? b.toUpperCase());
    return ui.notifications.warn(
      notice("noTables", { books: carriers.join(said("or")) }),
    );
  }
  ui.notifications.info(notice("tablesMade", { n: made, present: skipped, pack: packLabel("RollTable") }));
  return { made, skipped };
}

/**
 * What a book's places hold for their tools. The menus and lists of deeds name the tables, so this follows them.
 * @param {string} bookId
 */
async function fillPlaceTools(bookId) {
  await fillCarousing(bookId, (id) => importedTable(id));
  await fillPools(bookId, (id) => importedTable(id, { copies: false }));
  await fillGames(bookId, (id) => importedTable(id, { copies: false }));
  await fillSchools(bookId);
  await fillLibraries(bookId);
  await fillUnrest(bookId, (id) => importedTable(id, { copies: false }));
  await fillPictures(bookId);
  await fillScenery(bookId);
}

/**
 * A result's `[lo, hi]` widened on the side its die leaves open: `below` takes
 * the floor out to `-OPEN_REACH`, `above` the ceiling out to `OPEN_REACH`, so a
 * roll modified past the printed bound still finds the row. Any other side
 * leaves the range as it is.
 * @param {number[]} range the printed `[lo, hi]`
 * @param {"below"|"above"} side
 * @returns {number[]}
 */
export function openRange([lo, hi], side) {
  if (side === "below") return [Math.min(lo, -OPEN_REACH), hi];
  if (side === "above") return [lo, Math.max(hi, OPEN_REACH)];
  return [lo, hi];
}

/** What an imported list adds after dark, read from its own rows and die (`afterDarkShift`). */
function listAfterDark(list) {
  return afterDarkShift([...(list.results ?? [])].map((r) => r.range), list.formula);
}

/**
 * Write a fresh read of a roll table over the one this world holds: its formula,
 * its description (unless a Judge wrote one and the tally is not forced), and its
 * rows, a row of the same range in place, so a link to it stands. The table's id, folder, owners and name stay.
 * A tally carrying a `decision` keeps a description a Judge wrote unless the
 * decision takes it, and lists it in `edits`. Counted into `repair`; a failed
 * write counts as refused.
 */
export async function rewriteTable(table, built, repair) {
  if (!table || !unrepaired(repair, table)) return;
  const edited = editedInBlocks(table.flags?.[MODULE_ID]?.cookbook?.sums, "description", table.description);
  const judged = (handWrittenProse(table.description) || edited) && table.description !== built.description;
  let keepProse = !repair.force && judged;
  if (judged && "decision" in repair) {
    const edit = heldEdit({ uuid: table.uuid, name: table.name, path: "description", current: table.description, page: built.description, cite: built.flags?.[MODULE_ID]?.cookbook?.cite ?? "" });
    keepProse = decides(repair.decision, edit.key) !== "take";
    if (keepProse) (repair.edits ??= []).push(edit);
  }
  try {
    await table.update({ formula: built.formula, ...(keepProse ? {} : { description: built.description, ...sumsUpdate(built.description, "description") }) });
    await writeRows(table, built.results);
    countRepair(repair, { keptProse: keepProse ? ["description"] : [] });
  } catch (error) {
    console.error(`${MODULE_ID} | repair of ${table.name} failed`, error);
    countRepair(repair, "error");
  }
}

/**
 * The imported roll table for a cookbook id — the world's own first, then the
 * shelves — or null. A link (a scene's incident list, a zone's table) takes
 * whichever answers; `copies: false` asks for the library's own table and
 * passes over a copy (`isWorldCopy`), which is what a write wants.
 */
async function importedTable(id, { copies = true } = {}) {
  const world = game.tables.find((t) => t.getFlag(MODULE_ID, "cookbook")?.id === id && (copies || !isWorldCopy(t)));
  if (world) return world;
  for (const collection of ourPacksOfType("RollTable")) {
    const index = await collection.getIndex({ fields: [`flags.${MODULE_ID}.cookbook.id`] }).catch(() => null);
    const row = [...(index ?? [])].find((r) => r.flags?.[MODULE_ID]?.cookbook?.id === id);
    if (row) return collection.getDocument(row._id);
  }
  return null;
}

/**
 * Items a book introduces (`kind.adventureItem`): each becomes a core item
 * whose name and description are the page's own, filed under the book's
 * folder in its line's Item pack, read beside its prose for the place it is
 * worn, its price and its magic mark (`adventureItemData`). `books` narrows
 * the run to the open books it names; without it every open book's items are
 * imported; `only` narrows it to a set of ids. An item the world holds is
 * passed as already present, and written over in place where a `repair`
 * tally is given (`REPAIR.adventureItem`: the slot, the mark and the cost are
 * rewritten, a description a Judge wrote and the quantity stay, and an effect
 * its grants make that the item lacks is created), which is how a held item
 * without that shape takes it. A copy held by an actor is not reached. Quiet when no open book prints
 * any, since the step runs in every Import Everything.
 * @returns {Promise<{made: number, already: number, refused: number, created: {items: string[]}}>}
 */
export async function cookbookImportAdventureItems({ books = null, only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOnly"));
  const wanted = books ? new Set(books) : null;
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!wanted || wanted.has(b)));
  const jobs = [];
  for (const bookId of openBooks) {
    for (const [id, entry] of Object.entries(data.books.get(bookId).entries ?? {})) {
      if (entry.kind === "kind.adventureItem" && (!only || only.has(id))) jobs.push({ bookId, id, entry });
    }
  }
  const counts = { made: 0, already: 0, refused: 0, created: { items: [] } };
  if (!jobs.length) return counts;
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressAdventureItems`), jobs.length);
  try {
    for (const { bookId, id, entry } of jobs) {
      bar.step(entry.name);
      const have = await importedItem(id);
      if (have) {
        counts.already++;
        if (unrepaired(repair, have)) {
          /** @type {import("../transforms/item-figures.mjs").BookSpell[]} */
          let spells = [];
          countRepair(repair, await repairFromEntry(have, id, (node) => {
            spells = bookSpells(entry, node);
            return adventureItemData(bookId, id, entry, node);
          }, REPAIR.adventureItem, repair));
          await outfitItem(await importedItem(id), entry, String(bookId), spells);
        }
        continue;
      }
      const doc = await claimImport(id, () => importAdventureItem(bookId, id, entry)).catch((error) => {
        noteLost(id);
        console.error(`${MODULE_ID} | item ${id} failed`, error);
        return null;
      });
      if (doc) {
        await outfitItem(doc, entry, String(bookId));
        counts.made++;
        counts.created.items.push(doc.uuid);
      } else counts.refused++;
    }
  } finally {
    bar.finish();
  }
  notifyFault(counts.refused ? "warn" : "info",
    importNotice("items", counts.made, counts.already, [repair ? said("repaired") : "", tallied("refused", counts.refused)]),
  );
  return counts;
}

/**
 * The creation data of one book item, from its executed page: a core item
 * carrying the printed name and the prose under it, declaring the place its
 * paragraph says it is worn, or the one its register row states
 * (`meta.slot`; `flags.acks-extras.gear.slots`, which makes it
 * wearable on every sheet), priced from its cost line, and marked magic where
 * the paragraph states a crafting time (`adventure-item-binding.mjs`). A row's
 * `meta.category` gives the core type, and its powers go on the item. The
 * effects its grants make (`adventureItemEffects`) are created with the item,
 * and a repair creates the ones a held item lacks (`REPAIR.adventureItem`,
 * `addMissing`). `folder` is the created item's; a repair writes none.
 * Exported for the offline suite; Foundry-free.
 */
export function adventureItemData(bookId, id, entry, node, folder = null) {
  const shape = statedItemShape(id, entry, node) ?? adventureItemShape((node.fields?.description ?? []).map((p) => p.text ?? "").join(" "), { slot: entry.meta?.slot });
  const flags = { cookbook: sourceStamp({ id, book: bookId, kind: entry.kind, cite: entry.cite }, { run: false }) };
  if (shape.slot) flags.gear = { slots: [shape.slot] };
  if (shape.magic) flags.markets = { magic: true };
  const type = rowCoreType(entry);
  const powers = powersRead(node);
  if (powers.length) flags[FLAG_MAGIC_ITEM] = { powers };
  const spells = bookSpells(entry, node);
  if (spells.length) flags[ITEM_FLAGS.SPELLBOOK] = { spells };
  // The row ships an ordinal label; the item is named from the page.
  const name = printedNameOf(node, entry.name);
  const img = DEFAULT_IMG.ITEM;
  const effects = adventureItemEffects(node, { id, name, img });
  return {
    name,
    type,
    img,
    folder,
    system: { description: entryText(node, id, entry.cite), subtype: "item", quantity: 1, cost: shape.cost ?? 0, weight: 0, weight6: 0, ...figureFields(entry, node, type) },
    flags: { [MODULE_ID]: flags },
    ...(effects.length ? { effects } : {}),
  };
}

/** One book item created from its page (`adventureItemData`), or null when the page did not match. */
async function importAdventureItem(bookId, id, entry) {
  const found = cookbookEntry(id);
  const session = ctx.sessionDocs.get(bookId);
  const node = await executeEntry(session.doc, found.cb, data.registers, id);
  if (!node.ok) {
    ui.notifications.warn(`${MODULE_ID} | ${entry.name}: page did not match the cookbook (different printing?) — skipped.`);
    return null;
  }
  const folder = (await targetFolder("Item", bookId, "Items"))?.id ?? null;
  return createDoc(Item, adventureItemData(bookId, id, entry, node, folder));
}

/**
 * Maps: the maps this world holds, kept current. An import makes no map: a
 * book's maps live in its Adventure and come into the world on a Judge's press
 * (`takeOutMaps`, Manage Imports' Adventures tab). For each scene extraction of an
 * open book, a map the world holds under the extraction's id has its links
 * repaired (`repairHeldMap`) and nothing else of it is read, and a map it
 * does not hold is counted as on the shelf. See docs/importer/DECISIONS.md,
 * "A printed map is a recipe of geometry over its page" and "A map comes into
 * the world on a press, and an import makes none".
 *
 * A region's output (`repairOutput`) is repaired once per run whatever books
 * carry it: it gains the pins and zones the open books add and never a new
 * picture. A scene the world holds under one of its pictures' old ids is left alone.
 *
 * Zones follow the maps (`ensureZone`): each open book's zone rows are laid
 * over whichever map they name that the world holds. `books` narrows the run
 * to the open books it names; without it every open book's maps are read. With
 * no map to read, a run so narrowed or `quiet` (one step of a batch) resolves
 * null with no notice. The notice is an info whatever was counted.
 */
export async function cookbookImportScenes({ books = null, quiet = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmScenes"));
  const wanted = books ? new Set(books) : null;
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!wanted || wanted.has(b)));
  const jobs = [];
  const zoneJobs = [];
  for (const bookId of openBooks) {
    for (const [id, row] of Object.entries(data.books.get(bookId).scenes ?? {})) {
      // A region's rows are its output's: kept current by `repairOutput`, never a scene of their own.
      if (regionRoute(id)) continue;
      const map = isSceneExtraction(row);
      if (!map && !isZoneRow(row)) continue;
      if (unserved(id, map ? "map" : "zone")) continue;
      (map ? jobs : zoneJobs).push({ bookId, id, row });
    }
  }
  const region = regionOutputJobs(wanted);
  if (!jobs.length && !zoneJobs.length && !region.length) {
    if (quiet || books) return null;
    const carriers = [...data.books.keys()]
      .filter((b) => Object.keys(data.books.get(b).scenes ?? {}).length)
      .map((b) => BOOKS[b]?.label ?? b.toUpperCase());
    return notifyGuidance("warn", notice("noMaps", { books: carriers.length ? carriers.join(said("or")) : said("bookWithMap") }));
  }
  // `created` names every world document the run made, by uuid.
  const counts = {
    held: 0, shelved: 0, repaired: 0, refused: 0, zones: 0, zonesHeld: 0, zonesWaiting: 0, zonesRefused: 0,
    ...linkCounts(),
    created: { regions: [] },
  };
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressScenes`), jobs.length + zoneJobs.length + region.length);
  try {
    for (const job of jobs) {
      bar.step(job.row.name);
      await importScene(job, counts).catch((error) => {
        counts.refused++;
        sayLost("map", job.id, error);
      });
    }
    // A region's output is held once however many books carry it: its pins, zones and links are repaired once per run.
    for (const job of region) {
      bar.step(job.row.name);
      await repairOutput(job, counts).catch((error) => {
        counts.refused++;
        sayLost("map", job.id, error);
      });
    }
    for (const job of zoneJobs) {
      bar.step(job.row.name);
      await ensureZone(job, counts).catch((error) => {
        counts.zonesRefused++;
        sayLost("zone", job.id, error);
      });
    }
    await laySludges(jobs, heldFrame, counts);
    await linkMapPages(jobs);
    // Every map this run can reach exists now, so every link can be joined.
    await joinLinks(counts);
  } finally {
    bar.finish();
  }
  const phrase = (key, n) => (n ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, { n }) : "");
  const summary = game.i18n.format(`${LANG_PREFIX}.ui.scenesSummary`, { held: counts.held, repaired: counts.repaired, shelved: counts.shelved });
  const more = [
    phrase("scenesZonesMade", counts.zones),
    phrase("scenesZonesHeld", counts.zonesHeld),
    phrase("scenesZonesRefused", counts.zonesRefused),
    ...linkParts(counts),
    phrase("scenesRepairFailed", counts.refused),
  ].filter(Boolean);
  ui.notifications.info(`${MODULE_ID} | ${summary}${more.length ? `; ${more.join(", ")}` : ""}.`);
  return counts;
}

/**
 * Counts a row whose write threw among the entries the run lost, and logs why.
 * @param {"map"|"zone"} what
 * @param {unknown} id
 * @param {unknown} error
 */
function sayLost(what, id, error) {
  noteLost(id);
  console.error(`${MODULE_ID} | ${what} ${String(id)} failed`, error);
}

/** The ids whose book the transform does not list, already named in the console. */
const unservedSaid = new Set();

/**
 * Whether a map or zone is of a book the map transform does not list
 * (`MAP_BOOKS`): it is then left out, and the console names it once.
 * @param {string} id the row's cookbook id
 * @param {"map"|"zone"} what
 * @returns {boolean}
 */
function unserved(id, what) {
  if (servesMap(id)) return false;
  noteLost(id);
  if (!unservedSaid.has(id)) {
    unservedSaid.add(id);
    console.warn(`${MODULE_ID} | ${what} ${id}: its book is not one the importer builds maps from; it is left out.`);
  }
  return true;
}

/**
 * The cookbook ids a map stands on. A settlement's: the place the map is (the
 * extraction's `place`, else the book's own), each quarter's, each keyed place's,
 * and in `all` every place a keyed one sits in, up to the book's own.
 * A region's: the region's own place, no
 * quarters, for each placed site the id its text was claimed under
 * (`regionSiteClaim`), and in `all` every place a keyed one sits in, as on a
 * settlement's. `placeIds` runs index for index with the extraction's `places`.
 * @returns {{mapPlaceId: string, districtIds: string[], placeIds: string[], all: string[], region: boolean}}
 */
function mapIds(bookId, extraction) {
  const cb = data.books.get(bookId);
  if (isRegionExtraction(extraction)) {
    const mapPlaceId = regionPlaceId(bookId);
    const placeIds = (extraction.places ?? []).map((p) => {
      const entry = cb.entries[p.id];
      return isRegionSite(entry) ? regionSiteClaim(bookId, entry, p.id, cb.entries).claimId : p.id;
    });
    const all = [...new Set([mapPlaceId, ...placeIds, ...keyedAbove(cb, bookId, placeIds)])];
    return { mapPlaceId, districtIds: [], placeIds, all, region: true };
  }
  const mapPlaceId = extraction.place ?? adventurePlaceId(bookId);
  const districtIds = quarterPlaceIds(bookId, extraction);
  const placeIds = (extraction.places ?? []).map((p) => p.id);
  const all = [...new Set([mapPlaceId, ...districtIds, ...placeIds, ...keyedAbove(cb, bookId, [mapPlaceId, ...placeIds])])];
  return { mapPlaceId, districtIds, placeIds, all, region: false };
}

/**
 * Every place a keyed one of `starts` sits in, up to the book's own, so the
 * world's copies sit in one another and none in the library.
 */
function keyedAbove(cb, bookId, starts) {
  const spaces = keySpacesOf(cb.entries);
  const above = new Set();
  for (const start of starts) {
    for (let at = start; isKeyedPlace(cb.entries[at], at, spaces) && !above.has(keyedParentId(cb.entries[at], bookId));) {
      at = keyedParentId(cb.entries[at], bookId);
      above.add(at);
    }
  }
  return above;
}

/**
 * A frame whose points land on the scene's canvas: `toScene` plus the
 * picture's origin there, which a padded or shifted scene moves off zero.
 */
const placedFrame = (frame, origin) => (origin && (origin.x || origin.y)
  ? {
      ...frame,
      toScene: (x, y) => {
        const [u, v] = frame.toScene(x, y);
        return [u + origin.x, v + origin.y];
      },
    }
  : frame);

/**
 * How a grid extraction's scene is laid: the scale, the picture's frame, the
 * lattice shift and where the picture's corner then sits on the canvas, or
 * null when Foundry's cell cannot be fitted to the drawn one or the shifted
 * picture would not lie whole on the canvas. Asked of an UNSAVED scene, cloned
 * at `GRID_SCENE_PADDING` (the padding `sceneData` writes), so nothing is
 * written to find out.
 *
 * The scale is `gridScale` over `hexProbe`'s measured cell (a square lattice
 * needs no probe; a hex probe that cannot answer refuses). The shift is
 * `hexAlignment`'s, solved for the extraction's drawn centre carried through the
 * frame and set on the clone's padded origin. The picture is then held to the
 * canvas core sizes round it, to a pixel, so a padding core rounds away
 * refuses the map rather than cutting its edge off.
 *
 * @param {object} extraction a compiled scene extraction with a `grid`
 * @param {Scene} scene an unsaved Scene document
 * @returns {{pixelsPerPoint: number, frame: object, type: number, shiftX: number, shiftY: number,
 *   origin: {x: number, y: number}, canvas: {width: number, height: number}}|null}
 *   `canvas` is the padded canvas's size
 */
export function gridScenePlan(extraction, scene) {
  const { family, even = false, centre } = extraction?.grid ?? {};
  const type = gridTypeFor(family, Boolean(even));
  if (type === null || !Array.isArray(centre)) return null;
  const probe = family === "square" ? null : hexProbe(scene, family, Boolean(even));
  if (family !== "square" && !probe) return null;
  const pixelsPerPoint = gridScale(extraction, probe);
  if (!(pixelsPerPoint > 0)) return null;
  const frame = sceneFrame(extraction, { pixelsPerPoint });
  const [cx, cy] = frame.toScene(centre[0], centre[1]);
  let canvas = null;
  const padded = scene.clone({ padding: GRID_SCENE_PADDING }, { keepId: true });
  const shift = hexAlignment(padded, {
    width: frame.width, height: frame.height, gridSize: frame.gridPixels, type,
    point: (dims) => {
      canvas = { x: dims.sceneX, y: dims.sceneY, width: dims.width, height: dims.height };
      return { x: dims.sceneX + cx, y: dims.sceneY + cy };
    },
  });
  if (!shift || !canvas) return null;
  // The clone's origin is the unshifted one; a shift moves the picture back by itself.
  const origin = { x: canvas.x - shift.shiftX, y: canvas.y - shift.shiftY };
  const onCanvas = origin.x >= -1 && origin.y >= -1
    && origin.x + frame.width <= canvas.width + 1 && origin.y + frame.height <= canvas.height + 1;
  return onCanvas ? { pixelsPerPoint, frame, type, ...shift, origin, canvas: { width: canvas.width, height: canvas.height } } : null;
}

/**
 * The Region of one keyed place's rooms (`placeRegionData`), linked to the place `actor` is, on the level the row's storey names.
 * @param {unknown} row
 * @param {unknown} drawn `placedFrame`
 * @param {{name: string, uuid: string}} actor
 * @param {number} above how many storeys stand above the first
 * @param {string|null} [color] its colour on this map (`regionColors`)
 */
function roomRegion(row, drawn, actor, above, color = null) {
  const spot = /** @type {Parameters<typeof placeRegionData>[0]} */ (row);
  const frame = /** @type {Parameters<typeof placeRegionData>[1]} */ (drawn);
  const level = spot.storey ? storeyLevelId(spot.storey) : Scene.metadata.defaultLevelId;
  return placeRegionData(spot, frame, { name: actor.name, locationUuid: actor.uuid, levels: above ? [level] : [], color });
}

/**
 * One map's creation data (`sceneData`) over whatever stands for its actors
 * and lists: the world's own documents when the map is stood up, stand-ins
 * built from an Adventure's sources when the Adventure is. Each region is
 * named for its quarter and linked to it, each keyed place's token stands
 * hidden at its point, and the city's list rides in the battlemap flag. The
 * list's after-dark shift and deferred band, and each quarter's special
 * list's own shift, are read from the imported lists here, so no figure
 * ships (docs/importer/DECISIONS.md, "A printed map is a recipe of geometry
 * over its page").
 *
 * A grid extraction is handed its `gridScenePlan`: the picture is framed at the
 * plan's scale, everything set down on it is moved to the picture's corner,
 * the lattice and shift ride into `sceneData`, and the scale is kept in the
 * cookbook flag (`pixelsPerPoint`) so a zone laid later frames the same
 * picture. Without a plan the data is exactly a settlement map's. An extraction's
 * `travel` is the travel system the map declares, and a `part` is named for
 * its place and number. Its `lights` become the scene's ambient lights, each
 * radius read through `lightTableFigures` from the world's imported light table (loaded first),
 * for a drawn kind through the source it borrows at that source's multiple
 * (`lightBorrow`, lib's light-kinds.mjs), 0 where none is imported, and
 * written in the scene's own distance units; a
 * map with none carries no `lights` key. Exported so the offline suite can
 * build both.
 *
 * @param {object} p
 * @param {Map<string, object>} p.actors cookbook id to an Actor-like (`name`, `uuid`, `getTokenDocument`)
 * @param {(cookbookId: string) => Promise<{uuid: string, results: object[], formula: string}|null>} p.tableOf
 * @param {{mapPlaceId: string, districtIds: string[], placeIds: string[]}} p.ids `mapIds`
 * @param {object|null} [p.grid] `gridScenePlan` of a grid extraction
 * @param {{c: number[], door: number, terrain?: true}[]|null} [p.walls] traced walls in page
 *   points (`traceWalls`), carried through the same placed frame as the rest;
 *   a plan of storeys' (`traceStoreys`) each stand on their storey's level
 * @param {string[]} [p.storeys] uploaded pictures of the storeys above the
 *   first (`storeyCrops`), bottom up; each storey is named by its number
 * @param {object|null} [p.textures] where the picture sits in the scene rectangle (`texturePlacement`)
 * @param {string|null} [p.name] the scene's name where it is not its place's (a region's output)
 * @param {typeof outputTerrain} [p.terrainOf] a region output's terrain Regions and route walls (`outputTerrain`); a harness hands its own
 * @param {import("../../battlemap/map-covers.mjs").CoverPicture[]|null} [p.covers] the drawn covers of the first drawing (`pressMapCovers`), laid on every storey that shares it
 */
export async function mapCreateData({ bookId, id, extraction, ids, actors, tableOf, src, folderId, fallbackName, grid = null, walls = null, storeys = [], textures = null, name: given = null, terrainOf = outputTerrain, covers = null }) {
  await ensure(LIGHT_DOC);
  const list = extraction.incidents?.table ? await tableOf(extraction.incidents.table) : null;
  const incidents = list
    ? {
        tableUuid: list.uuid,
        afterDark: listAfterDark(list),
        band: bandOfSection(extraction.incidents.band),
      }
    : null;
  const city = actors.get(ids.mapPlaceId) ?? null;
  // A part of a place is named for it and its printed letter, or its number: the place's own map keeps the place's name.
  const name = given ?? (extraction.part && city ? game.i18n.format(`${LANG_PREFIX}.ui.scenePart`, { place: city.name, n: partMark(extraction) }) : (city?.name ?? fallbackName));
  const frame = placedFrame(grid ? sceneFrame(extraction, { pixelsPerPoint: grid.pixelsPerPoint }) : sceneFrame(extraction), grid?.origin);
  const regions = [];
  const colors = regionColors(extraction);
  for (const [i, district] of (extraction.districts ?? []).entries()) {
    const place = actors.get(ids.districtIds[i]) ?? null;
    const special = district.special ? await tableOf(district.special) : null;
    regions.push(districtRegionData({ ...district, color: colors.of(district) }, frame, {
      name: place?.name ?? game.i18n.format(`${LANG_PREFIX}.ui.sceneQuarter`, { n: i + 1 }),
      districtType: DISTRICT_TYPE,
      specialTableUuid: special?.uuid ?? "",
      specialAfterDark: special ? listAfterDark(special) : 0,
      locationUuid: place?.uuid ?? "",
    }));
  }
  const tokens = [];
  for (const [k, spot] of (extraction.places ?? []).entries()) {
    const actor = actors.get(ids.placeIds?.[k] ?? spot.id);
    if (!actor) continue;
    tokens.push({ ...(await actor.getTokenDocument({ ...placeTokenAt(spot.at, frame), hidden: true })).toObject(), storey: Number(spot.storey ?? 0) });
    if (spot.outline) regions.push(roomRegion(spot, frame, actor, storeys.length, colors.of(spot)));
  }
  const storeyName = (n) => game.i18n.format(`${LANG_PREFIX}.ui.sceneStorey`, { n });
  const level = {
    id: Scene.metadata.defaultLevelId,
    name: storeys.length ? storeyName(1) : game.i18n.localize(foundry.documents.Level.metadata.label),
  };
  const typed = await wallsWithDoors(walls, extraction);
  const wallData = wallSources(typed, frame, storeys.length ? [level.id, ...storeys.map((_, i) => storeyLevelId(i + 1))] : null);
  const mapSystem = extraction.travel ?? null;
  const indoorName = game.i18n.localize(`${LANG_PREFIX}.ui.sceneIndoors`);
  const sceneArgs = {
    id, book: bookId, name, extraction, src, incidents, folderId,
    locationUuid: city?.uuid ?? "",
    level,
    regions, tokens, walls: wallData, mapSystem, indoorName, textures,
    ...(grid
      ? {
          canvas: grid.canvas,
          grid: extraction.grid, pixelsPerPoint: grid.pixelsPerPoint, shiftX: grid.shiftX, shiftY: grid.shiftY,
          storeys: storeys.map((path, i) => ({ src: path, name: storeyName(i + 2) })),
        }
      : {}),
  };
  let made = sceneData(sceneArgs);
  // A region output's terrain Regions and route walls come from its decoded base picture, read against the grid just made; none is a scene exactly as it was.
  if (regionRoute(id) === "output") {
    const terrain = await terrainOf({ outputId: id, frame, made });
    if (terrain.regions.length || terrain.routes.length) made = sceneData({ ...sceneArgs, regions: [...regions, ...terrain.regions], routes: terrain.routes });
  }
  if (grid) made.flags[MODULE_ID].cookbook.pixelsPerPoint = grid.pixelsPerPoint;
  // The key is left off a map with no lights: the Adventure's source hash covers the whole scene.
  const lights = lightSources(extraction.lights, frame, {
    extraction,
    radius: (kind) => {
      const { of = kind, times = 1 } = lightBorrow(kind) ?? {};
      const { bright, dim } = lightTableFigures(of);
      return {
        bright: bright === null ? null : feetToUnits(bright * times, made.grid.units),
        dim: dim === null ? null : feetToUnits(dim * times, made.grid.units),
      };
    },
    name: lightName,
    levelIds: made.levels.length > 1 ? made.levels.map((l) => l._id) : null,
    levelBottoms: made.levels.length > 1 ? made.levels.map((l) => l.elevation?.bottom ?? 0) : null,
  });
  if (lights.length) made.lights = lights;
  // Left off like the lights where there are none.
  if (covers?.length) {
    const stands = /** @type {{_id: string, elevation?: {bottom?: number}}[]} */ (made.levels);
    const under = stands.length > 1 ? stands.filter((_, i) => !i || onFirstDrawing(extraction, i)) : [];
    const { origin } = /** @type {{origin?: {x: number, y: number}}} */ (grid ?? {});
    made.tiles = coverTiles(covers, { origin, levels: under.map((l) => ({ id: l._id, bottom: l.elevation?.bottom ?? 0 })) });
  }
  return made;
}

/**
 * What a placed light of this kind is called in the world: a carried source's
 * own label from lib, else the importer's word for the three a map draws.
 * Each key is a literal so the lang check reads it.
 */
function lightName(kind) {
  const keys = {
    fire: "ACKS-IMPORTER.light.fire",
    lamp: "ACKS-IMPORTER.light.lamp",
    magic: "ACKS-IMPORTER.light.magic",
  };
  return game.i18n.localize(LIGHT_SOURCES[kind]?.label ?? keys[kind]);
}

/** Whether a uuid still names a document this world can reach. */
const reachable = (uuid) => Boolean(docOf(uuid));

/**
 * A held map's LINKS brought up to the extraction, and nothing else of it: the
 * city list is named again where the map names none or names one that is
 * gone, each quarter's special list likewise, and a quarter's special
 * after-dark figure is filled where it was never stated. A rebuilt roll-table
 * shelf mints new ids, which is what leaves a map naming lists that no longer
 * exist. What the Judge drew, moved or typed is not read. See
 * docs/importer/DECISIONS.md, "A held map has its links repaired, never its
 * shape". Exported so a live check can run it on a map of its own.
 * @returns {Promise<number>} how many documents were written to
 */
export async function repairHeldMap(extraction, scene) {
  let written = 0;
  // The travel system is a link too, when the importer minted it: `journey` on
  // a gridded plan, `settlement` on an ungridded one, or what the extraction
  // used to declare (`travelWas`). It is brought to the extraction only while
  // it still reads as one of those; any other value is the
  // Judge's declaration and is never read. See docs/importer/DECISIONS.md,
  // "A held map's travel system is a link when the importer minted it".
  const minted = extraction.grid ? "journey" : "settlement";
  if (extraction.travel && extraction.travel !== minted && [minted, extraction.travelWas].includes(sceneTravelSystem(scene) ?? "")) {
    await writeSceneSetup(scene, { mapSystem: extraction.travel });
    written++;
  }
  if (extraction.incidents?.table && !reachable(sceneIncidents(scene)?.tableUuid)) {
    const list = await importedTable(extraction.incidents.table);
    if (list) {
      const band = bandOfSection(extraction.incidents.band);
      await writeSceneIncidents(scene, {
        tableUuid: list.uuid, afterDark: listAfterDark(list), bandFrom: band?.from ?? "", bandTo: band?.to ?? "",
      });
      written++;
    }
  }
  for (const district of extraction.districts ?? []) {
    if (!district.special) continue;
    const region = scene.regions.find((r) => r.getFlag(MODULE_ID, "cookbook")?.place === district.place);
    const behavior = region?.behaviors.find((b) => b.type === DISTRICT_TYPE);
    if (!behavior) continue;
    const held = behavior.system;
    const patch = {};
    if (!reachable(held.specialTableUuid)) {
      const special = await importedTable(district.special);
      if (!special) continue;
      patch["system.specialTableUuid"] = special.uuid;
      patch["system.specialAfterDark"] = listAfterDark(special);
    } else if (held.specialAfterDark == null) {
      const special = await fromUuid(held.specialTableUuid).catch(() => null);
      if (!special) continue;
      patch["system.specialAfterDark"] = listAfterDark(special);
    } else continue;
    await behavior.update(patch);
    written++;
  }
  for (const region of scene.regions ?? []) {
    if (await repairZoneLink(region)) written++;
  }
  return written;
}

/**
 * The encounter-zone behaviour type a zone's Region carries; formation
 * registers it as `ENCOUNTER_ZONE_TYPE` (`encounter-zone.mjs`, which needs
 * Foundry at load and so is not imported here).
 */
const ZONE_BEHAVIOR_TYPE = `${MODULE_ID}.encounterZone`;

/** The zone id a Region was laid for, or "" for any other Region. */
const zoneIdOf = (region) => String(region?.getFlag?.(MODULE_ID, "cookbook")?.zone ?? "");

/** A zone row by its cookbook id, in whichever book carries it, or null. */
function zoneRowById(zoneId, book = null) {
  const own = data.books.get(bookOfCookbookId(zoneId, book))?.scenes?.[zoneId];
  if (isZoneRow(own)) return own;
  for (const cb of data.books.values()) if (isZoneRow(cb.scenes?.[zoneId])) return cb.scenes[zoneId];
  return null;
}

/**
 * A scene extraction by its cookbook id, in whichever book carries it, or null.
 * A region output answers as the extraction of its frame; a picture of one is
 * no map of its own and answers null.
 */
function extractionById(sceneId) {
  const route = regionRoute(sceneId);
  if (route === "picture") return null;
  if (route === "output") {
    const output = regionOutputRows().find((o) => o.id === sceneId);
    return output ? outputExtraction(output.row.scene) : null;
  }
  const own = data.books.get(bookOfCookbookId(sceneId))?.scenes?.[sceneId];
  if (isSceneExtraction(own)) return own.scene;
  for (const cb of data.books.values()) if (isSceneExtraction(cb.scenes?.[sceneId])) return cb.scenes[sceneId].scene;
  return null;
}

/**
 * The place of a cookbook id the world holds, by the ids it answers for
 * (`answersFor`), or null. A link takes whichever answers, the import before
 * a copy of it (`isWorldCopy`).
 */
function worldPlace(id) {
  const held = game.actors.filter((a) => answersFor(a.getFlag(MODULE_ID, "cookbook"), id));
  return held.find((a) => !isWorldCopy(a)) ?? held[0] ?? null;
}

/**
 * The cookbook id a zone's place is held under: the id the map's pin for that
 * place is resolved by (`mapIds`), else the id the row names.
 */
function zonePlaceId(zone, extraction) {
  const k = (extraction?.places ?? []).findIndex((p) => p.id === zone.place);
  return (k === -1 ? null : mapIds(bookOfCookbookId(zone.scene), extraction).placeIds[k]) ?? zone.place;
}

/**
 * A zone Region's list and its place each named again where the Region names
 * none or one that is gone, as a held map's other links are
 * (`repairHeldMap`); the two are relinked apart, so a held list does not keep
 * a lost place from being found. Any other Region, and a figure whose row
 * names nothing or whose document the world does not hold yet, is left alone.
 * @returns {Promise<boolean>} whether the behaviour was written to
 */
async function repairZoneLink(region) {
  const zoneId = zoneIdOf(region);
  if (!zoneId) return false;
  const behavior = region.behaviors?.find((b) => b.type === ZONE_BEHAVIOR_TYPE);
  if (!behavior) return false;
  const zone = zoneRowById(zoneId, region.getFlag(MODULE_ID, "cookbook")?.book)?.zone;
  const patch = {};
  if (zone?.table && !reachable(behavior.system?.tableUuid)) {
    const list = await importedTable(zone.table);
    if (list) patch["system.tableUuid"] = list.uuid;
  }
  if (zone?.place && !reachable(behavior.system?.placeUuid)) {
    const place = worldPlace(zonePlaceId(zone, extractionById(zone.scene)));
    if (place) patch["system.placeUuid"] = place.uuid;
  }
  if (!Object.keys(patch).length) return false;
  await behavior.update(patch);
  return true;
}

/** One extraction: the map the world holds under its id has its links repaired; any other is counted as on the shelf. */
async function importScene({ id, row }, counts) {
  const held = game.scenes.find((s) => s.getFlag(MODULE_ID, "cookbook")?.id === id);
  if (!held) return void counts.shelved++;
  counts.held++;
  counts.repaired += await repairHeldMap(row.scene, held);
}

/**
 * Where a held map's picture sits and how it is framed: the extraction's frame at
 * the scale the map was made at (the cookbook flag's `pixelsPerPoint`, else
 * measured again on the live scene for a grid extraction), carried to the
 * picture's corner on the canvas (`dimensions.sceneX/Y`, padding and shift
 * included).
 */
function liveFrame(extraction, scene) {
  let pixelsPerPoint = Number(scene.getFlag(MODULE_ID, "cookbook")?.pixelsPerPoint);
  if (!(pixelsPerPoint > 0) && extraction.grid) {
    const { family, even = false } = extraction.grid;
    pixelsPerPoint = gridScale(extraction, family === "square" ? null : hexProbe(scene, family, Boolean(even)));
  }
  const frame = pixelsPerPoint > 0 ? sceneFrame(extraction, { pixelsPerPoint }) : sceneFrame(extraction);
  const dims = scene.dimensions ?? scene.getDimensions?.() ?? {};
  return { placed: placedFrame(frame, { x: Number(dims.sceneX) || 0, y: Number(dims.sceneY) || 0 }), dims };
}

/**
 * Every cell of a live hex or square grid whose centre lies on the picture,
 * with that centre: core's `getOffsetRange` over the picture's rectangle, else
 * the grid's rows and columns. A gridless scene has none to snap to.
 * @returns {{i: number, j: number, x: number, y: number}[]}
 */
function pictureCells(scene, dims) {
  const grid = scene.grid;
  if (!grid || grid.isGridless || !grid.getCenterPoint) return [];
  const x = Number(dims.sceneX) || 0;
  const y = Number(dims.sceneY) || 0;
  const w = Number(dims.sceneWidth ?? scene.width) || 0;
  const h = Number(dims.sceneHeight ?? scene.height) || 0;
  const [i0, j0, i1, j1] = grid.getOffsetRange?.({ x, y, width: w, height: h }) ?? [0, 0, Number(dims.rows) || 0, Number(dims.columns) || 0];
  const cells = [];
  for (let i = i0; i < i1; i++) {
    for (let j = j0; j < j1; j++) {
      const c = grid.getCenterPoint({ i, j });
      if (c && c.x >= x && c.x <= x + w && c.y >= y && c.y <= y + h) cells.push({ i, j, x: c.x, y: c.y });
    }
  }
  return cells;
}

/**
 * The region outputs this run keeps current: each loaded output one of the open
 * books named by `wanted` (every open book without it) adds rows to.
 * @returns {{id: string, row: object}[]}
 */
function regionOutputJobs(wanted) {
  const jobs = [];
  for (const { id, row } of regionOutputRows()) {
    const adds = outputFacts({ outputId: id, row, books: data.books, open: openRegionBook, rasterHeld: regionRasterHeld }).assembled.report.books;
    if (Object.entries(adds).some(([bookId, n]) => (n.places || n.zones) && openRegionBook(bookId) && (!wanted || wanted.has(bookId)))) jobs.push({ id, row });
  }
  return jobs;
}

/** Every region output the loaded cookbooks hold, as `{id, row}`. */
const regionOutputRows = () => [...data.books.values()].flatMap((cb) => Object.entries(cb.scenes ?? {})
  .filter(([id, row]) => regionRoute(id) === "output" && isRegionOutput(row?.scene))
  .map(([id, row]) => ({ id, row })));

/** A cookbook id of a place that a region row names, as the place's actor is claimed under it (`regionSiteClaim`, in the row's own book). */
function claimOfPlace(id) {
  const book = bookOfCookbookId(id);
  const entries = data.books.get(book)?.entries ?? {};
  return regionSiteClaim(book, entries[id], id, entries).claimId;
}

/** The page of the first picture of an output that this book prints, in the output's own order, or 0. */
function ownPageOf(bookId, facts) {
  const id = facts.scene.show.find((pic) => facts.inputs[pic] && bookOfCookbookId(pic) === bookId);
  return id ? Number(facts.inputs[id].page) || 0 : 0;
}

/**
 * What a held output scene already has, as `assembleRegion` reads it: the
 * cookbook ids of the places its pins stand for (the ids their actors answer
 * for, and each region row's place whose actor that is), the zone and link rows
 * its Regions were laid for, and its picture.
 */
function heldOutputPrior(scene) {
  const claims = new Set();
  for (const token of scene.tokens ?? []) {
    const actor = token.actor ?? game.actors.get(token.actorId);
    for (const id of claimIds(actor?.getFlag?.(MODULE_ID, "cookbook"))) claims.add(id);
  }
  const places = [...claims];
  for (const cb of data.books.values()) {
    for (const row of Object.values(cb.scenes ?? {})) {
      for (const place of row?.scene?.inputOf ? row.scene.places ?? [] : []) if (claims.has(claimOfPlace(place.id))) places.push(place.id);
    }
  }
  const regions = [...(scene.regions ?? [])];
  return {
    picture: [...(scene.levels ?? [])][0]?.background?.src ?? "",
    places,
    zones: regions.map(zoneIdOf).filter(Boolean),
    links: regions.flatMap((r) => r.getFlag?.(MODULE_ID, "cookbook")?.links ?? []),
  };
}

/**
 * A held output scene brought up to the books open now, and nothing it holds
 * changed: the pins its places lack, the zones it lacks (`ensureZone`) and the
 * links `repairHeldMap` and the link pass repair. Never a new picture, never a
 * pin moved. A scene the world does not hold is counted as on the shelf.
 */
async function repairOutput({ id, row }, counts) {
  const held = heldMapOf(id);
  if (!held) return void counts.shelved++;
  counts.held++;
  const facts = outputFacts({ outputId: id, row, books: data.books, open: openRegionBook, rasterHeld: regionRasterHeld, prior: heldOutputPrior(held) });
  counts.repaired += await repairHeldMap(facts.extraction, held);
  const pins = regionPins(facts.assembled.repair.add.places, (placeId) => {
    const claim = claimOfPlace(placeId);
    const actor = worldPlace(claim);
    return actor ? { claim, actor } : null;
  });
  const { placed } = liveFrame(facts.extraction, held);
  const tokens = [];
  for (const pin of pins) tokens.push((await pin.actor.getTokenDocument({ ...placeTokenAt(pin.at, placed), hidden: true })).toObject());
  if (tokens.length) counts.repaired += ((await held.createEmbeddedDocuments("Token", tokens)) ?? []).length;
  for (const zone of facts.assembled.zones) {
    await ensureZone({ bookId: zone.book, id: zone.id, row: zone }, counts).catch((error) => {
      counts.zonesRefused++;
      console.error(`${MODULE_ID} | zone ${zone.id} failed`, error);
    });
  }
}

/**
 * The picture of a region's output for an Adventure: the held pictures in the
 * output's order, the first one that can be made. A page picture is pressed
 * upright at its own turn from its own crop; a picture file comes from the
 * shelf, laid where the shelf places it (found by its drawn grid, or set by a
 * Judge), aligned or not. Returns where it lies in the scene rectangle (`texturePlacement`).
 * Throws the last refusal where none can be made.
 * @returns {Promise<{id: string, path: string, textures: object}>}
 */
async function pressOutputPicture({ outputId, facts, plan, listing }) {
  const { scene, inputs, assembled } = facts;
  const frame = sceneFrame(facts.extraction, { pixelsPerPoint: plan.pixelsPerPoint });
  let refusal = null;
  for (const item of pictureQueue(scene, inputs, assembled.order.listed, (source, file, entry) => (regionRasterHeld(source, file) ? regionRasterPlacement(source, file, entry) : null))) {
    try {
      return await pressOutputItem({ outputId, item, scene, frame, pixelsPerPoint: plan.pixelsPerPoint, listing });
    } catch (error) {
      refusal = error;
      if (!isPixelMiss(error)) console.error(`${MODULE_ID} | picture ${item.id} for ${outputId} refused`, error);
    }
  }
  throw refusal ?? new Error(`map ${outputId}: no picture of it is held`);
}

/**
 * One zone row's Region source over a map's scene (a world scene, or an
 * unsaved one built like it): the figures are the press's records of the zone's
 * own book, the Region is the transform's. Null when the transform gives none: a
 * zone that reads figures and has no record of them, or a gridded map's grid
 * that holds no cell of the outline.
 * @param {(cookbookId: string) => Promise<{uuid: string}|null>} tableFor the zone's list, by cookbook id
 * @param {(cookbookId: string) => ({uuid: string}|null)} placeFor the zone's place, by cookbook id
 */
async function regionZoneSource({ bookId, id, row }, extraction, scene, tableFor, placeFor) {
  const records = await pressRegionZone({ bookId, id, row });
  const zone = row.zone;
  const list = zone.table ? await tableFor(zone.table) : null;
  const place = zone.place ? placeFor(zonePlaceId(zone, extraction)) : null;
  const { placed, dims } = liveFrame(extraction, scene);
  return regionZone({
    id, bookId, bookShort: BOOKS[bookId]?.short ?? bookId.toUpperCase(), row, extraction, records, placed,
    cells: pictureCells(scene, dims), tableUuid: list?.uuid ?? "", placeUuid: place?.uuid ?? "",
  });
}

/**
 * One zone row laid over its map as a Region carrying the encounter-zone
 * behaviour (`zoneRegionData`). Waits (counted) while the map it names is not
 * in the world; is held (counted, and its list relinked) when the map already
 * carries a Region flagged with its id. The figures are the press's records of
 * the zone's own book (`regionZoneSource`); the list is the imported table and
 * the place the world's actor for it, each blank until a later run relinks it.
 * On a hex or square map the outline is snapped to the live
 * grid's cells whose centres it holds, laid as core's grid shape, and a zone
 * holding no cell is refused; on a gridless
 * map the outline is carried through the frame. Counts into `counts`.
 */
async function ensureZone({ bookId, id, row }, counts) {
  const zone = row.zone;
  const extraction = extractionById(zone.scene);
  const scene = extraction ? heldMapOf(zone.scene) : null;
  if (!scene) return void counts.zonesWaiting++;
  const held = (scene.regions ?? []).find((r) => zoneIdOf(r) === id);
  if (held) {
    if (await repairZoneLink(held)) counts.repaired++;
    return void counts.zonesHeld++;
  }
  const source = await regionZoneSource({ bookId, id, row }, extraction, scene, importedTable, worldPlace);
  if (!source) return void counts.zonesRefused++;
  const [made] = (await scene.createEmbeddedDocuments("Region", [source])) ?? [];
  if (!made) return void counts.zonesRefused++;
  counts.zones++;
  counts.created.regions.push(made.uuid);
}

/** A map's held scene and its frame, or null where the world holds none. */
function heldFrame(id, stated) {
  const scene = heldMapOf(id);
  return scene ? { scene, frame: liveFrame(stated, scene) } : null;
}

/** A link Region's end key (`linkEndKey`), or "" for any other Region. */
const linkIdOf = (region) => String(region?.getFlag?.(MODULE_ID, "cookbook")?.link ?? "");

/** The link pass's counters, zeroed. */
const linkCounts = () => ({ links: 0, linksHeld: 0, linksRepaired: 0, linksWaiting: 0, linksRefused: 0 });

/** The link pass's phrases for a maps notification, empty ones left out. */
function linkParts(counts) {
  const phrase = (key, n, extra = {}) => (n ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, { n, ...extra }) : "");
  return [
    phrase("scenesLinksMade", counts.links),
    phrase("scenesLinksHeld", counts.linksHeld),
    phrase("scenesLinksRepaired", counts.linksRepaired),
    phrase("scenesLinksRefused", counts.linksRefused),
  ];
}

/**
 * The level id storey `level` of a held map stands on: its levels by
 * elevation, the bottom first. Null on a map of one level, where a Region
 * naming no level is on its only one.
 */
function storeyLevelOf(scene, level) {
  const levels = [...(scene.levels ?? [])].sort((a, b) => (Number(a.elevation?.bottom) || 0) - (Number(b.elevation?.bottom) || 0));
  return levels.length > 1 ? (levels[Number(level) || 0]?.id ?? null) : null;
}

/** The level ids a link end's Region stands on: a level row's storeys, else its end's own storey. */
function linkEndLevels(slot) {
  const storeys = slot.mode === "level" ? [...slot.levels] : [slot.level];
  return storeys.map((l) => storeyLevelOf(slot.scene, l)).filter(Boolean);
}

/**
 * Every link end's Region name: the place it stands for as `placeName` names
 * it (this world's actor by default), else the first link's ordinal, and a
 * compass word, so that the ends a choice offers are told apart. Ends on one
 * map under one name are placed by thirds of the rectangle they span together,
 * since a map's places can all lie in one third of its picture; an end alone
 * under its name, by thirds of the picture.
 * @param {object[]} slots `linkSlots` ends, each with its `rect` and `dims`
 * @param {(cookbookId: string) => string|null|undefined} [placeName]
 * @returns {Map<object, string>} each slot's name
 */
function linkEndNames(slots, placeName = (id) => game.actors.find((a) => answersFor(a.getFlag(MODULE_ID, "cookbook"), id))?.name) {
  const nameOf = (slot) => {
    const place = slot.place ? placeName(slot.place) : null;
    const n = Number(/(\d+)$/.exec([...slot.links][0] ?? "")?.[1]) || 1;
    return place || game.i18n.format(`${LANG_PREFIX}.ui.sceneLink`, { n });
  };
  const groups = new Map();
  for (const slot of slots) {
    const key = `${slot.scene.id}|${nameOf(slot)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(slot);
  }
  const names = new Map();
  for (const group of groups.values()) {
    const { dims } = group[0];
    const picture = { x: Number(dims.sceneX) || 0, y: Number(dims.sceneY) || 0, width: Number(dims.sceneWidth) || 0, height: Number(dims.sceneHeight) || 0 };
    const area = group.length > 1 ? spanOf(group.map((slot) => slot.rect)) : picture;
    for (const slot of group) {
      const way = game.i18n.localize(`${LANG_PREFIX}.ui.compass.${compassOf(slot.rect, area)}`);
      names.set(slot, game.i18n.format(`${LANG_PREFIX}.ui.sceneLinkEnd`, { name: nameOf(slot), way }));
    }
  }
  return names;
}

/**
 * The link rows that have an end on a picture of a region's output, each as
 * the output carries it (`assembleRegion`): that end's scene is the output and
 * its box is in the output's page points. A row the assembly refuses is left out.
 * @returns {Map<string, object>} the carried rows by cookbook id
 */
function outputLinks() {
  const out = new Map();
  for (const { id, row } of regionOutputRows()) {
    const facts = outputFacts({ outputId: id, row, books: data.books, open: () => false, rasterHeld: () => false });
    for (const link of facts.assembled.links) out.set(link.id, link);
  }
  return out;
}

/**
 * Every cookbook's link rows gathered into their ends, one per end key however
 * many rows name it, each on the map `mapOf` gives for its scene id. A
 * `teleport` end leads to every other end of each row naming it (from the
 * first end only where the row says `both: false`) and asks where a row says
 * `confirm`; an end marked `secret` is made switched off; a `level` row is one end over its storeys. A row with an end
 * `mapOf` has no map for waits, and one naming a map no cookbook carries is
 * refused, each counted into `counts` when it is given. A row with an end on a
 * picture of a region's output is read as the output carries it: that end is
 * on the output, its box in the output's frame (`outputLinks`).
 * @param {(sceneId: string) => object|null} mapOf the Scene an end stands on
 * @param {object|null} [counts] `linkCounts`
 * @returns {Map<string, object>} the ends by `linkEndKey`
 */
function linkSlots(mapOf, counts = null) {
  const ends = new Map();
  const slotFor = (key, init) => {
    if (!ends.has(key)) ends.set(key, { key, dests: new Set(), links: new Set(), levels: new Set(), asks: false, ...init });
    return ends.get(key);
  };
  const onOutput = outputLinks();
  for (const [bookId, cb] of data.books) {
    for (const [id, own] of Object.entries(cb.scenes ?? {})) {
      if (!isLinkRow(own)) continue;
      const row = onOutput.get(id) ?? own;
      /** @type {{mode: string, both?: boolean, confirm?: boolean, ends: {scene: string, box: object, level?: number, place?: string, secret?: boolean}[]}} */
      const link = row.link;
      const resolved = link.ends.map((end) => {
        const extraction = extractionById(end.scene);
        const level = Number(end.level) || 0;
        return { end, level, extraction, scene: extraction ? mapOf(end.scene) : null, box: extraction ? linkBoxOnFirstStorey(end.box, extraction, level) : null };
      });
      if (resolved.some((r) => !r.extraction || !r.box)) {
        if (counts) counts.linksRefused++;
        continue;
      }
      if (resolved.some((r) => !r.scene)) {
        if (counts) counts.linksWaiting++;
        continue;
      }
      const at = (r, key, mode) => {
        const slot = slotFor(key, { mode, sceneId: r.end.scene, scene: r.scene, extraction: r.extraction, box: r.box, level: r.level, book: bookId });
        slot.links.add(id);
        slot.place ??= r.end.place;
        if (r.end.secret) slot.secret = true;
        return slot;
      };
      if (link.mode === "level") {
        const slot = at(resolved[0], linkEndKey(resolved[0].end.scene, resolved[0].box), "level");
        for (const r of resolved) slot.levels.add(r.level);
        continue;
      }
      const keys = resolved.map((r) => at(r, linkEndKey(r.end.scene, r.box, r.level), "teleport").key);
      for (const from of link.both === false ? keys.slice(0, 1) : keys) {
        const slot = ends.get(from);
        for (const to of keys) if (to !== from) slot.dests.add(to);
        if (link.confirm) slot.asks = true;
      }
    }
  }
  return ends;
}

/**
 * Each link end's rectangle on the map it stands on and that map's dimensions,
 * set on the slot, then every slot's Region name (`linkEndNames`).
 * @returns {Map<object, string>}
 */
function placeLinkEnds(ends, placeName) {
  for (const slot of ends.values()) {
    const { placed, dims } = liveFrame(slot.extraction, slot.scene);
    Object.assign(slot, { rect: linkRect(slot.box, placed), dims });
  }
  return linkEndNames([...ends.values()], placeName);
}

/**
 * A new link end's Region source: it asks where a row says so, where it leads
 * to several, or where it stands on a region's map, so a journey crossing the
 * hex is not diverted.
 */
const linkEndRegion = (slot, name) => linkRegionData({
  name, rect: slot.rect, levels: linkEndLevels(slot), mode: slot.mode,
  choice: slot.asks || slot.dests.size > 1 || isRegionExtraction(slot.extraction), secret: slot.secret, end: slot.key, links: [...slot.links], book: slot.book,
});

/**
 * Every cookbook's link rows joined on the maps the world holds
 * (`linkSlots`): one Region per distinct end. A row waits, counted with the
 * books it waits on, until every map it names is held. Held Regions are kept:
 * their dead destinations are dropped and missing ones added, and a teleport
 * that came to lead to several is made to ask (`linkQuestion`). A destination
 * the Judge added stays, and a behaviour the Judge removed is not put back. No
 * book has to be open: a link is ids and boxes. Counts into `counts`. An extraction
 * the world holds as more than one import (`heldMapsOf`) is joined once per
 * import, each pass on the n-th import of every map: a twin's ends lead to
 * its own Regions, and a row waits on a twin only for a map that has none.
 * Waiting and refused rows are counted by the first pass alone.
 */
async function joinLinks(counts) {
  for (let n = 0; ; n++) {
    const ends = linkSlots(n ? (id) => heldMapsOf(id)[n] ?? null : heldMapOf, n ? null : counts);
    if (n && !ends.size) return;
    await joinEnds(ends, counts);
  }
}

/** One pass of the link join (`joinLinks`) over the ends of a set of maps, each end's Region held or made, then where each teleport leads. */
async function joinEnds(ends, counts) {
  // Every end's Region first, so each destination has a uuid to be named by.
  const names = placeLinkEnds(ends);
  for (const slot of ends.values()) {
    slot.region = (slot.scene.regions ?? []).find((r) => linkIdOf(r) === slot.key) ?? null;
    if (slot.region) {
      counts.linksHeld++;
      continue;
    }
    const [made] = (await slot.scene.createEmbeddedDocuments("Region", [linkEndRegion(slot, names.get(slot))])) ?? [];
    if (!made) {
      counts.linksRefused++;
      continue;
    }
    slot.region = made;
    slot.made = true;
    counts.links++;
    counts.created.regions.push(made.uuid);
  }

  // Then where each teleport leads.
  for (const slot of ends.values()) {
    if (slot.mode !== "teleport" || !slot.region) continue;
    const behavior = slot.region.behaviors?.find((b) => b.type === "teleportToken");
    if (!behavior) continue;
    // Core stores a destination relative to the behaviour, and reads it so.
    const named = [...(behavior.system?.destinations ?? [])];
    const live = named.map((uuid) => fromUuidSync(uuid, { relative: behavior })?.uuid).filter(Boolean);
    const wanted = [...slot.dests].map((key) => ends.get(key)?.region?.uuid).filter((uuid) => uuid && !live.includes(uuid));
    const destinations = [...live, ...wanted];
    const update = {};
    if (wanted.length || live.length !== named.length) update["system.destinations"] = destinations;
    // A Region is made before it has destinations, so its question is set
    // here, from where it leads.
    const { choice, revealed } = linkQuestion(behavior.system, destinations.length);
    if (choice && !behavior.system?.choice) update["system.choice"] = true;
    if (revealed !== (behavior.system?.dialog?.revealed ?? null)) update["system.dialog.revealed"] = revealed;
    if (!Object.keys(update).length) continue;
    await behavior.update(update);
    if (!slot.made) counts.linksRepaired++;
  }
}

/**
 * The link pass alone (`joinLinks`), as the map step runs it after its last
 * map: for a world whose maps are all made already, when a later book's
 * import gave a waiting link its other end, or after an Adventure's import,
 * which makes maps without it.
 * @param {object} [options]
 * @param {boolean} [options.quiet] notify only where a Region was made,
 *   repaired or refused
 * @returns {Promise<object|undefined>} the link counts, with `created.regions`
 *   naming each Region it made
 */
export async function cookbookImportLinks({ quiet = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmRegions"));
  const counts = { ...linkCounts(), created: { regions: [] } };
  await joinLinks(counts);
  if (quiet && !counts.links && !counts.linksRepaired && !counts.linksRefused) return counts;
  const list = linkParts(counts).filter(Boolean).join(", ") || game.i18n.format(`${LANG_PREFIX}.ui.scenesLinksMade`, { n: 0 });
  notifyFault(counts.linksRefused ? "warn" : "info", notice("maps", { list }));
  return counts;
}

/**
 * Every adventure book open on this seat, written to its line's Adventure
 * shelf as ONE Adventure (`ensureBookAdventure`), after every step that makes
 * what it carries. A book not open here is skipped: its maps' pictures are
 * checked against their pages. See docs/importer/DECISIONS.md, "A book is in
 * the library as one Adventure". `books` narrows the run to the open books
 * it names.
 * A map this seat cannot read for want of the PDF is left out as any refused map is
 * (the stored one stands, and so does the stored cover), and is counted as owed
 * (`noticingOwed`).
 * @returns {Promise<object|undefined>} the counts, with `created` naming each
 *   Adventure and shelf this run made
 */
export function cookbookImportAdventures(options = {}) {
  return noticingOwed(() => importAdventures(options));
}

/** The body of `cookbookImportAdventures`, inside its scope for what is owed. */
async function importAdventures({ books: only = null, force = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmLibrary"));
  const wanted = only ? new Set(only) : null;
  const books = Object.keys(BOOKS).filter((b) => bookIsJudges(b) && ctx.sessionDocs.has(b) && data.books.has(b) && (!wanted || wanted.has(b)));
  const counts = {
    written: 0, rebuilt: 0, kept: 0, held: 0, empty: 0, failed: 0, mapsRefused: 0, wallsFailed: 0, wallsNeedPdf: 0,
    books: {}, created: { adventures: [], packs: [] },
  };
  if (!books.length) return counts;
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressAdventures`), books.length);
  try {
    for (const bookId of books) {
      bar.step(bookLabel(bookId));
      counts.books[bookId] = await ensureBookAdventure(bookId, counts, { force });
    }
  } finally {
    bar.finish();
  }
  const phrase = (key, n, extra = {}) => (n ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, { n, ...extra }) : "");
  const parts = [
    phrase("adventuresWritten", counts.written),
    phrase("adventuresRebuilt", counts.rebuilt),
    phrase("adventuresKept", counts.kept),
    phrase("adventuresHeld", counts.held),
    phrase("adventuresEmpty", counts.empty),
    phrase("adventuresFailed", counts.failed),
    phrase("adventuresMapsRefused", counts.mapsRefused),
    phrase("scenesWallsFailed", counts.wallsFailed),
    phrase("scenesWallsNeedPdf", counts.wallsNeedPdf),
  ].filter(Boolean);
  // Walls owed for want of a PDF are guidance the Judge acts on; every other count is a fault.
  if (counts.failed || counts.mapsRefused || counts.wallsFailed) notifyFault("warn", notice("adventures", { list: parts.join(", ") }));
  else notifyGuidance(counts.wallsNeedPdf ? "warn" : "info", notice("adventures", { list: parts.join(", ") }));
  return counts;
}

/** A book's Adventure as its line's shelf stores it, or null when the shelf lacks it. */
async function storedBookAdventure(bookId) {
  if (!bookIsJudges(bookId)) return null;
  const pack = findLibraryPack(ADVENTURE_TYPE, lineOf(bookId));
  const id = bookAdventureId(bookId);
  return pack?.index.has(id) ? pack.getDocument(id) : null;
}

/** What a take-out reports when it ran nothing. */
const EMPTY_FILL = Object.freeze({ added: 0, held: 0, shelved: 0, skipped: 0, scenes: [] });

/**
 * Run one narrowed import of a book's Adventure, then hand its organisations
 * the quarters of the maps now in the world (`claimHeldMaps`, which reads the
 * book's extractions and so does nothing for a book not open on this seat).
 * `fill.maps` are the Adventure scene ids to take out; without it nothing is
 * a root (`restoreMissing`).
 * @returns {Promise<object>} `importFill`'s outcome with `refused`, and `reason` where nothing ran
 */
async function fillFromShelf(bookId, fill) {
  if (!game.user.isGM) {
    notifyGuidance("warn", notice("gmDocuments"));
    return { ...EMPTY_FILL, refused: [], reason: "gmOnly" };
  }
  const stored = await storedBookAdventure(bookId);
  if (!stored) return { ...EMPTY_FILL, refused: [], reason: "noAdventure" };
  const carried = new Set([...(stored.scenes ?? [])].map((s) => s._id));
  const known = new Set((stored.flags?.[MODULE_ID]?.cookbook?.maps ?? []).map((m) => m.scene).filter((id) => carried.has(id)));
  const asked = (fill.maps ?? []).filter((id) => !fill.struck?.has(id));
  if (fill.maps?.length && !asked.length) return { ...EMPTY_FILL, refused: [], reason: "struck" };
  const taking = asked.filter((id) => known.has(id));
  const unknown = asked.filter((id) => !known.has(id));
  if (fill.maps && !taking.length) return { ...EMPTY_FILL, refused: unknown, reason: "noMaps" };
  const before = new Set(game.scenes.map((s) => s.id));
  const result = await importFill(stored, { roots: taking.map((id) => `Scene.${id}`), followHeld: fill.followHeld, struck: fill.struck });
  if (result.added || result.scenes.length) {
    await claimHeldMaps(bookId).catch((error) => console.error(`${MODULE_ID} | ${bookId}: controls after take-out`, error));
  }
  return { ...result, refused: unknown, reason: result.refused, madeScenes: result.scenes.filter((id) => !before.has(id)) };
}

/** The end of the line of fills: one runs at a time, whichever book it is for. */
let shelfLine = Promise.resolve();

/**
 * `fillFromShelf`, one at a time. Two fills running together would each read a
 * world that lacks the same documents and create the same ids twice, so a
 * fill starts after the one before it has settled, a failure included.
 * `say` puts what the fill came to in a notice (`sayFill`). A map's id is
 * struck when a world Scene is deleted between the ask and the fill's end: the
 * fill's roots are fixed at the ask, and a waiting fill would otherwise read a
 * map the Judge just deleted as absent and bring it back.
 * @returns {Promise<object>} `fillFromShelf`'s outcome
 */
function importFromShelf(bookId, fill, { say = false } = {}) {
  const struck = new Set();
  const hook = Hooks.on("deleteScene", (s) => { if (!s.pack) struck.add(s.id); });
  const run = shelfLine.then(async () => {
    try {
      const asked = { ...fill, struck };
      const result = await fillFromShelf(bookId, asked);
      if (say) sayFill(bookId, asked, result);
      return result;
    } finally {
      Hooks.off("deleteScene", hook);
    }
  });
  shelfLine = run.catch(() => {});
  return run;
}

/**
 * The notice a take-out or a restore that a press asked for ends with. A
 * refusal the import already spoke of (a library still loading, a fill that
 * failed, a seat that is no GM) is not said again.
 */
function sayFill(bookId, fill, result) {
  const say = (key, data = {}) => ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.adventure.${key}`, { book: bookLabel(bookId), ...data })}`);
  if (fill.maps?.length && fill.maps.every((id) => fill.struck?.has(id))) return;
  const { reason } = result;
  if (reason === "noAdventure" || reason === "noMaps" || reason === "notRun") return say(reason);
  const mapsAsked = Boolean(fill.maps);
  const made = result.madeScenes ?? [];
  if (reason === "nothingToAdd" || (!reason && !result.added && !made.length)) {
    if (!mapsAsked) return say("restoreNothing");
    const only = fill.maps.length === 1 ? game.scenes.get(fill.maps[0])?.name : "";
    return say("alreadyHeld", { name: only || bookLabel(bookId) });
  }
  if (reason) return;
  if (!mapsAsked) return say("restored", { n: result.added });
  const needed = Math.max(0, result.added - made.length);
  if (made.length === 1) return say("takenOne", { name: game.scenes.get(made[0])?.name ?? bookLabel(bookId), n: needed });
  return say("takenMany", { n: made.length, m: needed });
}

/**
 * Take maps out of a book's Adventure into the world: each named map and what
 * stands on it (its places, with their parent chain and quarters), under the
 * ids the Adventure carries. Nothing the world holds is written to, no other
 * map is brought along, and what a held document names is not followed
 * (`fillPlan`, narrowed). Organisations and people stay on the shelf.
 * @param {string} bookId
 * @param {string[]} sceneIds Adventure scene ids, as the stamp's `maps` rows name them
 * @param {{say?: boolean}} [options] `say` ends a press's take-out with a notice
 * @returns {Promise<object>} the fill's counts, `scenes` (the world ids of the maps now in the world), `madeScenes`
 *   (those this take-out made), `refused` (ids the Adventure does not carry) and `reason` where nothing ran
 */
export function takeOutMaps(bookId, sceneIds, options = {}) {
  return importFromShelf(bookId, { maps: [...new Set(sceneIds)], followHeld: false }, options);
}

/**
 * Mend what a hand deletion took from the world: every document a held one
 * names that the world lacks and the Adventure carries, other than a map. No map
 * is taken out and nothing held is written to.
 * @param {string} bookId
 * @param {{say?: boolean}} [options] as `takeOutMaps`
 * @returns {Promise<object>} as `takeOutMaps`
 */
export function restoreMissing(bookId, options = {}) {
  return importFromShelf(bookId, { followHeld: true }, options);
}

/**
 * One book's Adventure on its line's shelf, by `bookAdventureState`: written
 * when the shelf lacks it, kept when the Judge has edited it since its write,
 * rebuilt when what it is assembled from has changed, else held. A write
 * records its own time in the stamp (`writtenAt`), read back from the stored
 * document, which is what the next run tells an edit by. `force` rebuilds a
 * held or Judge-edited Adventure too (`cookbookReimportAdventure`).
 * @returns {Promise<string>} what became of it: written, rebuilt, kept, held, empty or failed
 */
async function ensureBookAdventure(bookId, counts, { force = false } = {}) {
  try {
    // The stored Adventure is the id ledger: it is read before the rebuild, and
    // a map the world no longer holds is built again under the ids it carried.
    const line = lineOf(bookId);
    const had = findLibraryPack(ADVENTURE_TYPE, line);
    const adventureId = bookAdventureId(bookId);
    const stored = had?.index.has(adventureId) ? await had.getDocument(adventureId) : null;
    const prior = priorScenes(stored?.flags?.[MODULE_ID]?.cookbook, (id) => [...(stored.scenes ?? [])].find((s) => s._id === id)?.toObject() ?? null);
    const refused = [];
    const trace = { failed: 0, needsPdf: 0 };
    const source = await bookAdventureSource(bookId, prior, refused, trace, stored?.img ?? null);
    counts.mapsRefused += refused.length;
    counts.wallsFailed += trace.failed;
    counts.wallsNeedPdf += trace.needsPdf;
    if (!source) {
      counts.empty++;
      return "empty";
    }
    const pack = had ?? (await ensureLibraryPack(ADVENTURE_TYPE, line));
    if (!pack) throw new Error("the compendium could not be opened");
    if (!had) counts.created.packs.push(pack.collection);
    const state = bookAdventureState({
      stamp: stored ? (stored.flags?.[MODULE_ID]?.cookbook ?? {}) : null,
      modifiedTime: stored?._stats?.modifiedTime ?? null,
      sourcesHash: source.flags[MODULE_ID].cookbook.sourcesHash,
      force,
    });
    let outcome = state === "edited" ? "kept" : state;
    if (state === "absent" || state === "stale") {
      const doc = await writeAdventure(pack, source);
      if (!doc) throw new Error("the compendium refused the write");
      const writtenAt = Number(doc._stats?.modifiedTime) || Date.now();
      await doc.update({ [`flags.${MODULE_ID}.cookbook.writtenAt`]: writtenAt });
      outcome = state === "stale" ? "rebuilt" : "written";
      if (state === "absent") counts.created.adventures.push(doc.uuid);
    }
    counts[outcome]++;
    return outcome;
  } catch (error) {
    counts.failed++;
    console.error(`${MODULE_ID} | adventure for ${bookId} not written`, error);
    return "failed";
  }
}

/**
 * What the library holds of one adventure book's Adventure, read off its
 * shelf's index: its contents as the stamp counts them, or null when the
 * shelf lacks it.
 * @returns {Promise<{adventure: {contents: object|null}|null}>}
 */
export async function bookCensus(bookId) {
  const out = { adventure: null };
  const pack = bookIsJudges(bookId) ? findLibraryPack(ADVENTURE_TYPE, lineOf(bookId)) : null;
  if (!pack || !seatOpens(pack)) return out;
  const row = (await shelfIndex(pack).catch(() => null))?.get(bookAdventureId(bookId));
  if (row) out.adventure = { contents: row.flags?.[MODULE_ID]?.cookbook?.contents ?? null };
  return out;
}

/**
 * The stamp of every book's Adventure on a shelf this seat opens, by book id,
 * read off the shelves' indexes (`LIBRARY_INDEX_FIELDS` declares the stamp).
 * @returns {Promise<Map<string, object>>}
 */
async function shelvedStamps() {
  const out = new Map();
  for (const pack of libraryPacks(ADVENTURE_TYPE)) {
    for (const row of (await shelfIndex(pack).catch(() => null)) ?? []) {
      const stamp = row.flags?.[MODULE_ID]?.cookbook;
      if (stamp?.kind === BOOK_ADVENTURE_KIND && stamp.book && !out.has(stamp.book)) out.set(stamp.book, stamp);
    }
  }
  return out;
}

/** The citation of a page of a book's map, "" where the stamp holds no page. */
const mapCite = (bookId, page) => (page ? citeFor(bookId, page) : "");

/**
 * The Adventures tab's books: every adventure book open on this seat and every
 * book whose Adventure is on a shelf this seat opens, in label order, each
 * with what the shelf holds of its Adventure (`census`) and its maps as the
 * stamp lists them (`maps`, null where the stamp has no list), each in the
 * world or on the shelf. A world map is the Scene under the stamp's id, else the
 * one `heldMapOf` finds for its extraction, as `fillPlan` reads it.
 * @returns {Promise<{id: string, label: string, open: boolean, census: {adventure: object|null},
 *   maps: {rows: object[], held: number, shelved: string[]}|null}[]>}
 */
export async function adventureShelf() {
  const stamps = await shelvedStamps();
  const open = (id) => bookIsJudges(id) && Boolean(ctx?.sessionDocs?.has(id)) && data.books.has(id);
  const ids = new Set([...Object.keys(BOOKS).filter(open), ...stamps.keys()]);
  const rows = [];
  for (const id of ids) {
    const stamp = stamps.get(id) ?? null;
    const listed = stamp
      ? mapRows(stamp, {
          citeOf: (page) => mapCite(id, page),
          nameOf: (extraction) => data.books.get(id)?.scenes?.[extraction]?.name ?? "",
          worldMap: (m) => game.scenes.get(m.scene) ?? heldMapOf(m.recipe),
        })
      : null;
    rows.push({
      id,
      label: bookLabel(id),
      open: open(id),
      census: { adventure: stamp ? { contents: stamp.contents ?? null } : null },
      maps: listed ? { ...listed, shelved: listed.rows.filter((r) => !r.inWorld).map((r) => r.scene) } : null,
    });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The map a place of this world is, when a book's Adventure lists one for it
 * (`placeMapRow`): which book, the Adventure's scene id, its name and page
 * citation, and `worldId` where a Scene of this world already holds it. Null on
 * a seat that is no GM, for a place held in a compendium, and where the Adventure lists no
 * map of its own for the place.
 * @param {Actor} actor
 * @returns {Promise<{book: string, bookLabel: string, sceneId: string, name: string, cite: string, worldId: string|null}|null>}
 */
export async function placeMap(actor) {
  const flag = actor?.flags?.[MODULE_ID]?.cookbook;
  if (!game.user.isGM || actor.pack || actor.type !== LOCATION_TYPE || !flag) return null;
  for (const [book, stamp] of await shelvedStamps()) {
    const row = placeMapRow(stamp, flag, (extraction) => Boolean(data.books.get(book)?.scenes?.[extraction]?.scene?.part));
    if (!row) continue;
    const world = game.scenes.get(row.scene) ?? heldMapOf(row.recipe);
    const cite = mapCite(book, Number(row.page) || 0);
    return { book, bookLabel: bookLabel(book), sceneId: row.scene, name: String(world?.name || row.name || cite), cite, worldId: world?.id ?? null };
  }
  return null;
}

/** The document types a book's Adventure carries besides its maps. */
const BOOK_DOC_TYPES = ["Actor", "RollTable", "JournalEntry", "Item"];

/** A document's folder names, outermost first, or none. */
function folderNames(doc) {
  const names = [];
  for (let f = doc?.folder ?? null; f && names.length < 8; f = f.folder ?? null) names.unshift(f.name);
  return names;
}

/** The id of the world folder of a type, name and parent, or null. */
const worldFolderOf = (type, name, parentId) =>
  game.folders.find((fo) => fo.type === type && fo.name === name && (fo.folder?.id ?? null) === parentId)?.id ?? null;

/**
 * Every document one book's stamp names, by type: the library's where it holds
 * one, under the id of the world's twin (the first world document of the same
 * type and cookbook id) where the world has one, else the world's own, the
 * only source there is. A class template's part, and a second document of one
 * cookbook id, are never taken. Sorted by the id each is carried under. A
 * document is `filed` where the world files it: under its twin's folders when
 * there is one. `also` names cookbook ids of other books' places the Adventure
 * carries too (the places a region's output stands its pins on): an actor
 * answering for one of them is carried as the book's own is.
 * @param {string} bookId
 * @param {{also?: string[]}} [options]
 * @returns {Promise<{type: string, doc: object, filed: object, id: string, uuids: string[], worldOnly: boolean}[]>}
 */
export async function bookDocuments(bookId, { also = [] } = {}) {
  const alsoIds = new Set(also);
  // A content row stamped with the book is the library's, not the book's
  // bundle: a series' classes stand on its open shelf for a player to pick,
  // and the Adventure carries the Judge's half alone.
  // A place another book took over is this book's too while it answers for one
  // of its ids (`merged`), so either book's Adventure carries the place its
  // own rooms sit in.
  const ofBook = (flags, type) => {
    const flag = flags?.[MODULE_ID]?.cookbook;
    if (!flag?.id || isContentId(flag.id) || flags[MODULE_ID].templatePart) return false;
    if (bookOfCookbookId(flag.id, flag.book) === bookId) return true;
    if (type === "Actor" && claimIds(flag).some((id) => alsoIds.has(id))) return true;
    return type === "Actor" && (flag.merged ?? []).some((id) => bookOfCookbookId(id) === bookId);
  };
  const out = [];
  for (const type of BOOK_DOC_TYPES) {
    const keyOf = (doc) => `${doc.type ?? ""}|${cookbookId(doc)}`;
    const world = new Map();
    for (const doc of game.collections.get(type) ?? []) {
      if (ofBook(doc.flags, type) && !world.has(keyOf(doc))) world.set(keyOf(doc), doc);
    }
    const shelved = [];
    for (const pack of ourPacksOfType(type)) {
      const fields = ["type", ...["id", "book", "merged"].map((k) => `flags.${MODULE_ID}.cookbook.${k}`), `flags.${MODULE_ID}.templatePart`];
      const index = await pack.getIndex({ fields }).catch(() => null);
      const ids = [...(index ?? [])].filter((r) => ofBook(r.flags, type)).map((r) => r._id);
      if (ids.length) shelved.push(...(await heldDocs(pack, { _id__in: ids })));
    }
    const taken = new Set();
    const list = [];
    for (const doc of shelved) {
      if (taken.has(keyOf(doc))) continue;
      taken.add(keyOf(doc));
      const twin = world.get(keyOf(doc)) ?? null;
      list.push({
        type, doc, filed: twin ?? doc, id: twin?.id ?? doc.id, uuids: [doc.uuid, ...(twin ? [twin.uuid] : [])], worldOnly: false,
      });
    }
    for (const [key, doc] of world) {
      if (taken.has(key)) continue;
      taken.add(key);
      list.push({ type, doc, filed: doc, id: doc.id, uuids: [doc.uuid], worldOnly: true });
    }
    out.push(...list.sort((a, b) => a.id.localeCompare(b.id)));
  }
  return out;
}

/**
 * One carried document's source under the id it is carried as, owned by
 * nobody, as every world copy the importer makes is; a list's rows undrawn;
 * an actor marked a world copy (`worldCopySource`). A library document says
 * what it is a copy of.
 */
function carriedSource(type, doc, id) {
  const from = doc.pack ? doc.uuid : "";
  const source = type === "Actor" ? worldCopySource(doc.toObject(), new Map(), { sourceUuid: from }) : doc.toObject();
  source._id = id;
  source.ownership = { default: 0 };
  if (type === "RollTable") source.results = (source.results ?? []).map((r) => ({ ...r, drawn: false }));
  if (from) source._stats = { ...source._stats, compendiumSource: from };
  return source;
}

/**
 * One book's Adventure, or null when nothing of the book has been imported:
 * every document its stamp names (`bookDocuments`), every map of the book
 * rebuilt from its extraction over stand-ins for those documents under the
 * world's ids, the zones another book laid over one of its maps as the world
 * scene holds them, the lists the maps and zones roll on, and the folders all
 * of it is filed in, mirroring where each document is filed now. Every
 * reference an actor, a map, a list's result, a journal page's link or an
 * item's link makes to a carried document is in world form (`adventureRefs`);
 * one to anything else stays as the library wrote it. The stamp records the
 * `sourcesHash` of the rest. See docs/importer/DECISIONS.md, "A book is in
 * the library as one Adventure" and "How a book's Adventure is assembled and
 * kept current". A map that cannot be built keeps the stored one (`prior`),
 * and `storedImg`, the stored cover, stands while any map was left out.
 */
async function bookAdventureSource(bookId, prior = new Map(), refused = [], trace = { failed: 0, needsPdf: 0 }, storedImg = null) {
  const seed = bookAdventureCookbookId(bookId);
  const label = bookLabel(bookId);
  const uuidMap = new Map();
  const carried = [];
  let worldOnly = 0;
  // The art directory's listing, taken once for every picture this build presses.
  let listed = null;
  const artListing = () => (listed ??= artDirectoryListing());
  const carry = (type, doc, id, uuids, filed = doc) => {
    for (const uuid of uuids) uuidMap.set(uuid, `${type}.${id}`);
    const entry = { type, cbId: cookbookId(doc), names: folderNames(filed), source: carriedSource(type, doc, id) };
    carried.push(entry);
    return entry;
  };
  // The region outputs this book carries a picture of, with every held book's rows on them.
  const outputs = new Map();
  const carrierScenes = [...data.books].map(([b, cb]) => [b, cb.scenes]);
  for (const { id, row } of regionOutputRows()) {
    if (!regionCarriers(carrierScenes, id).includes(bookId)) continue;
    const facts = outputFacts({ outputId: id, row, books: data.books, open: openRegionBook, rasterHeld: regionRasterHeld });
    outputs.set(id, { row, facts });
  }
  // The places a pin stands for are other books' too, and so is each carrier's region place.
  const also = [...outputs].flatMap(([id, { facts }]) => [
    ...facts.assembled.places.flatMap((p) => p.ids.map(claimOfPlace)),
    ...regionCarriers(carrierScenes, id).map(regionPlaceId),
  ]);
  for (const { type, doc, filed, id, uuids, worldOnly: only } of await bookDocuments(bookId, { also })) {
    carry(type, doc, id, uuids, filed);
    if (only) worldOnly++;
  }

  // A list a map or zone rolls on that the book does not print is carried too.
  const tableOf = async (cbId) => {
    let entry = carried.find((e) => e.type === "RollTable" && e.cbId === cbId);
    if (!entry) {
      const doc = await importedTable(cbId);
      if (!doc) return null;
      entry = carry("RollTable", doc, doc.id, [doc.uuid]);
    }
    return { uuid: `RollTable.${entry.source._id}`, results: entry.source.results, formula: entry.source.formula };
  };
  const tableAt = async (uuid) => {
    if (!uuid || uuidMap.has(uuid)) return;
    const doc = await fromUuid(uuid).catch(() => null);
    if (doc?.documentName === "RollTable") carry("RollTable", doc, doc.id, [doc.uuid]);
  };

  // The maps, by page, over stand-ins: a temporary document answers for a
  // world one's name, uuid and token.
  const actorsNow = () => carried.filter((e) => e.type === "Actor").map((e) => adventureRefs("Actor", e.source, uuidMap));
  const standIns = standInsByClaim(actorsNow(), (a) => new Actor.implementation(a));
  // A region's pictures are no maps of their own (`regionRoute`); the output stands in their place, listed at this book's own page of it.
  const pageOf = (id, row) => (outputs.has(id) ? ownPageOf(bookId, outputs.get(id).facts) : Number(row.scene.page) || 0);
  const extractions = [
    ...Object.entries(data.books.get(bookId)?.scenes ?? {}).filter(([id, row]) => isSceneExtraction(row) && !regionRoute(id) && !unserved(id, "map")),
    ...[...outputs].map(([id, { row }]) => [id, row]),
  ].sort(([ia, a], [ib, b]) => pageOf(ia, a) - pageOf(ib, b));
  for (const [id, { facts }] of outputs) {
    const pins = regionPins(facts.assembled.places, (placeId) => {
      const claim = claimOfPlace(placeId);
      const actor = standIns.get(claim);
      return actor ? { claim, actor } : null;
    });
    const mapPlaceId = regionLinkPlace(facts.scene, bookOfCookbookId(id), regionCarriers(carrierScenes, id), regionPlaceId, (placeId) => standIns.has(placeId));
    outputs.get(id).ids = { mapPlaceId, districtIds: [], placeIds: pins.map((p) => p.claim), all: [mapPlaceId], region: true };
    outputs.get(id).extraction = { ...facts.extraction, places: pins.map((p) => ({ id: p.id, at: p.at })) };
  }
  const scenes = [];
  const sceneOf = new Map();
  const maps = [];
  let cover = null;
  /** @type {(id: string) => Promise<{src: string, extraction: object}>} */
  const otherMap = async (id) => {
    const extraction = /** @type {Map<string, {scenes?: Record<string, {scene?: object}>}>} */ (data.books).get(String(bookId))?.scenes?.[id]?.scene;
    if (!extraction) throw new Error(`no map ${id} in this book`);
    const listing = /** @type {unknown} */ (await artListing());
    const src = /** @type {string|null} */ (pictureOf(await pressRegionPicture({ bookId: String(bookId), id, extraction, listing }), id));
    if (!src) throw new Error(`map ${id}: its picture could not be made`);
    return { src, extraction };
  };
  // One map built from its extraction, with the world's ids where it holds the map.
  const buildMap = async (id, row, ids) => {
    const output = outputs.get(id) ?? null;
    const extraction = output ? output.extraction : row.scene;
    // The grid plan the map's creation data takes, solved on an unsaved scene.
    const grid = extraction.grid ? gridScenePlan(extraction, new Scene({ name: row.name })) : null;
    if (extraction.grid && !grid) throw new Error(`map ${id}: its grid could not be fitted`);
    const shown = output ? await pressOutputPicture({ outputId: id, facts: output.facts, plan: grid, listing: artListing() }) : null;
    const pictures = [];
    if (!output) {
      const press = (crop, field) => pressRegionPicture({
        bookId, id, extraction: crop ? { ...extraction, crop } : extraction, pixelsPerPoint: grid?.pixelsPerPoint, field, listing: artListing(),
      });
      pictures.push(...(await press(null, "picture")));
      for (const [i, crop] of storeyCrops(extraction).entries()) if (!onFirstDrawing(extraction, i + 1)) pictures.push(...(await press(crop, `storey${i + 1}`)));
    }
    const picture = shown ? shown.path : pictureOf(pictures, id);
    if (!picture) throw new Error(`map ${id}: its picture could not be made`);
    cover ??= picture;
    const storeys = [];
    for (const i of output ? [] : storeyCrops(extraction).keys()) storeys.push(onFirstDrawing(extraction, i + 1) ? picture : pictureOf(pictures, id, `storey${i + 1}`));
    const held = heldMapOf(id);
    const needsPdfBefore = trace.needsPdf;
    const walls = extraction.walls ? wallsOf(await pressSceneWalls({ bookId, id, extraction, onNeedsPdf: () => trace.needsPdf++ }), id) : null;
    if (extraction.walls && !walls) {
      if (trace.needsPdf === needsPdfBefore) trace.failed++;
      // The stored map's walls stand over none: the map is left as the Adventure carried it.
      if (prior.get(id)?.walls?.length) return prior.get(id);
    }
    const covers = automationOn("automateMapCovers") ? await pressMapCovers(id, extraction, { src: picture, pixelsPerPoint: grid?.pixelsPerPoint }, artListing(), otherMap) : null;
    const built = await mapCreateData({
      bookId: output ? bookOfCookbookId(id) : bookId, id, extraction, ids, actors: standIns, tableOf, src: picture, folderId: null,
      fallbackName: row.name, grid, walls, storeys, covers,
      ...(output ? { textures: shown.textures, name: row.name } : {}),
    });
    const scene = withWorldIds(built, held?.toObject() ?? null, adventureCookbookId(id), prior.get(id) ?? null);
    scene.thumb = null;
    // A zone or a link end is no extraction's: it is a row, maybe another book's,
    // laid over this map. It was laid on the world map's picture, whose corner
    // a grid map made with another padding holds elsewhere on its canvas. A
    // held link end keeps the Judge's shape; the ends the world lacks are laid
    // below.
    const heldDims = held ? held.dimensions ?? held.getDimensions?.() ?? {} : {};
    const moved = grid && held
      ? { x: grid.origin.x - (Number(heldDims.sceneX) || 0), y: grid.origin.y - (Number(heldDims.sceneY) || 0) }
      : null;
    const lattice = moved ? new Scene({ name: row.name, grid: built.grid }).grid : null;
    for (const region of held?.regions ?? []) {
      if (!zoneIdOf(region) && !linkIdOf(region)) continue;
      const zone = zoneMovedBy(region.toObject(), moved, lattice ? {
        offsetOf: (p) => lattice.getOffset(p),
        centreOf: (o) => held.grid.getCenterPoint(o),
      } : {});
      for (const behavior of zone.behaviors ?? []) await tableAt(behavior.system?.tableUuid);
      scene.regions = [...(scene.regions ?? []), zone];
    }
    return scene;
  };
  for (const [id, row] of extractions) {
    const ids = outputs.get(id)?.ids ?? mapIds(bookId, row.scene);
    let scene;
    try {
      scene = await buildMap(id, row, ids);
    } catch (error) {
      // A map that cannot be built is left out alone: what the stored Adventure
      // carried of it stays as it was, and every other map is still built. One
      // whose page wants the PDF this seat lacks is owed, and the owed notice
      // names the book; any other refusal is counted and logged.
      if (isPixelMiss(error)) owePictures(bookId);
      else {
        refused.push(id);
        console.error(`${MODULE_ID} | map ${id} not built for the Adventure`, error);
      }
      scene = prior.get(id) ?? null;
      if (!scene) continue;
    }
    maps.push({
      recipe: id, scene: scene._id, place: ids.mapPlaceId, page: pageOf(id, row), name: scene.name,
      ...(row.scene.part ? { part: row.scene.part } : {}),
    });
    scenes.push(scene);
    sceneOf.set(id, scene);
  }
  if (!carried.length && !scenes.length) return null;

  // Every way between the book's maps, on the Adventure's own scenes, however
  // few of them the world holds: an end is placed on a scene built like the
  // Adventure's, a held one's stored destinations are read from the world's
  // behaviour, and a destination is written as core stores it.
  const framed = new Map([...sceneOf].map(([id, s]) => [id, new Scene(foundry.utils.deepClone({ ...s, walls: [], tokens: [], regions: [] }))]));
  // A zone is a row, maybe another book's, laid over the map it names: one the
  // map's world copy holds is carried as the world holds it (above), the rest
  // are laid here from their rows, so a map the world does not hold has them.
  // A row whose own book is not open keeps what the stored Adventure carried.
  for (const [id, scene] of sceneOf) {
    const extraction = extractionById(id);
    // An output's zones are the assembly's: the open books' rows, outlines carried onto its frame.
    const rows = (outputs.get(id)?.facts.assembled.zones ?? []).map((zone) => ({ id: zone.id, bookId: zone.book, row: zone }));
    for (const [zoneBook, cb] of outputs.has(id) ? [] : data.books) {
      for (const [zoneId, row] of Object.entries(cb.scenes ?? {})) {
        if (isZoneRow(row) && row.zone.scene === id && !unserved(zoneId, "zone")) rows.push({ id: zoneId, bookId: zoneBook, row });
      }
    }
    if (!extraction || !rows.length) continue;
    const laid = await zonesFromRows({
      sceneId: id, regions: scene.regions, rows, prior: prior.get(id) ?? null,
      lay: async (r) => {
        // The list is carried even where the zone is not laid, for the Region kept in its place.
        if (r.row.zone.table) await tableOf(r.row.zone.table);
        if (!ctx.sessionDocs.has(r.bookId)) return null;
        return regionZoneSource(r, extraction, framed.get(id), tableOf, (cbId) => standIns.get(cbId) ?? null).catch((error) => {
          console.error(`${MODULE_ID} | zone ${r.id} not laid for the Adventure`, error);
          return null;
        });
      },
    });
    scene.regions = [...(scene.regions ?? []), ...laid];
  }
  const ends = linkSlots((id) => framed.get(id) ?? null);
  const names = placeLinkEnds(ends, (id) => carried.find((e) => e.type === "Actor" && claimIds(e.source.flags?.[MODULE_ID]?.cookbook).includes(id))?.source.name);
  withAdventureLinks({
    scenes: sceneOf,
    ends,
    lay: (slot) => linkEndRegion(slot, names.get(slot)),
    keep: (uuid, region, behavior, id) => {
      const live = heldMapOf(id)?.regions?.get(region._id)?.behaviors?.get(behavior._id);
      try {
        return (live && fromUuidSync(uuid, { relative: live })?.uuid) || null;
      } catch {
        return null;
      }
    },
    relative: foundry.utils.buildRelativeUuid,
    question: linkQuestion,
    prior,
  });
  // Last: every Region the map carries now exists, the laid ones included.
  for (const [id, scene] of sceneOf) colourRegions(scene, adventureCookbookId(id), [heldMapOf(id)?.toObject() ?? null, prior.get(id) ?? null]);

  let actors = actorsNow();
  for (let i = 0; i < scenes.length; i++) {
    scenes[i] = adventureRefs("Scene", scenes[i], uuidMap);
    actors = linkFields(scenes[i], actors, bookId);
  }
  const folders = adventureFolderSources(
    [["Scene", [label]], ...carried.map((e) => [e.type, e.names.length ? e.names : [label]])],
    worldFolderOf, seed,
  );
  const fileIn = (type, names) => folders.idOf(type, names.length ? names : [label]);
  for (const scene of scenes) scene.folder = fileIn("Scene", []);
  const actorFolder = new Map(carried.filter((e) => e.type === "Actor").map((e) => [e.source._id, fileIn("Actor", e.names)]));
  for (const actor of actors) actor.folder = actorFolder.get(actor._id) ?? null;
  const ofType = (type) => carried.filter((e) => e.type === type)
    .map((e) => ({ ...adventureRefs(type, e.source, uuidMap), folder: fileIn(type, e.names) }));
  const tables = ofType("RollTable");
  const journal = ofType("JournalEntry");
  // A map whose book gives it a picture page opens on that page, unless a Judge gave it other notes.
  noteMaps(bookId, scenes, journal);
  const items = ofType("Item");

  const places = actors.filter((a) => a.type === LOCATION_TYPE).length;
  const factions = actors.filter((a) => a.type === FACTION_TYPE).length;
  const domains = actors.filter((a) => a.type === DOMAIN_TYPE).length;
  const contents = {
    scenes: scenes.length, places, factions, domains, actors: actors.length - places - factions - domains,
    tables: tables.length, journals: journal.length, items: items.length,
  };
  const say = (key, extra = {}) => game.i18n.format(`${LANG_PREFIX}.adventure.${key}`, { book: label, ...extra });
  const left = seatsLeft(actors);
  const description = [
    `<p>${say("intro")}</p>`,
    `<p>${say("contents", contents)}</p>`,
    `<p>${say("fillRule")}</p>`,
    `<p>${say("resetRule")}</p>`,
    ...(left ? [`<p>${say("seatsLeft", { n: left })}</p>`] : []),
  ].join("");
  if (worldOnly) console.log(`${MODULE_ID} | adventure for ${bookId}: ${worldOnly} document(s) carried from the world, the library having no copy.`);
  const source = {
    _id: bookAdventureId(bookId),
    name: label,
    // The cover is the first map's picture; a map left out, which may be that first one, leaves the stored cover.
    img: refused.length && storedImg ? storedImg : cover,
    caption: say("caption"),
    description,
    actors,
    scenes,
    tables,
    journal,
    items,
    folders: folders.sources,
    combats: [], macros: [], cards: [], playlists: [],
    folder: null,
    sort: 0,
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id: seed, book: bookId, kind: BOOK_ADVENTURE_KIND, contents, maps }, { require: ["id", "book", "kind"] }) } },
  };
  source.flags[MODULE_ID].cookbook.sourcesHash = sourcesHashOf(source);
  return source;
}

/**
 * Write one Adventure to its shelf: replaced whole when the shelf holds its
 * id (`diff: false, recursive: false`, as core's exporter writes), created
 * under its own id otherwise.
 */
async function writeAdventure(pack, source) {
  const Adventure = foundry.utils.getDocumentClass(ADVENTURE_TYPE);
  if (pack.index.has(source._id)) {
    const written = await Adventure.updateDocuments([source], { pack: pack.collection, diff: false, recursive: false });
    return written?.[0] ?? null;
  }
  return Adventure.create(source, { pack: pack.collection, keepId: true, keepEmbeddedIds: true });
}
