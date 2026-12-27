/* global game, foundry */
/**
 * Who speaks what (RR §I.10): the tongues a class, a race, an Intellect bonus
 * and the language abilities owe a character, and the open slots left to fill
 * in play.
 *
 * A known tongue is a `language` item on the actor, the type the system owns
 * and reads. The one thing kept here is the open slot: one carrier ability per
 * character holds a count and the ids of the languages chosen against it, and
 * the documents stay the truth. Which languages exist is the world's (the
 * importer, or a Judge); this file only counts slots and fills them. No rule
 * branches on a language's parent, so nothing here reads one; written-word
 * powers belong to the ability model.
 *
 * See docs/classes/DECISIONS.md, "a language is the system's document, not our
 * private string".
 */
import { MODULE_ID } from "./constants.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { libraryRows, byCookbookIdAsync } from "../lib/library.mjs";
import { homelandLanguageRef, homelandOf, vitalsOf } from "../lib/vitals.mjs";
import { printKey } from "../importer/printed-name.mjs";
import { characterSheetSets } from "../character-sheet/rules.mjs";
import { settleHomelandFigure } from "../character-sheet/homeland-figure.mjs";
import { keyedLanes } from "../lib/lanes.mjs";

/** The system's item type for a language. */
export const LANGUAGE_TYPE = "language";

/** Where the system keeps its printed languages, for adoption. */
const SYSTEM_PACK = "acks.acks-languages";

/** The flag an ability carries when it IS a set of open language slots. */
export const SLOT_FLAG = "languageSlots";

/** Literacy states, in the order Intellect produces them. */
export const LITERACY = Object.freeze({
  ILLITERATE: "illiterate", // Intellect penalty
  LITERATE: "literate", // otherwise
});

/**
 * How many extra tongues this actor's abilities buy, over class, race and
 * Intellect.
 *
 * An ability buys what its own `flags["acks-extras"].languageGrant` says: the
 * importer reads that count off the ability's page, and a Judge may set or
 * clear it on the ability sheet. Summing per item multiplies by rank, since
 * rank is the count of same-named items. An ability with no figure buys none.
 *
 * @param {Actor} actor
 * @returns {number}
 */
export function languagesFromAbilities(actor) {
  let n = 0;
  for (const item of actor?.items ?? []) {
    const declared = Number(item.flags?.[MODULE_ID]?.languageGrant);
    if (declared > 0) n += declared;
  }
  return n;
}

/**
 * How many tongues a character is owed and from where, given the documents
 * that grant them. Pure counting — the caller supplies the class, race and
 * ability figures, so this is testable without a world.
 *
 * @param {object} opts
 * @param {number} opts.intMod           the character's Intellect modifier
 * @param {object} [opts.classLanguages] `{granted: string[], count: number}`
 * @param {object} [opts.raceLanguages]  same shape, from the race document
 * @param {number} [opts.fromAbilities]  slots bought by proficiencies/powers
 * @returns {{granted: string[], openSlots: number, fromInt: number,
 *            fromClass: number, fromRace: number, fromAbilities: number,
 *            literacy: string}}
 */
export function languageGrant({
  intMod = 0,
  classLanguages = null,
  raceLanguages = null,
  fromAbilities = 0,
} = {}) {
  // A sheet row never named is stored null; it must not become a tongue "null".
  const named = [...(classLanguages?.granted ?? []), ...(raceLanguages?.granted ?? [])]
    .map((n) => String(n ?? "").trim())
    .filter(Boolean);
  // A class and a race may grant the same tongue; it is learned once.
  const granted = [...new Set(named)];
  const fromClass = Number(classLanguages?.count) || 0;
  const fromRace = Number(raceLanguages?.count) || 0;
  // Only a bonus buys languages; a penalty costs literacy, not tongues.
  const fromInt = Math.max(0, Number(intMod) || 0);
  // Never gated on the Intellect bonus.
  const fromAbility = Math.max(0, Number(fromAbilities) || 0);
  return {
    granted,
    fromClass,
    fromRace,
    fromInt,
    fromAbilities: fromAbility,
    openSlots: fromClass + fromRace + fromInt + fromAbility,
    literacy: (Number(intMod) || 0) < 0 ? LITERACY.ILLITERATE : LITERACY.LITERATE,
  };
}

/* ------------------------------------------------------------------ */
/*  Finding a language before building one                             */
/* ------------------------------------------------------------------ */

/** The library's language index rows, read once its shelves' indexes have landed. */
async function languageRows() {
  const isLanguage = (row) => row.type === LANGUAGE_TYPE;
  let rows = libraryRows("Item", isLanguage);
  if (rows.pending) {
    await rows.pending;
    rows = libraryRows("Item", isLanguage);
  }
  return rows;
}

/**
 * Every language the library holds as an index row (`{uuid, name, …}`, never a
 * document), one per name, sorted by name. Waits for the shelves' indexes, so
 * the list is whole on a page that has not read them yet.
 *
 * @returns {Promise<{ uuid: string, name: string }[]>}
 */
export async function worldLanguages() {
  const seen = new Map();
  for (const row of await languageRows()) {
    const key = row.name.toLowerCase();
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The languages a Judge may pair a people with, `[{uuid, name}]`, one per name,
 * sorted by name: the library's (`worldLanguages`), then core's own language
 * pack for each name the library does not hold, the same two shelves
 * `resolveHomelandLanguage` answers from.
 */
export async function offeredLanguages() {
  const seen = new Map((await worldLanguages()).map((row) => [row.name.toLowerCase(), { uuid: row.uuid, name: row.name }]));
  const pack = game.packs?.get(SYSTEM_PACK);
  const index = pack ? await pack.getIndex().catch(() => null) : null;
  for (const e of index ?? []) {
    const key = String(e.name ?? "").toLowerCase();
    if (key && !seen.has(key)) seen.set(key, { uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The document a granted entry names, or null.
 *
 * An entry is a plain name or a ref (`uuid:…`, or an importer cookbook id).
 * Refs are tried first, then the world, then the system's own compendium.
 *
 * @param {string} entry a name or a ref
 * @returns {Promise<Document|null>}
 */
export async function resolveLanguage(entry) {
  const raw = String(entry ?? "").trim();
  if (!raw) return null;

  if (raw.startsWith("uuid:")) {
    const doc = await fromUuid(raw.slice(5)).catch(() => null);
    if (doc) return doc;
  }
  if (raw.includes(".")) {
    const byId = await byCookbookIdAsync("Item", raw);
    if (byId) return byId;
  }

  const key = raw.toLowerCase();
  const worldLangs = await languageRows();
  const local
    = worldLangs.find((i) => i.name.toLowerCase() === key)
      ?? wordPrefixMatch(
        raw,
        worldLangs.map((i) => i.name),
        (name) => worldLangs.find((i) => i.name === name),
      );
  // The caller copies the document, so the one row that answered is loaded.
  const found = local?.uuid ? await fromUuid(local.uuid).catch(() => null) : null;
  if (found) return found;

  const pack = game.packs?.get(SYSTEM_PACK);
  if (!pack) return null;
  const index = await pack.getIndex().catch(() => null);
  const names = (index ?? []).map((e) => e.name).filter(Boolean);
  const hit
    = index?.find((e) => e.name?.toLowerCase() === key)
      ?? wordPrefixMatch(raw, names, (name) => index.find((e) => e.name === name));
  return hit ? await pack.getDocument(hit._id).catch(() => null) : null;
}

/**
 * The one candidate the granted name is a word-prefix of, or null.
 *
 * A grant that matches exactly one candidate at a word boundary adopts it;
 * zero or several return null, so the caller mints what was printed rather than
 * guess between two languages.
 *
 * @param {string} name       the granted name
 * @param {string[]} names    candidate names
 * @param {(name: string) => any} [pick] maps the winning name to a result
 */
export function wordPrefixMatch(name, names, pick = (n) => n) {
  const key = String(name ?? "").toLowerCase();
  if (!key) return null;
  const hits = (names ?? []).filter((n) => {
    const cand = String(n ?? "").toLowerCase();
    return cand.startsWith(key) && (cand.length === key.length || cand[key.length] === " ");
  });
  return hits.length === 1 ? pick(hits[0]) : null;
}

/** The name a granted entry should end up displaying. */
const displayName = (entry, doc) => doc?.name ?? String(entry ?? "").trim();

/**
 * The flag a language item carries when it was filled as the character's
 * homeland language: the id of the people it was first filled for. A pick the
 * player made by hand carries none.
 */
export const HOMELAND_FLAG = "homeland";

/**
 * The language item on this actor for a named tongue, creating it from the
 * best source available if the actor does not have it yet.
 *
 * Idempotent by name: an already-held tongue is returned, never copied.
 *
 * @param {Actor} actor
 * @param {string} entry a name or a ref
 * @param {object} [opts]
 * @param {string} [opts.stamp] written to `flags["acks-extras"].homeland` on an
 *   item this call creates; an item the actor already holds is left as it is
 * @returns {Promise<{item: Item|null, created: boolean}>}
 */
export async function ensureLanguage(actor, entry, { stamp = "" } = {}) {
  const source = await resolveLanguage(entry);
  const name = displayName(entry, source);
  if (!actor || !name) return { item: null, created: false };

  const key = name.toLowerCase();
  const have = actor.items.find((i) => i.type === LANGUAGE_TYPE && i.name.toLowerCase() === key);
  if (have) return { item: have, created: false };

  // The found document is carried across whole, description and art included.
  const data = source ? source.toObject() : { name, type: LANGUAGE_TYPE };
  delete data._id;
  delete data.folder;
  data.name = name;
  data.type = LANGUAGE_TYPE;
  // A copy of a stamped item is the player's pick, not the homeland's; only a
  // call that passes a stamp makes a homeland item.
  const { [HOMELAND_FLAG]: _copied, ...ours } = data.flags?.[MODULE_ID] ?? {};
  data.flags = { ...data.flags, [MODULE_ID]: stamp ? { ...ours, [HOMELAND_FLAG]: stamp } : ours };

  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  return { item: made ?? null, created: Boolean(made) };
}

/* ------------------------------------------------------------------ */
/*  The open-slot carrier                                              */
/* ------------------------------------------------------------------ */

/** The slot record on an ability item: how many are owed, and what spent them. */
export const slotsOf = (item) => {
  const flag = item?.getFlag?.(MODULE_ID, SLOT_FLAG) ?? item?.flags?.[MODULE_ID]?.[SLOT_FLAG];
  if (!flag) return null;
  return {
    capacity: Math.max(0, Number(flag.capacity) || 0),
    filled: (flag.filled ?? []).map((id) => String(id)).filter(Boolean),
    source: flag.source ?? "open",
  };
};

/** Is this item a language-slot carrier? */
export const isLanguageSlots = (item) => slotsOf(item) !== null;

/**
 * The language documents this carrier's slots were spent on, live.
 *
 * A recorded id whose document is gone is absent, which frees its slot.
 */
export function filledLanguages(item) {
  const s = slotsOf(item);
  const actor = item?.parent;
  if (!s || !actor?.items) return [];
  return s.filled.map((id) => actor.items.get(id)).filter((i) => i && i.type === LANGUAGE_TYPE);
}

/** Room left in a carrier. */
export function freeSlots(item) {
  const s = slotsOf(item);
  return s ? Math.max(0, s.capacity - filledLanguages(item).length) : 0;
}

/**
 * Spend one slot on a language: the tongue becomes a document on the carrier's
 * actor, and the carrier remembers that this slot paid for it.
 *
 * A full carrier refuses, and a tongue the character already speaks is not
 * learned twice. A `stamp` marks the item this call creates as the homeland
 * language (`ensureLanguage`).
 *
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function fillSlot(item, { name, uuid = "", stamp = "" } = {}) {
  const s = slotsOf(item);
  if (!s) return { ok: false, reason: "notACarrier" };
  const actor = item.parent;
  // A carrier sitting in the world sidebar has no one to teach.
  if (!actor?.items) return { ok: false, reason: "noActor" };

  const entry = uuid ? `uuid:${uuid}` : String(name ?? "").trim();
  if (!entry) return { ok: false, reason: "unnamed" };
  if (freeSlots(item) <= 0) return { ok: false, reason: "full" };

  const { item: lang, created } = await ensureLanguage(actor, entry, { stamp });
  if (!lang) return { ok: false, reason: "unnamed" };
  // Already spoken — from a grant, or from another slot. Nothing is spent.
  if (!created) return { ok: false, reason: "duplicate" };

  await item.setFlag(MODULE_ID, SLOT_FLAG, { ...s, filled: [...s.filled, lang.id] });
  return { ok: true };
}

/**
 * Empty one slot again. The language document is deleted with it.
 */
export async function clearSlot(item, index) {
  const s = slotsOf(item);
  const live = filledLanguages(item);
  if (!s || !(index >= 0 && index < live.length)) return { ok: false };
  const doc = live[index];
  await doc.delete();
  await item.setFlag(MODULE_ID, SLOT_FLAG, { ...s, filled: s.filled.filter((id) => id !== doc.id) });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/*  The homeland's tongue                                              */
/* ------------------------------------------------------------------ */

/**
 * The language document a homeland reference (`homelandLanguageRef`) names, or
 * null. A Judge's entry resolves as any granted entry does and wins; an
 * imported key matches the one language, among the library's and then the
 * system pack's, whose name has that `printKey`. Zero matches or several give
 * null: nothing is guessed, and no name is ever minted.
 *
 * @param {{entry: string, key: string}|null} ref
 * @returns {Promise<Document|null>}
 */
export async function resolveHomelandLanguage(ref) {
  if (!ref) return null;
  if (ref.entry) {
    const doc = await resolveLanguage(ref.entry);
    return doc?.type === LANGUAGE_TYPE ? doc : null;
  }
  if (!ref.key) return null;

  const named = new Map();
  for (const row of await languageRows()) {
    if (printKey(row.name) === ref.key) named.set(row.name.toLowerCase(), row);
  }
  if (named.size > 1) return null;
  const [row] = named.values();
  const found = row?.uuid ? await fromUuid(row.uuid).catch(() => null) : null;
  if (found) return found;

  const pack = game.packs?.get(SYSTEM_PACK);
  const index = pack ? await pack.getIndex().catch(() => null) : null;
  const hits = new Map();
  for (const e of index ?? []) if (e.name && printKey(e.name) === ref.key) hits.set(e.name.toLowerCase(), e);
  if (hits.size !== 1) return null;
  const [hit] = hits.values();
  return (await pack.getDocument(hit._id).catch(() => null)) ?? null;
}

/**
 * Whether this character's class leaves a pick for the homeland's tongue: a
 * human (no race stated, or the character's own word or its class's race is
 * human) whose class grants at least one open language. A demi-human takes
 * its race's tongues outright.
 *
 * @param {Actor} actor
 * @param {import("./registry.mjs").ClassItem} classItem
 * @returns {Promise<boolean>}
 */
export async function owesHomelandLanguage(actor, classItem) {
  if (!(Number(classItem?.system?.languages?.count) >= 1)) return false;
  const { raceKeyOfClassItem, raceDocuments } = await import("./builder.mjs");
  await raceDocuments();
  const race = String(vitalsOf(actor).race || raceKeyOfClassItem(classItem) || "").toLowerCase();
  return !race || race === "human";
}

/** Drop a stamped homeland item, freeing the slot that paid for it. */
async function dropHomeland(actor, item) {
  const carrier = actor.items.find((i) => i.type === "ability" && isLanguageSlots(i));
  const at = carrier ? filledLanguages(carrier).findIndex((i) => i.id === item.id) : -1;
  if (at >= 0) await clearSlot(carrier, at);
  else await item.delete();
}

/**
 * Put the character's homeland language on the sheet: one language item,
 * stamped, spending one open slot of the carrier.
 *
 * Writes only what resolves to a language document, and only with a free slot;
 * a tongue the character already speaks spends nothing. A stamped item that
 * names the right language is left alone. One that does not is replaced only
 * with `replace` (the people changed), which also drops it when the new people
 * resolves to nothing; without `replace` it is kept. A pick the player made by
 * hand carries no stamp and is never touched. Only a stamped item the carrier's
 * `filled` lists counts as the homeland's, so a stamp that came in by a sheet
 * drop is a hand pick. With `replace`, a character no longer owed the language
 * loses its stamped item and the slot frees.
 *
 * What is owed is tested from the actor and the class alone; only a character
 * that is owed the language enters the `homeland` set, which loads the people
 * document, stores the homeland figure and reads the pairing. Where the document
 * did not load the answer is `{ok: false, reason: "tablesUnloaded"}`, with
 * nothing written and nothing logged.
 *
 * @param {Actor} actor
 * @param {object} opts
 * @param {import("./registry.mjs").ClassItem} opts.classItem the character's class
 * @param {boolean} [opts.replace] a stamped item of another language is swapped out
 * @returns {Promise<{ok: boolean, name?: string, reason?: string}>}
 */
export async function settleHomelandLanguage(actor, { classItem, replace = false } = {}) {
  if (!actor?.items) return { ok: false, reason: "noActor" };
  const carrier = actor.items.find((i) => i.type === "ability" && isLanguageSlots(i));
  const stamped = (carrier ? filledLanguages(carrier) : []).filter((i) => i.flags?.[MODULE_ID]?.[HOMELAND_FLAG]);
  if (!(await owesHomelandLanguage(actor, classItem))) {
    if (replace) for (const old of stamped) await dropHomeland(actor, old);
    return { ok: false, reason: "notOwed" };
  }
  return fillHomelandLanguage(actor, { carrier, stamped, replace });
}

/** The part of the settle that reads the people tables, as an entry of the `homeland` set. */
const fillHomelandLanguage = characterSheetSets.homeland.command(async (actor, { carrier, stamped, replace }) => {
  await settleHomelandFigure(actor);
  const doc = await resolveHomelandLanguage(homelandLanguageRef(actor));
  const same = (i) => Boolean(doc) && i.name.toLowerCase() === doc.name.toLowerCase();
  if (stamped.some(same) || (stamped.length && !replace)) return { ok: false, reason: "kept" };
  for (const old of stamped) await dropHomeland(actor, old);
  if (!doc) return { ok: false, reason: "unresolved" };

  if (!carrier) return { ok: false, reason: "noSlot" };
  const spent = await fillSlot(carrier, { uuid: doc.uuid, stamp: homelandOf(actor).culture });
  return spent.ok ? { ok: true, name: doc.name } : spent;
}, { refuse: () => ({ ok: false, reason: "tablesUnloaded" }) });

/**
 * Give a character the tongues their class and race owe them, and the empty
 * slots their Intellect buys.
 *
 * Re-applying refreshes: a tongue already spoken is left alone, and an existing
 * carrier has its capacity updated with its choices kept. Capacity never
 * shrinks below what is spent.
 *
 * @param {Actor} actor
 * @param {Item} classItem
 * @param {Array<{ref: string|null, name: string}>} [log] the caller's receipt;
 *   entries take the shape `grantAbility` pushes, since callers print `.name`.
 */
export async function grantLanguages(actor, classItem, log = []) {
  const grant = await owedLanguages(actor, classItem);
  if (!grant) return null;

  // What the class and race grant outright becomes documents.
  for (const entry of grant.granted) {
    const { item, created } = await ensureLanguage(actor, entry);
    if (created && item) log.push({ ref: null, name: item.name });
  }

  await slotWrites(actor.uuid, refreshOpenSlots, actor, grant, log);

  // The homeland's tongue spends one of the open slots just made. Nothing in it
  // may stop a character from being built.
  try {
    const settled = await settleHomelandLanguage(actor, { classItem, replace: false });
    if (settled.ok) log.push({ ref: null, name: settled.name });
  } catch (error) {
    console.warn(`${MODULE_ID} | the homeland language was not settled`, error);
  }
  return grant;
}

/**
 * Whether an ability buys tongues, asked of the whole item or of the part of it an update wrote.
 * @param {{type?: string}} item
 * @param {unknown} written
 * @returns {boolean}
 */
export function buysTongues(item, written) {
  const flags = /** @type {{flags?: Record<string, object>}} */ (written).flags?.[MODULE_ID] ?? {};
  return item.type === "ability" && Object.keys(flags).some((key) => key.replace(/^-=/v, "") === "languageGrant");
}

/** One queue a character for the writes of its open-slot carrier, so two of them never make a second one. */
const slotWrites = keyedLanes();

/**
 * Bring a character's open slots up to date with the abilities now held, where
 * an ability that buys tongues came, went or changed; one with no class is
 * owed nothing yet.
 * @param {Actor.Implementation} actor
 * @param {Parameters<typeof owedLanguages>[1] | null} classItem
 * @returns {Promise<void>}
 */
export async function settleOpenSlots(actor, classItem) {
  if (!classItem) return;
  await slotWrites(actor.uuid, async () => {
    const grant = await owedLanguages(actor, classItem);
    if (grant) await refreshOpenSlots(actor, grant, []);
  });
}

/**
 * The tongues a class, its race, Intellect and the abilities held owe a character (`languageGrant`), or null where the race could not be read.
 * @param {Actor.Implementation} actor
 * @param {{name?: string, system?: {race?: string, languages?: {granted: string[], count: number}|null}}} classItem
 */
async function owedLanguages(actor, classItem) {
  const { raceForClass, raceDocuments } = await import("./builder.mjs");
  // The race is read held: its documents are loaded by type first. A class that
  // names a race the read could not reach grants nothing, since the tongues
  // written would leave the race's out.
  const races = await raceDocuments();
  const race = raceForClass(classItem);
  if (classItem?.system?.race && !race && races.failed?.length) {
    console.warn(`${MODULE_ID} | the race of ${classItem.name} could not be read, so its tongues were not granted`);
    return null;
  }
  return languageGrant({
    intMod: abilityMod(actor, "int"),
    classLanguages: classItem?.system?.languages ?? null,
    raceLanguages: race?.system?.languages ?? null,
    fromAbilities: languagesFromAbilities(actor),
  });
}

/**
 * Bring the character's one open-slot carrier up to what they are owed.
 * @param {Actor.Implementation} actor
 * @param {{openSlots: number}} grant
 * @param {{ref: string|null, name: string}[]} log
 */
async function refreshOpenSlots(actor, grant, log) {
  const existing = actor.items.find((i) => i.type === "ability" && isLanguageSlots(i));

  if (!existing) {
    if (grant.openSlots <= 0) return;
    await actor.createEmbeddedDocuments("Item", [openCarrierData(grant.openSlots)]);
    log.push({
      ref: null,
      name: `${game.i18n.localize("ACKS-CLASSES.languages.openName")} ×${grant.openSlots}`,
    });
    return;
  }

  const now = slotsOf(existing);
  const spent = filledLanguages(existing).length;
  const capacity = Math.max(grant.openSlots, spent);
  if (capacity === now.capacity) return;
  await existing.setFlag(MODULE_ID, SLOT_FLAG, { ...now, capacity });
  log.push({ ref: null, name: `${existing.name} → ${spent}/${capacity}` });
}

/**
 * The open-slot carrier as ability data, ready to create. The grant path is
 * the one place that writes an actor's items.
 */
export function openCarrierData(openSlots) {
  return {
    name: game.i18n.localize("ACKS-CLASSES.languages.openName"),
    type: "ability",
    img: "icons/svg/book.svg",
    system: { description: game.i18n.localize("ACKS-CLASSES.languages.openHint") },
    flags: {
      [MODULE_ID]: {
        extras: { category: "language" },
        [SLOT_FLAG]: { capacity: openSlots, filled: [], source: "open" },
      },
    },
  };
}
