// @ts-check
/**
 * What a row of a magic-item list says of its find beyond which item it is: how
 * many there are, how strong it is, and for an arm printed by its bonus alone
 * the bonus itself. An item kept for every strength takes the one rolled, and a
 * plain arm the figures of the ordinary weapon or armor it was rolled as. On
 * plain data, Foundry-free; every figure is the row's, the item's own or the
 * plain arm's.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { FLAG_MAGIC_ITEM as POWERS_FLAG } from "../magic/item-power.mjs";

/** @type {Readonly<Record<string, readonly string[]>>} The figures a magic arm takes from the ordinary one it is a kind of, by core type. */
export const BASE_FIELDS = Object.freeze({
  weapon: ["damage", "melee", "missile", "range", "size", "category", "special", "cleaveLimit", "customTags", "weight6"],
  armor: ["ac", "type", "weight6"],
});

/** What a row prints after a name: a bracketed note or a footnote mark. */
const NOTE = /(?:\[[^\]]*\]|\([^()]*\)|[*^†])$/u;
/** The noun of an arm that is its bonus alone. */
const NOUN = /^\p{L}[\p{L} -]*$/u;
/** Its bonus, and the one it has against some creatures. */
const BONUSES = /^\+(?<bonus>\d+)(?:(?:, ?|\/)\+(?<top>\d+))?$/u;
/** The word before those creatures. */
const VERSUS = / (?:versus|vs\.?) /u;
/** A count, a number or dice. */
const COUNT = /^(?:\d*d)?\d+(?:\+\d+)?$/u;
/** The words between a strength and its price, and the price. */
const PRICE = String.raw`[^\d]{0,40}?(?<price>\d{1,3}(?:,\d{3})+)`;

/**
 * @typedef {{name: string, type: string, img?: string, system: Record<string, unknown>, flags?: Record<string, unknown>}} ItemData
 * @typedef {{noun: string, bonus: number, foe: number, versus: string}} PlainArm `foe` is the further bonus against the creatures of `versus`
 */

/** @param {string} text */
const spaced = (text) => text.replaceAll(/\s+/gu, " ").trim();

/** @param {string} text */
const folded = (text) => spaced(text.toLowerCase().replaceAll(/[‘’']/gu, "'"));

/** @param {ItemData} data */
const wordsOf = ({ system }) => (typeof system["description"] === "string" ? system["description"].replaceAll(/<[^>]*>/gu, " ") : "");

/**
 * A row's name without the notes and marks printed after it.
 * @param {string} text
 */
export function withoutNotes(text) {
  let name = text.trim();
  while (NOTE.test(name)) name = name.replace(NOTE, "").trim();
  return name;
}

/**
 * The arm a row names by its bonus alone, or null for any other row.
 * @param {string} text
 * @returns {PlainArm | null}
 */
export function plainArmOf(text) {
  const [head = "", versus = ""] = spaced(withoutNotes(text)).split(VERSUS, 2);
  const at = head.indexOf(" +");
  const noun = head.slice(0, Math.max(at, 0));
  const { bonus, top } = BONUSES.exec(head.slice(at + 1))?.groups ?? {};
  if (!bonus || !NOUN.test(noun) || Boolean(top) !== Boolean(versus)) return null;
  return { noun, bonus: Number(bonus), foe: Math.max(0, Number(top ?? bonus) - Number(bonus)), versus };
}

/**
 * The count a row prints last, as dice or a number; "" where it prints none.
 * @param {string} text
 */
export function countOf(text) {
  const row = text.trim();
  const last = row.endsWith(")") ? row.slice(row.lastIndexOf("(") + 1, -1).replaceAll(" ", "") : "";
  return COUNT.test(last) ? last : "";
}

/**
 * How many a row says there are, thrown where it prints dice.
 * @param {unknown} text the row's
 * @param {unknown} roll `roll(expr) -> {total}`
 * @returns {Promise<{count?: number}>} empty where it prints no count
 */
export async function lotOf(text, roll) {
  const many = typeof text === "string" ? countOf(text) : "";
  const count = many.includes("d") ? (await /** @type {(expr: string) => Promise<{total: number}>} */ (roll)(many)).total : Number(many);
  return count > 0 ? { count } : {};
}

/**
 * The strength a row adds to the name of its item, or "" where it adds none.
 * @param {string} name the item's
 * @param {string} text the row's
 */
function strengthOf(name, text) {
  const row = spaced(withoutNotes(text));
  const own = folded(name);
  const at = folded(row).indexOf(own);
  if (at === -1 || own === "") return "";
  const rest = row.slice(at + own.length).trim();
  return /^(?:[,.] ?\p{L}|\+ ?\d)/u.test(rest) ? rest.replace(/^[,.]/u, "").trim() : "";
}

/**
 * What the item's own page asks for it at one strength, or null where it does not say.
 * @param {ItemData} data
 * @param {string} strength
 */
function strengthPrice(data, strength) {
  const words = folded(wordsOf(data));
  const wanted = folded(strength).replaceAll(/[.,]/gu, "").split(" ").map((word) => word.replaceAll(/[$()*+?[\\\]^{|}]/gu, String.raw`\$&`));
  const price = new RegExp(`(?<![\\p{L}\\d])${wanted.join("[.,]?\\s*")}(?![\\d\\p{L}])${PRICE}`, "u").exec(words)?.groups?.["price"];
  return price ? Number(price.replaceAll(",", "")) : null;
}

/**
 * The words and the price an item's page gives the one piece of a set a row names, or null where it names none: the
 * piece's own name, then its cost, up to the next piece.
 * @param {ItemData} data the set
 * @param {string} name the row's
 * @returns {{cost: number, description: string} | null}
 */
function pieceOf(data, name) {
  const ending = / of the .+$/u.exec(name)?.[0] ?? "";
  if (!ending || !data.name.endsWith(ending) || data.name === name) return null;
  const words = spaced(wordsOf(data));
  const at = words.indexOf(`${name}:`);
  if (at === -1) return null;
  const own = words.slice(at + name.length + 1);
  const next = own.indexOf(`${ending}:`);
  const text = (next === -1 ? own : own.slice(0, own.lastIndexOf(" ", next - 1))).trim();
  // The first figure of thousands: a page prints its cost before what the cost is made of.
  const cost = /\d{1,3}(?:,\d{3})+/u.exec(text)?.[0];
  return cost ? { cost: Number(cost.replaceAll(",", "")), description: `<p>${text}</p>` } : null;
}

/**
 * An item kept for every strength, or for every piece of a set, as the one a row names: its name, and its price where the item's page gives one for it.
 * @param {ItemData} data
 * @param {string} text the row's
 * @returns {ItemData} the same data where the row adds nothing
 */
export function atStrength(data, text) {
  const name = withoutNotes(text);
  const piece = pieceOf(data, name);
  if (piece) {
    const flags = /** @type {Record<string, Record<string, unknown>>} */ (data.flags ?? {});
    // What the whole set does is no one piece's.
    const { [POWERS_FLAG]: _whole, ...own } = flags[MODULE_ID] ?? {};
    return { ...data, name, flags: { ...flags, [MODULE_ID]: own }, system: { ...data.system, ...piece } };
  }
  const strength = strengthOf(data.name, text);
  if (!strength) return data;
  const cost = strengthPrice(data, strength);
  return { ...data, name: `${data.name}${strength.startsWith("+") ? " " : ", "}${strength}`, system: { ...data.system, cost: cost ?? 0 } };
}

/**
 * What a row's roll made of its item: a plain arm as the kind rolled for it, anything else at its strength.
 * @param {ItemData} data the linked item's
 * @param {{text?: string, armsType?: string}} item the roll's
 * @param {ItemData | null} base the ordinary arm of the kind rolled
 * @returns {ItemData}
 */
export function asRow(data, { text = "", armsType = "" }, base) {
  const arm = plainArmOf(text);
  if (!arm || !base || !armsType) return atStrength(data, text);
  return asKind(data, arm, base, kindName(text, arm, armsType));
}

/**
 * @param {string} text
 * @param {PlainArm} arm
 * @param {string} armsType
 */
const kindName = (text, arm, armsType) => `${armsType.trim()} ${withoutNotes(text).slice(arm.noun.length).trim()}`;

/**
 * A plain arm rolled as a kind of ammunition: a thing that is shot and no weapon, at the price of one piece.
 * @param {ItemData} data
 * @param {{text?: string, armsType?: string}} item the roll's
 * @param {(arm: PlainArm) => number | null} pieceCost
 * @returns {ItemData} the same data where the row is no plain arm
 */
export function asAmmunition(data, { text = "", armsType = "" }, pieceCost) {
  const arm = plainArmOf(text);
  if (!arm) return data;
  const { quantity = 1, description = "", weight6 = 0 } = /** @type {{quantity?: number, description?: string, weight6?: number}} */ (data.system);
  return { ...data, name: kindName(text, arm, armsType), type: "item", system: { subtype: "item", quantity, description, weight6, cost: pieceCost(arm) ?? 0 } };
}

/**
 * A potion of a spell that is of one type, as the type rolled for it: named by it, its cast opening on it.
 * @param {ItemData} data
 * @param {string} key the power's
 * @param {string} type the option of the spell's rows
 * @returns {ItemData}
 */
export function ofType(data, key, type) {
  const flags = /** @type {Record<string, Record<string, unknown>>} */ (data.flags ?? {});
  return { ...data, name: `${data.name} (${type})`, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], throwEdits: { [`cast-${key}`]: { picks: { type } } } } } };
}

/**
 * A plain magic arm as the kind of weapon or armor rolled for it: that one's figures with the bonus on them.
 * @param {ItemData} data the arm's
 * @param {PlainArm} arm
 * @param {ItemData} base the ordinary weapon or armor
 * @param {string} name what the find is called
 * @returns {ItemData}
 */
export function asKind(data, arm, base, name) {
  const fields = BASE_FIELDS[base.type];
  if (!fields) return data;
  const taken = Object.fromEntries(fields.filter((key) => base.system[key] !== undefined).map((key) => [key, structuredClone(base.system[key])]));
  return { ...data, name, type: base.type, ...(base.img ? { img: base.img } : {}), system: withBonus({ ...data.system, ...taken }, base.type, arm.bonus) };
}

/**
 * An arm's figures with a magic bonus on them: to hit and damage, or to armor class.
 * @param {Record<string, unknown>} system
 * @param {string} type
 * @param {number} bonus
 */
export function withBonus(system, type, bonus) {
  if (type === "weapon") return { ...system, bonus: { attack: bonus, damage: bonus } };
  const { value = 0, ...ac } = /** @type {{value?: number}} */ (system["ac"] ?? {});
  return type === "armor" ? { ...system, ac: { ...ac, value: value + bonus } } : system;
}
