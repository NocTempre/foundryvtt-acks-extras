/* global game, Item */
/**
 * Class-builder binding: raw `acks.classBuilder` extractions → the assembled
 * shape the classes builder engine consumes, plus the two world writes that
 * make the Ready-for-Play examples work after import — race Items
 * (`RACE_TYPE`, stamped `def.race.<key>`) and builder state on the matching
 * class documents.
 *
 * The assembly functions are pure (Node tests run them against the reference
 * PDFs); only the appliers at the bottom touch Foundry. Every number here is
 * already world data, read from the seat's own book by the table import.
 */
import { cookbookContentFile, createDoc, ensureItemFolder, importedDocs, importedItemFor, importedItemsByName, refForPrintedName } from "./importing.mjs";
import { MODULE_ID } from "./constants.mjs";
import { foldLabel, printKey, titleCaseHeading } from "./printed-name.mjs";
import { countRepair, unrepaired } from "./refresh.mjs";
import { decides, editKey, heldEdit, readKey } from "./held-edits.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { assembledDoc } from "./produces.mjs";
import { bookOfCite } from "./books.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { CLASS_TYPE, RACE_TYPE as RACE_ITEM_TYPE } from "../classes/constants.mjs";

/** The class-builder ruledata document: the races, builds and armour limits come from it. */
export const BUILDER_DOC_ID = "acks.classBuilder";

/**
 * The engine tables this binding assembles, each with the raw table(s) it is
 * read from: the producer list `tools/validate-producers.mjs` checks readers
 * against, and the map `assembledDoc` cites the assembled tables by.
 */
export const PRODUCES = Object.freeze({
  [BUILDER_DOC_ID]: {
    budget: ["basePoints", "savesRule", "smoothing", "xpRules", "hpPastLastDie", "racialCaps", "proficiencyCount", "tradeoffPenalty"],
    hd: "hdRaw",
    fighting: "fightingRaw",
    thievery: "thieveryRaw",
    magicTypes: [
      "divineRaw", "divineSlots1", "divineSlots2", "divineSlots3", "divineSlots4",
      "arcaneRaw", "arcaneSlots1", "arcaneSlots2", "arcaneSlots3", "arcaneSlots4",
      "arcaneDelayed1", "arcaneDelayed2", "arcaneDelayed3", "savesRule",
    ],
    tradeoffs: "tradeoffsRaw",
  },
});

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const int = (s) => {
  const m = String(s ?? "").match(/-?\d[\d,]*/);
  return m ? parseInt(m[0].replace(/,/g, ""), 10) : null;
};

/** "+2 per 3 levels" → { step: 2, every: 3 }; "none"/blank → null. */
export function parseProgression(text) {
  const m = String(text ?? "").match(/\+?\s*(\d+)\s*per\s*(\d+)/i);
  return m ? { step: Number(m[1]), every: Number(m[2]) } : null;
}

/** "1 per level" → full; "1 per 2 levels" → half; "none" → none. */
export function parseCleaves(text) {
  const t = String(text ?? "").toLowerCase();
  if (/per\s*2/.test(t)) return "half";
  if (/per\s*level/.test(t)) return "full";
  if (/none/.test(t)) return "none";
  return "";
}

/** "150% Power" → 1.5; "no …" → 0; unparsable → null. */
export function parseFraction(text) {
  const t = String(text ?? "");
  const m = t.match(/(\d+)\s*%/);
  if (m) return Number(m[1]) / 100;
  if (/no\s/i.test(t) || /none/i.test(t)) return 0;
  return null;
}

/** A raw slot grid ({"1": {s1..casterLevel}, …}) → ordered slot rows. */
export function gridToRows(grid) {
  return Object.entries(grid ?? {})
    .filter(([, row]) => row && !row.__missing)
    .map(([level, row]) => ({
      atLevel: Number(level),
      s1: row.s1 ?? null,
      s2: row.s2 ?? null,
      s3: row.s3 ?? null,
      s4: row.s4 ?? null,
      s5: row.s5 ?? null,
      s6: row.s6 ?? null,
      casterLevel: row.casterLevel ?? null,
    }))
    .sort((a, b) => a.atLevel - b.atLevel);
}

/** The mapping sentence's `<chassis> for <category>` pairs → {category: chassis} (JJ p. 297). */
export function parseSavesMap(text) {
  const out = {};
  for (const m of String(text ?? "").matchAll(/\b(fighter|thief|crusader|mage)\s+for\s+(\w+)/gi)) {
    out[m[2].toLowerCase()] = m[1].toLowerCase();
  }
  return out;
}

/** The precedence sentence's comma-and-"then" list of categories → an ordered array of category keys (JJ p. 297). */
export const parseSavesPrecedence = (text) =>
  String(text ?? "")
    .split(/,|\bthen\b/i)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z]+$/.test(s));

/** The printed style beside a fighting value, when it names a chassis. */
const chassisOfStyle = (style) => {
  const m = String(style ?? "").toLowerCase().match(/mage|crusader|thief|fighter/);
  return m ? m[0] : "";
};

/**
 * The races the builder reads, in JJ ch. 12's order, each with the name it
 * goes by when its ladder's value-0 label was not read. Every one reads its
 * tables under its own key: `<key>Raw` (the ladder), `<key>Powers` (the
 * value-0 powers), `<key>Rules` (post-8 increments, stacking, floors).
 */
const RACES = [
  { key: "dwarf", fallback: "Dwarf" },
  { key: "elf", fallback: "Elf" },
  { key: "people1", fallback: "People 1" },
  { key: "people2", fallback: "People 2" },
];

/** The attribute keys a race's floor may name, as `raceRequirements.<race><Attr>` or `<race>Rules.<attr>`. */
const FLOOR_ATTRS = ["str", "int", "wis", "dex", "con", "cha"];

/**
 * Assemble the engine-shaped tables from the raw extractions. Missing raw
 * tables simply leave their assembled key absent — the extras engine names
 * every gap itself.
 */
export function assembleBuilderTables(raw) {
  const out = {};

  // --- budget ---
  const budget = {};
  if (isNum(raw.basePoints?.basePoints)) budget.basePoints = raw.basePoints.basePoints;
  if (raw.savesRule?.precedence) budget.savesPrecedence = parseSavesPrecedence(raw.savesRule.precedence);
  if (isNum(raw.smoothing?.level) && isNum(raw.smoothing?.nearest)) budget.smoothing = { level: raw.smoothing.level, nearest: raw.smoothing.nearest };
  if (raw.xpRules && [raw.xpRules.crusaderThief, raw.xpRules.fighter, raw.xpRules.mage].every(isNum)) {
    budget.postEight = { crusaderThief: raw.xpRules.crusaderThief, fighter: raw.xpRules.fighter, mage: raw.xpRules.mage };
  }
  // The level those increments start after is a separate read: missing it
  // costs `xpFlatAfter`, never the increments.
  if (isNum(raw.xpRules?.afterLevel)) budget.xpFlatAfter = raw.xpRules.afterLevel;
  // The hit-point rates past the last die level pair the chassis differently
  // from the post-8th XP increments above, so the two cannot share keys; the
  // printed pairing is kept and the consumer expands it. All-or-nothing: both
  // rates come from one sentence, so a half-read is a broken read. The level
  // they begin after is a separate read: missing it costs the dice cells,
  // never the rates, and missing a rate never costs it.
  // See docs/importer/DECISIONS.md, "A printed floor and a printed rate are read, not shipped (2026-08-29)".
  const hp = {};
  if ([raw.hpPastLastDie?.crusaderMage, raw.hpPastLastDie?.fighterThief].every(isNum)) {
    hp.crusaderMage = raw.hpPastLastDie.crusaderMage;
    hp.fighterThief = raw.hpPastLastDie.fighterThief;
  }
  if (isNum(raw.hpPastLastDie?.afterLevel)) hp.afterLevel = raw.hpPastLastDie.afterLevel;
  if (Object.keys(hp).length) budget.hpPastLastDie = hp;
  // The rows' keys are ordinals; a row's build-point total is the integer its
  // label read, so a row whose label did not read is dropped and its total is
  // answered by no row.
  if (raw.racialCaps) {
    budget.racialCaps = Object.values(raw.racialCaps)
      .filter((r) => r && !r.__missing && isNum(r.label) && isNum(r.maxLevel))
      .map((r) => ({ points: r.label, maxLevel: r.maxLevel }))
      .sort((a, b) => a.points - b.points);
  }
  // A human class's maximum level: JJ 297 prints the class list's proficiency
  // count as a total less the maximum level, and the count a typical class ends
  // up with. The cap exists only when both integers were read and the
  // difference is a level. See docs/classes/DECISIONS.md, "a human class's maximum level is the proficiency count's difference".
  if (isNum(raw.proficiencyCount?.total) && isNum(raw.proficiencyCount?.typical) && raw.proficiencyCount.total - raw.proficiencyCount.typical >= 1) {
    budget.humanMaxLevel = raw.proficiencyCount.total - raw.proficiencyCount.typical;
  }
  if (isNum(raw.tradeoffPenalty?.perPower)) budget.tradeInXp = raw.tradeoffPenalty.perPower;
  if (Object.keys(budget).length) out.budget = budget;

  // --- hd ---
  if (raw.hdRaw) {
    out.hd = Object.entries(raw.hdRaw)
      .filter(([, r]) => r && !r.__missing)
      .map(([value, r]) => ({
        value: Number(value),
        die: String(r.die ?? "").replace(/[()\s]/g, ""),
        mortalWounds: r.mortalWounds ?? 0,
        cost: r.cost ?? null,
      }))
      .sort((a, b) => a.value - b.value);
  }

  // --- fighting ---
  if (raw.fightingRaw) {
    out.fighting = Object.entries(raw.fightingRaw)
      .filter(([, r]) => r && !r.__missing)
      .map(([key, r]) => ({
        value: parseInt(key, 10),
        sub: key.replace(/^\d+/, ""),
        label: String(r.style ?? "").replace(/[()]/g, ""),
        cost: r.cost ?? null,
        attackAs: chassisOfStyle(r.style),
        attack: parseProgression(r.attack),
        damage: parseProgression(r.damage),
        cleaves: parseCleaves(r.cleaves),
        styles: r.styles ?? null,
        weapons: String(r.weapons ?? ""),
        armor: String(r.armor ?? ""),
      }))
      .sort((a, b) => a.value - b.value || a.sub.localeCompare(b.sub));
  }

  // --- thievery ---
  if (raw.thieveryRaw) {
    out.thievery = Object.entries(raw.thieveryRaw)
      .filter(([, r]) => r && !r.__missing)
      .map(([value, r]) => ({ value: Number(value), skills: int(r.skills) ?? 0, cost: r.cost ?? null }))
      .sort((a, b) => a.value - b.value);
  }

  // --- magicTypes: divine + arcane, printed grids attached per value ---
  const savesMap = parseSavesMap(raw.savesRule?.mapping);
  const magicType = (label, key, valuesRaw, slotsByValue, delayedByValue) => {
    if (!valuesRaw) return null;
    const values = Object.entries(valuesRaw)
      .filter(([, r]) => r && !r.__missing)
      .map(([value, r]) => {
        const row = { value: Number(value), cost: r.cost ?? null, fraction: parseFraction(r.power) };
        const slots = slotsByValue?.[row.value];
        if (slots?.length) row.slots = slots;
        const delayed = delayedByValue?.[row.value];
        if (delayed?.length) row.delayedSlots = delayed;
        return row;
      })
      .sort((a, b) => a.value - b.value);
    return { label, kind: "vancian", repertoire: "", savesAs: savesMap[key] ?? "", progenitor: savesMap[key] ?? "", values };
  };
  const magicTypes = {};
  const divine = magicType("Divine", "divine", raw.divineRaw, {
    1: gridToRows(raw.divineSlots1),
    2: gridToRows(raw.divineSlots2),
    3: gridToRows(raw.divineSlots3),
    4: gridToRows(raw.divineSlots4),
  });
  if (divine) magicTypes.divine = divine;
  const arcane = magicType(
    "Arcane",
    "arcane",
    raw.arcaneRaw,
    { 1: gridToRows(raw.arcaneSlots1), 2: gridToRows(raw.arcaneSlots2), 3: gridToRows(raw.arcaneSlots3), 4: gridToRows(raw.arcaneSlots4) },
    { 1: gridToRows(raw.arcaneDelayed1), 2: gridToRows(raw.arcaneDelayed2), 3: gridToRows(raw.arcaneDelayed3) },
  );
  if (arcane) magicTypes.arcane = arcane;
  if (Object.keys(magicTypes).length) out.magicTypes = magicTypes;

  // --- tradeoffs ---
  if (raw.tradeoffsRaw) {
    const per = isNum(budget.tradeInXp) ? budget.tradeInXp : null;
    const minFighting = isNum(raw.tradeoffPenalty?.minFighting) ? raw.tradeoffPenalty.minFighting : null;
    out.tradeoffs = Object.entries(raw.tradeoffsRaw)
      .filter(([, r]) => r && !r.__missing)
      .map(([key, r]) => {
        // A benefit the page did not yield stays null: no power is counted and
        // no cost is derived from it.
        const powersGained = int(r.benefit) ?? null;
        const weapon = key.startsWith("weapons.");
        return {
          key,
          label: key
            .replace(/^armor\./, "Armour: ")
            .replace(/^weapons\./, "Weapons: ")
            .replace(/^style\./, "Style: ")
            .replace(/^damage\./, "Damage: ")
            .replace(/([a-z])([A-Z])/g, "$1 → $2"),
          powersGained,
          // Only weapon narrowing carries the printed penalty, and only from a
          // minimum fighting value. With the penalty, that value or the row's
          // benefit unread the row is unpriced (null): it charges at no
          // fighting value.
          xpDelta: !weapon ? 0 : isNum(per) && isNum(powersGained) && isNum(minFighting) ? per * powersGained : null,
          xpDeltaMinFighting: !weapon ? 0 : minFighting,
        };
      });
  }

  // --- races ---
  const races = {};
  for (const { key, fallback } of RACES) {
    const ladder = raw[`${key}Raw`];
    if (!ladder) continue;
    const rules = raw[`${key}Rules`] ?? {};
    // The value-0 rung grants the race's base powers: the run-in labels its
    // page prints under the ladder, as the reader's book spells them.
    const powerNames = (raw[`${key}Powers`]?.powers ?? []).map((p) => p.label).filter(Boolean);
    const values = Object.entries(ladder)
      .filter(([, r]) => r && !r.__missing)
      .map(([value, r]) => ({
        value: Number(value),
        label: String(r.label ?? ""),
        xpCost: r.cost ?? null,
        powerNames: Number(value) === 0 ? powerNames : [],
      }))
      .sort((a, b) => a.value - b.value);
    const floorOf = (attr) => raw.raceRequirements?.[`${key}${attr[0].toUpperCase()}${attr.slice(1)}`] ?? rules[attr];
    const stacksWith = rules.stacksWithArcane ? "arcane" : "";
    races[key] = {
      key,
      // What the race is called is its value-0 rung's label, read off the page.
      name: titleCaseHeading(values.find((v) => v.value === 0)?.label ?? "") || fallback,
      values,
      minimumAttributes: FLOOR_ATTRS.filter((a) => isNum(floorOf(a))).map((attr) => ({ attr, min: floorOf(attr) })),
      stacksWith,
      ...(stacksWith ? { stackXpDiscount: rules.arcaneDiscount ?? null } : {}),
      hpPastLastDie: rules.hpPastLastDie ?? null,
      postEight: [
        ...(isNum(rules.post8) ? [{ chassis: "", delta: rules.post8 }] : []),
        ...(isNum(rules.post8Fighter) ? [{ chassis: "fighter", delta: rules.post8Fighter }] : []),
        ...(isNum(rules.post8CrusaderThief) ? [{ chassis: "crusaderThief", delta: rules.post8CrusaderThief }] : []),
      ],
    };
  }
  if (Object.keys(races).length) out.races = races;

  return out;
}

/** A word as a regex alternative matches it literally. */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first word of a label, folded: how a build paragraph names a race in front of its value. */
const firstWord = (label) => foldLabel(String(label ?? "").trim().split(/\s+/u)[0]);

/**
 * The class a build paragraph's run-in label names, among `classes`
 * (`[{id, name, hash, race}]`): the one whose name folds to the label, else
 * the one whose name op's locator is the label's `printKey` — the class a
 * register row withholds the name of. Null when none answers.
 */
export function matchBuildClass(label, classes) {
  const fold = foldLabel(label);
  const key = printKey(label);
  return (classes ?? []).find((c) => fold && foldLabel(c.name) === fold) ?? (classes ?? []).find((c) => key && c.hash === key) ?? null;
}

/**
 * The words a build paragraph names a race by, folded, each mapped to the
 * race's key: the first word of the race's value-0 label, and the first word
 * of every build label whose class belongs to an assembled race — the page
 * can call a race by its ladder's word or by its classes' adjective.
 * @param {object} races the assembled races, by key
 * @param {{label: string, race?: string|null}[]} [built] build labels with the race of the class each matched
 * @returns {Record<string, string>}
 */
export function buildRaceWords(races, built = []) {
  const words = {};
  for (const race of Object.values(races ?? {})) {
    const word = firstWord(race.values?.find((v) => v.value === 0)?.label);
    if (word) words[word] = race.key;
  }
  for (const { label, race } of built) {
    const word = firstWord(label);
    if (word && race && races?.[race] && !words[word]) words[word] = race;
  }
  return words;
}

/**
 * Parse one Ready-for-Play build paragraph into builder state. Allocation
 * tokens are read before the first "yield": past it the paragraph explains
 * what the allocation grants, and its value phrases are not purchases.
 * Superscript runs interleave ("capped th at 10 level"), so no parse assumes
 * adjacency.
 * @param {string} window the paragraph's text
 * @param {{raceWords?: Record<string, string>}} [opts] folded word → race key (`buildRaceWords`)
 */
export function parseBuild(window, { raceWords = {} } = {}) {
  const text = String(window ?? "").toLowerCase();
  const yields = text.search(/\byields?\b/);
  const allocation = yields >= 0 ? text.slice(0, yields) : text;

  const out = { magic: [], notes: text.trim() };
  const seen = new Set();
  const raceAlt = Object.keys(raceWords).map(escapeRe).join("|");
  const token = new RegExp(`\\b(hd|hit dice|fighting|thievery|thief|divine|arcane${raceAlt ? `|${raceAlt}` : ""})\\s+(?:value\\s+)?(\\d)([ab])?\\b`, "g");
  for (const m of allocation.matchAll(token)) {
    const cat = m[1] === "hit dice" ? "hd" : m[1] === "thief" ? "thievery" : m[1];
    if (seen.has(cat)) continue;
    seen.add(cat);
    const value = Number(m[2]);
    if (cat === "hd") out.hdValue = value;
    else if (cat === "fighting") out.fighting = { value, sub: m[3] ?? "" };
    else if (cat === "thievery") out.thievery = value;
    else if (raceWords[cat]) out.race = { key: raceWords[cat], value };
    else out.magic.push({ type: cat, value });
  }
  const xp = text.match(/yields an? ([\d,]+)\s*xp cost/);
  if (xp) out.xp = int(xp[1]);
  const finalXp = text.match(/final xp cost of ([\d,]+)/);
  if (finalXp) out.finalXp = int(finalXp[1]);
  const saves = text.match(/with (\w+) attack and saving throws/);
  if (saves) out.savesAs = saves[1];
  const cap = text.match(/capped[^.]*?\b(\d+)\b[^.]*?level/);
  if (cap) out.cap = Number(cap[1]);
  return out;
}

/**
 * The class `system.builder` fields one parsed build paragraph sets. A build
 * that names no race stores the racial value -1, no racial category; one that
 * names a race stores that race's value.
 */
export function builderUpdate(parsed) {
  return {
    "system.builder.enabled": true,
    "system.builder.hdValue": parsed.hdValue ?? 0,
    "system.builder.fighting.value": parsed.fighting?.value ?? 0,
    "system.builder.fighting.sub": parsed.fighting?.sub ?? "",
    "system.builder.thievery.value": parsed.thievery ?? 0,
    "system.builder.magic": parsed.magic,
    "system.builder.race.value": parsed.race?.value ?? -1,
    // The paragraph's prose names the trade-offs; kept whole so the Judge
    // elects them by hand.
    "system.builder.notes": parsed.notes,
  };
}

/** The key, under the class document's `cookbook.read` flag, of the stamp of what a build wrote into its builder leaves and race link. */
const BUILDER_STAMP = "builder";

/** The value at a dotted path of a plain object, or undefined. */
const valueAt = (node, path) =>
  path.split(".").reduce((n, key) => (n !== null && typeof n === "object" ? n[key] : undefined), node);

/** A figure a schema leaves blank in a field the page did not name. */
const isBlank = (v) =>
  v === undefined || v === null || v === "" || v === false || v === 0
  || (Array.isArray(v) && v.every(isBlank))
  || (!!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(isBlank));

/**
 * Whether a stored figure is still what was written. The model fills the
 * fields a write leaves out (a magic row gains `label` and `delayed`), so a
 * stored row holds what was written when it carries every written field as
 * written and only blanks beyond them; a list holds it row for row.
 */
function holds(stored, wrote) {
  if (Array.isArray(wrote)) return Array.isArray(stored) && stored.length === wrote.length && wrote.every((row, i) => holds(stored[i], row));
  if (wrote && typeof wrote === "object") {
    return !!stored && typeof stored === "object" && !Array.isArray(stored)
      && Object.keys(wrote).every((k) => holds(stored[k], wrote[k]))
      && Object.keys(stored).every((k) => k in wrote || isBlank(stored[k]));
  }
  return stored === wrote;
}

/**
 * Which of a class build's leaf writes a Judge's edit stops. A leaf is held
 * when the document holds a value that is neither what the page gives now nor
 * what the build last wrote for it (`stamp`), and no decision takes it; a leaf
 * with no stamp entry, or one the document does not hold yet, is written. Pure,
 * so it runs without Foundry.
 *
 * @param {object} stored the class document's data (`toObject()`)
 * @param {Object<string, unknown>} update the flat dotted update the build would write
 * @param {Object<string, unknown>|undefined} stamp what the build last wrote, by `readKey` of each leaf's path
 * @param {{force?: boolean, decision?: Parameters<typeof decides>[0], uuid?: string, name?: string, cite?: string}} [opts]
 *   `force` writes every leaf; `decision` answers per `editKey(uuid, path)`
 * @returns {{update: Object<string, unknown>, stamp: Object<string, unknown>, edits: ReturnType<typeof heldEdit>[]}}
 *   `update` the leaves to write; `stamp` what the document should record
 *   after the write (the page's value for a leaf written, the old record for one held);
 *   `edits` the leaves held
 */
export function heldBuilderLeaves(stored, update, stamp, { force = false, decision = null, uuid = "", name = "", cite = "" } = {}) {
  const out = {};
  const next = {};
  const edits = [];
  for (const [path, page] of Object.entries(update)) {
    const key = readKey(path);
    const current = valueAt(stored, path);
    const stamped = !!stamp && Object.hasOwn(stamp, key);
    const edited = current !== undefined && !holds(current, page) && stamped && !holds(current, stamp[key]);
    if (edited && !force && decides(decision, editKey(uuid, path)) !== "take") {
      edits.push(heldEdit({ uuid, name, path, current, page, cite }));
      next[key] = structuredClone(stamp[key]);
    } else {
      out[path] = page;
      next[key] = structuredClone(page);
    }
  }
  return { update: out, stamp: next, edits };
}

/* ------------------------------------------------------------------ */
/*  Foundry appliers                                                   */
/* ------------------------------------------------------------------ */

/**
 * Resolve an ability by printed name to its cookbook-or-uuid ref. An imported
 * item answering to that exact name wins; failing that the name goes through
 * the `powerSource` register, since a rung prints a short name where the
 * definition carries the full one.
 *
 * A register hit is returned even with nothing imported: a `def.*` id is a ref
 * in its own right. Only a name the register cannot place stays unresolved,
 * which is what the rung's note carries.
 *
 * @param byName lower-cased name → imported item, from `importedItemsByName()`,
 *   passed in so a run reads it once.
 */
function abilityRefByName(name, byName) {
  const item = byName.get(String(name).toLowerCase());
  if (item?.type === "ability") return item.flags?.[MODULE_ID]?.cookbook?.id ?? `uuid:${item.uuid}`;
  return refForPrintedName(name);
}

/**
 * Assemble the imported raw tables and merge the engine-shaped tables into
 * the same ruledata doc. Writes the table store only, never a world document:
 * class pricing reads the result (`budget`) before any race or class exists.
 * @returns {Promise<{assembled: string[]}>}
 */
export async function assembleBuilderImport() {
  const svc = services.get("ruledata-import");
  const report = { assembled: [] };
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return report;
  const { races, ...engineTables } = assembleBuilderTables(doc.tables ?? {});
  if (Object.keys(engineTables).length) {
    await svc.importDoc(
      assembledDoc(doc, engineTables, PRODUCES[BUILDER_DOC_ID]),
      { priority: PRIORITY.WORLD, source: MODULE_ID },
    );
    report.assembled = Object.keys(engineTables);
  }
  return report;
}

/**
 * Materialize the races and stamp the builds from the imported builder tables.
 * Runs once the document holds the raw tables, after the abilities and classes
 * it points at exist. A race this world holds is written over in place
 * whenever it runs (its name and system fields); `repair`, a tally
 * (`repairTally`), counts each one. Writes world documents only; the
 * assembled engine tables are `assembleBuilderImport`'s.
 *
 * A class build writes the class's builder leaves and race link through
 * `heldBuilderLeaves`: a leaf a Judge changed since an earlier apply wrote it
 * is left standing and reported in `edits`. A tally that carries a `decision`
 * (`mergedTally`) also lists the held edits in its own `edits` and lets a
 * decision that takes one write it; a forced tally writes every leaf.
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{assembled: string[], races: string[], builds: string[],
 *   edits: ReturnType<typeof heldEdit>[]}>} `edits` the builder leaves left as a Judge set them
 */
export async function applyBuilderImport({ repair = null } = {}) {
  const report = { assembled: [], races: [], builds: [], edits: [] };
  const doc = getLayer(BUILDER_DOC_ID, PRIORITY.WORLD);
  if (!doc) return report;
  const { races } = assembleBuilderTables(doc.tables ?? {});

  // --- race items (acks-extras.race), stamped def.race.<key> ---
  // One index read serves every rung of every race.
  const byName = await importedItemsByName();
  for (const race of Object.values(races ?? {})) {
    const cookbookId = `def.race.${race.key}`;
    const system = {
      key: race.key,
      minimumAttributes: race.minimumAttributes,
      stacksWith: race.stacksWith,
      stackXpDiscount: race.stackXpDiscount ?? null,
      hpPastLastDie: race.hpPastLastDie ?? null,
      postEight: race.postEight,
      values: race.values.map((rung) => ({
        value: rung.value,
        label: rung.label,
        xpCost: rung.xpCost,
        maxLevel: null,
        powers: rung.powerNames.map((n) => abilityRefByName(n, byName)).filter(Boolean),
        note: rung.powerNames.filter((n) => !abilityRefByName(n, byName)).join(", "),
      })),
    };
    // Written through createDoc, into the shelf ensureItemFolder names, like
    // every import.
    const existing = await importedItemFor(cookbookId);
    const book = bookOfCite(doc.cites?.[`${race.key}Raw`]) ?? undefined;
    const cookbook = sourceStamp({ id: cookbookId, book }, { require: ["id"] });
    if (existing) {
      await existing.update({ name: race.name, system, flags: { [MODULE_ID]: { cookbook } } });
      if (repair && unrepaired(repair, existing)) countRepair(repair, {});
    } else
      await createDoc(Item, {
        name: race.name,
        type: RACE_ITEM_TYPE,
        folder: (await ensureItemFolder(cookbookId, book))?.id ?? null,
        system,
        flags: { [MODULE_ID]: { cookbook } },
      });
    report.races.push(race.key);
  }

  // --- Ready-for-Play builds onto the matching class documents ---
  // Each run-in label is matched against the class documents whose ids the
  // cookbook ships, so a document under an id the cookbook lacks is never written.
  const classEntries = cookbookContentFile("classes")?.entries ?? {};
  const classes = (await importedDocs("Item"))
    .filter((d) => d.type === CLASS_TYPE && classEntries[d.flags?.[MODULE_ID]?.cookbook?.id])
    .map((d) => {
      const id = d.flags[MODULE_ID].cookbook.id;
      return { id, doc: d, name: d.name, hash: classEntries[id].fields?.name?.hash ?? null, race: d.flags?.[MODULE_ID]?.tongues?.race ?? null };
    });
  const runins = Object.values(doc.tables?.builds?.classes ?? {}).flatMap((block) => block?.runins ?? []);
  const matched = runins.map((r) => ({ ...r, cls: matchBuildClass(r.label, classes) })).filter((r) => r.cls && r.text);
  const raceWords = buildRaceWords(races, matched.map((r) => ({ label: r.label, race: r.cls.race })));
  for (const { text, cls } of matched) {
    const parsed = parseBuild(text, { raceWords });
    const update = builderUpdate(parsed);
    if (parsed.race) {
      const raceItem = await importedItemFor(`def.race.${parsed.race.key}`);
      if (raceItem) update["system.race"] = raceItem.flags?.[MODULE_ID]?.cookbook?.id ?? `uuid:${raceItem.uuid}`;
    }
    const stored = cls.doc.toObject();
    const cookbook = stored.flags?.[MODULE_ID]?.cookbook;
    const held = heldBuilderLeaves(stored, update, cookbook?.read?.builder, {
      force: !!repair?.force,
      decision: repair?.decision ?? null,
      uuid: cls.doc.uuid ?? "",
      name: stored.name ?? "",
      cite: cookbook?.cite ?? "",
    });
    held.update[`flags.${MODULE_ID}.cookbook.read.${BUILDER_STAMP}`] = held.stamp;
    await cls.doc.update(held.update);
    if (held.edits.length) {
      report.edits.push(...held.edits);
      if (repair && "decision" in repair) (repair.edits ??= []).push(...held.edits);
    }
    report.builds.push(cls.id);
  }
  return report;
}
