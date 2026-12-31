/* global Item */
/**
 * Transform: the class-builder values the JJ's own tables do not hold. Reads
 * stored records only, never a page: the raw `acks.classBuilder` tables a
 * world imported from the HFH (the Eldritch Value and the spell progression it
 * runs on), the PC (the gnome and third people's ladders) and the JJ's
 * halfling ladder, which `table-extractions.mjs` names, and puts the derived
 * records the builder engine and the conversions read:
 *
 * - `tables.magicTypes.eldritch` and `.ceremonial`, beside the divine and arcane
 *   types `builder-binding.mjs` assembles. Each value carries its cost and, by
 *   what the page says of it, either its printed `slots` (the whole grid) or a
 *   `levelShare`: the grid printed at another value, read at a share of the
 *   class level with the rounding the page words for that value
 *   (`builder-logic.mjs` `shareLevel`). A share of the level is a lookup in the
 *   grid at a lower level, which scaling its slot counts would not give, so no
 *   `fraction` is set on one. A value whose figures did not read has none of
 *   these, and derivePlan names the gap (`missingMagicFraction`).
 * - the races `gnome`, `halfling` and `people3` (`extraRaces`), in the shape
 *   `assembleBuilderTables` gives its own, and the race Items written from them.
 *
 * Nothing here is a stand-in: a raw table the world does not hold leaves its
 * output out.
 */
import { MODULE_ID } from "../constants.mjs";
import { createDoc, ensureItemFolder, importedItemFor, importedItemsByName } from "../importing.mjs";
import { assembleBuilderTables, BUILDER_DOC_ID, gridToRows, PRODUCES as BUILDER_PRODUCES } from "../builder-binding.mjs";
import { assembledDoc } from "../produces.mjs";
import { arcanePastWhole, budgetParts, limitRaces, powerTrades, raceFields, statedLadder, strongholds } from "./builder-parts.mjs";
import { titleCaseHeading } from "../printed-name.mjs";
import { countRepair, unrepaired } from "../refresh.mjs";
import { bookOfCite } from "../../lib/cites.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import * as services from "../../lib/services.mjs";
import { getLayer, PRIORITY } from "../../lib/tables.mjs";
import { wordOf } from "../../lib/words.mjs";
import { RACE_TYPE as RACE_ITEM_TYPE } from "../../classes/constants.mjs";

/**
 * The raw table keys the eldritch magic type reads, for the citation the assembled table carries.
 * @public
 */
export const PRODUCES = Object.freeze({
  [BUILDER_DOC_ID]: {
    magicTypes: [
      ...BUILDER_PRODUCES[BUILDER_DOC_ID].magicTypes,
      "eldritchRaw",
      "eldritchRounding",
      "eldritchSlots",
      "ceremonialRaw",
      "ceremonialRounding",
      "ceremonialSlots4",
      "ceremonialSlots2",
      "arcaneBoost",
    ],
    budget: [...BUILDER_PRODUCES[BUILDER_DOC_ID].budget, "categoryAccess", "strongholdPower", "halflingLimits"],
    powerTrades: "powerTradesRaw",
    strongholds: "strongholdsRaw",
  },
});

/**
 * The races this transform adds, in the builder's order after the JJ's four:
 * the key the raw tables carry (`<key>Raw`, `<key>Rules`). A ladder whose
 * rung 0 was not read goes by its word under `people` in the lang file.
 */
export const PEOPLES = Object.freeze(["gnome", "halfling", "people3", "catgirl"]);

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** The saves chassis the ceremonial type runs on (see `ceremonialMagicType`). */
const CEREMONIAL_SAVES_AS = "crusader";

/** The vulgar-fraction glyphs a share may be set in, as numerator and denominator. */
const FRACTION_GLYPHS = Object.freeze({ "½": [1, 2], "⅓": [1, 3], "⅔": [2, 3], "¼": [1, 4], "¾": [3, 4] });

/** The words a rounding sentence ends on, and the word that makes "up" a nearest-rounding. */
const ROUND_DIRECTIONS = Object.freeze({ up: "up", down: "down" });
const NEAREST_WORD = "greater";

/** The words that say a people's experience goes on doubling. */
const DOUBLING_WORDS = Object.freeze(["double", "doubles", "doubled", "doubling"]);

/** A fraction cell as printed ("1/3", "2/3", or a fraction glyph) → `{num, den}`; null for anything else. */
function shareParts(text) {
  const t = String(text ?? "").trim();
  if (FRACTION_GLYPHS[t]) return { num: FRACTION_GLYPHS[t][0], den: FRACTION_GLYPHS[t][1] };
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  return m && Number(m[1]) > 0 && Number(m[2]) > 0 ? { num: Number(m[1]), den: Number(m[2]) } : null;
}

/** A fraction cell as printed → its number; null for anything else. */
function shareOf(text) {
  const parts = shareParts(text);
  return parts ? parts.num / parts.den : null;
}

/**
 * A rounding sentence as the page words it ("rounded down", "round fractions of
 * a half or greater up") → `down`, `up` or `nearest`; null for a sentence that
 * ends on neither direction.
 */
export function roundingOf(phrase) {
  const words = String(phrase ?? "").toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);
  const mode = ROUND_DIRECTIONS[words.at(-1)];
  return mode === "up" && words.includes(NEAREST_WORD) ? "nearest" : (mode ?? null);
}

/**
 * The `levelShare` of a value that runs the grid printed at value `of` at a
 * share of the class level: the share's cell, the rounding sentence the page
 * words for the value and, where it says so, the level the rounding begins
 * after. Null unless the share and the rounding both read.
 */
function levelShareOf(cell, phrase, of, after) {
  const parts = shareParts(cell);
  const round = roundingOf(phrase);
  return parts && round ? { of, ...parts, round, ...(isNum(after) ? { after } : {}) } : null;
}

/**
 * The eldritch magic type from the raw HFH tables, or null without the value
 * ladder. The top rung prints no fraction and runs the whole progression
 * (share 1); a rung below it takes a `levelShare` of the top rung's grid when
 * its fraction and its paragraph's rounding both read; rung 0 grants none and
 * carries no share; a rung that should print a fraction and reads none keeps no
 * share. `savesAs` is blank: the page's saving throw progression is its own,
 * which is no chassis the engine knows.
 * @param {object} raw the world doc's raw tables (`eldritchRaw`, `eldritchRounding`, `eldritchSlots`)
 * @returns {{label: string, kind: string, repertoire: string, savesAs: string, progenitor: string,
 *   values: {value: number, cost: number|null, share?: number, fraction?: number, slots?: object[],
 *     levelShare?: {of: number, num: number, den: number, round: string, after?: number}}[]}|null}
 */
export function eldritchMagicType(raw) {
  if (!raw?.eldritchRaw) return null;
  const grid = gridToRows(raw.eldritchSlots);
  const rungs = Object.entries(raw.eldritchRaw).filter(([, r]) => r && !r.__missing);
  const top = Math.max(...rungs.map(([value]) => Number(value)));
  const values = rungs
    .map(([value, r]) => {
      const row = { value: Number(value), cost: isNum(r.cost) ? r.cost : null };
      if (row.value > 0) {
        const share = shareOf(r.share) ?? (row.value === top && r.share == null && r.grant ? 1 : null);
        if (share != null) row.share = share;
        if (share === 1) {
          row.fraction = 1;
          if (grid.length) row.slots = grid;
        } else {
          const rounding = raw.eldritchRounding ?? {};
          const levelShare = levelShareOf(r.share, rounding[`round${row.value}`], top, rounding[`after${row.value}`]);
          if (levelShare) row.levelShare = levelShare;
        }
      }
      return row;
    })
    .sort((a, b) => a.value - b.value);
  // The saves chassis is the page's own "eldritch progression", which is no
  // chassis the engine knows: left blank, so the engine names it.
  return { label: "Eldritch", kind: "vancian", repertoire: "", savesAs: "", progenitor: "", values };
}

/**
 * Where each Ceremonial value's progression comes from, by the class its row
 * names: a value whose class prints its own grid reads it from the raw table
 * keyed by that value; one that names the mage class takes the arcane type's
 * whole grid; the lowest names a share of another value's class, so it is a
 * `levelShare` of that value's grid (`SHARE_OF`). Only the ordinals are
 * stated here, and the share's own row must end on the class word of the value
 * it reads (`sameClass`).
 */
const CEREMONIAL_GRIDS = Object.freeze({ 4: "ceremonialSlots4", 2: "ceremonialSlots2" });
const CEREMONIAL_ARCANE_VALUE = 3;
const SHARE_OF = Object.freeze({ 1: 2 });

/** True when two value rows' words end on the same word: the class both name. */
const sameClass = (a, b) => {
  const last = (t) => String(t ?? "").trim().toLowerCase().split(/\s+/).at(-1);
  return Boolean(last(a?.grant)) && last(a.grant) === last(b?.grant);
};

/**
 * The ceremonial magic type from the raw HFH tables, or null without the value
 * ladder: per value its cost and where the page says its progression comes
 * from (`CEREMONIAL_GRIDS`, `CEREMONIAL_ARCANE_VALUE`, `SHARE_OF`). A value
 * whose grid, share or rounding did not read keeps its cost alone. Its saves
 * run on the chassis whose printed table the ceremonial classes' own tables
 * repeat (HFH pp. 40, 51 and 54 print the crusader's figures cell for cell);
 * the page names that progression by the class that prints it.
 * @param {object} raw the world doc's raw tables (`ceremonialRaw`, `ceremonialRounding`, `ceremonialSlots4`, `ceremonialSlots2`)
 * @param {{values?: object[]}|null} [arcane] the assembled arcane type, whose whole grid the mage rung takes
 */
export function ceremonialMagicType(raw, arcane = null) {
  if (!raw?.ceremonialRaw) return null;
  const rungs = Object.entries(raw.ceremonialRaw).filter(([, r]) => r && !r.__missing);
  const values = rungs
    .map(([value, r]) => {
      const row = { value: Number(value), cost: isNum(r.cost) ? r.cost : null };
      const own = CEREMONIAL_GRIDS[row.value] ? gridToRows(raw[CEREMONIAL_GRIDS[row.value]]) : [];
      const mage = row.value === CEREMONIAL_ARCANE_VALUE ? arcane?.values?.find((v) => v.fraction === 1)?.slots : null;
      const slots = own.length ? own : (mage ?? []);
      if (slots.length) row.slots = slots;
      const of = SHARE_OF[row.value];
      if (of && sameClass(r, raw.ceremonialRaw[of])) {
        const levelShare = levelShareOf(r.share, raw.ceremonialRounding?.[`round${row.value}`], of);
        if (levelShare) {
          row.share = levelShare.num / levelShare.den;
          row.levelShare = levelShare;
        }
      }
      return row;
    })
    .sort((x, y) => x.value - y.value);
  return { label: "Ceremonial", kind: "vancian", repertoire: "", savesAs: CEREMONIAL_SAVES_AS, progenitor: "", values };
}

/**
 * The races this transform adds, from the raw tables, keyed like
 * `assembleBuilderTables`' races. A people whose ladder is not in `raw` is
 * absent. The post-8th increments are the page's, by chassis, where it prints
 * them.
 * @param {object} raw the world doc's raw tables
 */
export function extraRaces(raw) {
  const races = {};
  for (const key of PEOPLES) {
    const ladder = raw?.[`${key}Raw`] ?? statedLadder(raw, key);
    if (!ladder) continue;
    const rules = raw[`${key}Rules`] ?? {};
    const values = Object.entries(ladder)
      .filter(([, r]) => r && !r.__missing)
      .map(([value, r]) => ({ value: Number(value), label: String(r.label ?? ""), xpCost: isNum(r.cost) ? r.cost : null, powerNames: [] }))
      .sort((a, b) => a.value - b.value);
    // The ladder prints its rung number after the name on every rung.
    const stem = (values.find((v) => v.value === 0)?.label ?? "").replace(/\s+\d+$/, "");
    races[key] = {
      key,
      name: titleCaseHeading(stem) || wordOf(`ACKS-IMPORTER.people.${key}`),
      values,
      minimumAttributes: [],
      stacksWith: "",
      hpPastLastDie: null,
      // A people whose sentence says its experience goes on doubling has no
      // flat increase to add.
      postEightDoubles: DOUBLING_WORDS.includes(String(rules.post8Mode ?? "").toLowerCase()),
      postEight: [
        ...(isNum(rules.post8Fighter) ? [{ chassis: "fighter", delta: rules.post8Fighter }] : []),
        ...(isNum(rules.post8CrusaderThief) ? [{ chassis: "crusaderThief", delta: rules.post8CrusaderThief }] : []),
        ...(isNum(rules.post8Decrease) ? [{ chassis: "", delta: -rules.post8Decrease }] : []),
      ],
    };
  }
  return races;
}

/**
 * Assemble the raw builder tables this world has read and store the engine's, in one write: `assembleBuilderTables`'s, with the eldritch and
 * ceremonial types beside its `magicTypes`. Writes the table store only: class pricing reads `budget` before any race or class exists.
 * @returns {Promise<{assembled: string[]}>}
 */
export async function assembleBuilderImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const made = /** @type {Record<string, unknown> & {budget?: object, magicTypes?: {arcane?: {values?: object[]}}}} */ (assembleBuilderTables(doc.tables));
  const added = { eldritch: eldritchMagicType(doc.tables), ceremonial: ceremonialMagicType(doc.tables, made.magicTypes?.arcane) };
  const read = Object.entries(added).filter(([, type]) => type);
  if (made.magicTypes) {
    const arcane = made.magicTypes.arcane;
    const past = arcane ? { arcane: { ...arcane, values: [...(arcane.values ?? []), ...arcanePastWhole(doc.tables)] } } : {};
    made.magicTypes = { ...made.magicTypes, ...past, ...Object.fromEntries(read) };
  }
  const budget = budgetParts(doc.tables);
  if (Object.keys(budget).length) made.budget = { ...made.budget, ...budget };
  for (const [key, rows] of Object.entries({ powerTrades: powerTrades(doc.tables), strongholds: strongholds(doc.tables) })) if (rows.length) made[key] = rows;
  delete made.races;
  const assembled = Object.keys(made);
  if (assembled.length) await svc.importDoc(assembledDoc(doc, made, { ...BUILDER_PRODUCES[BUILDER_DOC_ID], ...PRODUCES[BUILDER_DOC_ID] }), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled };
}

/**
 * Write the race Items of the peoples whose ladders the world holds, stamped
 * `def.race.<key>`, as `applyBuilderImport` writes the JJ's. A race held
 * already is written over in place and counted in `repair` (`repairTally`). A
 * people whose rules table was not read gets no post-8th fields, so an item
 * keeps its own. A JJ race whose page sets limits of its own takes them on the
 * Item `applyBuilderImport` wrote (`limitRaces`).
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{races: string[]}>}
 */
export async function applyExtraRaces({ repair = null } = {}) {
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  const report = { races: [] };
  if (!doc) return report;
  const byName = await importedItemsByName();
  for (const [key, race] of Object.entries(extraRaces(doc.tables))) {
    const cookbookId = `def.race.${race.key}`;
    const book = bookOfCite(doc.cites?.[`${race.key}Raw`]) ?? undefined;
    const cookbook = sourceStamp({ id: cookbookId, book }, { require: ["id"] });
    const system = {
      key: race.key,
      minimumAttributes: race.minimumAttributes,
      stacksWith: race.stacksWith,
      stackXpDiscount: null,
      hpPastLastDie: race.hpPastLastDie,
      ...(doc.tables[`${key}Rules`] ? { postEight: race.postEight, postEightDoubles: race.postEightDoubles } : {}),
      ...raceFields(/** @type {import("./builder-parts.mjs").RawTables} */ (doc.tables), race, byName),
    };
    const existing = await importedItemFor(cookbookId);
    if (existing) {
      await existing.update({ name: race.name, system, flags: { [MODULE_ID]: { cookbook } } });
      if (repair && unrepaired(repair, existing)) countRepair(repair, {});
    } else {
      await createDoc(Item, {
        name: race.name,
        type: RACE_ITEM_TYPE,
        folder: (await ensureItemFolder(cookbookId, book))?.id ?? null,
        system,
        flags: { [MODULE_ID]: { cookbook } },
      });
    }
    report.races.push(race.key);
  }
  await limitRaces(doc.tables, importedItemFor);
  return report;
}
