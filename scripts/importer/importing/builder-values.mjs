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
 *   types `builder-binding.mjs` assembles. Eldritch carries per value its cost
 *   and the `share` of the class level its progression runs at; `fraction` (derivePlan's scale on a
 *   slot grid) and `slots` are set on the value whose progression is the whole
 *   grid and nowhere else: a share of the level is a lookup in the grid at a
 *   lower level, which scaling its slot counts would not give, so a value
 *   below it leaves derivePlan to name the gap (`missingMagicFraction`).
 * - the races `gnome`, `halfling` and `people3` (`extraRaces`), in the shape
 *   `assembleBuilderTables` gives its own, and the race Items written from them.
 *
 * Nothing here is a stand-in: a raw table the world does not hold leaves its
 * output out.
 */
import { MODULE_ID } from "../constants.mjs";
import { createDoc, ensureItemFolder, importedItemFor } from "../importing.mjs";
import { BUILDER_DOC_ID, gridToRows, PRODUCES as BUILDER_PRODUCES } from "../builder-binding.mjs";
import { assembledDoc } from "../produces.mjs";
import { titleCaseHeading } from "../printed-name.mjs";
import { countRepair, unrepaired } from "../refresh.mjs";
import { REGISTRY } from "../books.mjs";
import * as services from "../../lib/services.mjs";
import { getLayer, PRIORITY } from "../../lib/tables.mjs";
import { RACE_TYPE as RACE_ITEM_TYPE } from "../../classes/constants.mjs";

/** The raw table keys the eldritch magic type reads, for the citation the assembled table carries. */
export const PRODUCES = Object.freeze({
  [BUILDER_DOC_ID]: { magicTypes: [...BUILDER_PRODUCES[BUILDER_DOC_ID].magicTypes, "eldritchRaw", "eldritchSlots", "ceremonialRaw"] },
});

/**
 * The races this transform adds, in the builder's order after the JJ's four:
 * the key the raw tables carry (`<key>Raw`, `<key>Rules`) and the name a
 * ladder whose rung 0 was not read goes by.
 */
export const PEOPLES = Object.freeze([
  { key: "gnome", fallback: "Gnome" },
  { key: "halfling", fallback: "Halfling" },
  { key: "people3", fallback: "People 3" },
]);

/** The registry id of the book a table's citation (`"PC p.88"`) names, or "" when it names none. */
function bookOfCite(cite) {
  const text = String(cite ?? "");
  const short = text.slice(0, Math.max(0, text.indexOf(" ")));
  return Object.entries(REGISTRY).find(([, b]) => b.short === short)?.[0] ?? "";
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** A fraction cell as printed ("1/3", "2/3", or the single half glyph) → its number; null for anything else. */
function shareOf(text) {
  const t = String(text ?? "").trim();
  if (t === "½") return 0.5;
  const m = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
}

/**
 * The eldritch magic type from the raw HFH tables, or null without the value
 * ladder. The top rung prints no fraction and runs the whole progression
 * (share 1); rung 0 grants none and carries no share; a rung that should
 * print a fraction and reads none keeps no share.
 * @param {object} raw the world doc's raw tables (`eldritchRaw`, `eldritchSlots`)
 * @returns {{label: string, kind: string, repertoire: string, savesAs: string, progenitor: string,
 *   values: {value: number, cost: number|null, share?: number, fraction?: number, slots?: object[]}[]}|null}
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
 * The ceremonial magic type from the raw HFH table, or null without it: per
 * value its cost alone. The page names a class of the book as each value's
 * progression, which this table does not carry, so derivePlan has no fraction
 * or grid for it and names the gap.
 * @param {object} raw the world doc's raw tables (`ceremonialRaw`)
 */
export function ceremonialMagicType(raw) {
  if (!raw?.ceremonialRaw) return null;
  const values = Object.entries(raw.ceremonialRaw)
    .filter(([, r]) => r && !r.__missing)
    .map(([value, r]) => ({ value: Number(value), cost: isNum(r.cost) ? r.cost : null }))
    .sort((a, b) => a.value - b.value);
  return { label: "Ceremonial", kind: "vancian", repertoire: "", savesAs: "", progenitor: "", values };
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
  for (const { key, fallback } of PEOPLES) {
    const ladder = raw?.[`${key}Raw`];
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
      name: titleCaseHeading(stem) || fallback,
      values,
      minimumAttributes: [],
      stacksWith: "",
      hpPastLastDie: null,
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
 * Add the eldritch magic type to the world's assembled builder tables. Runs
 * after `assembleBuilderImport`, which rebuilds `magicTypes` without it. Writes
 * the table store only.
 * @returns {Promise<{assembled: string[]}>}
 */
export async function assembleExtraBuilderImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  const added = { eldritch: eldritchMagicType(doc?.tables), ceremonial: ceremonialMagicType(doc?.tables) };
  const keys = Object.keys(added).filter((k) => added[k]);
  if (!svc || !doc || !keys.length || !doc.tables?.magicTypes) return { assembled: [] };
  const magicTypes = { ...doc.tables.magicTypes, ...Object.fromEntries(keys.map((k) => [k, added[k]])) };
  await svc.importDoc(assembledDoc(doc, { magicTypes }, PRODUCES[BUILDER_DOC_ID]), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: keys.map((k) => `magicTypes.${k}`) };
}

/**
 * Write the race Items of the peoples whose ladders the world holds, stamped
 * `def.race.<key>`, as `applyBuilderImport` writes the JJ's. A race held
 * already is written over in place and counted in `repair` (`repairTally`).
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{races: string[]}>}
 */
export async function applyExtraRaces({ repair = null } = {}) {
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  const report = { races: [] };
  if (!doc) return report;
  for (const race of Object.values(extraRaces(doc.tables))) {
    const cookbookId = `def.race.${race.key}`;
    const system = {
      key: race.key,
      source: { book: bookOfCite(doc.cites?.[`${race.key}Raw`]), ref: cookbookId },
      minimumAttributes: race.minimumAttributes,
      stacksWith: race.stacksWith,
      stackXpDiscount: null,
      hpPastLastDie: race.hpPastLastDie,
      postEight: race.postEight,
      values: race.values.map((rung) => ({ value: rung.value, label: rung.label, xpCost: rung.xpCost, maxLevel: null, powers: [], note: "" })),
    };
    const existing = await importedItemFor(cookbookId);
    if (existing) {
      await existing.update({ name: race.name, system });
      if (repair && unrepaired(repair, existing)) countRepair(repair, {});
    } else {
      await createDoc(Item, {
        name: race.name,
        type: RACE_ITEM_TYPE,
        folder: (await ensureItemFolder(cookbookId))?.id ?? null,
        system,
        flags: { [MODULE_ID]: { cookbook: { id: cookbookId } } },
      });
    }
    report.races.push(race.key);
  }
  return report;
}
