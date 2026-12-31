/**
 * Clear Unused, the Foundry half: reads which importer-made documents of the
 * world a book's stored Adventure can bring back, which of them anything still
 * uses, and removes the rest (`clear-unused-logic.mjs` decides). It never
 * touches an Adventure, a class's part or a rules table, and of the shelves
 * only the spare copies of items made for places (`clear-copies.mjs`) and the
 * spare sheets of a place's creatures (`clear-sheets.mjs`).
 *
 * A document may go only if the importer made it (it carries a cookbook stamp,
 * no template-part mark), a stored Adventure carries it under its exact id, and
 * the Adventure can put it back: a Scene must be named by the Adventure's map
 * rows, and any other document must have a copy on a library shelf, the one its
 * Adventure copy records as its `compendiumSource`. A document that fails one of
 * these, or that a person brought into the world (`broughtIn`), is listed as staying.
 */
import { MODULE_ID } from "../constants.mjs";
import { LOCATION_TYPE } from "../../lib/place-kind.mjs";
import { FACTION_TYPE } from "../../lib/faction-kind.mjs";
import { cookbookId, libraryPacks } from "../../lib/library.mjs";
import { isMarkerActor } from "../../lib/place.mjs";
import { isActiveGMSeat } from "../../lib/util.mjs";
import { getFormations } from "../../formation/formation-model.mjs";
import { getMemberActor } from "../../lib/member-speed.mjs";
import { ADVENTURE_TYPE, BOOK_ADVENTURE_KIND } from "../../lib/imported-items.mjs";
import { bookIsJudges } from "../books.mjs";
import { bookOf, bookOfCookbookId, cookbookEntry } from "./state.mjs";
import { isOrganisationRow, organisationPlan, writtenRows } from "../faction-binding.mjs";
import { shelfSpares } from "./clear-sheets.mjs";
import { broughtIn, clearPlan, addedToScene, differsFromBook, namedIn, shelfCopyOf } from "../clear-unused-logic.mjs";

/** The document types a clear reaches, with the Adventure field that carries each. */
const TYPES = Object.freeze([
  ["Actor", "actors"], ["Item", "items"], ["JournalEntry", "journal"], ["RollTable", "tables"], ["Scene", "scenes"],
]);

/** Types whose staying documents name others: everything a world holds that can carry a uuid or an actor id. */
const NAMING = Object.freeze(["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro", "Playlist", "Cards", "Combat"]);

/** The setting that lists every document an Adventure import ever made; it names all of them and decides nothing. */
const IMPORT_LEDGER = "core.adventureImports";

/** How long a removal waits, at most, for the places that mirrored a deleted map to be written. */
const MIRROR_WAIT = Object.freeze({ tries: 40, ms: 150 });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What this seat's stored Adventures carry, by `Type.<id>`, and the ids a clear may take a Scene and a folder by. */
async function storedAdventures() {
  const carried = new Map();
  const maps = new Set();
  const folders = new Set();
  const copies = new Set();
  for (const pack of libraryPacks(ADVENTURE_TYPE)) {
    for (const row of pack.index) {
      const adventure = await pack.getDocument(row._id).catch(() => null);
      const stamp = adventure?.flags?.[MODULE_ID]?.cookbook;
      if (stamp?.kind !== BOOK_ADVENTURE_KIND) continue;
      for (const m of stamp.maps ?? []) maps.add(`Scene.${m.scene}`);
      for (const folder of adventure.folders ?? []) folders.add(folder._id);
      for (const [type, field] of TYPES) {
        for (const doc of adventure[field] ?? []) {
          const key = `${type}.${doc._id}`;
          if (!carried.has(key)) carried.set(key, []);
          carried.get(key).push({ book: stamp.book ?? "", doc });
          const cb = doc.flags?.[MODULE_ID]?.cookbook?.id;
          if (cb) copies.add(`${type}|${doc.type ?? ""}|${cb}`);
        }
      }
    }
  }
  return { carried, maps, folders, copies };
}

/** Is there a document on a library shelf under this compendium uuid? */
function shelfHolds(uuid) {
  const at = shelfCopyOf(uuid);
  return Boolean(at) && Boolean(game.packs.get(at.collection)?.index?.has(at.id));
}

/** The world's documents of a type. */
const worldOf = (type) => game.collections.get(type) ?? [];

/** Everything a pass over the world reads once: who can own or see, who is looking, which parties stand on a map. */
function worldFacts() {
  const formations = Object.values(getFormations());
  return {
    players: game.users.filter((u) => !u.isGM),
    viewing: new Set(game.users.filter((u) => u.active && u.viewedScene).map((u) => u.viewedScene)),
    fought: new Set(game.combats.map((c) => c.scene?.id ?? c.scene).filter(Boolean)),
    bodiesOf: (actor) => {
      const party = formations.find((f) => f.actorId === actor.id);
      return [actor, ...(party?.members ?? []).map((m) => getMemberActor(m)).filter(Boolean)];
    },
    characters: new Set(game.users.map((u) => u.character?.id).filter(Boolean)),
    writtenRows: writtenRowsOf(),
  };
}

/**
 * Asked of a world actor, the holdings and relations rows an import writes onto
 * it when it is an authored organisation (`writtenRows`), else null. Names come
 * from the actors the world holds for the plan's cookbook ids.
 */
function writtenRowsOf() {
  const names = new Map();
  for (const actor of worldOf("Actor")) {
    const id = cookbookId(actor);
    if (id && !names.has(id)) names.set(id, actor.name);
  }
  return (doc) => {
    const found = doc.type === FACTION_TYPE ? cookbookEntry(cookbookId(doc)) : null;
    if (!isOrganisationRow(found?.entry)) return null;
    return writtenRows(organisationPlan(bookOf(found), found.entry, found.cb.entries), (id) => names.get(id) ?? null, found.entry.cite ?? "");
  };
}

/** Can any player see this document at LIMITED or more, a journal's pages counted? Reports `playerOwns` first, then `playerSees`. */
function seenBy(doc, players) {
  const holds = (level) => players.some((u) => doc.testUserPermission(u, level)
    || [...(doc.pages ?? [])].some((page) => page.testUserPermission(u, level)));
  if (holds("OWNER")) return { code: "playerOwns" };
  return holds("LIMITED") ? { code: "playerSees" } : null;
}

/** Whether any player's fog has been saved for this map: a non-GM user's FogExploration. Reads the whole scene's, whatever the level. */
async function exploredByPlayers(scene) {
  const Fog = foundry.documents.FogExploration;
  const docs = await Fog.database.get(Fog, { query: { scene: scene.id } });
  return docs.some((d) => {
    const user = game.users.get(d.user?.id ?? d.user);
    return user && !user.isGM;
  });
}

/**
 * Why a map stays, from the world alone, the first reason of the costly ones
 * only: its ownership, who is on it, a fight on it, its fog, and what a Judge
 * added to it. A fog a seat cannot read keeps the map.
 */
async function sceneUse(scene, facts, shelf) {
  const reasons = [];
  const owner = seenBy(scene, facts.players);
  if (owner) reasons.push(owner);
  if (scene.active) reasons.push({ code: "activeScene" });
  if (facts.viewing.has(scene.id)) reasons.push({ code: "viewed" });
  if (facts.fought.has(scene.id)) reasons.push({ code: "combat" });
  const stood = [...scene.tokens].some((t) => {
    const actor = t.baseActor ?? t.actor;
    return actor && !isMarkerActor(actor) && facts.bodiesOf(actor).some((a) => facts.players.some((u) => a.testUserPermission(u, "OWNER")));
  });
  if (stood) reasons.push({ code: "playerToken" });
  if (reasons.length) return reasons;
  try {
    if (await exploredByPlayers(scene)) return [{ code: "explored" }];
  } catch (error) {
    console.warn(`${MODULE_ID} | clear unused: the fog of ${scene.name} could not be read, so the map stays`, error);
    return [{ code: "explored", unread: true }];
  }
  const added = addedToScene(scene.toObject(), shelf.doc.toObject(), Object.values(Scene.metadata.embedded));
  return Object.keys(added).length ? [{ code: "added", counts: added, n: Object.values(added).reduce((a, b) => a + b, 0) }] : [];
}

/** Why a place, a person, an item, a journal or a list stays, from the world alone: a user's character, who sees it, what the place is, and whether it still says what the book says. */
function documentUse(doc, type, facts, shelves) {
  const reasons = [];
  if (type === "Actor" && facts.characters.has(doc.id)) reasons.push({ code: "userCharacter" });
  const owner = seenBy(doc, facts.players);
  if (owner) reasons.push(owner);
  if (doc.type === LOCATION_TYPE) {
    const storage = doc.getFlag?.(MODULE_ID, "storage");
    if (storage?.vaultOf || storage?.provider) reasons.push({ code: "vault" });
    if (doc.system?.market != null || doc.system?.marketClass != null) reasons.push({ code: "market" });
    const domains = globalThis.acksExtras?.domains?.domainsHolding?.(doc) ?? [];
    if (domains.length) reasons.push({ code: "domain", name: domains[0].name });
  }
  if (reasons.length) return reasons;
  try {
    return differsFromBook(type, doc.toObject(), shelves.map((s) => s.doc.toObject()), type === "Actor" ? facts.writtenRows(doc) : null) ? [{ code: "differs" }] : [];
  } catch (error) {
    console.warn(`${MODULE_ID} | clear unused: ${doc.name} could not be compared with its Adventure, so it stays`, error);
    return [{ code: "differs" }];
  }
}

/**
 * The documents that stay whatever the clear does, as rows naming what they
 * name: every world document the plan does not list itself (`isListed`), the
 * world's settings, and each user's character.
 */
function fixedRows(isListed) {
  const rows = [];
  for (const type of NAMING) {
    for (const doc of worldOf(type)) {
      if (isListed(doc)) continue;
      rows.push({ name: doc.name ?? type, type, refs: () => namedIn(JSON.stringify(doc)) });
    }
  }
  for (const setting of game.settings.storage.get("world") ?? []) {
    if (setting.key === IMPORT_LEDGER) continue;
    rows.push({ name: setting.key, type: "Setting", refs: () => namedIn(JSON.stringify(setting.value)) });
  }
  for (const user of game.users) {
    if (user.character) rows.push({ name: user.name, type: "User", refs: [`Actor.${user.character.id}`] });
  }
  return rows;
}

/** The importer folders a clear may empty, by the ids the stored Adventures' folders carry. */
function importerFolders(ids) {
  return game.folders.filter((f) => ids.has(f.id)).map((f) => ({
    key: `Folder.${f.id}`,
    type: f.type,
    name: f.name,
    contents: [...worldOf(f.type)].filter((d) => d.folder?.id === f.id).map((d) => d.uuid),
    subfolders: game.folders.filter((s) => (s.folder?.id ?? s.folder) === f.id).map((s) => `Folder.${s.id}`),
  }));
}

/** Delete one type's rows, a batch first and one by one if the batch is refused; report what went and what could not. */
async function deleteRows(type, rows, removed, refused) {
  const ids = rows.map((r) => r.uuid.split(".").pop());
  if (!ids.length) return;
  const Doc = foundry.utils.getDocumentClass(type);
  try {
    for (const d of (await Doc.deleteDocuments(ids)) ?? []) removed.push(d.uuid);
  } catch {
    for (const row of rows) {
      const live = worldOf(type).get(row.uuid.split(".").pop());
      if (!live) continue;
      try {
        await live.delete();
        removed.push(row.uuid);
      } catch (error) {
        refused.push({ uuid: row.uuid, error: String(error?.message ?? error) });
      }
    }
  }
  for (const row of rows) {
    const id = row.uuid.split(".").pop();
    if (worldOf(type).get(id) && refused.every((r) => !(r.uuid === row.uuid))) refused.push({ uuid: row.uuid, error: "not deleted" });
  }
}

/** Wait, bounded, until no place of the world still mirrors a deleted map or a Region of one. */
async function mirrorsSettled(sceneUuids) {
  const dangling = () => game.actors.some((a) => {
    if (a.type !== LOCATION_TYPE) return false;
    const scene = String(a.system?.sceneUuid ?? "");
    const region = String(a.system?.regionUuid ?? "");
    return sceneUuids.some((u) => scene === u || region.startsWith(`${u}.Region.`));
  });
  for (let i = 0; i < MIRROR_WAIT.tries && dangling(); i++) await sleep(MIRROR_WAIT.ms);
}

/**
 * Work out, and with `dryRun: false` carry out, the removal of every importer
 * document of the world that nothing uses and its book's stored Adventure can
 * bring back. A real run recomputes the plan and removes what is in both it
 * and `only`; it is made from the active Judge's seat alone. Maps go first,
 * then the places their deletion wrote to are waited for, then the other
 * types, then the importer folders that came to hold nothing. A place a
 * removed map was the map of is kept; the empty-location sweep may take it at a
 * later launch if it holds nothing.
 * @param {object} [options]
 * @param {boolean} [options.dryRun] list only (the default; any GM seat)
 * @param {string[]} [options.keep] uuids the Judge asked to keep; each stays, and so does what it names
 * @param {string[]|null} [options.only] the uuids a Judge was shown; nothing else is removed
 * @returns {Promise<{remove: object[], keep: object[], stayed: string[], folders: object[], removed?: string[], refused?: object[], reason?: string}>}
 *   `remove` and `keep` hold `{uuid, type, name, book, reasons?}` (a reason is `{code, ...data}`); `folders` the importer folders a removal leaves empty;
 *   `stayed` the `only` uuids that now stay; `removed` and `refused` (`{uuid, error}`) a real run's outcome; `reason` is `gmOnly` or `notActiveGM` where nothing ran
 */
export async function clearUnused({ dryRun = true, keep = [], only = null } = {}) {
  const none = { remove: [], keep: [], stayed: [], folders: [] };
  if (!game.user.isGM) return { ...none, reason: "gmOnly" };
  const shelf = await storedAdventures();
  const facts = worldFacts();
  const candidates = [];
  const held = [];
  const listed = new Set();
  for (const [type] of TYPES) {
    for (const doc of worldOf(type)) {
      const flags = doc.flags?.[MODULE_ID];
      const stamp = flags?.cookbook;
      if (!stamp?.id || flags.templatePart) continue;
      const book = bookOfCookbookId(stamp.id, stamp.book);
      if (!bookIsJudges(book)) continue;
      listed.add(doc);
      const key = `${type}.${doc.id}`;
      const row = { key, type, name: doc.name, book, refs: () => namedIn(JSON.stringify(doc)) };
      /** @type {{book: string, doc: {_stats?: {compendiumSource?: string}}}[] | undefined} */
      const stored = shelf.carried.get(key);
      if (!stored) {
        held.push({ ...row, reasons: [{ code: shelf.copies.has(`${type}|${doc.type ?? ""}|${cookbookId(doc)}`) ? "secondCopy" : "notInAdventure" }] });
        continue;
      }
      const shelved = type === "Scene" ? shelf.maps.has(key) : stored.some((s) => shelfHolds(s.doc._stats?.compendiumSource));
      if (!shelved) {
        held.push({ ...row, reasons: [{ code: "noShelfCopy" }] });
        continue;
      }
      if (broughtIn(type, doc, stored.map((s) => s.doc._stats?.compendiumSource ?? ""))) {
        held.push({ ...row, reasons: [{ code: "broughtIn" }] });
        continue;
      }
      row.book = stored[0].book || book;
      row.reasons = type === "Scene" ? await sceneUse(doc, facts, stored[0]) : documentUse(doc, type, facts, stored);
      candidates.push(row);
    }
  }
  const spares = await shelfSpares(keep, only);
  const planned = clearPlan({
    candidates, held, keep, only,
    fixed: fixedRows((doc) => listed.has(doc)),
    folders: importerFolders(shelf.folders),
  });
  const plan = {
    ...planned,
    remove: [...planned.remove, ...spares.going],
    keep: [...planned.keep, ...spares.staying],
    stayed: planned.stayed.filter((uuid) => spares.going.every((row) => row.uuid !== uuid)),
  };
  if (dryRun) return plan;
  if (!isActiveGMSeat()) return { ...plan, removed: [], refused: [], reason: "notActiveGM" };

  const removed = [];
  const refused = [];
  const scenes = plan.remove.filter((r) => r.type === "Scene");
  await deleteRows("Scene", scenes, removed, refused);
  await mirrorsSettled(scenes.map((r) => r.uuid));
  for (const type of ["Actor", "Item", "JournalEntry", "RollTable"]) {
    await deleteRows(type, planned.remove.filter((r) => r.type === type), removed, refused);
  }
  const cleared = await spares.clear();
  removed.push(...cleared.removed);
  refused.push(...cleared.refused);
  // A folder is deleted only if it still holds nothing at this moment.
  for (const f of plan.folders) {
    const folder = game.folders.get(f.uuid.split(".").pop());
    const holds = folder && ([...worldOf(folder.type)].some((d) => d.folder?.id === folder.id) || game.folders.some((s) => (s.folder?.id ?? s.folder) === folder.id));
    if (!folder || holds) continue;
    try {
      await folder.delete();
      removed.push(f.uuid);
    } catch (error) {
      refused.push({ uuid: f.uuid, error: String(error?.message ?? error) });
    }
  }
  return { ...plan, removed, refused };
}
