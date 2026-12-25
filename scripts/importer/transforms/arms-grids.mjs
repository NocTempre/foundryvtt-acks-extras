// @ts-check
/**
 * Stage 2 transform: the magic-item tables' arms grids (which axe, which sword) from the rows the table press stored,
 * and the link each item row states to them. It opens no book and matches no word: a row that names an arm by its
 * bonuses alone is stated by position in the extraction map (`table-extractions-magic-items.mjs`, `withArms`), which
 * `tools/importer/check-magic-item-tables.mjs` holds to the page's own words.
 */
import { clean, tiles } from "../treasure-binding.mjs";

/**
 * A raw row as the press stores it: `head1` and `head2` are the grid's header lines, `r<n>` its rows.
 * @typedef {{__missing?: boolean, label?: unknown, [column: string]: unknown}} RawRow
 */
/** @typedef {Record<string, RawRow | undefined>} RawGrid */
/** @typedef {{min: number, max: number}} Range */
/** @typedef {{grid?: string, kind?: string | boolean, name?: boolean}} ArmsLink */
/** @typedef {{arms?: ArmsLink, sub?: Band[], [field: string]: unknown}} Band */

/** The books whose arms grids this transform reads. */
export const BOOKS = Object.freeze({ jj: true, tt: true });

/** The setting-appropriate arms grids and the raw table each is read from. */
export const ARMS_RAW_KEYS = Object.freeze({
  armsArmor: "armorTypeRaw",
  armsAmmo: "ammoTypeRaw",
  armsAxe: "axeTypeRaw",
  armsBludgeon: "bludgeonTypeRaw",
  armsBow: "bowTypeRaw",
  armsSpear: "spearTypeRaw",
  armsSword: "swordTypeRaw",
  armsOther: "otherTypeRaw",
});

/** The number of setting columns every arms grid prints. */
export const SETTING_COLUMNS = 7;

/** The setting columns' keys, `s1` to `s7`. */
const SETTINGS = Array.from({ length: SETTING_COLUMNS }, (_, i) => `s${i + 1}`);

/** The id of the Tome's weapon-kind list: the die that says which kind of weapon a generic weapon row stands for. */
export const ARMS_KIND_ID = "weaponKinds.bands";

/**
 * A band cell's text as the page prints it ("a-b" or "n"); null for a dash or nothing.
 * @param {unknown} cell
 * @returns {Range | null}
 */
export function bandOf(cell) {
  const { a, b = a } = /^(?<a>\d+)(?:\s*[-–—]\s*(?<b>\d+))?$/u.exec(clean(cell) ?? "")?.groups ?? {};
  return a ? { min: Number(a), max: Number(b) } : null;
}

/**
 * One arms grid as `{s1..s7: [{min, max, type}]}`: for each setting column, the bands of the die that pick each type,
 * in order. Null unless every column tiles from 1.
 * @param {RawGrid | null | undefined} raw
 */
export function assembleArms(raw) {
  const rows = Object.entries(raw ?? {}).flatMap(([key, row]) => {
    const type = /^r\d+$/u.test(key) && row && !row.__missing ? clean(row.label) : null;
    return row && type ? [{ row, type }] : [];
  });
  if (!rows.length) return null;
  /** @type {Record<string, (Range & {type: string})[]>} */
  const out = {};
  for (const setting of SETTINGS) {
    const bands = rows
      .flatMap(({ row, type }) => {
        const range = bandOf(row[setting]);
        return range ? [{ ...range, type }] : [];
      })
      .sort((a, b) => a.min - b.min);
    if (!tiles(bands)) return null;
    out[setting] = bands;
  }
  return out;
}

/**
 * The setting names the arms grids' two header lines print, `{s1..s7: "name"}`; null when none was read.
 * @param {Record<string, RawGrid | undefined>} [raw] the document's raw tables, by raw key
 */
export function assembleSettings(raw = {}) {
  for (const key of Object.values(ARMS_RAW_KEYS)) {
    const { head1, head2 } = raw[key] ?? {};
    if (!head1 || !head2 || head1.__missing || head2.__missing) continue;
    /** @type {Record<string, string>} */
    const out = {};
    for (const setting of SETTINGS) {
      const name = clean([head1[setting], head2[setting]].join(" "));
      if (name) out[setting] = name;
    }
    if (Object.keys(out).length) return out;
  }
  return null;
}

/**
 * Each arms grid's caption as its two header lines print it, by grid id. A grid whose first header line was not read is
 * left out.
 * @param {Record<string, RawGrid | undefined>} [raw] the document's raw tables, by raw key
 */
export function armsCaptions(raw = {}) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [id, rawKey] of Object.entries(ARMS_RAW_KEYS)) {
    const { head1, head2 } = raw[rawKey] ?? {};
    const first = clean(head1?.label);
    if (first) out[id] = [first, clean(head2?.label)].filter(Boolean).join(" ");
  }
  return out;
}

/**
 * The bands with each `arms` its extraction states resolved: a grid's id where that grid's caption was read, the kind
 * list's where it stands, or `{name: true}` once every grid's caption was read. A band whose link does not resolve has none.
 * @param {Band[]} bands an item list's bands
 * @param {{captions: Record<string, string>, kind: string | null}} by `armsCaptions`, and the kind list's id where it stands
 * @returns {Band[]}
 */
export function armsBands(bands, { captions, kind }) {
  const allRead = Object.keys(ARMS_RAW_KEYS).every((id) => captions[id]);
  const resolved = (/** @type {ArmsLink | undefined} */ arms) => {
    if (arms?.grid) return captions[arms.grid] ? { grid: arms.grid } : null;
    if (arms?.kind) return kind ? { kind } : null;
    return arms?.name && allRead ? { name: true } : null;
  };
  return bands.map(({ arms, ...band }) => {
    const to = resolved(arms);
    return { ...band, ...(band.sub ? { sub: armsBands(band.sub, { captions, kind }) } : {}), ...(to ? { arms: to } : {}) };
  });
}
