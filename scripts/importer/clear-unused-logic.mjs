/**
 * The pure half of Clear Unused (`importing/clear-unused.mjs` reads the world and
 * deletes): which documents an importer-made set of rows may remove, and which
 * stay and why. Nothing here touches Foundry, so every rule is a function of
 * plain rows.
 *
 * A row is a document as the reader describes it: its uuid (`key`), `type`,
 * `name`, `book`, and `reasons`, the direct reasons it stays (objects with a
 * `code` and the data a sentence needs, never a sentence). `clearPlan` adds the
 * two reasons that depend on the rest of the world: a hand-kept row, and a row
 * another staying document names.
 */
import { MODULE_ID } from "./constants.mjs";
import { withoutRefs } from "./adventure-binding.mjs";

/** The embedded collections of a Scene, as core names them. */
export const SCENE_COLLECTIONS = Object.freeze(["lights", "sounds", "drawings", "notes", "regions", "levels", "tiles", "tokens", "walls"]);

/** The one level every Scene is given; it is core's, never anyone's addition. */
const DEFAULT_LEVEL = "defaultLevel0000";

/* -------------------------------------------- */
/*  What a document names                       */
/* -------------------------------------------- */

/** A world-form uuid in a text: `Type.<id>`, never the tail of a compendium or an embedded uuid. */
const WORLD_UUID = /(?<![\w.])(Actor|Item|JournalEntry|RollTable|Scene)\.([A-Za-z0-9]{16})/g;
/** A bare actor id under a key a token, a combatant or a party member holds it by, in a document or in a setting's escaped value. */
const BARE_ACTOR = /\\*"(?:actorId|baseActorId)\\*"\s*:\s*\\*"([A-Za-z0-9]{16})/g;
/** A bare journal entry id, as a map note holds it. */
const BARE_ENTRY = /\\*"entryId\\*"\s*:\s*\\*"([A-Za-z0-9]{16})/g;

/**
 * The documents a text names, as `Type.<id>` keys. The text is a document
 * serialized as JSON (or a setting's value), so a uuid inside a link, a token's
 * bare actor id and a note's bare entry id are all found. A compendium uuid
 * names a shelf, which is no document of the world, and is not reported.
 * @param {string} text
 * @returns {Set<string>}
 */
export function namedIn(text) {
  const out = new Set();
  const body = String(text ?? "");
  for (const m of body.matchAll(WORLD_UUID)) out.add(`${m[1]}.${m[2]}`);
  for (const m of body.matchAll(BARE_ACTOR)) out.add(`Actor.${m[1]}`);
  for (const m of body.matchAll(BARE_ENTRY)) out.add(`JournalEntry.${m[1]}`);
  return out;
}

/**
 * The pack and the id a compendium uuid names, or null for any other text.
 * @param {string} uuid
 * @returns {{collection: string, id: string}|null}
 */
export function shelfCopyOf(uuid) {
  const m = /^Compendium\.([^.]+\.[^.]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""));
  return m ? { collection: m[1], id: m[2] } : null;
}

/**
 * Whether a person brought a document into the world, by a drag or core's Import from a shelf or as a duplicate, though
 * its book's Adventure carries it: a rebuilt Adventure takes the id of the copy the world holds. An actor its import put
 * there is marked `worldCopy`; another type stands under the id of its copy on the shelf, which a drag never keeps.
 * @param {string} type
 * @param {{id: string, flags?: Record<string, {worldCopy?: boolean}>, _stats?: {duplicateSource?: string|null}}} doc
 * @param {string[]} sources the uuids of its copies on the shelves
 * @returns {boolean}
 */
export function broughtIn(type, doc, sources) {
  if (type === "Scene") return false;
  if (doc._stats?.duplicateSource) return true;
  if (type === "Actor") return doc.flags?.[MODULE_ID]?.worldCopy !== true;
  return sources.every((uuid) => shelfCopyOf(uuid)?.id !== doc.id);
}

/**
 * The update that points a document's own fields at other uuids: each text that names one, at its path, and each list
 * that holds one, whole.
 * @param {Record<string, unknown>} source
 * @param {Map<string, string>} moves the new uuid by the old
 * @param {string[]} [skip] top-level fields left out: the embedded lists, whose documents take updates of their own
 * @returns {Record<string, unknown>}
 */
export function movedFields(source, moves, skip = []) {
  /** @type {Record<string, unknown>} */
  const patch = {};
  for (const [key, value] of Object.entries(source)) {
    if (skip.includes(key) || value === undefined) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const inner = movedFields(/** @type {Record<string, unknown>} */ (value), moves);
      for (const [path, moved] of Object.entries(inner)) patch[`${key}.${path}`] = moved;
      continue;
    }
    const text = JSON.stringify(value);
    let after = text;
    for (const [from, to] of moves) after = after.replaceAll(from, to);
    if (after !== text) patch[key] = JSON.parse(after);
  }
  return patch;
}

/* -------------------------------------------- */
/*  What a Judge added to a map                 */
/* -------------------------------------------- */

/** The key an importer-made Region is known by across a rebuild: its zone or its link end. */
const stampOf = (region) => {
  const cookbook = region?.flags?.[MODULE_ID]?.cookbook;
  if (!cookbook) return null;
  if (cookbook.zone) return `zone:${cookbook.zone}`;
  if (cookbook.link) return `link:${cookbook.link}`;
  return "";
};

/**
 * What a world Scene holds that its book's Adventure does not: for every
 * embedded collection, the documents whose id the Adventure's scene lacks.
 * Where a Region is concerned the importer lays and mends them itself, minting a
 * fresh id when it lays one again, so a Region carrying the importer's own
 * stamp is never an addition, and what sits inside it is judged against the
 * Adventure's Region of the same zone or link, by behaviour type. A Region the
 * Adventure carries under the same id is judged behaviour by behaviour. A change
 * made in place to something the Adventure carries is invisible to this.
 * @param {object} world the world Scene's source
 * @param {object} carried the Adventure's scene source
 * @param {string[]} [collections]
 * @returns {Record<string, number>} the added documents by collection (`behaviors` counts those inside a Region); empty where there are none
 */
export function addedToScene(world, carried, collections = SCENE_COLLECTIONS) {
  const out = {};
  const bump = (kind, n = 1) => {
    if (n > 0) out[kind] = (out[kind] ?? 0) + n;
  };
  for (const name of collections) {
    const theirs = new Map((carried?.[name] ?? []).map((d) => [d._id, d]));
    for (const doc of world?.[name] ?? []) {
      if (name === "levels" && doc._id === DEFAULT_LEVEL) continue;
      if (name !== "regions") {
        if (!theirs.has(doc._id)) bump(name);
        continue;
      }
      const twin = theirs.get(doc._id);
      if (twin) {
        const ids = new Set((twin.behaviors ?? []).map((b) => b._id));
        bump("behaviors", (doc.behaviors ?? []).filter((b) => !ids.has(b._id)).length);
        continue;
      }
      const stamp = stampOf(doc);
      if (stamp === null) bump("regions");
      else if (stamp) {
        const same = (carried?.regions ?? []).find((r) => stampOf(r) === stamp);
        if (!same) continue;
        const spare = {};
        for (const b of same.behaviors ?? []) spare[b.type] = (spare[b.type] ?? 0) + 1;
        for (const b of doc.behaviors ?? []) {
          if (spare[b.type] > 0) spare[b.type]--;
          else bump("behaviors");
        }
      }
    }
  }
  return out;
}

/* -------------------------------------------- */
/*  Whether a document still says what the book says */
/* -------------------------------------------- */

/** Keys that change with no one's edit: bookkeeping, ordering, filing, ownership, flags, a draw mark, an effect's origin. */
const NOISE = new Set(["_stats", "_id", "ownership", "folder", "sort", "flags", "drawn", "origin"]);

/** A source as plain sorted JSON with the noise keys gone. */
function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const key of Object.keys(value).sort()) if (!NOISE.has(key)) out[key] = plain(value[key]);
  return out;
}

/** A list read as a set: each member plain, then ordered, so the order the list is held in decides nothing. */
const setOf = (list, type) => (Array.isArray(list) ? list : []).map((e) => JSON.stringify(plain(type ? withoutRefs(type, e) : e))).sort();

/** The fields a written holdings row and a written relations row are told apart by, and the value an unset one reads as. */
const WRITTEN_ROWS = Object.freeze({ holdings: ["name", "note", "hidden"], relations: ["name", "stance", "note", "hidden"] });

/**
 * An actor's source without the holdings and relations rows the import writes
 * (`written`, by name, stance, note (or a test of it) and whether hidden): a row equal to one is
 * the import's, and a row a Judge changed no longer equals it.
 */
function withoutWritten(data, written) {
  if (!written || !data?.system) return data;
  const system = { ...data.system };
  for (const [list, keys] of Object.entries(WRITTEN_ROWS)) {
    if (!written[list]?.length || !Array.isArray(system[list])) continue;
    const read = (/** @type {Record<string, unknown> | null} */ row, /** @type {string} */ key) => row?.[key] ?? (key === "hidden" ? false : "");
    const same = (/** @type {Record<string, unknown> | null} */ row, /** @type {Record<string, unknown>} */ w, /** @type {string} */ key) => {
      const told = w[key];
      return typeof told === "function" ? /** @type {(said: unknown) => boolean} */ (told)(read(row, key)) : read(row, key) === read(w, key);
    };
    system[list] = /** @type {(Record<string, unknown> | null)[]} */ (system[list]).filter((row) => /** @type {Record<string, unknown>[]} */ (written[list]).every((w) => keys.some((k) => !same(row, w, k))));
  }
  return { ...data, system };
}

/** The parts of one document whose difference is a Judge's edit. */
function sheetOf(type, source, written = null) {
  const data = type === "Actor" ? withoutWritten(source, written) : source;
  const base = withoutRefs(type, data);
  if (type === "Actor") {
    return { name: data.name, img: data.img, system: plain(base.system), items: setOf(data.items, "Item"), effects: setOf(data.effects) };
  }
  if (type === "Item") return { name: data.name, img: data.img, system: plain(base.system), effects: setOf(data.effects) };
  if (type === "JournalEntry") return { name: data.name, pages: setOf(base.pages) };
  if (type === "RollTable") {
    return {
      name: data.name, img: data.img, formula: data.formula, replacement: data.replacement, displayRoll: data.displayRoll, results: setOf(base.results),
    };
  }
  return plain(base);
}

/**
 * Does a world document say something other than the book's Adventure carries
 * of it? Compared by name, picture, embedded items and effects, and system for
 * an actor or an item, and by entries or results for a journal or a list, with
 * every reference slot emptied (`withoutRefs`) and the bookkeeping keys left
 * out. A document held in two Adventures is the same when it equals either.
 * For an organisation, `written` names the holdings and relations rows the
 * import writes (`writtenRows`); those rows are left out of both sides, so a row
 * the import grew onto the world's copy after the Adventure was stored is no edit.
 * @param {string} type
 * @param {object} world the world document's source
 * @param {object[]} carried the Adventure copies' sources
 * @param {{holdings: object[], relations: object[]}|null} [written]
 * @returns {boolean}
 */
export function differsFromBook(type, world, carried, written = null) {
  const mine = JSON.stringify(sheetOf(type, world, written));
  return (carried ?? []).every((copy) => !(JSON.stringify(sheetOf(type, copy, written)) === mine));
}

/* -------------------------------------------- */
/*  The plan                                    */
/* -------------------------------------------- */

/**
 * Which importer-made folders a removal leaves empty: every one whose contents
 * are all removed and whose subfolders are all emptied folders themselves,
 * deepest first, which is the order they go in.
 */
function emptiedFolders(folders, gone) {
  const byKey = new Map(folders.map((f) => [f.key, f]));
  const state = new Map();
  const order = [];
  const empties = (folder) => {
    if (state.has(folder.key)) return state.get(folder.key);
    state.set(folder.key, false);
    const clear = (folder.contents ?? []).every((key) => gone.has(key))
      && (folder.subfolders ?? []).every((key) => byKey.has(key) && empties(byKey.get(key)));
    state.set(folder.key, clear);
    if (clear) order.push(folder);
    return clear;
  };
  folders.forEach(empties);
  return order.map(({ key, type, name }) => ({ uuid: key, type, name }));
}

/**
 * What a clear removes, what stays and why.
 *
 * A candidate stays for any direct reason its row carries, for a hand `keep`,
 * and for being named by a document that stays. The documents that stay whatever
 * happens (`fixed`, and every `held` row: an importer-made document the clear
 * can never remove) name what they name, and so does each candidate once it
 * stays, until nothing more is kept. A document the importer carries never keeps
 * a Scene, or a kept market would keep its city map and every map a teleport
 * leads to; a Judge's own document does.
 * @param {object} input
 * @param {object[]} [input.candidates] rows the clear may remove: `{key, type, name, book, reasons, refs}`, `refs` a set of `Type.<id>` keys or a function returning one
 * @param {object[]} [input.held] importer-made rows the clear never removes, listed as kept: the same, `reasons` saying why
 * @param {object[]} [input.fixed] other documents that stay: `{name, type, refs}`
 * @param {string[]} [input.keep] uuids the Judge asked to keep
 * @param {string[]|null} [input.only] when given, only these uuids may be removed (the list the Judge was shown)
 * @param {object[]} [input.folders] importer folders: `{key, type, name, contents, subfolders}`
 * @returns {{remove: object[], keep: object[], stayed: string[], folders: object[]}}
 *   `remove` and `keep` are `{uuid, type, name, book, reasons?}`; `stayed` the `only` uuids that now stay; `folders` those left empty, deepest first
 */
export function clearPlan({ candidates = [], held = [], fixed = [], keep = [], only = null, folders = [] } = {}) {
  const handKept = new Set(keep);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const stays = new Map();
  const queue = [];
  const sourceOf = (row, carried) => ({ name: row.name, type: row.type, carried, refs: row.refs });
  for (const c of candidates) {
    const reasons = [...(c.reasons ?? []), ...(handKept.has(c.key) ? [{ code: "handKept" }] : [])];
    if (!reasons.length) continue;
    stays.set(c.key, reasons);
    queue.push(sourceOf(c, true));
  }
  for (const row of [...fixed, ...held]) queue.push(sourceOf(row, false));
  while (queue.length) {
    const source = queue.pop();
    const named = typeof source.refs === "function" ? source.refs() : source.refs;
    for (const key of named ?? []) {
      const target = byKey.get(key);
      if (!target || stays.has(key)) continue;
      if (target.type === "Scene" && source.carried) continue;
      stays.set(key, [{ code: "namedBy", name: source.name, type: source.type }]);
      queue.push(sourceOf(target, true));
    }
  }
  const shown = only ? new Set(only) : null;
  const row = (c, reasons) => ({ uuid: c.key, type: c.type, name: c.name, book: c.book, ...(reasons ? { reasons } : {}) });
  const remove = candidates.filter((c) => !stays.has(c.key) && (!shown || shown.has(c.key))).map((c) => row(c));
  const gone = new Set(remove.map((r) => r.uuid));
  return {
    remove,
    keep: [
      ...candidates.filter((c) => stays.has(c.key)).map((c) => row(c, stays.get(c.key))),
      ...held.map((c) => row(c, c.reasons ?? [])),
    ],
    stayed: shown ? [...shown].filter((key) => !gone.has(key)) : [],
    folders: emptiedFolders(folders, gone),
  };
}
