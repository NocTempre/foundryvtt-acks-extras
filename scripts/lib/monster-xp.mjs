// @ts-check
/**
 * What defeating a creature is worth (RR ch. 6, Experience from Monsters): the
 * base its Hit Dice give, and a bonus for each special ability its rating
 * marks. A classed character counts its level as Hit Dice and no abilities.
 *
 * The figures are the imported `experience` document's; with no table nothing
 * is worked out. A figure a stat block states stands over the worked-out one,
 * since the book prints some that its own table does not give.
 */
import { MONSTER_EXTRAS, classLevel, monsterHitDice } from "./actor-read.mjs";
import { growthTables } from "./creature-tables.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { getDoc, hasDoc, isMissingRow } from "./tables.mjs";
import { numOrNull } from "./util.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";

const MONSTER_XP_DOC = "experience";

/** The page the worked-out figure rests on. */
export const MONSTER_XP_CITE = "RR p. 310";

/** @typedef {{count: number, bonus: number, abilities: number}} XpRating Hit Dice, their hit-point bonus, and the special abilities that count for experience. */
/** @typedef {{table: Record<string, unknown> | null, beyond: number | null}} XpTables */
/** @typedef {XpRating & {base: number, perAbility: number, xp: number}} WorkedXp */
/** @typedef {{rating: XpRating | null, stated: number | null}} XpFacts What an actor says of its worth: `stated` null where its sheet states none. */

/** @typedef {{type?: string, name?: string, system?: unknown, flags?: unknown}} XpActor */

/** The most a hand may type: a figure past it is a slip. */
export const FIGURE_LIMIT = 10_000_000;

/**
 * A typed figure as a whole number of nothing or more, or null where it is blank or unreadable.
 * @param {unknown} text
 * @returns {number | null}
 */
export function wholeFigure(text) {
  const said = typeof text === "string" || typeof text === "number" ? String(text).replaceAll(/[\s,]/gu, "") : "";
  return /^\d+$/u.test(said) && Number(said) <= FIGURE_LIMIT ? Number(said) : null;
}

/**
 * The value under a path of keys, or undefined where a step is no record.
 * @param {unknown} from
 * @param {string[]} path
 * @returns {unknown}
 */
const dig = (from, ...path) => path.reduce((/** @type {unknown} */ held, key) => (isRecord(held) ? held[key] : undefined), from);

/**
 * The field that holds what defeating a creature is worth: a system whose
 * creatures earn experience keeps it with the encounter, and an older one flat
 * under the details.
 * @param {{system?: unknown}} actor
 * @returns {"system.encounter.xpValue" | "system.details.xp"}
 */
export function xpValuePath(actor) {
  const encounter = dig(actor.system, "encounter");
  return isRecord(encounter) && "xpValue" in encounter ? "system.encounter.xpValue" : "system.details.xp";
}

/**
 * What a creature's sheet says defeating it is worth, or null where it says
 * nothing. A new sheet may start at zero, so a zero is no award (`xpAwardOf`).
 * @param {{system?: unknown} | null | undefined} actor
 * @returns {number | null}
 */
export function xpValueOf(actor) {
  const held = actor ? dig(actor, ...xpValuePath(actor).split(".")) : null;
  return typeof held === "number" || typeof held === "string" ? numOrNull(held) : null;
}

/**
 * The award a creature's sheet states, or null where it states none.
 * @param {{system?: unknown} | null | undefined} actor
 * @returns {number | null}
 */
export function xpAwardOf(actor) {
  const held = xpValueOf(actor);
  return held !== null && held > 0 ? held : null;
}

/**
 * One table of the experience document, or undefined where it is not in hand.
 * @param {string} key
 * @returns {unknown}
 */
export const experienceTable = (key) => dig(hasDoc(MONSTER_XP_DOC) ? getDoc(MONSTER_XP_DOC).tables : null, key);

/**
 * The imported tables, read where the experience document is in hand.
 * @returns {XpTables}
 */
export function monsterXpTables() {
  const table = experienceTable("monsterXp");
  const beyond = experienceTable("monsterXpBeyond");
  return { table: isRecord(table) ? table : null, beyond: typeof beyond === "number" ? beyond : null };
}

/**
 * The base and the bonus per ability for a rating, or null where the table has
 * no figure for it. A bonus to a whole die reads its `Plus` row where the page
 * prints one; an unread row answers null, never its neighbour.
 * @param {XpRating} rating
 * @param {XpTables} tables
 * @returns {{base: number, perAbility: number} | null}
 */
function rowFor({ count, bonus }, { table, beyond }) {
  if (!table || count <= 0) return null;
  const n = Math.floor(count);
  const top = Math.max(0, ...Object.keys(table).map((key) => Number(key.replace("hd", "")) || 0));
  const under = n < 1 || (n === 1 && bonus < 0);
  const plus = `hd${n}Plus`;
  const whole = bonus > 0 && plus in table ? plus : `hd${Math.min(n, top)}`;
  const row = table[under ? "under1" : whole];
  if (!isRecord(row) || isMissingRow(row)) return null;
  const { base, perAbility } = row;
  if (typeof base !== "number" || typeof perAbility !== "number") return null;
  const past = under ? 0 : Math.max(0, n - top);
  if (past === 0) return { base, perAbility };
  return beyond === null ? null : { base: base + past * beyond, perAbility: perAbility + past * beyond };
}

/**
 * The worth of a rating with its working, or null where nothing imported gives one. Pure.
 * @param {XpRating | null} rating
 * @param {XpTables} tables
 * @returns {WorkedXp | null}
 */
export function workMonsterXp(rating, tables) {
  const row = rating ? rowFor(rating, tables) : null;
  if (!rating || !row) return null;
  return { ...rating, ...row, xp: row.base + row.perAbility * rating.abilities };
}

/**
 * What an actor's sheet says of its worth.
 * @param {XpActor} actor
 * @returns {XpFacts}
 */
export function xpFactsOf(actor) {
  if (actor.type === ACTOR_TYPE.character) {
    const level = classLevel(actor);
    // 0th level fights as the men the book rates a point under one die.
    return { rating: level > 0 ? { count: level, bonus: 0, abilities: 0 } : { count: 1, bonus: -1, abilities: 0 }, stated: null };
  }
  const extras = dig(actor.flags, MONSTER_EXTRAS.scope, MONSTER_EXTRAS.key);
  const { count, bonus } = monsterHitDice(actor);
  const abilities = Math.max(0, Math.floor(Number(dig(extras, "hd", "asterisks")) || 0));
  // A creature too small to fight is worth nothing (MM p. 353).
  const weak = dig(extras, "noncombatant") === true && count < (growthTables()?.creatureRules.leastHd ?? 0);
  return { rating: count > 0 && !weak ? { count, bonus, abilities } : null, stated: xpAwardOf(actor) };
}

/**
 * A rating as the sheet prints it: the dice, the signed bonus, an asterisk for each ability.
 * @param {XpRating} rating
 * @returns {string}
 */
export function ratingText({ count, bonus, abilities }) {
  const dice = count < 1 ? "<1" : String(Math.floor(count));
  const sign = bonus > 0 ? "+" : "−";
  return `${dice}${bonus === 0 ? "" : `${sign}${Math.abs(bonus)}`}${"*".repeat(abilities)}`;
}
