// @ts-check
/**
 * A city incident read off a table a Judge set: over the street, or linked from
 * a row of the map's own list.
 */
import { faultText, stepRows, walkChoice } from "../lib/table-rows.mjs";
import { rowText } from "../lib/table-walk.mjs";
import { escape as esc } from "../lib/util.mjs";
import { encounterFacts } from "./encounter-use.mjs";

/** @typedef {{entry: string | null, dice: unknown[], steps?: ReturnType<typeof stepRows>, fault?: string, results?: unknown[]}} Incident `fault` says why no incident is named; `results` are the rows it ended on */

/**
 * A table read to its end by the rows its holder assigned, shaped as an incident.
 * @param {string} uuid
 * @param {string} source
 * @param {string} [rows] as `writeSaved` writes them
 * @param {import("../lib/table-walk.mjs").Facts} [facts] what the rows go by
 */
async function drawIncident(uuid, source, rows = "", facts = encounterFacts()) {
  const { table, steps, leaves, fault } = await walkChoice({ uuid, rows, noRoll: false }, facts);
  const text = leaves.map(rowText).filter(Boolean).join("; ");
  const total = steps.at(-1)?.total ?? null;
  return {
    roll: total, total, afterDark: 0, entry: text || null, matched: Boolean(text),
    dice: steps.map(({ roll }) => roll).filter(Boolean), source, table: table?.name ?? "",
    steps: steps.length > 1 || fault ? stepRows(steps, facts) : [], fault: fault ? faultText(fault) : "", results: /** @type {unknown[]} */ (leaves),
  };
}

/**
 * The incident of a zone's or a district's own list, with the place its zone names.
 * @param {{tableUuid: string, source: string, rows?: string, placeUuid?: string, facts?: import("../lib/table-walk.mjs").Facts}} candidate
 */
export async function drawCandidate({ tableUuid, source, rows, placeUuid, facts }) {
  const drawn = await drawIncident(tableUuid, source, rows, facts);
  return placeUuid ? { ...drawn, place: placeUuid } : drawn;
}

/** Every die an incident was read with. */
export const diceOf = (/** @type {Incident} */ { dice }) => dice;

/**
 * An incident of a list read by range, read on where its row leads to another table.
 * @template {Incident & {total: number}} T
 * @param {T} read
 * @param {{min: number, max: number, link?: string | null}[]} rows
 * @returns {Promise<T>}
 */
export async function readOn(read, rows) {
  const link = rows.find(({ min, max }) => read.total >= min && read.total <= max)?.link;
  if (!link) return read;
  if (!link.includes("RollTable.")) return { ...read, results: [{ documentUuid: link }] };
  const { entry, dice, steps, fault, results } = await drawIncident(link, "");
  return { ...read, dice: [...read.dice, ...dice], entry: [read.entry, entry].filter(Boolean).join(": "), steps, fault, results };
}

/** The card's lines for the tables an incident was read through, and why it stopped where it did. */
export const walkLines = (/** @type {Incident} */ { steps = [], fault = "" }) =>
  [...steps.map(({ name, detail, total, outcome }) => `${name}, ${detail}: ${total} → ${outcome}`), fault].filter(Boolean).map((line) => esc(line));
