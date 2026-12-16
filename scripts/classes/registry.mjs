/* global game, fromUuid, fromUuidSync, Hooks */
/**
 * The classes registry: world class documents → the layered tables registry.
 *
 * Publishes two things at WORLD priority whenever the world's class items
 * change: `acks.classProgressions` (the four chassis attack/save progressions
 * every human class borrows) and one `acks.class.<key>` document per class
 * that prints its own bands or ladders. It is the resolution source for a roll
 * target of kind `progression` ("as fighter at half level").
 *
 * Reads are pure lookups over what was published; a world with no class
 * documents publishes nothing and every resolver degrades to null.
 */
import { registerTable, unregisterTable, PRIORITY, bracketRow, citeOf, getDoc as getTableDoc, hasDoc as hasTableDoc } from "../lib/tables.mjs";
import {
  resolveLevelValue as libResolveLevelValue,
  resolveLevelOutcome as libResolveLevelOutcome,
  outcomeOfRung,
  levelFactor,
  slug,
} from "../lib/vocab.mjs";
import { CLASS_TYPE, RACE_TYPE, CHASSIS_KEYS, PROGRESSIONS_DOC_ID, CLASS_DOC_PREFIX, FLAG_CLASSES, FLAG_TEMPLATE_PART, MODULE_ID, ACKS1_SETTING, ACKS1_EDITIONS } from "./constants.mjs";
import { libraryHeld, libraryPacks, libraryDocsWhere, libraryRows, loadIds, redrawOnRead, redrawOpen, cookbookId, cookbookRow, byCookbookIdAsync } from "../lib/library.mjs";
import { createRepublisher } from "../lib/republish.mjs";
import { perfMark } from "../lib/util.mjs";
import { sourceBookOf, sourcePageOf } from "../lib/source-stamp.mjs";
import { skillLadderRungs } from "../abilities/skill-ladders.mjs";

/**
 * What a synchronous class or race read re-renders once the documents it
 * started loading have landed: every open actor sheet and every open class or
 * race sheet. One function for every ask, so the asks of a render pass merge
 * into one redraw (`redrawOnRead`).
 */
export const redrawClassReaders = redrawOpen(
  (doc) => doc.documentName === "Actor" || (doc.documentName === "Item" && (doc.type === CLASS_TYPE || doc.type === RACE_TYPE)),
);

/**
 * Every class Item the library holds now, answered synchronously
 * (`libraryHeld`): the sidebar's, and each shelf's documents it still holds. A
 * class a shelf has let go is loaded by id in the background and `redraw`
 * re-renders once it has landed, so the answer is short until then; it carries
 * `pending` and `failed`, which a reader that would show a class as absent
 * checks first. A caller that can wait reads `classDocuments`.
 * @param {Function|object|null} [redraw] what to re-render when a read this ask started lands
 */
export function classItems(redraw = redrawClassReaders) {
  return libraryHeld("Item", (row) => row.type === CLASS_TYPE, { redraw });
}

/* ------------------------------------------------------------------ */
/*  Book order                                                         */
/* ------------------------------------------------------------------ */

/** Which book a class comes from decides which block it sorts into. */
export const BOOK_ORDER = ["rr", "bta"];

/**
 * Where a class sits when classes are listed as the books print them: the
 * book's rank times a thousand, plus the page its spread starts on.
 *
 * A class may state its own place in `system.sortOrder`; zero means work it out
 * from `source`. A class naming no book sorts after every printed one.
 */
export function classSortKey(item) {
  const sys = item?.system ?? {};
  if (sys.sortOrder) return sys.sortOrder;
  const rank = BOOK_ORDER.indexOf(sourceBookOf(item, { lookup: false }).toLowerCase());
  const page = Number(/\bp\.\s*(\d+)/i.exec(sourcePageOf(item))?.[1]);
  return ((rank === -1 ? BOOK_ORDER.length : rank) + 1) * 1000 + (Number.isFinite(page) ? Math.min(page, 999) : 999);
}

/** Sort classes as the books print them, ties broken by name. */
export const byBookOrder = (a, b) => classSortKey(a) - classSortKey(b) || a.name.localeCompare(b.name);

/* ------------------------------------------------------------------ */
/*  ACKS I classes: the book class, the official conversion, the variant */
/* ------------------------------------------------------------------ */

/** The key a class document carries, lower-cased ("" for none). */
const keyOf = (item) => String(item?.system?.key ?? "").toLowerCase();

/** A key's edition suffix: what a version of an ACKS I class adds to the plain key. */
const EDITION_TAIL = new RegExp(`-(?:${Object.values(ACKS1_EDITIONS).join("|")})$`);

/**
 * The key suffixes of the two ACKS I versions, the one the world's setting
 * prefers first: the community variant unless the setting says official. A
 * setting that cannot be read (not registered here, no `game`) means community.
 * @returns {string[]}
 */
export function preferredEditions() {
  let chosen = null;
  try {
    chosen = game.settings.get(MODULE_ID, ACKS1_SETTING);
  } catch {
    // Read outside a world: the default stands.
  }
  const { community, official } = ACKS1_EDITIONS;
  return chosen === "official" ? [official, community] : [community, official];
}

/** The first class of `list` that is not a stub, or null. */
const firstReal = (list) => list.find((i) => !i.system?.isStub) ?? null;

/** The documents keyed `<base>-<suffix>` for each ACKS I version, the preferred version's first. */
function variantsOf(items, base) {
  return preferredEditions().flatMap((edition) => items.filter((i) => keyOf(i) === `${base}-${edition}`));
}

/**
 * The class Item whose key is `key` (case-insensitive), or null. A key no class
 * carries as written is read as the key of an ACKS I class, and answers the
 * version the world's setting prefers (`classByPrintedName`). `redraw` is
 * `classItems`': a window that shows the answer hands itself, so it redraws
 * when a class it started loading lands.
 */
export function classByKey(key, redraw = redrawClassReaders) {
  const k = String(key ?? "").toLowerCase();
  if (!k) return null;
  const items = classItems(redraw);
  const exact = items.find((i) => keyOf(i) === k);
  if (exact) return exact;
  const versions = variantsOf(items, k);
  return firstReal(versions) ?? versions[0] ?? null;
}

/**
 * The one reader of a class a name PRINTS: what a sheet, an adventure or a
 * free-text field says. In order: the class named exactly that is not a stub;
 * the class keyed by the name, which is the book class and always wins; the
 * first of the two ACKS I versions that is not a stub, the version the world's
 * setting prefers first; then a stub. A name carrying its edition ("X (ACKS I)")
 * is the exact-name case and ignores the setting. A class a character already
 * holds never comes through here: it is read by its uuid.
 * @param {string} name the printed name, or a class key
 * @param {Function|object|null} [redraw] `classItems`'
 */
export function classByPrintedName(name, redraw = redrawClassReaders) {
  const s = slug(name);
  if (!s) return null;
  const items = classItems(redraw);
  const named = items.filter((i) => slug(i.name) === s);
  const real = firstReal(named);
  if (real) return real;
  const plain = items.find((i) => slug(keyOf(i)) === s);
  if (plain) return plain;
  const versions = variantsOf(items, s);
  return firstReal(versions) ?? named[0] ?? versions[0] ?? null;
}

/**
 * The classes a picker offers: `items` without the version of an ACKS I class
 * the world's setting does not prefer, wherever the library holds more than one
 * of it. The book class is always the one kept, so a class the book prints
 * itself has no version shown. A class in `keep` (by uuid) stays, so a
 * character's own class is never hidden from them.
 * @param {object[]} items class documents
 * @param {string[]} [keep] uuids to keep
 */
export function withoutAlternates(items, keep = []) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const base = key.replace(EDITION_TAIL, "");
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(item);
  }
  const order = preferredEditions();
  const hidden = new Set();
  for (const [base, members] of groups) {
    const versions = order.flatMap((edition) => members.filter((m) => keyOf(m) === `${base}-${edition}`));
    if (!versions.length || members.length < 2) continue;
    const bookClass = members.some((m) => keyOf(m) === base);
    const kept = bookClass ? null : (firstReal(versions) ?? versions[0]);
    for (const m of versions) if (m !== kept) hidden.add(m);
  }
  const held = new Set(keep.filter(Boolean));
  return items.filter((i) => !hidden.has(i) || held.has(i.uuid));
}

/**
 * Who a class document credits and where, for a surface that links it: the
 * importer stamps `cookbook.url` on a class built from a web post, and its
 * `cite` names the post's author and title. The name is the stamp's `cite`,
 * else the address. Null for a class that names no web address.
 * @param {object} item a class document
 * @returns {{name: string, url: string}|null}
 */
export function classCredit(item) {
  const cookbook = item?.flags?.[MODULE_ID]?.cookbook;
  const url = String(cookbook?.url ?? "");
  if (!/^https?:\/\//.test(url)) return null;
  return { name: cookbook.cite || url, url };
}

/**
 * The class Item a name or a class key names, name first, or null: the class as
 * the world holds it under that name or key, never an ACKS I version the name
 * only stands for (`classByPrintedName` reads that). For a caller that needs the
 * book class itself.
 */
export function classNamed(nameOrKey) {
  const k = String(nameOrKey ?? "").trim().toLowerCase();
  if (!k) return null;
  const items = classItems();
  return items.find((i) => i.name.toLowerCase() === k) ?? items.find((i) => keyOf(i) === k) ?? null;
}

/**
 * Whether a `fromUuidSync` answer is a compendium index row rather than a
 * document. Foundry drops an idle pack's documents and keeps its index; a row
 * passes a type test and fails on the first `.system` read, so no lookup below
 * hands one on.
 */
const isIndexRow = (doc) => Boolean(doc) && typeof doc.documentName !== "string";

/** Loads in flight, by uuid: repeated misses start one fetch. */
const warming = new Map();

/**
 * One document by uuid: a compendium document through `loadIds` (an `_id__in` of
 * its pack, shared with every other reader fetching the id), any other uuid
 * through `fromUuid`.
 */
async function fetchDocument(uuid) {
  const { collection, id } = globalThis.foundry?.utils?.parseUuid?.(uuid) ?? {};
  if (id && typeof collection?.getIndex === "function") return (await loadIds(collection, [id]))[0] ?? null;
  return fromUuid(uuid);
}

/**
 * Load an evicted compendium document back into its pack, once per uuid at a
 * time. With `actor` given, its open windows re-render when the document
 * lands. Resolves to the document, or null when the pack no longer has it.
 */
function warmDocument(uuid, actor = null) {
  if (warming.has(uuid)) return warming.get(uuid);
  if (typeof fromUuid !== "function") return Promise.resolve(null);
  const load = fetchDocument(uuid)
    .then((doc) => {
      if (doc && actor) for (const app of Object.values(actor.apps ?? {})) app.render();
      return doc ?? null;
    })
    .catch(() => null)
    .finally(() => warming.delete(uuid));
  warming.set(uuid, load);
  return load;
}

/**
 * The class Item a character is bound to: the flag's uuid first, then the
 * flag's key, then a name/key match on the free-text `details.class` the
 * system stores. A bound
 * class whose pack has gone cold answers as unbound while it reloads;
 * `classForActorAsync` is the read for a caller that can wait for it. `redraw`
 * is a window that shows the answer and is not the actor's own (an item sheet):
 * it re-renders when the class it started loading lands.
 */
export function classForActor(actor, redraw = null) {
  const flag = actor?.getFlag?.(MODULE_ID, FLAG_CLASSES);
  if (flag?.uuid) {
    const doc = fromUuidSync(flag.uuid);
    if (doc?.type === CLASS_TYPE) {
      if (!isIndexRow(doc)) return doc;
      const load = warmDocument(flag.uuid, actor);
      if (redraw) redrawOnRead({ pending: load.then(() => {}) }, redraw);
      return null;
    }
  }
  // The binding's own key outranks the typed name, which is the Judge's to word as they like.
  if (flag?.key) {
    const bound = classByKey(flag.key, redraw ?? undefined);
    if (bound) return bound;
  }
  const name = String(actor?.system?.details?.class ?? "").trim().toLowerCase();
  if (!name) return null;
  return classByPrintedName(name, redraw ?? undefined);
}

/**
 * Whether `classItem` is the class the actor was APPLIED to: the actor's class
 * flag, which only the class picker's apply writes, names it by uuid or by key.
 * A class resolved only from the typed `details.class` name is not applied, and
 * answers false.
 */
export function classIsApplied(actor, classItem) {
  if (!classItem) return false;
  const flag = actor?.getFlag?.(MODULE_ID, FLAG_CLASSES);
  if (!flag) return false;
  if (flag.uuid && flag.uuid === classItem.uuid) return true;
  const key = classItem.system?.key || String(classItem.name ?? "").toLowerCase();
  return Boolean(flag.key) && flag.key === key;
}

/**
 * The uuids of the library's class rows called `name` (already lower-cased), or
 * called that with an edition in brackets after it (the versions of an ACKS I
 * class), read off the packs' indexes so finding one loads no shelf.
 */
function classRowsNamed(name) {
  const out = [];
  for (const pack of libraryPacks("Item")) {
    for (const row of pack.index ?? []) {
      const called = String(row.name ?? "").toLowerCase();
      if (row.type === CLASS_TYPE && (called === name || called.replace(/\s*\([^)]*\)\s*$/, "") === name)) {
        out.push(row.uuid ?? `Compendium.${pack.collection}.Item.${row._id}`);
      }
    }
  }
  return out;
}

/**
 * The bound class as a document, for a caller that can await: a class evicted
 * from its pack is loaded back first, and so is a class a character names
 * without being bound to it (the rows of that name only). A name no row carries
 * is answered from what is loaded. The
 * character sheet awaits this on every render, so it waits on one document,
 * never the library.
 */
export async function classForActorAsync(actor) {
  const flag = actor?.getFlag?.(MODULE_ID, FLAG_CLASSES);
  if (flag?.uuid) {
    if (isIndexRow(fromUuidSync(flag.uuid))) await warmDocument(flag.uuid);
    return classForActor(actor);
  }
  const name = String(actor?.system?.details?.class ?? "").trim().toLowerCase();
  if (!name) return null;
  const found = classForActor(actor);
  if (found) return found;
  const named = classRowsNamed(name);
  if (named.length) await Promise.all(named.map((uuid) => warmDocument(uuid)));
  return classForActor(actor);
}

/**
 * Resolve an ability/equipment ref to a world Item: a cookbook id matches the
 * importer's stamp (`flags[MODULE_ID].cookbook.id`), a `uuid:` ref resolves
 * directly. Null when nothing in this world carries the ref.
 *
 * A class's own copy never answers for the definition it copied: a template
 * package's skinned gear and specialized proficiencies carry the original's
 * stamp, so a part is identified by its own flag (`templatePartOf`), never by
 * name. A `uuid:` ref names one document on purpose and is left alone. See
 * docs/classes/DECISIONS.md, "a ref answers with the definition, never a
 * class's own copy of it".
 *
 * A stamp is read through `libraryHeld`: a definition its shelf does not hold
 * is loaded by id and answers on the next ask, and `redraw` re-renders the
 * caller once it has landed. A caller that can wait reads `findByRefAsync`.
 * @param {string} ref
 * @param {Function|object|null} [redraw] what to re-render when a read this ask started lands
 */
export function findByRef(ref, redraw = redrawClassReaders) {
  if (!ref) return null;
  if (ref.startsWith("uuid:")) {
    const uuid = ref.slice(5);
    const doc = fromUuidSync(uuid);
    if (isIndexRow(doc)) {
      warmDocument(uuid);
      return null;
    }
    return doc ?? null;
  }
  return libraryHeld("Item", (row) => cookbookId(row) === ref && !templatePartOf(row), { redraw })[0] ?? null;
}

/**
 * What a ref names, for a surface that shows it or tests that it resolves:
 * `{uuid, name, type, img}` for a `uuid:` ref, the library's index row for a
 * stamp (`cookbookRow`, the class's own copies skipped as `findByRef` skips
 * them), null when nothing answers. Loads no document and no shelf; where the
 * shelf is not indexed yet it answers null and `redraw` re-renders the caller
 * once the index lands. A caller that opens or copies the document reads
 * `findByRefAsync`.
 * @param {string} ref
 * @param {Function|object|null} [redraw] what to re-render when a read this ask started lands
 */
export function refRow(ref, redraw = null) {
  if (!ref) return null;
  if (ref.startsWith("uuid:")) {
    const uuid = ref.slice(5);
    const doc = fromUuidSync(uuid);
    return doc ? { uuid, name: doc.name, type: doc.type, img: doc.img } : null;
  }
  return cookbookRow("Item", ref, { redraw });
}

/** The name a ref carries, or null (`refRow`). */
export const refName = (ref, redraw = null) => refRow(ref, redraw)?.name ?? null;

/**
 * Resolves once every Item shelf's index has been read, so `refRow` and
 * `refName` answer from the whole library. A window that never redraws, and
 * anything that writes a name onto a document, awaits it before reading them.
 * Never rejects; nothing is loaded beyond the index.
 * @returns {Promise<void>}
 */
export async function refsReady() {
  await libraryRows("Item", () => false).pending;
}

/**
 * `findByRef` for a caller that can wait:the document itself, a `uuid:` ref
 * loaded by `fromUuid` and a stamp read by `byCookbookIdAsync` (the index, then
 * one `_id__in` for the document), never a whole shelf. Null when nothing
 * carries the ref.
 * @param {string} ref
 * @returns {Promise<object|null>}
 */
export async function findByRefAsync(ref) {
  if (!ref) return null;
  if (ref.startsWith("uuid:")) return (await fromUuid(ref.slice(5)).catch(() => null)) ?? null;
  return byCookbookIdAsync("Item", ref);
}

/**
 * The stamp naming what a document is a part of, or null for anything else: a
 * class's bundle or table (`{classUuid, classKey, kind, band?}`), or a kit part
 * shared by every class that prints it, a skinned gear item, specialized
 * proficiency or copied spell (`{kind, key}`, no class). It separates the
 * library's definitions from the copies minted from them; every read that
 * wants definitions, a pick list included, makes that separation.
 */
export const templatePartOf = (doc) => doc?.flags?.[MODULE_ID]?.[FLAG_TEMPLATE_PART] ?? null;

/**
 * Whether a template part goes when the class it was built for goes. A part
 * names its class by `classUuid`; `classGone(uuid)` says whether that class is
 * being removed. A part with no class (`{kind, key}`, a skinned gear item,
 * specialized proficiency or copied spell shared by every class that prints
 * it) never leaves with one, and neither does a document that is no part.
 * Whatever else such a part carries, a copied ability's source stamp included,
 * does not make it the removal's.
 */
export function partLeavesWithClass(doc, classGone) {
  const part = templatePartOf(doc);
  return Boolean(part?.classUuid) && Boolean(classGone(part.classUuid));
}

/* ------------------------------------------------------------------ */
/*  Effective tables (chassis borrowing)                               */
/* ------------------------------------------------------------------ */

/** Map one class doc's printed bands to registry rows ({min,max,…}). */
const saveRows = (sys) =>
  (sys.saves ?? []).map((b) => ({
    min: b.minLevel,
    max: b.maxLevel,
    paralysis: b.paralysis,
    death: b.death,
    blast: b.blast,
    implements: b.implements,
    spells: b.spells,
  }));
const attackRows = (sys) => (sys.attack ?? []).map((b) => ({ min: b.minLevel, max: b.maxLevel, throw: b.throw }));

/**
 * The bands (`saves` or `attack`) the class `key` publishes: its chassis table
 * where it is one of the chassis classes, else its own `acks.class.<key>`
 * table. Plain published data, so a class a shelf has let go cannot make the
 * answer short; empty while nothing is published (before the first publication,
 * or for a class that prints none).
 */
export function publishedBands(key, kind) {
  const k = String(key ?? "").toLowerCase();
  if (!k) return [];
  const chassis = hasTableDoc(PROGRESSIONS_DOC_ID) ? getTableDoc(PROGRESSIONS_DOC_ID).tables?.[k]?.[kind] : null;
  if (chassis?.length) return chassis;
  const docId = `${CLASS_DOC_PREFIX}${k}`;
  const own = hasTableDoc(docId) ? getTableDoc(docId).tables?.[kind] : null;
  return Array.isArray(own) ? own : [];
}

/**
 * The page the bands `publishedBands(key, kind)` answers with were read from:
 * the chassis table's citation where the chassis table is the answer, else the
 * class's own table's. Null where the class names no page or nothing is
 * published.
 */
export function publishedBandsCite(key, kind) {
  const k = String(key ?? "").toLowerCase();
  if (!k) return null;
  const chassis = hasTableDoc(PROGRESSIONS_DOC_ID) ? getTableDoc(PROGRESSIONS_DOC_ID).tables?.[k]?.[kind] : null;
  if (chassis?.length) return citeOf(PROGRESSIONS_DOC_ID, k);
  return citeOf(`${CLASS_DOC_PREFIX}${k}`, kind);
}

/**
 * The save bands a class actually uses: its own when printed, else the
 * chassis class's (one hop; chassis never chain), read from the published
 * tables.
 */
export function effectiveSaves(classItem) {
  const sys = classItem?.system;
  if (!sys) return [];
  const own = saveRows(sys);
  return own.length ? own : publishedBands(sys.saveChassis, "saves");
}

/** The attack bands a class actually uses (own, else the published chassis'). */
export function effectiveAttack(classItem) {
  const sys = classItem?.system;
  if (!sys) return [];
  const own = attackRows(sys);
  return own.length ? own : publishedBands(sys.attackChassis, "attack");
}

/** The save band covering `level` (null when no table reaches it). */
export const saveBandAt = (classItem, level) => bracketRow(effectiveSaves(classItem), level) ?? null;

/** The attack band covering `level`. */
export const attackBandAt = (classItem, level) => bracketRow(effectiveAttack(classItem), level) ?? null;

/* ------------------------------------------------------------------ */
/*  Publication                                                        */
/* ------------------------------------------------------------------ */

/**
 * What `publish` registers whatever the world holds, for
 * `tools/validate-producers.mjs`: the chassis progressions, one table per
 * chassis. A class's own document is keyed by the world's classes
 * (`CLASS_DOC_PREFIX` + key), so no static list can name it.
 */
export const PRODUCES = Object.freeze({
  [PROGRESSIONS_DOC_ID]: Object.fromEntries(CHASSIS_KEYS.map((key) => [key, null])),
});

/** Doc ids this registry currently has registered at WORLD priority. */
const _published = new Set();

/**
 * Rebuild and publish every class-derived registry document from the class
 * documents `items` (what `classDocuments` answers with; a publication reads no
 * other, so a shelf the cache lifetime has evicted cannot make it short).
 * Idempotent: ids that vanished are unregistered, the rest replace their WORLD
 * layer. Each table cites the page its class item names (`source.cite`); a
 * class naming none, as a homebrew one does, cites nothing.
 *
 * @param {object[]} items the library's class documents
 * @returns {number} how many registry documents were published
 */
export function publish(items) {
  const next = new Map();

  const chassisTables = {};
  const chassisCites = {};
  for (const key of CHASSIS_KEYS) {
    const item = items.find((i) => (i.system?.key || "").toLowerCase() === key);
    if (!item) continue;
    const saves = saveRows(item.system);
    const attack = attackRows(item.system);
    if (!saves.length && !attack.length) continue;
    chassisTables[key] = { saves, attack };
    const chassisCite = sourcePageOf(item);
    if (chassisCite) chassisCites[key] = chassisCite;
  }
  if (Object.keys(chassisTables).length) {
    next.set(PROGRESSIONS_DOC_ID, {
      id: PROGRESSIONS_DOC_ID,
      source: { book: "rr" },
      cites: chassisCites,
      tables: chassisTables,
    });
  }

  for (const item of items) {
    const sys = item.system;
    const key = (sys.key || "").toLowerCase();
    if (!key) continue;
    const tables = {};
    const saves = saveRows(sys);
    const attack = attackRows(sys);
    if (saves.length) tables.saves = saves;
    if (attack.length) tables.attack = attack;
    for (const ladder of sys.ladders ?? []) {
      if (ladder.key) {
        tables[`ladder.${ladder.key}`] = (ladder.values ?? []).map((r) => ({
          atLevel: r.atLevel,
          value: r.value,
          text: r.text,
          outcome: r.outcome,
        }));
      }
    }
    if (Object.keys(tables).length) {
      const id = `${CLASS_DOC_PREFIX}${key}`;
      const cite = sourcePageOf(item);
      const cites = cite ? Object.fromEntries(Object.keys(tables).map((k) => [k, cite])) : {};
      next.set(id, { id, source: { book: sourceBookOf(item, { lookup: false }) || "rr" }, cites, tables });
    }
  }

  for (const id of _published) if (!next.has(id)) unregisterTable(id, { priority: PRIORITY.WORLD });
  for (const [id, doc] of next) registerTable(doc, { priority: PRIORITY.WORLD, source: `${MODULE_ID}.classes` });
  _published.clear();
  for (const id of next.keys()) _published.add(id);
  return next.size;
}

/* ------------------------------------------------------------------ */
/*  Progression resolution                                             */
/* ------------------------------------------------------------------ */

/**
 * The attack throw of chassis `as` at a fraction of `level` — the meaning of
 * a `progression`-kind LevelValue ("attacks as a fighter of half his level").
 * `round` is the rule's own rounding; up is the default.
 *
 * @returns {number|null} the throw, or null when the chassis is unpublished
 */
export function progressionThrow(as, atLevel = null, level = 1, round = "up") {
  const at = effectiveLevel(atLevel, level, round);
  // The published bands first: plain data a shelf's eviction cannot shorten. A
  // class that publishes none of its own borrows through its document.
  const published = publishedBands(as, "attack");
  if (published.length) return bracketRow(published, at)?.throw ?? null;
  const chassis = classByKey(as);
  if (!chassis) return null;
  return bracketRow(effectiveAttack(chassis), at)?.throw ?? null;
}

/**
 * The value a named ladder gives at a level, where the table wanted is not the
 * attack bands. The answer is the last rung (`atLevel`, `value`) the level has
 * reached, not a bracket.
 *
 * @param {string} as    a class key
 * @param {string} table the ladder's key, as the class document names it
 * @returns {number|null} null when the class, or that ladder, is unpublished
 */
export function ladderValue(as, table, atLevel = null, level = 1, round = "up") {
  const value = Number(ladderRungAt(as, table, atLevel, level, round)?.value);
  return Number.isFinite(value) ? value : null;
}

/**
 * The level a character reads a borrowed table at: their own, scaled by the
 * fraction and rounded as `round` says (`up` where a caller states nothing).
 * The floor is 1, since a table has no rung below its first.
 */
export function effectiveLevel(atLevel = null, level = 1, round = "up") {
  const raw = Math.max(1, level) * levelFactor(atLevel);
  return Math.max(1, round === "down" ? Math.floor(raw) : Math.ceil(raw));
}

/**
 * The published rung a character reaches on a borrowed ladder: the whole cell,
 * not the number in it. A cell may be non-numeric, which `ladderValue` reports
 * as null and so cannot tell from "unpublished"; both read rungs through this
 * rule.
 *
 * A ladder the class document does not publish is read from the world's
 * imported skill of that key (`abilities/skill-ladders.mjs`), whatever `as`
 * names.
 *
 * @returns {{atLevel: number, value: number|null, text: string, outcome: string}|null}
 */
export function ladderRungAt(as, table, atLevel = null, level = 1, round = "up") {
  const key = String(as ?? "").toLowerCase();
  const docId = key ? `${CLASS_DOC_PREFIX}${key}` : null;
  // getDoc throws on an unregistered id.
  const doc = docId && hasTableDoc(docId) ? getTableDoc(docId) : null;
  const published = doc?.tables?.[`ladder.${table}`];
  // A class publishing no such ladder borrows the imported skill's own.
  const rungs = Array.isArray(published) && published.length ? published : skillLadderRungs(table);
  if (!rungs.length) return null;
  const eff = effectiveLevel(atLevel, level, round);
  let best = null;
  for (const rung of rungs) {
    const at = Number(rung?.atLevel);
    if (!Number.isFinite(at) || at > eff) continue;
    if (best === null || at >= Number(best.atLevel)) best = rung;
  }
  return best;
}

/** Every rung of a published ladder, in printed order — what a sheet shows. */
export function ladderRungs(as, table) {
  const key = String(as ?? "").toLowerCase();
  const docId = key ? `${CLASS_DOC_PREFIX}${key}` : null;
  const doc = docId && hasTableDoc(docId) ? getTableDoc(docId) : null;
  const rungs = doc?.tables?.[`ladder.${table}`];
  return Array.isArray(rungs) ? [...rungs].sort((a, b) => Number(a.atLevel) - Number(b.atLevel)) : [];
}

/** Every ladder key a class document publishes, for a picker to offer. */
export function laddersOf(classKey) {
  const key = String(classKey ?? "").toLowerCase();
  const docId = key ? `${CLASS_DOC_PREFIX}${key}` : null;
  // getDoc throws on an unregistered id.
  const doc = docId && hasTableDoc(docId) ? getTableDoc(docId) : null;
  return Object.keys(doc?.tables ?? {})
    .filter((t) => t.startsWith("ladder."))
    .map((t) => t.slice("ladder.".length));
}

/**
 * lib `resolveLevelValue`, completed: the `progression` kind (which lib
 * returns null for) resolves through the published tables. A progression that
 * names a table reads that ladder; one naming none reads the attack bands.
 */
export function resolveLevelValue(lv, level = 1, scales = {}) {
  const resolved = libResolveLevelValue(lv, level, scales);
  if (resolved != null) return resolved;
  if (isProgression(lv)) {
    if (lv.table) return ladderValue(lv.as, lv.table, lv, level, lv.round || "up");
    return progressionThrow(lv.as, lv, level, lv.round || "up");
  }
  return resolved;
}

/** A LevelValue that names an external table rather than carrying its own. */
const isProgression = (lv) => Boolean(lv) && typeof lv === "object" && (lv.kind === "progression" || (!lv.kind && lv.as));

/**
 * lib `resolveLevelOutcome`, completed the same way `resolveLevelValue` is.
 *
 * A `progression` reads the named ladder's rung whole, so a borrowed table's
 * non-numeric cells reach a throw as an inline ladder's do; the attack-band form
 * answers as a plain target.
 *
 * @returns {{outcome: string, target: number|null, text: string}}
 */
export function resolveLevelOutcome(lv, level = 1, scales = {}) {
  if (isProgression(lv)) {
    if (!lv.table) return { outcome: "throw", target: progressionThrow(lv.as, lv, level, lv.round || "up"), text: "" };
    const rung = ladderRungAt(lv.as, lv.table, lv, level, lv.round || "up");
    return rung ? outcomeOfRung(rung) : { outcome: "throw", target: null, text: "" };
  }
  return libResolveLevelOutcome(lv, level, scales);
}

/** Settles `firstPublication` when the ready hook's publication ends; null while none is pending. */
let settleFirstPublication = null;
/** The first publication the ready hook makes; already resolved while none is pending. */
let firstPublication = Promise.resolve();

/**
 * Resolves once the registry's first publication (`registerRegistryHooks`'s
 * ready hook) has run, or failed. A pass that
 * retires documents for docs no longer registered (`materializeAll`) awaits it,
 * since before it the `acks.class.*` docs are absent rather than gone. Already
 * resolved where nothing is pending: the hooks were never registered, were
 * registered after `ready`, or the publication has run.
 * @returns {Promise<void>}
 */
export const whenPublished = () => firstPublication;

/** How long a burst of class hooks settles before the library is read again, in milliseconds. */
export const CLASS_REREAD_MS = 40;

/**
 * The longest a burst of class hooks may hold the republish read back, in
 * milliseconds: a read starts at most this long after the burst's first hook,
 * however steadily the rest arrive. A timing choice of this module, no page
 * value.
 */
export const CLASS_REREAD_MAX_MS = 500;

/** The `performance.mark` set when the first publication of the class tables begins; a timing script reads it back from the page's `performance` timeline. */
export const CLASS_MARK_STARTED = "acks-extras:classRegistry:started";

/** The `performance.mark` set when the first publication of the class tables has landed or failed. */
export const CLASS_MARK_PUBLISHED = "acks-extras:classRegistry:published";

/**
 * Every class document the library holds, read through the shelves' indexes by
 * type (`libraryDocsWhere`): the sidebar's and each shelf's, none of the shelf's
 * other documents loaded. Unlike `classItems`, it does not depend on what the
 * shelves still hold, and once it resolves `classItems` answers them held. A
 * window that reads classes and cannot redraw awaits it before it reads. The
 * answer carries `failed`, the shelves that could not be read.
 * @param {Iterable<string>|null} [except] document ids to leave out
 * @returns {Promise<object[] & {failed: string[]}>}
 */
export const classDocuments = (except = null) => libraryDocsWhere("Item", (row) => row.type === CLASS_TYPE, { except });

/** Whether the registry stands on a read that could not reach a shelf, or on none at all. */
let incomplete = false;

/**
 * Whether the registry as published may name fewer classes than the library
 * holds: its first publication read a shelf that failed, or failed itself. A
 * pass that retires what the registry no longer names (`materializeAll`) does
 * not run while this is true; the next good publication clears it.
 */
export const publicationIncomplete = () => incomplete;

/** Reads the library again once per burst of class hooks and publishes it (`lib/republish.mjs`). */
const republisher = createRepublisher({
  read: classDocuments,
  apply: (docs) => {
    incomplete = false;
    return publish(docs);
  },
  after: () => firstPublication,
  debounceMs: CLASS_REREAD_MS,
  maxWaitMs: CLASS_REREAD_MAX_MS,
  label: "class tables",
});

/**
 * Wire publication to the world lifecycle: ready + class-item CRUD. The first
 * publication reads the class documents by type, and publishes what the shelves
 * that answered hold, since no earlier publication stands to be kept; a class
 * item's change is read again through the republisher, which keeps the
 * published tables when a shelf could not be read.
 */
export function registerRegistryHooks() {
  // A ready hook registered after `ready` never fires, so nothing is pending then.
  if (!settleFirstPublication && !globalThis.game?.ready) {
    firstPublication = new Promise((resolve) => {
      settleFirstPublication = resolve;
    });
  }
  Hooks.once("ready", async () => {
    perfMark(CLASS_MARK_STARTED);
    try {
      const docs = await classDocuments();
      incomplete = docs.failed?.length > 0;
      if (incomplete) console.warn(`${MODULE_ID} | the class tables are published from the shelves that could be read; ${docs.failed.join(", ")} could not be, so the materialized tables are left as they stand until a read reaches every shelf.`);
      const count = publish(docs);
      if (count) console.log(`${MODULE_ID} | classes registry published ${count} ruledata doc(s).`);
    } catch (error) {
      incomplete = true;
      console.error(`${MODULE_ID} | the class tables could not be published`, error);
    } finally {
      perfMark(CLASS_MARK_PUBLISHED);
      settleFirstPublication?.();
      settleFirstPublication = null;
    }
  });
  for (const hook of ["createItem", "updateItem", "deleteItem"]) {
    Hooks.on(hook, (item) => {
      if (item?.type !== CLASS_TYPE || item.parent) return;
      if (!game.ready) return;
      republisher.queue(item.id, hook === "deleteItem");
    });
  }
}
