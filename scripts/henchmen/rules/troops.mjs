/**
 * What a hired or trained body of troops is, read from the Judge's imported
 * `wages` tables (RR 114, 169, 316, 430-431, 434, 439-440): the Human Troops
 * rows, the share of veterans, the elite and marine wage additions, the gear
 * every mercenary carries, the Manual of Arms ranks and inspection, the
 * conscripts' qualifying shares and the time and cost of training them. Pure
 * module, no figure of its own: a table that was not imported, a row it lacks
 * or a cell it left blank reads as null, never as zero and never as a stand-in,
 * and nothing here throws. The recipes are
 * `importer/books/rr/table-recipes-henchmen.mjs`.
 *
 * A troop type is the mercenary wage grid's key (`lightInfantry`, `bowman`,
 * `mediumCavalry`, ...), or `conscript` for the untrained line.
 */
import { optTable, optCite } from "./tables.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";

/** A finite number from a stored cell, or null for a blank, a dash, a word or a non-finite figure. */
function figure(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The read rows of one table, a missing-row placeholder left out; empty where the table is absent or holds no rows. */
function rowsOf(tableId) {
  const rows = optTable("wages", tableId)?.rows;
  return Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object" && !r.__missing) : [];
}

/**
 * A cell that prints a rider's figure and its mount's ("4/2", rider first), as
 * `{rider, mount}`: a figure alone is the rider's with no mount, a blank cell is
 * null. `parse` reads each part (a number, or the text as printed).
 */
function pairOf(cell, parse) {
  if (cell === null || cell === undefined || cell === "") return null;
  if (typeof cell === "number") return { rider: parse(String(cell)), mount: null };
  const [rider, mount] = String(cell).split("/").map((s) => s.trim());
  return { rider: parse(rider), mount: mount ? parse(mount) : null };
}

const asNumber = (s) => figure(String(s ?? "").replace(/[−–—]/g, "-").match(/-?\d+(?:\.\d+)?/)?.[0]);
const asText = (s) => (String(s ?? "").trim() || null);

/**
 * One Human Troops row as the troop row of a type, veteran flag and loadout, or
 * null where the table is not imported, holds no such row, or the row is
 * unread. The loadout letter defaults to "A" (RR 438: the others are at the
 * Judge's discretion); a type that prints one loadout answers to any letter.
 * There is no veteran conscript.
 *
 * A mounted row (the row's own `mounted` flag) prints its rider's figure and its
 * mount's together, rider first: `ac`, `hd` and `hp` are each `{rider, mount}`,
 * `mount` null for a foot row, whose cell is one figure whatever it holds (the
 * conscripts' half hit die). `hd` is the printed hit dice as text (it may carry
 * a modifier, "1-1" or "1+1"), `ac` and `hp` are numbers. `save` is the printed
 * saving throw code ("F1"): `saveClass` its letter and `level` its number, the
 * class level the body stands at. `note` is the loadout's gear as printed. Every
 * figure that is blank is null.
 *
 * A crewed row (`crewed`: a mount carrying several riders, a war elephant) keeps
 * the same pair, the rider figure standing for each crew member and the mount
 * figure for the mount. How many riders it carries is the printed label's and
 * is not read, so no total over the crew is derived from the pair, and the
 * row's single `wage` is returned as printed. The grids' attack, damage and
 * battle rating columns are stored and have no reader here.
 *
 * @param {{type: string, veteran?: boolean, loadout?: string|null}} spec
 * @returns {{key: string, type: string, veteran: boolean, loadout: string|null, mounted: boolean, crewed: boolean,
 *   ac: {rider: number|null, mount: number|null}|null, move: number|null,
 *   hd: {rider: string|null, mount: string|null}|null, hp: {rider: number|null, mount: number|null}|null,
 *   save: string|null, saveClass: string|null, level: number|null, morale: number|null, wage: number|null,
 *   note: string|null}|null}
 */
export function troopRow({ type, veteran = false, loadout = "A" } = {}) {
  if (!type) return null;
  const rows = rowsOf(veteran ? "humanTroopsVeteran" : "humanTroops").filter((r) => r.type === type);
  const letter = loadout === null || loadout === undefined ? "A" : String(loadout).toUpperCase();
  const row = rows.find((r) => (r.loadout ?? null) === letter) ?? (rows.length === 1 && (rows[0].loadout ?? null) === null ? rows[0] : null);
  if (!row) return null;
  const mounted = row.mounted === true;
  const cell = (v, parse) => (mounted ? pairOf(v, parse) : v === null || v === undefined || v === "" ? null : { rider: parse(String(v)), mount: null });
  const ac = cell(row.ac, asNumber);
  const hd = cell(row.hd, asText);
  const hp = cell(row.hp, asNumber);
  const save = asText(row.save);
  const code = save?.match(/^([A-Za-z]+)\s*(\d+)$/);
  return {
    key: String(row.key ?? ""),
    type,
    veteran: !!veteran,
    loadout: row.loadout ?? null,
    mounted,
    crewed: row.crewed === true,
    ac,
    move: figure(row.move),
    hd,
    hp,
    save,
    saveClass: code ? code[1].toUpperCase() : null,
    level: code ? Number(code[2]) : null,
    morale: figure(row.morale),
    wage: figure(row.wage),
    note: asText(row.note),
  };
}

/**
 * Every stored row of the regular or the veteran grid as `troopRow` reads it, in
 * table order, the crewed rows included; empty where the table is not imported.
 * @param {{veteran?: boolean}} [opts]
 * @returns {NonNullable<ReturnType<typeof troopRow>>[]}
 */
export function troopRows({ veteran = false } = {}) {
  return rowsOf(veteran ? "humanTroopsVeteran" : "humanTroops")
    .map((r) => troopRow({ type: r.type, veteran, loadout: r.loadout ?? null }))
    .filter(Boolean);
}

/** The cookbook id of the kit bundle minted for one stored troop row (`row.key`), so the import that mints it and the hire that gives it meet on the row. */
export const troopKitRef = (rowKey) => `def.kit.human.${rowKey}`;

/** The variant key a hired human troop's kit suits (`suits.variants`), and the variant a stack with no generation stamp reads as when it records a troop type. */
export const HUMAN_VARIANT = "human";

/**
 * The troop key a kit suits and a hired stack reads as (`suits.troops`, the stack's service facts): the
 * troop type, with a veteran's under a prefix of its own so a regular stack is never offered a veteran's gear.
 */
export const troopKitKey = ({ type, veteran = false }) => (veteran ? `veteran.${type}` : String(type ?? ""));

/** The class a save cell's letter names; the Human Troops grids print one letter, and a letter not named here has no class. */
const SAVE_CLASS = Object.freeze({ F: "fighter" });

/** The class name a body of this row stands as, from its save cell, or null where the cell is blank or opens with a letter this table does not name. */
export const troopClassName = (row) => SAVE_CLASS[row?.saveClass] ?? null;

/**
 * The share of hired human mercenaries who may be veterans (RR 430), as a
 * fraction of one, or null where it is not imported or is not a share of the whole.
 */
export function veteranShare() {
  const pct = figure(optTable("wages", "veteranShare")?.share);
  return pct !== null && pct >= 0 && pct <= 100 ? pct / 100 : null;
}

/**
 * How many of `humans` hired human mercenaries may be veterans: the whole
 * number the share allows without passing it. Null where the share is not
 * imported or `humans` is not a count.
 */
export function veteranCeiling(humans) {
  const share = veteranShare();
  const count = figure(humans);
  if (share === null || count === null || count < 0) return null;
  return Math.floor(Math.round(count * share * 1e6) / 1e6);
}

/**
 * The three figures of an elite troop's wage addition, `{wageExtra, wageEvery,
 * wageMin}` (a step of regular wage, the gold each step adds, and the least
 * addition), from the Revised Rulebook's copy (RR 434), or null where it is not
 * imported. The beastman stacks read the same three keys from MM p. 55's copy.
 */
export function eliteFigures() {
  const t = optTable("wages", "eliteTroops");
  if (!t) return null;
  const out = { wageExtra: figure(t.wageExtra), wageEvery: figure(t.wageEvery), wageMin: figure(t.wageMin) };
  return Object.values(out).every((v) => v === null) ? null : out;
}

/**
 * The gold an elite troop's monthly wage rises by: `figures.wageExtra` for each
 * `figures.wageEvery` of the regular wage `base`, worked in proportion so a
 * wage between two steps takes a part of one, rounded as the book rounds every
 * figure (RR p. 10, a half to the even whole), and held at `figures.wageMin`.
 * Null where `base` or a figure is not a number or a step is not above zero.
 * @param {number} base the regular monthly wage
 * @param {{wageExtra?: number, wageEvery?: number, wageMin?: number}|null} figures
 * @returns {number|null}
 */
export function eliteAddition(base, figures) {
  const { wageExtra, wageEvery, wageMin } = figures ?? {};
  const b = figure(base);
  const extra = figure(wageExtra);
  const every = figure(wageEvery);
  const least = figure(wageMin);
  if (b === null || extra === null || every === null || least === null || !(every > 0)) return null;
  // The product first: a whole gold figure over a whole step is exact in floating point, so a half is seen as one.
  return Math.max(least, roundHalfEven((b * extra) / every));
}

/**
 * The elite marines (RR 316): `share`, the fraction of a coastal realm's
 * mercenaries that may be elite marines, and `wageExtra`, the gold a month they
 * cost beyond their type's. Either is null where unread; null where the table is not imported.
 * @returns {{share: number|null, wageExtra: number|null}|null}
 */
export function eliteMarines() {
  const t = optTable("wages", "eliteMarines");
  if (!t) return null;
  const pct = figure(t.share);
  return { share: pct !== null && pct >= 0 && pct <= 100 ? pct / 100 : null, wageExtra: figure(t.wageExtra) };
}

/**
 * The gear every mercenary carries beyond his type's loadout (RR 169), as
 * `{all, cavalry, missile}`: each a list of gear names as printed, an item that
 * leads with a count keeping it, or null where that list is
 * unread. Null where the table is not imported.
 */
export function commonGear() {
  const t = optTable("wages", "commonGear");
  if (!t) return null;
  const list = (v) => (Array.isArray(v) && v.length ? v.map(String) : null);
  return { all: list(t.all), cavalry: list(t.cavalry), missile: list(t.missile) };
}

/**
 * The Manual of Arms figures (RR 114): `lightRanks` and `heavyRanks`, the ranks
 * that train the light and the heavy types; `capacity`, the troops one marshal
 * trains at once; and `inspection`, `{turns, per, bonus, lasts, unit}`: an
 * inspection takes `turns` turns for each `per` troops, grants `bonus` to
 * morale, and lasts `lasts` of `unit` ("day"). Any figure unread is null;
 * null where the table is not imported.
 * @returns {{lightRanks: number|null, heavyRanks: number|null, capacity: number|null,
 *   inspection: {turns: number|null, per: number|null, bonus: number|null, lasts: number|null, unit: string|null}}|null}
 */
export function manualOfArms() {
  const t = optTable("wages", "manualOfArms");
  if (!t) return null;
  return {
    lightRanks: figure(t.lightRanks),
    heavyRanks: figure(t.heavyRanks),
    capacity: figure(t.capacity),
    inspection: {
      turns: figure(t.inspectTurns),
      per: figure(t.inspectPer),
      bonus: figure(t.inspectBonus),
      lasts: figure(t.inspectLasts),
      unit: asText(t.inspectUnit),
    },
  };
}

/**
 * The troop types a marshal can train (RR 114), in table order, or null where
 * the ranks that open the light and the heavy tiers are not both imported. The
 * page opens types in steps: the light tier (its ranks) trains light infantry
 * and slingers, and with a mounted skill light cavalry, and with a missile skill
 * crossbowmen, bowmen and longbowmen, and horse archers where both bowmen and
 * light cavalry are open; the heavy tier (its ranks) trains heavy infantry, and
 * medium and heavy cavalry where heavy infantry and light cavalry are open, and
 * cataphract cavalry where bowmen and heavy cavalry are open. The page names no
 * other type.
 * @param {{ranks: number, riding?: boolean, missile?: boolean}} who ranks of Manual of Arms, Mounted Combat or Riding, and a missile fighting style or bow Weapon Focus
 * @returns {string[]|null}
 */
export function trainableTypes({ ranks, riding = false, missile = false } = {}) {
  const manual = manualOfArms();
  const light = manual?.lightRanks ?? null;
  const heavy = manual?.heavyRanks ?? null;
  const have = figure(ranks) ?? 0;
  if (light === null || heavy === null) return null;
  const open = new Set();
  if (have >= light) {
    open.add("lightInfantry");
    open.add("slinger");
    if (riding) open.add("lightCavalry");
    if (missile) ["crossbowman", "bowman", "longbowman"].forEach((t) => open.add(t));
    if (open.has("bowman") && open.has("lightCavalry")) open.add("horseArcher");
  }
  if (have >= heavy) {
    open.add("heavyInfantry");
    if (open.has("heavyInfantry") && open.has("lightCavalry")) {
      open.add("mediumCavalry");
      open.add("heavyCavalry");
    }
    if (open.has("bowman") && open.has("heavyCavalry")) open.add("cataphractCavalry");
  }
  const order = ["lightInfantry", "slinger", "bowman", "crossbowman", "longbowman", "lightCavalry", "horseArcher", "heavyInfantry", "mediumCavalry", "heavyCavalry", "cataphractCavalry"];
  return order.filter((t) => open.has(t));
}

/**
 * The fraction of a pool of conscripts that qualifies for a troop type (RR 431),
 * the human column over the pool the table is headed by, or null where either is
 * not imported or the type is not in the table.
 */
export function conscriptShare(type) {
  const row = rowsOf("conscriptShares").find((r) => r.type === type);
  const pool = figure(optTable("wages", "conscriptPool")?.pool);
  const qualifying = figure(row?.human);
  return qualifying === null || pool === null || !(pool > 0) ? null : qualifying / pool;
}

/**
 * The time and cost to train conscripts into a troop type (RR 431), per troop:
 * `time` as `{value, unit}` (the table's own unit, "month"), and `training` and
 * `equipment` in gold. Any figure unread is null; null where the table is not
 * imported or holds no row for the type.
 * @param {string} type
 * @returns {{time: {value: number, unit: string}|null, training: number|null, equipment: number|null}|null}
 */
export function troopTraining(type) {
  const row = rowsOf("troopTraining").find((r) => r.type === type);
  if (!row) return null;
  const span = String(row.time ?? "").match(/(\d+(?:\.\d+)?)\s*([a-z]+)/i);
  const unit = span?.[2].toLowerCase().replace(/s$/, "");
  return {
    time: span && figure(span[1]) !== null ? { value: Number(span[1]), unit } : null,
    training: figure(row.training),
    equipment: figure(row.equipment),
  };
}

/** The page a troop table or figure was read from (`humanTroops`, `humanTroopsVeteran`, `veteranShare`, `eliteTroops`, `eliteMarines`, `commonGear`, `manualOfArms`, `conscriptShares`, `troopTraining`); null where none is recorded. */
export function troopCite(tableId) {
  return optTable("wages", tableId) ? optCite("wages", tableId) : null;
}
