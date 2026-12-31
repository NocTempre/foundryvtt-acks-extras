// @ts-check
/**
 * What a domain's own people give an army (RR 430-433): how many a levy may
 * call, when they come, what the militia's absence costs the domain, and what
 * the troops kept at home count for. Pure: every rate, share and cost is passed
 * in from the imported `levies` record, and one not read is null.
 */
import { partsOf, periodFor } from "./favors-logic.mjs";

/** @typedef {"conscript" | "militia" | "clanhold"} LevyKind */
/** @typedef {{conscript?: {count?: number, families?: number, hitDie?: string, morale?: number}, conscriptLoyalty?: {loyalty?: number}, militia?: {count?: number, families?: number, smallCost?: number, smallCount?: number, largeCost?: number}, clanhold?: {count?: number, veterans?: number}, follower?: {loyalty?: number, fanaticLoyalty?: number, morale?: number, fanaticMorale?: number}}} LevyFigures */
/** @typedef {Record<LevyKind, number>} PerKind */
/** @typedef {{most: number | null, serving: number, coming: number, home: number, dead: number, left: number | null}} Pool How one kind stands; `left` is how many more may be called. */

/** The kinds of levy, in the page's order. */
export const LEVY_KINDS = Object.freeze(/** @type {const} */ (["conscript", "militia", "clanhold"]));

/**
 * Whether a word names a kind of levy.
 * @param {unknown} word
 * @returns {word is LevyKind}
 */
export const isLevyKind = (word) => LEVY_KINDS.some((kind) => kind === word);

/** The kinds a domain's people answer to: a clanhold sends its warriors, any other its conscripts and militia. */
export const kindsOf = (/** @type {string} */ land) => /** @type {LevyKind[]} */ (land === "clanhold" ? ["clanhold"] : ["conscript", "militia"]);

const PERCENT = 100;

/**
 * The most of a kind so many families give, `levyPct` more or fewer; null where the rate is not read.
 * @param {LevyKind} kind
 * @param {number} families
 * @param {LevyFigures | null} figures
 * @param {number} [levyPct]
 * @returns {number | null}
 */
export function mostOf(kind, families, figures, levyPct = 0) {
  const { count, families: per = 1 } = /** @type {{count?: number, families?: number}} */ (figures?.[kind] ?? {});
  if (count === undefined || per <= 0) return null;
  return Math.max(0, Math.floor((Math.floor((families * count) / per) * (PERCENT + levyPct)) / PERCENT));
}

/**
 * How many trained militia so many families keep, each family worth `rate` gold a month of troops at `wage`; null where either is not read.
 * @param {number} families
 * @param {number | null} rate
 * @param {number | null} wage
 * @param {number} [levyPct]
 * @returns {number | null}
 */
export const trainedMost = (families, rate, wage, levyPct = 0) => (rate === null || !wage ? null : Math.max(0, Math.floor((Math.floor((families * rate) / wage) * (PERCENT + levyPct)) / PERCENT)));

/**
 * How a kind stands: those under arms, on the way, sent home with their training and lost all come out of the most there can be.
 * @param {number | null} most
 * @param {{serving: number, coming: number, home: number, dead: number}} held
 * @returns {Pool}
 */
export const poolOf = (most, held) => ({ most, ...held, left: most === null ? null : Math.max(0, most - held.serving - held.coming - held.home - held.dead) });

/**
 * How long each part of a levy takes: a domain's own people come as a barony's do, the lowest title there is (RR 430).
 * @param {Record<string, unknown> | null} titles
 * @param {Record<string, unknown> | null} periods
 * @returns {string}
 */
export function levyPeriod(titles, periods) {
  const least = /** @type {{realmFamilies?: {min?: number | null}}[]} */ (Object.values(titles ?? {})).flatMap(({ realmFamilies }) => (typeof realmFamilies?.min === "number" ? [realmFamilies.min] : []));
  return periodFor(least.length > 0 ? Math.min(...least) : 0, titles, periods);
}

/**
 * A levy as it comes in: how many arrive after each period.
 * @param {number} troops
 * @param {unknown} shares
 * @returns {{troops: number, after: number}[]}
 */
export const waves = (troops, shares) => partsOf(troops, shares).flatMap((part, i) => (part > 0 ? [{ troops: part, after: i + 1 }] : []));

/**
 * What the militia away from home cost the domain's base morale (RR 432): the lesser figure up to the smaller levy, else the greater.
 * @param {number} away
 * @param {number} families
 * @param {LevyFigures | null} figures
 * @returns {number} nothing or less
 */
export function militiaMorale(away, families, figures) {
  const { families: per, smallCost = 0, smallCount = 0, largeCost = 0 } = figures?.militia ?? {};
  if (away <= 0 || per === undefined) return 0;
  return 0 - (away * per <= families * smallCount ? smallCost : largeCost);
}

/**
 * How many of a body of clanhold warriors are veterans (RR 433).
 * @param {number} troops
 * @param {LevyFigures | null} figures
 * @returns {number}
 */
export const veteransAmong = (troops, figures) => Math.floor(troops * (figures?.clanhold?.veterans ?? 0) + Number.EPSILON);

/* ------------------------- mercenaries of a whole realm ------------------------- */

/** The troop types the realm's table lists, in the page's order after its two heading rows (RR 428). */
export const REALM_TROOPS = Object.freeze(["lightInfantry", "heavyInfantry", "slinger", "bowman", "crossbowman", "longbowman", "lightCavalry", "horseArcher", "mediumCavalry", "heavyCavalry", "cataphractCavalry", "camelArcher", "camelLancer", "warElephant", "mountedCrossbowman", "beastRider"]);

/** The sizes of realm the table has a column for, largest first (RR 427-428). */
const REALMS = Object.freeze(["continent", "empire", "kingdom", "principality", "duchy", "county", "viscounty", "barony"]);

/** @typedef {Record<string, Record<string, string | number | null | undefined> | undefined>} PrintedRows A table kept as printed, by `row1`, `row2` and so on. */

/** How many rows head the realm's table, and the first row's number. */
const FIRST_TROOP = 3;

const plain = (/** @type {string | number | null | undefined} */ cell) => {
  const digits = /\d[\d,]*/u.exec(String(cell ?? ""))?.[0].replaceAll(",", "");
  return digits ? Number(digits) : null;
};

/**
 * The mercenaries of a type a realm of so many families holds, how long each part of a search takes and what each part costs, as dice; null where the table was not read. A larger realm than its column is written for holds more in proportion.
 * @param {string} type
 * @param {number} families
 * @param {PrintedRows | null} table
 * @param {PrintedRows | null} costs
 * @returns {{troops: number, period: string, dice: string} | null}
 */
export function realmCrop(type, families, table, costs) {
  if (!table) return null;
  const least = (/** @type {string} */ realm) => plain(table["row1"]?.[realm]) ?? 0;
  const at = Math.max(0, REALMS.findIndex((realm) => least(realm) > 0 && families >= least(realm)));
  const realm = REALMS.some((each) => least(each) > 0 && families >= least(each)) ? REALMS[at] ?? "" : "barony";
  const row = table[`row${REALM_TROOPS.indexOf(type) + FIRST_TROOP}`];
  if (!row || !REALM_TROOPS.includes(type)) return null;
  const crop = plain(row[realm]) ?? 0;
  const cost = Object.values(costs?.[`row${REALMS.indexOf(realm) + 1}`] ?? {}).map(String).find((cell) => /\d+d\d+/u.test(cell)) ?? "";
  return {
    troops: least(realm) > 0 ? Math.floor((crop * families) / least(realm)) : crop,
    period: String(table["row2"]?.[realm] ?? "").trim().toLowerCase(),
    dice: cost.replaceAll(/gp|[\s,]/gu, "").replace(/[×x]/u, ")*").replace(/^(?=.*\))/u, "("),
  };
}

/* ------------------------- what they eat ------------------------- */

/**
 * What feeding troops in the field costs a week (RR 450): so much for each company of foot and of horse, a part of one in proportion.
 * @param {{troops: number, mounted: boolean}[]} bodies
 * @param {PrintedRows | null} table the supply table, companies in its second row
 * @param {{unitMen?: number, unitLarge?: number}} sizes how many make a company
 * @returns {number | null} null where a figure it needs was not read
 */
export function supplyOf(bodies, table, { unitMen, unitLarge }) {
  const [foot, horse] = [plain(table?.["row2"]?.["infantry"]), plain(table?.["row2"]?.["cavalry"])];
  if (foot === null || horse === null || !unitMen || !unitLarge) return null;
  return Math.ceil(bodies.reduce((gp, { troops, mounted }) => gp + (mounted ? (troops * horse) / unitLarge : (troops * foot) / unitMen), 0));
}
