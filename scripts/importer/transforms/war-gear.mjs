// @ts-check
/**
 * Stage 2 transform: the war gear (RR pp. 136, 157-160, BTA pp. 94, 97), from
 * the side cells the grid press put for its table and the ids of the entries
 * that describe it. It reads records only. A row's label states what the other
 * price grids print in a column: a weight, a cost by a measure, a second name.
 */
import { slug } from "../../lib/vocab.mjs";
import { BOOK_CODE } from "../books/index.mjs";
import { PRICE_TABLES, priceFor, priceRowsOf } from "../gear-prices.mjs";

/** @typedef {{name: string, cost: number|null, weight6: number|null, section: string, capacity: number|null, days: number|null, count: number|null, table: string}} PriceRow */
/** @typedef {{line: number, side: number, name: string, bled: string, cost: string, enc: string}} SideCell */

/** The Rulebook's two grids of war gear (`books/rr/war-gear-grids.mjs`). */
const { WAR_MACHINES, STABLING } = BOOK_CODE.rr.warGearGrids;

/** Every price grid the import presses: the gear and clothing grids, and the war gear's two. */
export const GRIDS = Object.freeze({ ...PRICE_TABLES, [WAR_MACHINES.grid]: WAR_MACHINES, [STABLING.grid]: STABLING });

/**
 * The entries whose figures come from their grid row or their stated positions
 * alone: no wording of their description is read for a load, a speed or a
 * likeness to another book's thing.
 */
const FIGURED = new Set([
  "def.equip.machinistsTools",
  "def.equip.untrainedBear",
  "def.equip.untrainedCubChild",
  "def.equip.untrainedCubBaby",
  "def.equip.lightBallista",
  "def.equip.mediumBallista",
  "def.equip.heavyBallista",
  "def.equip.lightRepeatingBallista",
  "def.equip.heavyHarpoonBallista",
  "def.equip.lightCatapult",
  "def.equip.mediumCatapult",
  "def.equip.heavyCatapult",
  "def.equip.fireBearingSiphon",
  "def.equip.lightTrebuchet",
  "def.equip.mediumTrebuchet",
  "def.equip.heavyTrebuchet",
  "def.equip.boardingBridge",
  "def.equip.boardingRamp",
  "def.equip.bulwark",
  "def.equip.firePotPole",
  "def.equip.navalRam",
  "def.equip.towerLarge",
  "def.equip.towerSmall",
  "def.equip.batteringRam",
  "def.equip.caltrops",
  "def.equip.cauldronSuspended",
  "def.equip.fascine",
  "def.equip.movableGallery",
  "def.equip.movableMantlet",
  "def.equip.screw",
  "def.equip.ramCatcher",
  "def.equip.siegeHook",
  "def.equip.siegeLadder",
  "def.equip.siegeTowerStandard",
  "def.equip.siegeTowerLarge",
  "def.equip.siegeTowerHuge",
]);

/** Whether the entry `id` takes no figure from the words of its description. */
export const isFigured = (/** @type {string} */ id) => FIGURED.has(id);

/** Pounds to a stone and sixths to a stone: the units the labels count in, not printed values. */
const LBS_PER_STONE = 10;
const SIXTHS = 6;

/** The pounds in each unit a label states a weight in. */
const UNIT_LBS = Object.freeze({ st: LBS_PER_STONE, lb: 1, ton: 2000 });

/** Short of a whole sixth by less than this, a weight is that sixth. */
const ROUNDING = 1e-4;

/** A parenthetical that ends on a weight: a whole, grouped or fractional figure and its unit. */
const LABEL_WEIGHT = /(?<figure>\d[\d,]*)(?:\/(?<over>\d+))?\s*(?<unit>st|lb|ton)s?\s*\)\s*$/iu; // ratchet-ok: a unit word of a price cell's label, as labelCapacity's

/**
 * The weight a row's printed label states, in sixths of a stone, or null where
 * it states none. Under a stone it takes the next sixth up, and over one the
 * whole stone below, as the artillery table prints the same weights (RR p. 137).
 * @param {string} name
 * @returns {number|null}
 */
function labelWeight6(name) {
  const { figure, over = "1", unit = "" } = LABEL_WEIGHT.exec(name)?.groups ?? {};
  if (!figure) return null;
  const lbs = (Number(figure.replaceAll(",", "")) / Number(over)) * UNIT_LBS[/** @type {keyof typeof UNIT_LBS} */ (unit.toLowerCase())];
  const stone = lbs / LBS_PER_STONE;
  return stone < 1 ? Math.ceil(stone * SIXTHS - ROUNDING) : Math.floor(stone) * SIXTHS;
}

/** A weight in sixths of a stone as an encumbrance cell prints it. */
const sixths = (/** @type {number|null} */ weight6) => (weight6 === null ? "" : `${weight6}/${SIXTHS}`);

const SHARE = /^\d[\d.,]*\s*%/u; // ratchet-ok: the shape of a price cell, no word of it
const BY_LENGTH = /\/\s*\d[\d.,]*(?![\d.,]|\s*[gsc]p)/iu; // ratchet-ok: the shape of a price cell, no word of it

/** Whether a cost cell states no price of its own: a share of something else's, or so much for each length. */
const pricedByMeasure = (/** @type {string} */ cell) => SHARE.test(cell) || BY_LENGTH.test(cell);

/**
 * Whether `name` is the last of the things a row prices together, joined by a
 * slash ("a two-word thing/another").
 * @param {string} rowName
 * @param {string} name
 */
const endsRow = (rowName, name) => rowName.includes("/") && slug((rowName.split("(", 1)[0] ?? "").split("/").at(-1) ?? "") === slug(name);

/**
 * A grid's price rows (`gear-prices.mjs` `priceRowsOf`), a war machine's with
 * the weight its label states and no cost where that is printed by a measure.
 * @param {SideCell[]} raw
 * @param {string} table the grid id the rows came from
 * @returns {PriceRow[]}
 */
export function rowsOfGrid(raw, table) {
  if (table !== WAR_MACHINES.grid) return priceRowsOf(raw, table);
  const cells = raw.map((cell) => ({ ...cell, enc: cell.enc || sixths(labelWeight6(cell.name)) }));
  const costs = new Map(raw.map(({ name, cost }) => [name, cost]));
  return priceRowsOf(cells, table).map((/** @type {PriceRow} */ row) => (pricedByMeasure(costs.get(row.name) ?? "") ? { ...row, cost: null } : row));
}

/**
 * The row that prices `name` (`gear-prices.mjs` `priceFor`), else the one row whose last thing it is.
 * @param {Map<string, PriceRow>} map
 * @param {string} name
 * @returns {PriceRow|null}
 */
export function rowFor(map, name) {
  const found = /** @type {PriceRow|null} */ (priceFor(map, name));
  if (found) return found;
  const rows = [...map.values()].filter((row) => endsRow(row.name, name));
  return rows.length === 1 ? (rows[0] ?? null) : null;
}
