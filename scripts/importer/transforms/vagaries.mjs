// @ts-check
/**
 * The vagaries of recruitment and of war (JJ 111-113), from the staging records
 * of the `vagaries` document: a row for each entry of the page's d100, editable
 * and open to rows a Judge adds. The rolls, names and sentences are the page's.
 */
import { slug } from "../../lib/vocab.mjs";

/** The document the tables join. */
export const VAGARIES_DOC_ID = "vagaries";

/** @type {Readonly<Record<string, string>>} */
const SOURCES = Object.freeze({ recruitment: "recruitmentGrid", war: "warGrid" });

/** The passage that says what the two commerce entries do to a market. */
const COMMERCE_SOURCE = "commerceProse";

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [VAGARIES_DOC_ID]: { recruitment: [SOURCES["recruitment"], COMMERCE_SOURCE], war: SOURCES["war"] } });

/** @typedef {Record<string, string | number | null | undefined>} Cells */

/** The two entries of the recruitment table that move a market's class, by their place on the page, and the way each moves it. */
const COMMERCE = Object.freeze({ entry8: { read: "smaller", way: -1 }, entry12: { read: "larger", way: 1 } });

/**
 * What an entry does to a market's class: how many classes larger (a minus is smaller) and the dice of its months.
 * @param {string} key
 * @param {Cells} [prose]
 */
function shiftOf(key, prose = {}) {
  const { read, way } = /** @type {Record<string, {read: string, way: number}>} */ (COMMERCE)[key] ?? {};
  const steps = prose[`${read}Steps`];
  const months = prose[`${read}Months`];
  return typeof steps === "number" && way && months ? { classSteps: steps * way, classMonths: String(months) } : {};
}

/**
 * One entry: its band of the die, its name, and the sentence after the colon.
 * @param {Cells} row
 * @param {object} [shift] what it does to a market's class
 */
function entry(row, shift = {}) {
  const [min, max = min] = String(row["label"] ?? "").match(/\d+/gu) ?? [];
  const words = String(row["words"] ?? "").trim();
  const colon = words.indexOf(":");
  if (min === undefined || colon < 1) return [];
  const name = words.slice(0, colon).trim();
  return [{ id: `${slug(name)}-${Number(min)}`, name, min: Number(min), max: Number(max), text: words.slice(colon + 1).trim(), ...shift }];
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Record<string, unknown>} [raw]
 * @returns {Record<string, object>}
 */
export function assembleVagaries(raw = {}) {
  return Object.fromEntries(Object.entries(SOURCES).flatMap(([id, from]) => {
    const prose = id === "recruitment" ? /** @type {Cells | undefined} */ (raw[COMMERCE_SOURCE]) : {};
    const rows = Object.entries(/** @type {Record<string, Cells> | undefined} */ (raw[from]) ?? {}).flatMap(([key, row]) => entry(row, shiftOf(key, prose)));
    return rows.length > 0 ? [[id, { rows }]] : [];
  }));
}
