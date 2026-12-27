// @ts-check
/**
 * How a caster knows a spell: from a formula in a book, by prayer, as a gift, or born with it (RR pp. 180-182,
 * JJ pp. 377-378). Worked out each time from the casting list and the books at hand; the spell keeps only what a
 * hand set and the book its formula was last lost from. FOUNDRY-FREE: `spell-known-live.mjs` reads the world.
 */
import { FLAG_KNOWN } from "./constants.mjs";

export { FLAG_KNOWN };

/** Flag key under flags["acks-extras"] on a caster: the deity of each prayed list, by the list's key. */
export const FLAG_DEITY = "prays";

/** The ways a spell is known, in the order the by-hand window offers them. */
export const WAYS = Object.freeze(/** @type {const} */ (["book", "prayer", "given", "born"]));
/** Where a formula is, beside its caster. */
export const PLACES = Object.freeze(/** @type {const} */ (["hand", "left", "lost"]));

/** @typedef {typeof WAYS[number]} Way */
/** @typedef {typeof PLACES[number]} Place */
/** @typedef {{uuid: string, name: string}} Thing */
/** @typedef {{way: Way, uuid?: string, name?: string, pages?: number | null, at?: Place | ""}} KnownSet What a hand set: `pages` null and `at` "" stand as worked out. */
/** @typedef {{way: Way | "", at: Place | "", uuid: string, name: string, pages: number, loose: boolean, set: boolean}} Known */
/** @typedef {{uuid: string, name: string, pages: number}} Found A formula's book and the pages it fills there. */

/** @type {Record<string, Way>} */
const WAY_OF = { order: "prayer", studious: "book", arcaneInt: "book", inherited: "born" };

/**
 * The way a list's spells are known; "" for a caster whose class says nothing.
 * @param {{repertoire?: string} | null | undefined} list  a row of a class's `system.casting`
 * @returns {Way | ""}
 */
export const wayOfList = (list) => WAY_OF[list?.repertoire ?? ""] ?? "";

/**
 * Where a spell's formula is, the first place that answers: a book carried, loose pages, a book elsewhere, the book last lost.
 * @param {{level: number, carried: Found | null, loose: boolean, elsewhere: Found | null, last: Thing | null}} from
 * @returns {Omit<Known, "way" | "set">}
 */
function formulaAt({ level, carried, loose, elsewhere, last }) {
  if (carried) return { ...carried, at: "hand", loose: false };
  if (loose) return { uuid: "", name: "", pages: level, at: "hand", loose: true };
  if (elsewhere) return { ...elsewhere, at: "left", loose: false };
  return { uuid: "", name: last?.name ?? "", pages: level, at: last ? "lost" : "", loose: false };
}

const BARE = Object.freeze({ at: /** @type {const} */ (""), uuid: "", name: "", pages: 0, loose: false, set: false });

/**
 * How a spell is known by what a hand set, over where its formula was found.
 * @param {KnownSet} set
 * @param {{found: Omit<Known, "way" | "set">, setHeld: boolean, level: number}} over
 * @returns {Known}
 */
function bySet({ way, uuid = "", name = "", pages = null, at = "" }, { found, setHeld, level }) {
  if (way !== "book") return { ...BARE, way, uuid, name, set: true };
  /** @type {Omit<Known, "way" | "set">} */
  const book = name ? { uuid, name, pages: level, at: setHeld ? "hand" : "left", loose: false } : found;
  return { ...book, way, pages: pages ?? book.pages, at: at || book.at, set: true };
}

/**
 * How one spell is known.
 * @param {object} from
 * @param {Way | ""} from.way  the list's own (`wayOfList`)
 * @param {number} from.level  the spell's level on the list, a page for each (RR p. 181)
 * @param {KnownSet | null} [from.set]
 * @param {boolean} [from.setHeld]  whether the caster carries what a hand set
 * @param {Found | null} [from.carried]
 * @param {boolean} [from.loose]  recorded among the caster's formulas, in no book
 * @param {Found | null} [from.elsewhere]
 * @param {Thing | null} [from.last]
 * @param {Thing | null} [from.deity]
 * @param {Thing | null} [from.giver]
 * @returns {Known}
 */
export function knownOf({ way, level, set = null, setHeld = false, carried = null, loose = false, elsewhere = null, last = null, deity = null, giver = null }) {
  const found = formulaAt({ level, carried, loose, elsewhere, last });
  if (set) return bySet(set, { found, setHeld, level });
  if (giver) return { ...BARE, way: "given", ...giver };
  if (way === "prayer") return { ...BARE, way, ...deity };
  // A caster of no stated way is known to study only what a book of theirs holds.
  if (way === "born" || (way === "" && !found.at)) return { ...BARE, way };
  return { ...found, way: "book", set: false };
}

/**
 * Whether a spell's formula is out of its caster's reach, which makes that spell alone fail as a forgetful caster's does (RR p. 181).
 * @param {Known} known
 */
export const formulaMissing = ({ way, at }) => way === "book" && (at === "left" || at === "lost");

/** @type {Record<Way, string>} */
const ICONS = { book: "fa-book", prayer: "fa-ankh", given: "", born: "fa-dna" };

/** The tone of a mark: careful where the formula is missing, gold where it was given or set by hand. A deity is no gift. */
function toneOf(/** @type {Known} */ known, /** @type {boolean} */ waived) {
  if (formulaMissing(known) && !waived) return "warn";
  return known.way === "given" || (known.set && known.way !== "prayer") ? "gold" : "";
}

/** What stands at a mark's end: the pages of a formula at hand, or where the formula is. */
function tailOf(/** @type {Known} */ { way, at, pages }, /** @type {string} */ name, /** @type {(key: string, data?: Record<string, string>) => string} */ loc) {
  if (way !== "book" || !name) return "";
  return at === "hand" ? loc("pages", { n: String(pages) }) : loc(`at.${at}`);
}

/** Whether a mark names nothing to open. */
const isQuiet = (/** @type {Known} */ { way, uuid }, /** @type {string} */ name) => way === "born" || (way === "book" && !name) || (way === "prayer" && !uuid && !name);

/**
 * The mark a spell's row wears.
 * @param {Known} known
 * @param {{loc: (key: string, data?: Record<string, string>) => string, spell: string, deity?: string, waived?: boolean, form?: import("./spell-forms.mjs").Form | ""}} on  `deity` is the uuid of the list's own, whose name stands once over the rows; `waived` where the list asks no study; `form` is what is known of a reversible spell on a list that chooses, "" for any other
 * @returns {{tone: string, icon: string, word: string, tail: string, quiet: boolean, opens: string, loose: boolean, label: string, form: string} | null}
 */
export function knownMark(known, { loc, spell, deity = "", waived = false, form = "" }) {
  const { way, at, uuid, loose } = known;
  if (!way) return null;
  const name = loose ? loc("loose") : known.name;
  const plain = way === "prayer" && (!name || uuid === deity);
  const tone = toneOf(known, waived);
  const tail = tailOf(known, name, loc);
  const icon = loose ? "fa-scroll" : ICONS[way];
  return {
    tone, tail, loose,
    // What the row says beside the spell's name; the normal form alone is what a reader expects.
    form: form && form !== "normal" ? loc(`form.${form}`) : "",
    icon: tone ? "" : icon,
    word: plain ? "" : name || loc(`bare.${way}`),
    quiet: !tone && isQuiet(known, name),
    opens: at === "lost" ? "" : uuid,
    label: [loc(`tip.${way}`, { spell }), name, tail, form ? loc(`formTip.${form}`) : ""].filter(Boolean).join(" · "),
  };
}

/** A way that is no book, where the working out says otherwise. */
const otherWay = (/** @type {Way} */ way, /** @type {Thing} */ { uuid, name }, /** @type {Known} */ base) => (way === base.way && (way === "born" || uuid === base.uuid) ? null : { way, uuid, name });

/**
 * What a hand's answer leaves to store: null where it says nothing the working out does not.
 * @param {KnownSet} answer
 * @param {Known} base  as worked out with nothing set
 * @returns {KnownSet | null}
 */
export function setFrom({ way, uuid = "", name = "", pages = null, at = "" }, base) {
  if (way !== "book") return otherWay(way, { uuid, name }, base);
  const isSame = base.way === "book" && uuid === base.uuid && name === (base.loose ? "" : base.name);
  if (!isSame) return { way, uuid, name, pages, at };
  /** @type {KnownSet} */
  const kept = { way, uuid: "", name: "", pages: pages === base.pages ? null : pages, at: at === base.at ? "" : at };
  return kept.pages === null && !kept.at ? null : kept;
}
