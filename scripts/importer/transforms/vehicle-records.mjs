/**
 * Stage 2 transform: a vehicle table's node, from the staging records the entry
 * press puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it
 * opens no book and matches no word. It carries the read of `importVehicles`
 * (`importing/equipment.mjs`), which takes it through `pressedNode`
 * (`importing/entry-import.mjs`); `bindVehicleRow` builds the actor from each
 * row's `facts`.
 *
 * `nodeOf` folds `facts` onto every row of the node's grids: a land row's
 * (`landFacts`) or a sea row's (`seaFacts`), by the entry's `meta.kindOfVehicle`.
 * A figure is read from its cell by its characters. A land row's crew is read
 * where the entry's `crewCells` states it (`text-spans.mjs`, `readCrewCell`),
 * one record per row in grid order, and no word of the cell is matched; a row
 * whose record does not hold has no crew and a blank note (`noteBlank`) names it.
 * A land row's `built` is how it is carried and the cover it gives (`vehicle-build.mjs`).
 */
import { noteBlank } from "../blank-reads.mjs";
import { cookbookEntry } from "../importing/state.mjs";
import { buildsOf } from "../vehicle-build.mjs";
import { nodeOfPress } from "./records.mjs";
import { crewCellText, readCrewCell } from "../text-spans.mjs";

/** The cookbook ids this transform stands for: the land and the sea vehicle tables. */
export const ENTRIES = new Set(["def.vehicle.landTable", "def.vehicle.seaTable"]);

const isFigureChar = (ch) => (ch >= "0" && ch <= "9") || ch === ".";

/**
 * A slash-separated cell's numbers ("A/B" → [A, B]; "A" → [A]), each read from
 * its digits and decimal points alone. A segment carrying no digit yields
 * nothing rather than zero: an absent cell is absent.
 */
const pairOf = (cell) =>
  String(cell ?? "")
    .split("/")
    .map((segment) => [...segment].filter(isFigureChar).join(""))
    .filter((figure) => figure !== "")
    .map(Number)
    .filter((n) => Number.isFinite(n));

/** The first number of a cell, or null where it holds none. */
const firstOf = (cell) => pairOf(cell)[0] ?? null;

/** A numeric cell as a number, or null where it is not one. */
const countOf = (cell) => (Number.isFinite(Number(cell)) ? Number(cell) : null);

/**
 * A printed label presented: a comma at a line break loses its following space,
 * and a small-capital first letter extracts lowercase.
 */
const presented = (label) =>
  String(label ?? "")
    .replaceAll(/\s*,\s*/g, ", ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .replace(/^[a-z]/, (c) => c.toUpperCase());

/** Whether a cell's figure stands in brackets: its first and last characters are the pair. */
const bracketed = (cell) => cell.length >= 2 && cell.startsWith("(") && cell.endsWith(")");

/**
 * What a land row states, for `bindVehicleRow`: its presented name, the cargo
 * and movement figures of its cells (a slashed pair is normal then heavy), whether
 * the cargo stands in brackets, its crew counts (null where its record does not
 * hold), and its armour class and structural hit points.
 * @param {object} row a staged grid row (`label`, `cells`)
 * @param {object|undefined} crew the row's record of the entry's `crewCells`
 * @returns {{kind: "land", name: string, cargo: number[], speeds: number[], trades: boolean, crew: ({driver?: number, warriors?: number, passengers?: number}|null), ac: number|null, shp: number|null}}
 */
export function landFacts(row, crew) {
  const cells = row?.cells ?? {};
  return {
    kind: "land",
    name: presented(row?.label),
    cargo: pairOf(cells.cargo),
    speeds: pairOf(cells.movement),
    trades: bracketed(String(cells.cargo ?? "").trim()),
    crew: readCrewCell(crew, crewCellText(cells.crew)),
    ac: countOf(cells.ac),
    shp: countOf(cells.shp),
  };
}

/** The sea table's speed columns, in the order a vessel's `speeds` carries them. */
const SEA_SPEEDS = Object.freeze(["oarSprint", "oarCruise", "oarSlow", "sail", "voyageOar", "voyageSail"]);

/**
 * What a sea row states, for `bindVehicleRow`: its presented name (the land
 * table's, then Title Case after a comma), the three crew columns, the speed
 * columns it holds a figure for, its cargo, armour class and structural hit
 * points.
 * @param {object} row a staged grid row (`label`, `cells`)
 * @returns {{kind: "sea", name: string, sailors: number|null, rowers: number|null, marines: number|null, speeds: object, cargo: number|null, ac: number|null, shp: number|null}}
 */
export function seaFacts(row) {
  const cells = row?.cells ?? {};
  const speeds = {};
  for (const key of SEA_SPEEDS) {
    const n = firstOf(cells[key]);
    if (n !== null) speeds[key] = n;
  }
  return {
    kind: "sea",
    name: presented(row?.label).replaceAll(/, ([a-z])/g, (_m, c) => `, ${c.toUpperCase()}`),
    sailors: firstOf(cells.sailors),
    rowers: firstOf(cells.rowers),
    marines: firstOf(cells.marines),
    speeds,
    cargo: firstOf(cells.cargo),
    ac: countOf(cells.ac),
    shp: firstOf(cells.shp),
  };
}

/**
 * One table entry's node, as `importVehicles` reads an executed one, with `facts`
 * on every row of its grids; null where the press read nothing. The press's own
 * rows are copied, never changed.
 * @param {{records: object[], reason: string|null, misses: number}} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export function nodeOf(press, id) {
  const node = nodeOfPress(press, id);
  if (!node?.fields?.grids) return node;
  const entry = cookbookEntry(id)?.entry;
  const sea = entry?.meta?.kindOfVehicle === "sea";
  const blank = [];
  const builds = buildsOf(id);
  const grids = Object.fromEntries(
    Object.entries(node.fields.grids).map(([key, grid]) => [
      key,
      {
        ...grid,
        rows: (grid?.rows ?? []).map((row, /** @type {number} */ i) => {
          if (sea) return { ...row, facts: seaFacts(row) };
          const facts = landFacts(row, entry?.crewCells?.rows?.[i]);
          if (!facts.crew) blank.push(i);
          return { ...row, facts: { ...facts, built: builds[i] } };
        }),
      },
    ]),
  );
  if (blank.length) noteBlank(id, `the crew of row(s) ${blank.join(", ")} did not read at the stated positions, left blank`);
  return { ...node, fields: { ...node.fields, grids } };
}

/** Whether the entry `id` is listed in `ENTRIES`. */
export const serves = (id) => ENTRIES.has(id);
