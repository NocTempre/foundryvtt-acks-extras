/** Follower rules (RR 334-337): what the follower roll reads from the import; null where not imported. */
import { optCite } from "./tables.mjs";
import { bandDie, bracketRow, optTable } from "../../lib/tables.mjs";

/** The class level at which followers begin to arrive (RR 334); null where not imported. */
export function arrivalLevel() {
  const level = optTable("followers", "arrivalLevel")?.level;
  return Number.isInteger(level) && level > 0 ? level : null;
}

/** The page the arrival level was read from; null where none is recorded. */
export function arrivalLevelCite() {
  return optCite("followers", "arrivalLevel");
}

/** The page the troop type tables were read from; null where none is recorded. */
export function troopTablesCite() {
  return optCite("followers", "troopTypeTables");
}

/** The number of troops that make one platoon (RR 335); null where not imported. */
export function platoonSize() {
  const troops = optTable("followers", "platoonSize")?.troops;
  return Number.isInteger(troops) && troops > 0 ? troops : null;
}

/** The page the platoon size was read from; null where none is recorded. */
export function platoonSizeCite() {
  return optCite("followers", "platoonSize");
}

/** How many troop type rolls `troops` call for, one per platoon or fraction; null while the platoon size is unread. */
export function platoonCount(troops) {
  const size = platoonSize();
  if (size == null) return null;
  return Number.isFinite(troops) && troops > 0 ? Math.ceil(troops / size) : 0;
}

/** True where the four tables the follower roll reads beside the arrival level are imported. */
export function followerTablesImported() {
  return Boolean(optTable("followers", "followersByClass")
    && optTable("followers", "troopTypeTables")
    && optTable("followers", "companionLevel")
    && optTable("followers", "followerLoyalty"));
}

/**
 * What stands between a seat and the follower roll. A Player is blocked by an
 * unmet arrival level or a missing stronghold and hears the first; a Judge
 * hears every one that applies and proceeds.
 *
 * @param {{isGM: boolean, level: number, arrival: number, hasStronghold: boolean}} facts
 * @returns {{block: boolean, warn: Array<"levelGate"|"strongholdMissing">}} `warn`: the notice keys to raise, in order
 */
export function followerGate({ isGM, level, arrival, hasStronghold }) {
  const warn = [];
  if (level < arrival) warn.push("levelGate");
  if (!hasStronghold) warn.push("strongholdMissing");
  if (isGM) return { block: false, warn };
  return { block: warn.length > 0, warn: warn.slice(0, 1) };
}

/** A level a table printed: a whole number of zero or more, else null. */
export function knownLevel(level) {
  return Number.isInteger(level) && level >= 0 ? level : null;
}

/** True where a class row grants troops, the only grant a troop type is rolled for. */
export function grantsTroops(row) {
  return (row?.grants ?? []).some((grant) => grant?.kind === "troops");
}

/**
 * The troop tables the dialog offers, in the order the import read them: every
 * table with its imported heading, falling back to its id where a Judge's
 * override carries no heading.
 *
 * @param {{tables?: Record<string, unknown>, labels?: Record<string, string>}|null} troopTypes the `troopTypeTables` table
 * @returns {Array<{id: string, label: string}>}
 */
export function troopTableOptions(troopTypes) {
  const labels = troopTypes?.labels ?? {};
  return Object.keys(troopTypes?.tables ?? {}).map((id) => ({ id, label: String(labels[id] ?? id) }));
}

/**
 * What the troop table select stands on for a class row: its first linked
 * table the import read, else no table; and disabled, on no table, where the
 * row grants no troops.
 *
 * @param {object|null} row a `followersByClass` row
 * @param {Array<{id: string}>} options `troopTableOptions`
 * @returns {{selected: string, disabled: boolean}} `selected` is "" for no type rolled
 */
export function troopTableChoice(row, options) {
  if (!grantsTroops(row)) return { selected: "", disabled: true };
  const linked = (row.troopTables ?? []).find((id) => options.some((o) => o.id === id));
  return { selected: linked ?? "", disabled: false };
}

/**
 * The troop table values a seat may pick for a class row. A Judge takes any
 * table the import read, or none. A Player takes one of the row's own linked
 * tables, or none only where the row links none: the select blocks a Player
 * and leaves the Judge free.
 *
 * @param {object|null} row a `followersByClass` row
 * @param {Array<{id: string}>} options `troopTableOptions`
 * @param {boolean} isGM
 * @returns {Set<string>} option values, "" for no type rolled
 */
export function troopTablesOpen(row, options, isGM) {
  if (!grantsTroops(row)) return new Set([""]);
  if (isGM) return new Set(["", ...options.map((o) => o.id)]);
  const linked = (row.troopTables ?? []).filter((id) => options.some((o) => o.id === id));
  return new Set(linked.length ? linked : [""]);
}

/**
 * One roll on a troop table, with the die its own bands reach; null where the
 * table is not imported or its bands reach none.
 * @param {string} tableId
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<{die: string, total: number, type: string}|null>}
 */
export async function rollTroopType(tableId, throwOne) {
  const { tables = {} } = /** @type {{tables?: Record<string, {type?: string}[]>}} */ (optTable("followers", "troopTypeTables") ?? {});
  const rows = tables[tableId];
  const die = bandDie(rows);
  if (!rows || !die) return null;
  const total = await throwOne(die);
  return { die, total, type: bracketRow(rows, total)?.type ?? "?" };
}

/**
 * The kind of troops that follow a leader of a class (RR 334), one roll on the
 * first table the class links; null where nothing is imported.
 * @param {string} className as the sheet spells it
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<string|null>}
 */
export async function platoonAnswer(className, throwOne) {
  const { rows = [] } = /** @type {{rows?: {class?: unknown}[]}} */ (optTable("followers", "followersByClass") ?? {});
  const name = className.toLowerCase();
  const row = rows.find((r) => name.includes(String(r.class).toLowerCase())) ?? rows.find(grantsTroops);
  const { selected } = troopTableChoice(row ?? null, troopTableOptions(optTable("followers", "troopTypeTables")));
  return selected ? (await rollTroopType(selected, throwOne))?.type ?? null : null;
}
