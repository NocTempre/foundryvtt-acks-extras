/* global game */
/**
 * What the world holds for a name written on the official sheet: the class,
 * an ability with its pick, a spell, a language, a henchman on the roster, the
 * coin a box counts. Lookups only — nothing here writes — so the import window
 * can show what will match before anything is applied, and `apply.mjs` matches
 * the same way when it writes.
 */
import { MODULE_ID } from "../../lib/constants.mjs";
import { ITEM_TYPE, nameVariants, slug, selectionVocabFor, matchSelectionKey, SELECTION_VOCAB_SET } from "../../lib/vocab.mjs";
import { libraryHeld, libraryDocsWhere } from "../../lib/library.mjs";
import { classByPrintedName, templatePartOf } from "../../classes/registry.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { refOf } from "../../classes/grants.mjs";
import { buildGearData, resolveBaseDoc, templateItemName } from "../../classes/template-packages.mjs";
import { resolveLanguage } from "../../classes/languages.mjs";
import { ownCoin } from "../../lib/money.mjs";
import { isWorn, stackCountOf } from "../../lib/item-model.mjs";
import { isStackable } from "../../lib/storage-logic.mjs";
import { hirelingRoster } from "../../lib/actor-read.mjs";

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
 * four or five letters only as a whole word. Every way the candidate's name may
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
  for (const candidate of said ? candidates : []) {
    for (const variant of nameVariants(candidate.name ?? "")) {
      const name = slug(variant);
      if (name && name === said) return candidate;
      const held = name.length >= ANYWHERE ? said.includes(name) : name.length >= AS_A_WORD && wordOf(variant, typed);
      if (held && name.length > most) [best, most] = [candidate, name.length];
    }
  }
  return best;
}

/**
 * The item a typed line lands as: a copy of the gear it names under the typed
 * name, else what `buildGearData` makes of a name nothing answers for.
 * @param {string} name
 * @returns {Promise<{data: object, resolution: "base"|"root"|"bare"}>}
 */
export async function typedGear(name) {
  const entry = { name, qty: 1 };
  const isGear = (/** @type {{type?: string}} */ row) => GEAR.has(row.type ?? "") && !templatePartOf(row);
  const found = await resolveBaseDoc(entry);
  const { data, resolution } = await buildGearData(entry, { base: found ?? typedGearMatch(name, await libraryDocsWhere("Item", isGear)) });
  return { data: { ...data, name: templateItemName(entry) }, resolution };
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
 * The library ability a sheet's proficiency names, with its pick read against
 * the ability's own shortlist: the shortlist's key where it names one, else
 * the pick as written.
 * @param {{name: string, selection: string|null}} entry
 * @returns {{doc: Item, ref: string, selection: string|null}|null}
 */
export function matchAbility(entry) {
  const want = slug(entry?.name);
  if (!want) return null;
  const pool = definitions(ITEM_TYPE.ability);
  const whole = entry.selection ? slug(`${entry.name}${entry.selection}`) : null;
  const doc = pool.find((i) => nameSlug(i.name) === want) ?? (whole ? pool.find((i) => slug(i.name) === whole) : null);
  if (!doc) return null;
  let selection = null;
  if (entry.selection && nameSlug(doc.name) === want) {
    const vocab = selectionVocabFor(doc, doc.flags?.[MODULE_ID]?.extras?.category);
    selection = (vocab && matchSelectionKey(vocab, entry.selection)) || entry.selection;
  }
  return { doc, ref: refOf(doc), selection };
}

/** The picks an owned ability carries, as `grantRanked` writes them. */
const picksOf = (item) => item.flags?.[MODULE_ID]?.extras?.selections ?? [];

/**
 * The actor's copies of one matched ability: by the importer's stamp, the
 * `grantedFrom` stamp, or the definition's name, and — where a pick was
 * written — carrying that pick.
 */
export function ownedCopies(actor, match) {
  const want = nameSlug(match.doc.name);
  return actor.items.filter((i) => {
    if (i.type !== match.doc.type) return false;
    const same = refOf(i) === match.ref || i.flags?.[MODULE_ID]?.grantedFrom === match.ref || nameSlug(i.name) === want;
    if (!same) return false;
    const picks = picksOf(i).map((p) => slug(p));
    return match.selection ? picks.includes(slug(match.selection)) : true;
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
