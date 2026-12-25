// @ts-check
/**
 * The vagaries of recruitment, of war and of battle (JJ 111-117), from the
 * staging records of the `vagaries` document: a row for each entry of a page's
 * d100, editable and open to rows a Judge adds, the diseases of an army, and
 * the figures the results are carried out by. The rolls, names and sentences
 * are the page's; `does` says which of the module's results an entry is.
 */
import { slug } from "../../lib/vocab.mjs";

/** The document the tables join. */
export const VAGARIES_DOC_ID = "vagaries";

/** @type {Readonly<Record<string, string>>} */
const SOURCES = Object.freeze({ recruitment: "recruitmentGrid", war: "warGrid", battle: "battleGrid" });

/** The diseases that take an army (JJ 114). */
const DISEASE_SOURCE = "diseaseGrid";

/** The passages the figures of the results are read from. */
const FIGURE_SOURCES = Object.freeze(["recruitmentSaid", "warSaid", "campSaid", "marchSaid", "foraySaid", "meleeSaid"]);

/** @type {Readonly<Record<string, readonly string[]>>} What each entry does, in the order its page lists them. */
const DOES = Object.freeze({
  recruitment: ["warDeclared", "resignation", "treachery", "biddingWar", "weakRecruits", "casualty", "brigands", "commerce", "profiteers", "quiet", "tribute", "commerce", "foreignLegion", "soldierOfFortune", "stoutRecruits", "surplus", "mercenaries", "boldCaptain", "alliance"],
  war: ["disease", "defection", "desertion", "spyLost", "campFollowers", "falseGuides", "casualty", "brigands", "supplyShort", "profiteers", "siegeTrain", "badWeather", "illOmen", "quiet", "goodOmen", "goodWeather", "magazine", "legend", "supplyBoon", "peasants", "lord", "guides", "ministers", "spyFound", "mercenaries", "foeDefection", "plans"],
  battle: ["ambush", "standards", "mud", "bombardment", "traps", "quiet", "culmination", "debris", "sharpDebris", "heavyDebris", "deserters", "fire", "fog", "height", "marauders", "monsters", "piles", "foeRelief", "ownRelief", "bodies", "arrows"],
});

/** @type {Readonly<Record<string, Readonly<Record<string, string>>>>} The same by the name of the entry's row. */
const BY_PLACE = Object.freeze(Object.fromEntries(Object.entries(DOES).map(([id, does]) => [id, Object.fromEntries(does.map((one, i) => [`entry${i + 1}`, one]))])));

/** @type {Readonly<Record<string, string>>} The units a sickness is timed in. */
const UNITS = Object.freeze({ day: "day", days: "day", week: "week", weeks: "week" });

/** @type {Readonly<Record<string, number>>} Words a passage says a factor with. */
const FACTORS = Object.freeze({ halved: 1 / 2, double: 2, doubled: 2, twice: 2, tripled: 3, thrice: 3 });

/** The passage that says what the two commerce entries do to a market. */
const COMMERCE_SOURCE = "commerceProse";

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [VAGARIES_DOC_ID]: { recruitment: [SOURCES["recruitment"], COMMERCE_SOURCE], war: SOURCES["war"], battle: SOURCES["battle"], diseases: DISEASE_SOURCE, figures: [...FIGURE_SOURCES] } });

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
 * @param {string} does which result it is
 * @param {object} [shift] what it does to a market's class
 */
function entry(row, does, shift = {}) {
  const [min, max = min] = String(row["label"] ?? "").match(/\d+/gu) ?? [];
  const words = String(row["words"] ?? "").trim();
  const colon = words.indexOf(":");
  if (min === undefined || colon < 1) return [];
  const name = words.slice(0, colon).trim();
  return [{ id: `${slug(name)}-${Number(min)}`, name, min: Number(min), max: Number(max), text: words.slice(colon + 1).trim(), does, ...shift }];
}

/**
 * One disease: its band, what it adds to the save, how long the sick are down, and how short of the save kills.
 * @param {Cells} row
 */
function disease(row) {
  const [min, max = min] = String(row["label"] ?? "").match(/\d+/gu) ?? [];
  const name = String(row["name"] ?? "").trim();
  const [count = "", unit = ""] = String(row["lasts"] ?? "").trim().toLowerCase().split(" ", 2);
  if (min === undefined || !name) return [];
  // A margin is printed with a plus; the row without one kills on the die's lowest face alone.
  const [short] = String(row["dies"] ?? "").match(/\d+(?=\+)/gu) ?? [];
  return [{ id: slug(name), name, min: Number(min), max: Number(max), bonus: Number(String(row["bonus"] ?? "0").replace("+", "")) || 0, lasts: count, unit: UNITS[unit] ?? "", ...(short === undefined ? {} : { diesBy: Number(short) }) }];
}

/**
 * A figure as a tool counts with it: a factor or a fraction said in words is a number, dice and whole numbers stay.
 * @param {[string, unknown]} figure
 * @returns {[string, unknown]}
 */
function counted([key, value]) {
  if (typeof value !== "string") return [key, value];
  const [over, under] = value.split("/").map(Number);
  if (over !== undefined && under) return [key, Math.round((over / under) * 100)];
  return [key, FACTORS[value.toLowerCase()] ?? value.replaceAll(/\s+/gu, "")];
}

/**
 * Every figure the passages stated, as one record.
 * @param {Record<string, unknown>} raw
 * @returns {Record<string, unknown>}
 */
const figuresOf = (raw) => /** @type {Record<string, unknown>} */ (Object.fromEntries(FIGURE_SOURCES.flatMap((id) => Object.entries(/** @type {Record<string, unknown> | undefined} */ (raw[id]) ?? {})).map(counted)));

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Record<string, unknown>} [raw]
 * @returns {Record<string, object>}
 */
export function assembleVagaries(raw = {}) {
  const drawn = Object.entries(SOURCES).flatMap(([id, from]) => {
    const prose = id === "recruitment" ? /** @type {Cells | undefined} */ (raw[COMMERCE_SOURCE]) : {};
    const rows = Object.entries(/** @type {Record<string, Cells> | undefined} */ (raw[from]) ?? {}).flatMap(([key, row]) => entry(row, BY_PLACE[id]?.[key] ?? "", shiftOf(key, prose)));
    return rows.length > 0 ? [/** @type {[string, object]} */ ([id, { rows }])] : [];
  });
  const diseases = Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[DISEASE_SOURCE]) ?? {}).flatMap(disease);
  const figures = figuresOf(raw);
  /** @type {[string, object][]} */
  const held = [
    ...drawn,
    ...(diseases.length > 0 ? [/** @type {[string, object]} */ (["diseases", { rows: diseases }])] : []),
    ...(Object.keys(figures).length > 0 ? [/** @type {[string, object]} */ (["figures", figures])] : []),
  ];
  return Object.fromEntries(held);
}
