/* global game */
/**
 * What the world holds for a name written on the official sheet: the class,
 * an ability with its pick, a spell, a language, a henchman on the roster, the
 * coin a box counts. Lookups only — nothing here writes — so the import window
 * can show what will match before anything is applied, and `apply.mjs` matches
 * the same way when it writes.
 */
import { MODULE_ID } from "../../lib/constants.mjs";
import { ITEM_TYPE, nameVariants, singularsOf, slug, selectionVocabFor, matchSelectionKey, selectionLabel, SELECTION_VOCAB_SET } from "../../lib/vocab.mjs";
import { libraryHeld, libraryDocsWhere } from "../../lib/library.mjs";
import { classByPrintedName, templatePartOf } from "../../classes/registry.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { refOf } from "../../classes/grants.mjs";
import { buildGearData, resolveBaseDoc, templateItemName } from "../../classes/template-packages.mjs";
import { plainNameMatch } from "../../lib/name-match.mjs";
import { resolveLanguage } from "../../classes/languages.mjs";
import { ownCoin } from "../../lib/money.mjs";
import { isWorn, stackCountOf } from "../../lib/item-model.mjs";
import { stripForCopy } from "../../lib/doc-copy.mjs";
import { isStackable } from "../../lib/storage-logic.mjs";
import { hirelingRoster } from "../../lib/actor-read.mjs";
import { weaponIdentity } from "../../equipment/profiles.mjs";
import { plainArmOf, withBonus } from "../../magic-items/rolled-item.mjs";

/** The item types a gear or weapon line may land as. */
const GEAR = new Set([ITEM_TYPE.weapon, ITEM_TYPE.armor, ITEM_TYPE.item]);
/** Letters a name needs before it is looked for anywhere in what was typed. */
const ANYWHERE = 6;
/** Letters a name needs before it is looked for at all, as a whole word. */
const AS_A_WORD = 4;

/**
 * Is the candidate's name a whole word of the typed one, plural or not, whatever its own gaps?
 * @param {string} candidate
 * @param {string} typed
 * @returns {boolean}
 */
function wordOf(candidate, typed) {
  const body = candidate.trim().split(/\s+/u).map((w) => w.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)).join(String.raw`\s*`);
  return body !== "" && new RegExp(`(^|[^a-z0-9])${body}(?:e?s)?([^a-z0-9]|$)`, "iu").test(typed);
}

/**
 * The gear a player's typed name most likely means, or null: an exact folded
 * name first, else the longest candidate name the typed one contains, a name of
 * four or five letters only as a whole word; of two as long, the one written
 * first, then the first candidate. Every way the candidate's name may
 * be written is tried (`nameVariants`). It reads what a person typed on a form.
 * @template {{name?: string}} T
 * @param {string} typed
 * @param {Iterable<T>} candidates
 * @returns {T|null}
 */
export function typedGearMatch(typed, candidates) {
  const said = slug(typed);
  let best = null;
  let most = 0;
  let from = 0;
  for (const candidate of said ? candidates : []) {
    for (const variant of nameVariants(candidate.name ?? "")) {
      const name = slug(variant);
      if (name && name === said) return candidate;
      const held = name.length >= ANYWHERE ? said.includes(name) : name.length >= AS_A_WORD && wordOf(variant, typed);
      const at = said.indexOf(name);
      if (held && (name.length > most || (name.length === most && at < from))) [best, most, from] = [candidate, name.length, at];
    }
  }
  return best;
}

/**
 * Library gear in the order a line's name is answered in, so two books' things of one name are told apart the same way
 * however the library holds them: the world's own, then those of the book the character comes from, then those of the
 * Revised Rulebook, which prices the common gear (RR p. 129), then the lighter, so a name
 * with no measure is never the bulk of a thing, then by cookbook id.
 * @template {{pack?: string|null, getFlag?: unknown, system?: unknown}} T
 * @param {T[]} docs
 * @param {string} book
 * @returns {T[]}
 */
function byBook(docs, book) {
  /** @type {(doc: T) => string} */
  const rank = (doc) => {
    const stamp = /** @type {{getFlag: (scope: string, key: string) => {book?: string, cite?: string}|undefined}} */ (/** @type {unknown} */ (doc)).getFlag(MODULE_ID, "cookbook");
    // A price row's stamp names its book in its citation alone.
    const nearest = [book, "rr"].indexOf(stamp?.book ?? stamp?.cite?.split(" ", 1)[0]?.toLowerCase() ?? "");
    return `${doc.pack ? 1 : 0}${nearest === -1 ? 2 : nearest}`;
  };
  /** @type {(doc: T) => number} */
  const weight = ({ system }) => /** @type {{weight6?: number}|undefined} */ (system)?.weight6 ?? 0;
  return docs.map((doc) => ({ doc, at: rank(doc), weight: weight(doc), id: refOf(doc) }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.weight - b.weight || (a.id < b.id ? -1 : Number(a.id > b.id)))
    .map(({ doc }) => doc);
}

/**
 * A counted line's name as one of the thing: "jars of wax" is "jar of wax".
 * @type {(name: string) => string}
 */
const oneOf = (name) => name.replace(/^\S+(?=\sof\s)/iu, (word) => singularsOf(word).at(-1) ?? word);

/** @typedef {{name: string, system: Record<string, unknown>, flags?: Record<string, Record<string, unknown>>}} GearData */

/**
 * A weapon's copy wielded as a magic item: described, priced and stamped as the item.
 * @param {GearData} data the copy
 * @param {Item} item a magic staff, say, whose page states no weapon's figures
 * @param {Item} weapon the library weapon its name says it is
 * @returns {GearData}
 */
function wieldedAs(data, item, weapon) {
  const magic = /** @type {GearData} */ (/** @type {unknown} */ (stripForCopy(item.toObject())));
  const flags = { ...data.flags?.[MODULE_ID], ...magic.flags?.[MODULE_ID], profileKey: weaponIdentity(weapon).key };
  return { ...data, system: { ...data.system, description: magic.system["description"], cost: magic.system["cost"] }, flags: { ...data.flags, [MODULE_ID]: flags } };
}

/**
 * The figures of the ordinary arm a line names, with the bonus the line gives it; one the library holds with a bonus keeps its own.
 * @param {string} name
 * @param {Record<string, unknown>} system
 * @param {Item|null} base
 */
function bonused(name, system, base) {
  const arm = plainArmOf(name);
  const markets = /** @type {{magic?: boolean}|undefined} */ (base?.getFlag(MODULE_ID, "markets"));
  return arm && base && !markets?.magic && !plainArmOf(base.name) ? withBonus(system, base.type, arm.bonus) : system;
}

/**
 * The item a typed line lands as: a copy of the gear it names under the typed
 * name, else what `buildGearData` makes of a name nothing answers for. A line
 * naming what a thing holds ("a backpack with a salve") is the thing that holds it,
 * and an ordinary arm named with a bonus has that bonus on its figures.
 * @param {string} name
 * @param {{wielded?: boolean, book?: string, printed?: string}} [options] whether the sheet also attacks with it, so a magic item lands
 *   as its weapon (`wieldedAs`), the book the character comes from (`byBook`),
 *   and the words a bonus is read from, where they are not the name it is found by
 * @returns {Promise<{data: object, resolution: "base"|"root"|"bare", base: Item|null}>} `base` the library's document of the gear, where one answers
 */
export async function typedGear(name, { wielded = false, book = "", printed = name } = {}) {
  const entry = { name, qty: 1 };
  const isGear = (/** @type {{type?: string}} */ row) => GEAR.has(row.type ?? "") && !templatePartOf(row);
  const gear = byBook(/** @type {Item[]} */ (/** @type {unknown} */ (await libraryDocsWhere("Item", isGear))), book);
  const found = gear.find((doc) => plainNameMatch(templateItemName(entry), doc.name)) ?? (await resolveBaseDoc(entry));
  const holder = name.split(/\swith\s/iu, 1)[0] ?? name;
  const base = /** @type {Item|null} */ (found ?? typedGearMatch(holder, gear) ?? typedGearMatch(name, gear) ?? typedGearMatch(oneOf(name), gear));
  const markets = /** @type {{magic?: boolean}|undefined} */ (base?.getFlag(MODULE_ID, "markets"));
  const isWeapon = (/** @type {{type?: string}} */ row) => row.type === ITEM_TYPE.weapon && isGear(row);
  const armed = wielded && base?.type === ITEM_TYPE.item && markets?.magic;
  const weapons = /** @type {Item[]} */ (/** @type {unknown} */ (armed ? await libraryDocsWhere("Item", isWeapon) : []));
  const weapon = typedGearMatch(name, weapons);
  const built = await buildGearData(entry, { base: weapon ?? base });
  const data = /** @type {GearData} */ (built.data);
  data.system = bonused(printed, data.system, base);
  return { data: { ...(weapon && base ? wieldedAs(data, base, weapon) : data), name: templateItemName(entry) }, resolution: built.resolution, base: weapon ?? base };
}

/**
 * The rows of one stack, among the unclaimed items carried under a gear line's
 * name: every stackable row (equipping takes one off a stack, so the one in
 * hand and the rest resting beside it are one stack), with their summed count
 * and the row to place, the one already worn first. Null when the first row is
 * no stack, so a line naming separate copies is read as copies.
 * @param {Item[]} have the unclaimed items carried under the line's name
 * @returns {{rows: Item[], held: number, item: Item}|null}
 */
export function stackAnswering(have) {
  if (!have.length || !isStackable(have[0])) return null;
  const rows = have.filter((i) => isStackable(i));
  return { rows, held: rows.reduce((sum, row) => sum + (stackCountOf(row) || 1), 0), item: rows.find(isWorn) ?? rows[0] };
}

/**
 * What the gear the actor already carries answers for each line of a sheet's
 * list, worked out before anything is written. A name the actor carries as a
 * stack is answered by that stack: the line first naming it takes every row of
 * it and is checked against the sum of all the lines naming it, and a later
 * line of the name is answered by the same item and owes nothing, so a sheet
 * listing one item on two lines is not counted twice. Any other name is read
 * as copies: each line claims unclaimed rows, a row counting for its own
 * quantity, until it has as many as it lists, and owes the rest.
 * @param {{name: string, qty: number}[]} gear the sheet's gear lines, in order
 * @param {Item[]} carried the gear rows the actor carries
 * @returns {{rows: Item[], item: Item|null, owed: number, check: {label: string, sheet: string, inForce: string}|null}[]}
 *   one answer per line: the rows it claims, the item to place, how many it
 *   still has to land, and the count mismatch to report
 */
export function answerGear(gear, carried) {
  const claimed = new Set();
  const stacks = new Map();
  const listed = new Map();
  for (const line of gear) listed.set(slug(line.name), (listed.get(slug(line.name)) ?? 0) + line.qty);
  return gear.map((line) => {
    const key = slug(line.name);
    const have = carried.filter((i) => slug(i.name) === key && !claimed.has(i.id));
    if (!stacks.has(key)) {
      const stack = stackAnswering(have);
      stacks.set(key, stack);
      if (stack) {
        for (const row of stack.rows) claimed.add(row.id);
        const sheet = listed.get(key);
        const check = stack.held !== sheet ? { label: have[0].name, sheet: String(sheet), inForce: String(stack.held) } : null;
        return { rows: stack.rows, item: stack.item, owed: 0, check };
      }
    } else if (stacks.get(key)) {
      return { rows: [], item: stacks.get(key).item, owed: 0, check: null };
    }
    const rows = [];
    let held = 0;
    for (const row of have) {
      if (held >= line.qty) break;
      rows.push(row);
      claimed.add(row.id);
      held += stackCountOf(row) || 1;
    }
    return { rows, item: rows[0] ?? null, owed: Math.max(0, line.qty - held), check: null };
  });
}

/** A name with any trailing bracket dropped, folded: what two spellings of one thing share. */
export const nameSlug = (name) => slug(String(name ?? "").replace(/\s*\([^)]*\)\s*$/, ""));

/**
 * The class a sheet names, or null: by name, then by key, then the ACKS I
 * version the world's setting prefers (`classByPrintedName`).
 */
export function matchClass(name) {
  return classByPrintedName(name);
}

/**
 * Whether a class a sheet names stays unbound: no class matched, the match is
 * a stub (a class with no progression rows yet, which applies nothing), or the
 * bind did not take.
 * @param {Item|null} cls what `matchClass` answered
 * @param {boolean} bound whether binding it left the class on the character
 * @returns {boolean}
 */
export const classUnbound = (cls, bound) => !cls || Boolean(cls.system?.isStub) || !bound;

/**
 * Load what `matchClass`, `matchAbility` and `matchSpell` read, by type off the
 * shelves' indexes: the classes, ability definitions and spells, and the open
 * families' pick lists. They read the documents held, so a preview or an import
 * awaits this first.
 * @returns {Promise<void>}
 */
export async function matchReady() {
  const wanted = new Set([CLASS_TYPE, ITEM_TYPE.ability, ITEM_TYPE.spell]);
  await Promise.all([libraryDocsWhere("Item", (row) => wanted.has(row.type)), SELECTION_VOCAB_SET.load()]);
}

/** The library's own definitions of a type held now — never a class's copy of one. */
const definitions = (type) => libraryHeld("Item", (row) => row.type === type && !templatePartOf(row));

/**
 * The one of several definitions sharing a name a sheet's line takes, whatever order the library holds them in: the
 * world's own, then a proficiency for a proficiency box and anything else for a class feature, then by cookbook id.
 * @param {Item[]} docs
 * @param {string} [kind] the line's box (`buildPlan`)
 * @returns {Item|undefined}
 */
function firstOf(docs, kind = "") {
  const proficiency = !["feature", "power"].includes(kind);
  /** @type {(doc: Item) => string} */
  const rank = (doc) => `${doc.pack ? 1 : 0}${refOf(doc).startsWith("def.prof.") === proficiency ? 0 : 1}${refOf(doc)}`;
  return docs.map((doc) => ({ doc, at: rank(doc) })).sort((a, b) => (a.at < b.at ? -1 : Number(a.at > b.at))).at(0)?.doc;
}

/** The shortlist an ability's picks come from. */
const shortlistOf = (/** @type {{name: string, flags: Record<string, {extras?: {category?: string}}|undefined>}} */ doc) => selectionVocabFor(doc, doc.flags[MODULE_ID]?.extras?.category);

/**
 * The library ability a sheet's proficiency names, with its pick read against
 * the ability's own shortlist: the shortlist's key where it names one, else
 * the pick as written.
 * @param {{name: string, selection: string|null, kind?: string}} entry
 * @returns {{doc: Item, ref: string, selection: string|null}|null}
 */
export function matchAbility(entry) {
  const want = slug(entry?.name);
  if (!want) return null;
  const pool = definitions(ITEM_TYPE.ability);
  const whole = entry.selection ? slug(`${entry.name}${entry.selection}`) : null;
  const doc = firstOf(pool.filter((i) => nameSlug(i.name) === want), entry.kind) ?? (whole ? pool.find((i) => slug(i.name) === whole) : null);
  if (!doc) return null;
  let selection = null;
  if (entry.selection && nameSlug(doc.name) === want) {
    const vocab = shortlistOf(doc);
    selection = (vocab && matchSelectionKey(vocab, entry.selection)) || entry.selection;
  }
  return { doc, ref: refOf(doc), selection };
}

/** The picks an owned ability carries, as `grantRanked` writes them. */
const picksOf = (/** @type {{flags?: Record<string, {extras?: {selections?: string[]}}|undefined>}} */ item) => item.flags?.[MODULE_ID]?.extras?.selections ?? [];

/**
 * The actor's copies of one matched ability: by the importer's stamp, the
 * `grantedFrom` stamp, or the definition's name, and — where a pick was
 * written — carrying that pick.
 */
export function ownedCopies(actor, match) {
  const want = nameSlug(match.doc.name);
  const vocab = shortlistOf(match.doc);
  // As the copy's name writes a pick, which is what a sheet prints.
  const said = (/** @type {string} */ pick) => slug(selectionLabel(vocab, pick));
  return actor.items.filter((i) => {
    if (i.type !== match.doc.type) return false;
    const same = refOf(i) === match.ref || i.flags?.[MODULE_ID]?.grantedFrom === match.ref || nameSlug(i.name) === want;
    if (!same) return false;
    return match.selection ? picksOf(i).map((pick) => said(pick)).includes(said(match.selection)) : true;
  });
}

/** The library spell a sheet names, or null. */
export function matchSpell(name) {
  const s = slug(name);
  if (!s) return null;
  const pool = [...definitions(ITEM_TYPE.spell), ...(game.items?.filter((i) => i.type === ITEM_TYPE.spell) ?? [])];
  return pool.find((i) => slug(i.name) === s) ?? null;
}

/** The language document a sheet's entry resolves to, or null (never minted). */
export const matchLanguage = (name) => resolveLanguage(name);

/** The actor's item a sheet line names, by name, or null. */
export const ownedNamed = (actor, name, types = null) =>
  actor.items.find((i) => (!types || types.includes(i.type)) && slug(i.name) === slug(name)) ?? null;

/** A printed bonus: a sign directly before a figure, standing apart from the word before it. */
const BONUS_RE = /\B[+-]\d+(?!\d)/g;

/**
 * A weapon's identity apart from how a list words it: the name with its
 * bracketed notes lifted out and its bare printed bonuses set aside, folded.
 * "+2 sword" and "sword +2" share one, and "short bow" and "shortbow" do; a
 * note in brackets ("(+1 to hit)") is no part of it, and a bonus that differs
 * is another weapon.
 * @param {string} name
 * @returns {string} "" where the name holds no word
 */
export function weaponKey(name) {
  const text = String(name ?? "").replaceAll(/\([^)]*\)/g, " ");
  const core = slug(text.replaceAll(BONUS_RE, " "));
  return core ? `${core}|${(text.match(BONUS_RE) ?? []).map(Number).sort((a, b) => a - b).join(",")}` : "";
}

/**
 * The actor's item a weapons-table row names: a weapon carried under the same
 * name, else one carrying the same `weaponKey`, else an item (a weapon the
 * library lacks lands as plain gear) of that key. A gear line naming the weapon
 * in another wording thus answers its row, and the row lands nothing twice.
 * @param {Actor} actor
 * @param {string} name the weapons-table row's name
 * @returns {Item|null}
 */
export function ownedWeapon(actor, name) {
  const exact = ownedNamed(actor, name, [ITEM_TYPE.weapon]);
  if (exact) return exact;
  const key = weaponKey(name);
  if (!key) return null;
  const same = (types) => actor.items.find((i) => types.includes(i.type) && weaponKey(i.name) === key) ?? null;
  return same([ITEM_TYPE.weapon]) ?? same([ITEM_TYPE.item]);
}

/** The roster member a henchman slot names, or null. */
export function matchHenchman(employer, name) {
  const s = slug(name);
  if (!s) return null;
  return hirelingRoster(employer).find((a) => slug(a.name) === s) ?? null;
}

/**
 * The coin each box counts, by the metal the system's own coins are named for.
 * A row is that coin when its name starts with the metal, so "Gold" and "Gold
 * Pieces" are one coin and a Judge's own denominations are counted in no box.
 */
export const COIN_METALS = Object.freeze({ pp: "platinum", ep: "electrum", gp: "gold", sp: "silver", cp: "copper" });

/** Whether a coin row is the coin a box counts. */
export const isCoinOf = (row, box) => Boolean(COIN_METALS[box]) && slug(row?.name).startsWith(COIN_METALS[box]);

/** How many of a box's coin the actor carries on their person. */
export const coinsHeld = (actor, box) =>
  ownCoin(actor)
    .filter((row) => isCoinOf(row, box))
    .reduce((n, row) => n + Math.max(0, Number(row.system?.quantity) || 0), 0);
