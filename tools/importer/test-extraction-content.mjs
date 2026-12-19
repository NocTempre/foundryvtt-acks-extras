/**
 * LOCAL-ONLY: the table extractions the markets feature, the morale pages and the
 * domain month read, run against this machine's own books, must return the
 * SHAPE their consumers parse. Every extraction here is
 * built from anchor phrases and column geometry, so a printing whose layout
 * drifted from those anchors reads a row short, welds two cells, or drops a
 * value, and each of those degrades to a plausible number downstream. This
 * suite finds them before a Judge does.
 *
 * It asserts structure only: row counts against the extraction's declared row
 * list, no `__missing` placeholder, every declared key present, every cell
 * accepted by the parser that consumes it, ladders contiguous and open at both
 * ends. It never asserts, prints or embeds a value read from the page — a
 * failure names the document, table, key and the check that failed. Skips
 * without the reference books.
 */
import assert from "node:assert";
import fs from "node:fs";
import { openBook, pageItems } from "../../scripts/importer/extract.mjs";
import { extractTable, slugLabel } from "../../scripts/importer/table-extract.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { BODY_FORM_ICONS } from "../../scripts/monsters/statblock.mjs";
import { cultureNames, extractPlain, locatePageNumber, extractionLocates, extractionPages } from "../../scripts/importer/tables-binding.mjs";
import { ROLE_ORDER } from "../../scripts/importer/leader-roles.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { PRIORITY, bandDie, isMissingRow, missingRowKeys, quantity, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { strengthBands } from "../../scripts/monsters/strength-attack.mjs";
import { parseCell } from "../../scripts/markets/rules/availability.mjs";
import { parseStones, parseTollCpPerSt, parseTariffPct, parseStayFee, diceRange } from "../../scripts/markets/rules/arbitrage.mjs";
import { parseMoneyCp } from "../../scripts/markets/rules/commissions.mjs";
import { parseMiles } from "../../scripts/markets/rules/routes.mjs";
import { feetPerMilePerDay, parseFigure, parseHours } from "../../scripts/importer/travel-binding.mjs";
import { parseOptions, parseFocus, parseThrowable, parseDealtBy, parseMarkedOptions, parseSelection } from "../../scripts/importer/weapon-binding.mjs";
import { FAMILY_LISTS, assembleFamily, pickLabel } from "../../scripts/importer/ability-vocab-binding.mjs";
import { assembleCompanionLevel, assembleFollowersTables, assembleTroopTypeTables } from "../../scripts/importer/followers-binding.mjs";
import { bandProblems, cellText, companionProblems, grantsProblems, headingProblems, loyaltyProblems, readStronghold, sealProblems, strongholdProblems } from "../../scripts/importer/transforms/follower-cells.mjs";
import { hoardTokenRuns } from "../../scripts/importer/transforms/hoard-cells.mjs";
import { parseBand, parseFrontage, sizeOfWeight } from "../../scripts/monsters/sizes.mjs";
import { SIZES } from "../../scripts/monsters/config.mjs";
import { DAMAGE_TYPES } from "../../scripts/lib/vocab.mjs";
import { parseArmourLimits } from "../../scripts/equipment/armour-limits.mjs";
import { SPELUNKING_COLUMNS, assembleFall, assembleJumping, assembleSpelunking, assembleSpelunkingOutcomes, assembleSqueezing, assemblePacePenalties, assemblePaceRates, assembleBash, assembleGrapple, assembleRigging, assembleBelay, assembleDoors, parseDie } from "../../scripts/importer/formation-binding.mjs";
import * as RT from "../../scripts/magic/research-tables.mjs";
import { resolveSaveWhen } from "../../scripts/monsters/gear-run.mjs";
import { matchCondition as condition } from "../../scripts/monsters/organisation.mjs";
import { matchKinds } from "../../scripts/lib/actor-read.mjs";
import { MONSTER_TYPES } from "../../scripts/monsters/config.mjs";
import { circumstanceOf } from "../../scripts/lib/conditions.mjs";
import { FILES } from "./reference-lib.mjs";

/** The tables under test, by extraction document. Each is one entry of `TABLE_EXTRACTIONS`. */
const TABLES = {
  // Magic research, ritual casting and blood sacrifice: every table the readers in magic/research-tables.mjs parse.
  "magicResearch": [
    "researchLadder", "researchLadderNote", "arcaneLifetime", "researchProse", "assistantProse", "libraryProse",
    "sampleProse", "workshopProse", "ritualCostProse", "ritualWorkshopProse", "sacrificeTraits", "divineLifetime", "powerOfSacrifice",
  ],
  "availability": ["equipmentAvailability", "marketRulesProse", "bargainingProse", "arrivalProse"], "chargen": ["startingAge"],
  "magicItems": ["transactionsByMarketClass", "availabilityByType", "priceProse", "identifyProse"],
  "mercantile": [
    "marketCharacteristics", "merchandiseTypes", "impactProse",
    "assessmentProse", "priceShiftProse", "negotiationProse", "tariffProse",
    "moorageRates",
  ],
  "construction": ["wageAndConstructionRates"],
  // The trade routes' reach: a road and a water distance per market class.
  "demand": ["rangeOfTrade"],
  "settlement": ["marketClassByFamilies"],
  // The three figures lib/senses.mjs reads: the shadowy radius, Night Vision's multiple and a dark sense's default reach.
  "senses": ["shadowySensesProse", "nightVisionProse", "lightlessDefaultProse"],
  // The two figures lib/defenses.mjs reads: a resistant combatant's share of the damage and its saving throw modifier.
  "defenses": ["resistanceProse"],
  // The two natural results lib/throws.mjs reads: the one that fails and the one that succeeds for a proficient thrower;
  // and the size adjustment a size-adjusted saving throw takes per size category.
  "throws": ["throwProse", "sizeStep"],
  // What lib/escape.mjs reads for escaping a grabbed, restrained, webbed or wrestled creature, and lib/wounds.mjs for scarring and the cells of its wound tables.
  "conditions": ["escape"], "wounds": ["scarring", "mortalAcid", "mortalArcane", "mortalCold", "mortalNecrotic", "mortalPiercing", "mortalPoisonous", "mortalSavage", "mortalSlashing", "tamperingLawful", "tamperingNeutral", "tamperingChaotic"],
  // The expedition speed grid and the sentences around it: the ratio, the hours of each day, the wilderness scale.
  "travel": ["expeditionRows", "expeditionProse"],
  // The influence roller's two morale pages: a result column and a modifier
  // list each, every modifier with the wording of its own row.
  "morale": ["monsterMorale", "hirelingObedience"],
  "followers": ["arrivalLevel", "platoonSize", "classGrid", "troopTypesA", "troopTypesB", "companionProse"],
  // The hiring offer: a result column and the two penalties beside it.
  // The loyalty roll's figure per level of apparent difference.
  // The three tone pages' modifier lists (diplomacy, intimidation, seduction).
  // The three tone pages' reaction tables and attitude modifiers, Hireling
  // Loyalty's and the Irrefusable Offer's result columns, the bribe tiers, the
  // Mystic Aura mark and the Character Aging grid.
  "influence": [
    "hiringOffer", "apparentLevel", "diplomacyModifiers", "intimidationModifiers", "seductionModifiers",
    "diplomacyReaction", "intimidationReaction", "seductionReaction",
    "diplomacyAttitude", "intimidationAttitude", "seductionAttitude",
    "hirelingLoyalty", "irrefusableOffer", "bribeTiers", "mysticAura", "characterAging", "ageAdjustments", "agingRule",
    "loyaltyChanges", "bribeCrime",
  ],
  // The henchman limit's base: one figure the roster counts every hire against.
  // The employer-level cap: the ladder a leveled henchman search is judged on.
  // The level-gain morale bonuses: two levels and the bonus each earns.
  // The henchman shares: a fraction of a full share each, for treasure and for experience.
  // The officer-role morale modifier: one signed figure.
  // The command ladder: three rungs, a minimum leader level and a count of each arm.
  // A mercenary officer's starting loyalty: one signed figure.
  "wages": ["henchmanLimit", "employerLevelCap", "levelMorale", "officerMorale", "specialistMorale", "treasureShare", "xpShare", "commandCapacity", "baseLoyalty", "mercenaryOfficers"],
  // The domain month: every table its procedure runs on.
  // The equipment document's two one-sentence figures: the sizes Weapon
  // Finesse takes and the unarmed strike's die; and item loss's six figures
  // and its materials grid; the special maneuvers' penalties, Combat
  // Trickery's figures, the weapon qualities' bonus and the hooked weapon's.
  "equipment": [
    "weaponFinesse", "unarmedStrike", "itemLoss", "itemLossMaterials",
    "maneuverDisarm", "maneuverPenalties", "combatTrickery", "maneuverQualities", "hookedWeapon",
    "scavengedCaps",
    // A spell book's pages, a blank book's price and one scribed level's value.
    "spellBookPages", "spellBookBlank", "spellBookScribing",
    // What each step of switching the weapons in hand costs in actions.
    "weaponSwitch",
  ],
  // The ring place's capacity: one count the wear-slot reader answers from.
  "wearSlots": ["ringCapacity"],
  "gearAccess": ["retrieval"],
  // The four open proficiency families' example lists: what the selection picker's boxes are built from.
  "abilityVocab": ["artcraft", "labor", "performance", "profession"],
  "capacity": ["riderBody"],
  "voyages": ["voyagesProse"],
  // The weapon lists' prose: the kinds each folio names, read into windows.
  "weaponProse": ["martialProse", "focusProse", "selectionProse", "narrowProse", "twoHandsFirst", "twoHandsSecond", "throwableProse", "damageTypeProse"],
  "domain": [
    "strongholdMinimum", "growth", "prestigeImmigration", "revenue", "expenses", "peace",
    "magistrateShare", "titles", "tribute", "tributeInefficiency", "baseMoraleModifiers",
    "personalAuthority", "moraleRoll", "moraleLevels", "moraleEffects",
    "settlementInvestment", "settlementRevenue", "settlementExpenses",
  ],
  // The frontage a monster size category occupies on a battle grid, and what
  // one of its squares is worth in feet; the load rule's two figures and the
  // default attribute score; the natural weapons each damage type is listed
  // against, the body forms, and the beastman organisation grids (village,
  // leaders, special troops, traits).
  "monsters": ["sizeFrontage", "sizeBands", "loadRule", "defaultScore", "strengthAttack", "naturalWeaponDamage", "bodyForms", "beastmanVillage", "beastmanLeaders", "beastmanSpecialTroops", "beastmanTraits", "beastmanEquipment", "beastmanTroopRules", "beastmanTraitRules", "beastmanOrganisation"],
  // The armour limits on abilities, and the weapon-narrowing penalty's two figures.
  "acks.classBuilder": ["thiefLimits", "tradeoffPenalty"],
  // The jumping, fall and squeezing figures, the Spelunking grids' stretch and targets
  // and their missed-throw outcomes, and the street's two dice.
  // The door grid and the bash paragraph likewise.
  "formation": ["jumpingProse", "jumpingLandingProse", "squeezingProse", "climbPaceProse", "crawlPaceProse", "balancePaceProse", "spelunkingGrid", "spelunkingOutcomeGrid", "doorGrid", "bashProse", "grappleProse", "rappelRigProse", "crawlRigProse", "belayProse"],
  "cityTravel": ["streetDieProse", "afterDarkProse"],
  // The cultures' name lists and appearance palettes, each read by the keys of
  // its page; a culture's name list may be in a supplement. The supplement's
  // caste split: three shares and four words, each read by key.
  "people": ["cultures", "cultureAppearance", "dwarvenCastes", "hirelingAttributes"],
  // The Judges Journal's treasure types, value bands and special-treasure lists.
  "treasure": Object.keys(TABLE_EXTRACTIONS.treasure.tables),
  // The Judges Journal's magic-item generation and arms-and-armour tables.
  "magicItemTables": Object.keys(TABLE_EXTRACTIONS.magicItemTables.tables),
  // The gnostic procedure's eight tables, all from the supplement.
  "gnosis": ["performanceGrid", "paceTable", "ceremonyDegree", "mishapTable", "implementCosts", "botchProse", "corruptionProse", "purificationProse"],
};

/** Whether an extraction's book is on this machine. */
const haveBook = (book) => Boolean(FILES[book]) && fs.existsSync(FILES[book]);

// The family's plate rides the overview entry as a second art instruction on the
// register's named page, and carries no `box`: the upload falls back to a page
// render when a box ships, and a render of the page brings its foot with it. The
// strip stays the entry's own art, on the entry's own page. Reads the shipped
// cookbook and the register, so it runs with no book on the machine.
{
  const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), "utf8"));
  const register = readJson("../../register/mm/p25-p348.json");
  const row = register.find((r) => r.assists?.platePage !== undefined);
  assert.ok(row, "the register names a plate page on one overview row");
  const entries = readJson("../../cookbook/mm.json").entries;
  const entry = entries[row.id];
  assert.ok(entry?.fields?.plate, `${row.id}: the cookbook carries a plate instruction`);
  const { plate, art } = entry.fields;
  assert.strictEqual(plate.op, "art", "the plate is an art instruction");
  assert.strictEqual(plate.page, row.assists.platePage, "the plate reads the register's plate page");
  assert.ok(!("box" in plate), "the plate carries no box, so a missed image object never becomes a page render");
  assert.ok(!("name" in plate), "the plate names no image: the pick is the page's own");
  assert.strictEqual(art.page, entry.pages[0], "the strip stays on the family page");
  assert.notStrictEqual(plate.page, art.page, "the plate is on a page of its own");
  const kindSelect = Object.values(entries).find((e) => e.kind === "kind.monster" && !e.fields?.plate && e.fields?.art && e.fields.art.select.maxRatio === plate.select.maxRatio)?.fields.art.select;
  assert.deepStrictEqual(plate.select, kindSelect, "the plate takes the kind's own pick criteria, not the strip's widened ratio");
  assert.ok(art.select.maxRatio > plate.select.maxRatio, "the strip's own pick is the widened one");
  assert.ok(!("box" in art), "the strip carries no box either");
  const plated = Object.entries(entries).filter(([, e]) => e.fields?.plate).map(([id]) => id);
  assert.deepStrictEqual(plated, [row.id], "one entry in the book carries a plate");
}

// An optional extraction reads a supplement; a machine without it skips that table and keeps the rest.
const NEEDED = [...new Set(
  Object.entries(TABLES).flatMap(([doc, ids]) => ids.map((id) => TABLE_EXTRACTIONS[doc]?.tables?.[id]).filter((r) => r && !r.optional).map((r) => r.book)),
)].filter(Boolean);
if (!NEEDED.length || NEEDED.some((b) => !haveBook(b))) {
  console.log("test-extraction-content: reference PDFs absent — skipped.");
  process.exit(0);
}

/* ------------------------------ shape checks ------------------------------ */

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
/** A dash or "n/a" cell: a market class the row never trades in. */
const isNone = (t) => /^(?:[\-—–]|n\/?a)$/i.test(String(t).trim());

/** `take` micro-patterns whose value is one finite number. */
const NUMERIC_TAKES = new Set(["int", "signedInt", "signed", "wordInt", "roman", "times", "pct", "sp", "gp", "num", "fractionWord"]);

/**
 * Rows of a `{rows:[…]}` extraction against the extraction's declared row list:
 * the count matches, each row is the declared one in order, none is a
 * placeholder. Returns the rows only when they can be inspected further.
 */
function declaredRows(out, extraction, fail) {
  const rows = out?.rows;
  if (!Array.isArray(rows)) return fail("rows: not an array") ?? [];
  if (rows.length !== extraction.rows.length) fail(`rows: count differs from the ${extraction.rows.length} declared`);
  for (const key of missingRowKeys(out)) fail(`row ${key}: __missing placeholder`);
  const kf = extraction.emit?.keyField;
  extraction.rows.forEach((spec, i) => {
    const row = rows[i];
    if (!row || isMissingRow(row)) return;
    if (kf && row[kf] !== spec.key) fail(`row ${spec.key}: key field ${kf} does not carry the declared key`);
  });
  return rows.filter((r) => r && !isMissingRow(r));
}

/** The six-cell (or `marketCells`-cell) class grid of one row, each cell through `cellCheck`. */
function classCells(row, extraction, label, fail, cellCheck) {
  const cells = row.byMarketClass;
  if (!Array.isArray(cells)) return fail(`row ${label}: byMarketClass is not an array`);
  if (cells.length !== extraction.marketCells) fail(`row ${label}: byMarketClass has the wrong cell count`);
  cells.forEach((c, i) => cellCheck(c, `row ${label} cell ${i + 1}`));
}

/** An availability cell: text that `parseCell` reads as qty, pct, or a dash/NA none. */
function availabilityCell(cell, where, fail) {
  if (!isText(cell)) return fail(`${where}: empty or non-text`);
  const kind = parseCell(cell).kind;
  if (!["qty", "pct", "none"].includes(kind)) return fail(`${where}: parseCell kind is not qty/pct/none`);
  if (kind === "none" && !isNone(cell)) fail(`${where}: not a printed dash or NA, yet parseCell reads it as none`);
}

/** A cost-band ladder: every row bounded below, the last open above, each next band starting one past the prior. */
function costLadder(rows, fail) {
  rows.forEach((r, i) => {
    if (!isNum(r.minCost)) fail(`row ${r.band}: minCost is not a finite number`);
    const last = i === rows.length - 1;
    if (last && r.maxCost !== null) fail(`row ${r.band}: top band is not open above`);
    if (!last && !isNum(r.maxCost)) fail(`row ${r.band}: maxCost is not a finite number`);
    const next = rows[i + 1];
    if (next && isNum(r.maxCost) && next.minCost !== r.maxCost + 1) fail(`row ${next.band}: minCost does not follow the band above`);
  });
}

/** A result-column ladder: `count` bands, open below, open above, each contiguous with the last. */
function bandLadder(bands, key, fail, count) {
  if (!Array.isArray(bands)) return fail(`${key}: not an array`);
  if (bands.length !== count) return fail(`${key}: has ${bands.length} entries, expected ${count}`);
  if (bands[0]?.min !== null) fail(`${key}: first band is not open below`);
  if (bands.at(-1)?.max !== null) fail(`${key}: last band is not open above`);
  bands.forEach((b, i) => {
    const prev = bands[i - 1];
    if (prev && !(isNum(b.min) && isNum(prev.max) && b.min === prev.max + 1)) fail(`${key}: band ${i + 1} does not follow band ${i}`);
  });
}

/** Every value a prose extraction declares is present, and a numeric `take` is a finite number. */
function proseKeys(out, extraction, fail) {
  for (const v of extraction.values) {
    const got = out?.[v.key];
    if (got === undefined) { fail(`${v.key}: absent`); continue; }
    if (NUMERIC_TAKES.has(v.take ?? "int") && !isNum(got)) fail(`${v.key}: not a finite number`);
  }
}

/** Per-table verifiers, keyed `doc.table`. Each reads the extraction and reports through `fail`. */
const VERIFY = {
  "availability.equipmentAvailability": (out, extraction, fail) => {
    const rows = declaredRows(out, extraction, fail);
    for (const r of rows) classCells(r, extraction, r.band, fail, (c, w) => availabilityCell(c, w, fail));
    costLadder(rows, fail);
  },
  "magicItems.transactionsByMarketClass": (out, extraction, fail) => {
    const rows = declaredRows(out, extraction, fail);
    for (const r of rows) classCells(r, extraction, r.band, fail, (c, w) => availabilityCell(c, w, fail));
    costLadder(rows, fail);
  },
  "magicItems.availabilityByType": (out, extraction, fail) => {
    /** @type {unknown} */
    const read = declaredRows(out, extraction, fail);
    const rows = /** @type {{type: string}[]} */ (read);
    const checkCell = (/** @type {string} */ cell, /** @type {string} */ where) => {
      availabilityCell(cell, where, fail);
    };
    for (const r of rows) classCells(r, extraction, r.type, fail, checkCell);
  },
  "mercantile.marketCharacteristics": (out, extraction, fail) => {
    for (const r of declaredRows(out, extraction, fail)) {
      const label = r.marketClass;
      for (const col of extraction.cellColumns) if (!isText(r[col.key])) fail(`row ${label}: ${col.key} empty or non-text`);
      if (!(parseStones(r.baselineCargo) > 0)) fail(`row ${label}: baselineCargo does not parse through parseStones to a positive number`);
      if (!(parseTollCpPerSt(r.toll) >= 0)) fail(`row ${label}: toll does not parse through parseTollCpPerSt`);
      if (!parseTariffPct(r.tariff)) fail(`row ${label}: tariff does not parse through parseTariffPct`);
    }
  },
  "mercantile.tariffProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    for (const v of extraction.values) if (out?.[v.key] !== undefined && !diceRange(out[v.key])) fail(`${v.key}: not one die term diceRange reads`);
  },
  "mercantile.merchandiseTypes": (out, extraction, fail) => {
    for (const r of declaredRows(out, extraction, fail)) {
      if (!isText(r.container)) fail(`row ${r.type}: container empty or non-text`);
      if (!isNum(r.pricePerStone) || !(r.pricePerStone > 0)) fail(`row ${r.type}: pricePerStone is not a finite number above zero`);
      if (!isNum(r.priceStep) || !(r.priceStep > 0)) fail(`row ${r.type}: priceStep is not a finite number above zero`);
      else if (isNum(r.pricePerStone) && !(r.priceStep < r.pricePerStone)) fail(`row ${r.type}: priceStep is not below pricePerStone`);
      classCells(r, extraction, r.type, fail, (c, w) => {
        if (!isText(c)) return fail(`${w}: empty or non-text`);
        if (!isNone(c) && !Number.isFinite(Number(String(c).replaceAll(",", "")))) fail(`${w}: neither a dash nor a number the venture engine reads`);
      });
    }
  },
  "mercantile.moorageRates": (out, extraction, fail) => {
    for (const r of declaredRows(out, extraction, fail)) {
      for (const col of extraction.cellColumns) {
        const fee = parseStayFee(r[col.key]);
        if (!fee) fail(`row ${r.kind}: ${col.key} does not parse through parseStayFee`);
        // Only a ship's berth is priced by size; any other cell with a unit welded a neighbour in.
        else if ((fee.perShp !== null) !== (r.kind === "ship" && col.key === "berth")) fail(`row ${r.kind}: ${col.key} ${fee.perShp === null ? "lacks" : "carries"} a per-shp unit`);
      }
    }
  },
  "demand.rangeOfTrade": (out, extraction, fail) => {
    for (const r of declaredRows(out, extraction, fail)) {
      for (const col of extraction.cellColumns) {
        if (!(parseMiles(r[col.key]) > 0)) fail(`row ${r.marketClass}: ${col.key} does not parse through parseMiles to a distance above zero`);
        // One distance per cell: a second unit is a neighbouring cell welded in.
        else if ((String(r[col.key]).match(/miles/gi) ?? []).length !== 1) fail(`row ${r.marketClass}: ${col.key} does not hold exactly one distance`);
      }
    }
  },
  "construction.wageAndConstructionRates": (out, extraction, fail) => {
    for (const r of declaredRows(out, extraction, fail)) {
      for (const col of extraction.cellColumns) if (!isText(r[col.key])) fail(`row ${r.worker}: ${col.key} empty or non-text`);
      if (!(parseMoneyCp(r.ratePerDay) > 0)) fail(`row ${r.worker}: ratePerDay does not parse through parseMoneyCp to a positive amount`);
      if (!(parseMoneyCp(r.wagePerMonth) > 0)) fail(`row ${r.worker}: wagePerMonth does not parse through parseMoneyCp to a positive amount`);
    }
  },
  "settlement.marketClassByFamilies": (out, extraction, fail) => {
    const rows = declaredRows(out, extraction, fail);
    for (const r of rows) {
      if (!isNum(r.min)) fail(`row ${r.label}: families band has no finite minimum`);
      if (r.max !== null && !isNum(r.max)) fail(`row ${r.label}: families band maximum is neither a number nor open`);
      if (!Number.isInteger(r.marketClass) || r.marketClass < 1 || r.marketClass > 6) fail(`row ${r.label}: marketClass is not a class numeral`);
    }
    if (rows.length && rows.at(-1).max !== null) fail("rows: the largest settlement band is not open above");
  },
  "mercantile.assessmentProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    bandLadder(out?.bands, "bands", fail, 5);
  },
  "mercantile.negotiationProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    bandLadder(out?.bands, "bands", fail, 5);
  },
  "magicItems.identifyProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const back = out?.dabblingBackfire;
    if (back !== undefined) {
      if (!Array.isArray(back) || back.length !== 2 || !back.every(isNum)) fail("dabblingBackfire: not a two-number array");
      else if (back[0] > back[1]) fail("dabblingBackfire: minimum exceeds maximum");
    }
    const tiers = out?.engineeringTiers;
    if (tiers !== undefined && !(isText(tiers) && /\b(?:common|uncommon|rare)\b/i.test(tiers))) fail("engineeringTiers: names none of common/uncommon/rare");
  },
};
/** Every `label: true` value carries the wording of its row, and no two rows share one. */
function rowLabels(out, extraction, fail) {
  const seen = new Set();
  for (const v of extraction.values) {
    if (!v.label) continue;
    const label = out?.[`${v.key}Label`];
    if (!isText(label)) { fail(`${v.key}: no row wording read`); continue; }
    if (seen.has(label)) fail(`${v.key}: its wording is another row's`);
    seen.add(label);
  }
}
// A morale page: its modifiers, their wording, and a result column of the
// length the roller's page names results for.
for (const [id, count] of [["morale.monsterMorale", 5], ["morale.hirelingObedience", 3]]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    rowLabels(out, extraction, fail);
    bandLadder(out?.bands, "bands", fail, count);
  };
}
// The hiring offer: its two penalties, each read as the figure a count is
// multiplied by and so below zero, and a result column of the length the
// hiring page and the henchmen throw name results for.
VERIFY["influence.hiringOffer"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["slanderPenalty", "refusalPenalty"]) if (isNum(out?.[key]) && !(out[key] < 0)) fail(`${key}: not below zero`);
  bandLadder(out?.bands, "bands", fail, 5);
};
// A tone page's modifier list: every declared key read as a finite number or,
// where the extraction takes a quantity, as one the registry reads; the rows that
// carry their wording (`label: true`) carry distinct text.
for (const id of ["influence.diplomacyModifiers", "influence.intimidationModifiers", "influence.seductionModifiers"]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    rowLabels(out, extraction, fail);
    for (const v of extraction.values) {
      if (v.take === "quantity" && out?.[v.key] !== undefined && !quantity(out[v.key])) fail(`${v.key}: not a quantity the registry reads`);
    }
  };
}
// The loyalty roll's apparent-level figure: multiplied by a count of levels,
// so a whole number below zero the reader accepts as it stands.
VERIFY["influence.apparentLevel"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.perLevel) && !(Number.isInteger(out.perLevel) && out.perLevel < 0)) fail("perLevel: not a whole number below zero");
};
// A tone page's reaction table: a five-rung result column and a whole,
// non-negative count of attitudes for each rung.
for (const id of ["influence.diplomacyReaction", "influence.intimidationReaction", "influence.seductionReaction"]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    bandLadder(out?.bands, "bands", fail, 5);
    for (let n = 1; n <= 5; n++) if (isNum(out?.[`shift${n}`]) && !(Number.isInteger(out[`shift${n}`]) && out[`shift${n}`] > 0)) fail(`shift${n}: not a whole number above zero`);
  };
}
// A tone page's attitude modifiers: signed whole numbers, one per rung the
// page prints, the rungs below the middle negative and above it positive.
for (const id of ["influence.diplomacyAttitude", "influence.intimidationAttitude", "influence.seductionAttitude"]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    for (const [key, sign] of [["attitude0", -1], ["attitude1", -1], ["attitude3", 1], ["attitude4", 1]]) {
      if (isNum(out?.[key]) && !(Number.isInteger(out[key]) && Math.sign(out[key]) === sign)) fail(`${key}: not a whole number on the ${sign < 0 ? "negative" : "positive"} side`);
    }
  };
}
// Hireling Loyalty and the Irrefusable Offer: a five-rung result column, and
// the offer's one signed figure.
VERIFY["influence.hirelingLoyalty"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  bandLadder(out?.bands, "bands", fail, 5);
};
VERIFY["influence.irrefusableOffer"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  bandLadder(out?.bands, "bands", fail, 5);
  if (isNum(out?.oppositeAlignment) && !(Number.isInteger(out.oppositeAlignment) && out.oppositeAlignment < 0)) fail("oppositeAlignment: not a whole number below zero");
  // The entering results' starts, worst first: whole numbers, each above the one before.
  const starts = [out?.hesitateLoyalty, out?.acceptLoyalty, out?.elanLoyalty];
  if (!starts.every(Number.isInteger)) fail("starts: not three whole numbers");
  else if (!(starts[0] < starts[1] && starts[1] < starts[2])) fail("starts: not rising");
};
// The bribe tiers: three positive whole bonuses, each above the one before.
VERIFY["influence.bribeTiers"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const tiers = [out?.tier1, out?.tier2, out?.tier3];
  if (tiers.some((n) => !(Number.isInteger(n) && n > 0))) fail("tiers: not three positive whole numbers");
  else if (!(tiers[0] < tiers[1] && tiers[1] < tiers[2])) fail("tiers: not rising");
};
// The Mystic Aura mark: a roll total a 2d6 roll can reach.
VERIFY["influence.mysticAura"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.at) && !(Number.isInteger(out.at) && out.at >= 2 && out.at <= 12)) fail("at: not a 2d6 total");
};
// RR 166's loyalty figures: the raising ones whole and above zero, the
// lowering ones whole and below it, and the start whole, which may be zero.
VERIFY["influence.loyaltyChanges"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["fanatic", "elan", "levelGain"]) if (!(Number.isInteger(out?.[key]) && out[key] > 0)) fail(`${key}: not a whole number above zero`);
  for (const key of ["grudging", "forcedServitude", "calamity"]) if (!(Number.isInteger(out?.[key]) && out[key] < 0)) fail(`${key}: not a whole number below zero`);
  if (!Number.isInteger(out?.start)) fail("start: not a whole number");
};
// The bribery charge mark: an unmodified 2d6 roll.
VERIFY["influence.bribeCrime"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (!(Number.isInteger(out?.natural) && out.natural >= 2 && out.natural <= 12)) fail("natural: not a 2d6 roll");
};
// Character Aging: each declared race a row of five categories, each a
// `[first, last]` pair of whole years in order or null, and the categories of a
// race rising year by year.
VERIFY["influence.characterAging"] = (out, extraction, fail) => {
  const categories = extraction.cellColumns.map((c) => c.key);
  for (const { key } of extraction.rows) {
    const row = out?.[key];
    if (!row || typeof row !== "object") { fail(`${key}: absent`); continue; }
    let last = -Infinity;
    for (const category of categories) {
      const years = row[category];
      if (years === null) continue;
      if (!Array.isArray(years) || years.length !== 2 || !years.every(Number.isInteger) || years[0] > years[1]) { fail(`${key}.${category}: not a [first, last] pair`); continue; }
      if (years[0] <= last) fail(`${key}.${category}: does not follow the category before`);
      last = years[1];
    }
    if (row[categories[0]] == null) fail(`${key}: no first category`);
  }
};
VERIFY["influence.ageAdjustments"] = (({ ageDeltas }) => (out, extraction, fail) => { for (const { key } of extraction.rows) if (!Object.keys(ageDeltas(out?.[key]?.progressive) ?? {}).length) fail(`${key}: the stored cell does not read as score deltas`); })(await import("../../scripts/importer/transforms/age-adjustments.mjs")); VERIFY["chargen.startingAge"] = (({ startingAgeEntries }) => (out, extraction, fail) => { for (const { key } of extraction.rows) if (startingAgeEntries({ [key]: out?.[key] }).length !== 3) fail(`${key}: the row does not read as three label and formula bands`); })(await import("../../scripts/importer/transforms/starting-age.mjs"));
// The level-gain morale bonuses: whole levels, the rung the first names (one
// above the level left) below the one the second reaches, and each bonus a
// positive whole number, so the reader keeps both rungs.
VERIFY["wages.levelMorale"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const whole = (v) => Number.isInteger(v) && v >= 0;
  for (const key of ["fromLevel", "reachLevel"]) if (isNum(out?.[key]) && !whole(out[key])) fail(`${key}: not a whole number`);
  for (const key of ["fromBonus", "reachBonus"]) if (isNum(out?.[key]) && !(Number.isInteger(out[key]) && out[key] > 0)) fail(`${key}: not a positive whole number`);
  if (whole(out?.fromLevel) && whole(out?.reachLevel) && !(out.fromLevel + 1 < out.reachLevel)) fail("reachLevel: not above the first rung");
};
// The command ladder: nine whole numbers, a level and two positive counts per
// rung, the minimum levels distinct and the counts rising with the level, so the
// reader keeps every rung. Shape only; no figure is named.
VERIFY["wages.commandCapacity"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const rungs = ["platoon", "half", "squad"].map((unit) => ({ unit, level: out?.[`${unit}Level`], infantry: out?.[`${unit}Infantry`], cavalry: out?.[`${unit}Cavalry`] }));
  for (const r of rungs) {
    if (isNum(r.level) && !(Number.isInteger(r.level) && r.level >= 0)) fail(`${r.unit}Level: not a whole number`);
    for (const arm of ["infantry", "cavalry"]) if (isNum(r[arm]) && !(Number.isInteger(r[arm]) && r[arm] > 0)) fail(`${r.unit}${arm[0].toUpperCase()}${arm.slice(1)}: not a positive whole number`);
  }
  if (rungs.every((r) => isNum(r.level) && isNum(r.infantry) && isNum(r.cavalry))) {
    const [a, b, c] = rungs;
    if (!(a.level > b.level && b.level > c.level)) fail("levels: not falling from the largest unit to the smallest");
    if (!(a.infantry > b.infantry && b.infantry > c.infantry)) fail("infantry counts: not falling from the largest unit to the smallest");
    if (!(a.cavalry > b.cavalry && b.cavalry > c.cavalry)) fail("cavalry counts: not falling from the largest unit to the smallest");
  }
};
// The ring place's capacity: a whole number above zero, the shape `slotCapacity`
// accepts. Shape only; no figure is named.
VERIFY["wearSlots.ringCapacity"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.capacity) && !(Number.isInteger(out.capacity) && out.capacity > 0)) fail("capacity: not a positive whole number");
};
// The retrieval lists: short words, none on both sides, none a whole clause.
VERIFY["gearAccess.retrieval"] = (out, extraction, fail) => {
  const lists = {};
  for (const key of ["action", "free"]) {
    const list = out?.[key];
    if (!Array.isArray(list) || !list.length) { fail(`${key}: not a list`); continue; }
    lists[key] = list;
    if (list.length < 2 || list.length > 8) fail(`${key}: ${list.length} entries, not a short list`);
    for (const w of list) if (!isText(w) || w.split(/\s+/).length > 3) fail(`${key}: an entry is not a short noun`);
  }
  const both = (lists.action ?? []).filter((w) => (lists.free ?? []).includes(w));
  if (both.length) fail("a word sits on both sides");
};
// The open families' lists: each declared list reads, and each item is a short label
// the binding keeps. A cut that failed to end a list welds a clause in, which the
// word cap and the stop check catch; no word of the page is named.
for (const family of Object.keys(FAMILY_LISTS)) {
  VERIFY[`abilityVocab.${family}`] = (out, extraction, fail) => {
    for (const v of extraction.values) {
      const list = out?.[v.key];
      if (!Array.isArray(list) || !list.length) { fail(`${v.key}: not a list`); continue; }
      for (const item of list) {
        if (!isText(item)) fail(`${v.key}: an entry is empty or non-text`);
        else if (pickLabel(item) === null) fail(`${v.key}: an entry is not a label the binding keeps`);
        else if (/[.;:()]/.test(item)) fail(`${v.key}: an entry carries punctuation that ends a list`);
      }
      if (assembleFamily(list).dropped.length) fail(`${v.key}: the binding drops an entry`);
    }
  };
}
// The man-sized body's weight: a whole number above zero.
VERIFY["capacity.riderBody"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.stone) && !(Number.isInteger(out.stone) && out.stone > 0)) fail("stone: not a positive whole number");
};
// The sea's prose blocks: every declared value reads, the master mariner's rank a whole number above zero.
VERIFY["voyages.voyagesProse"] = (out, extraction, fail) => {
  for (const block of extraction.valueBlocks) {
    if (!out?.[block.id]) { fail(`block ${block.id}: not read`); continue; }
    proseKeys(out[block.id], block, fail);
  }
  const rank = out?.master?.masterRank;
  if (isNum(rank) && !(Number.isInteger(rank) && rank >= 1)) fail("masterRank: not a positive whole number");
};
// A prospective henchman's attribute dice: one formula of the shape `NdM`.
VERIFY["people.hirelingAttributes"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (typeof out?.dice === "string" && !/^\d*d\d+$/.test(out.dice)) fail("dice: not a formula of the shape NdM");
};
// The followers' arrival level: a whole number above zero.
VERIFY["followers.arrivalLevel"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.level) && !(Number.isInteger(out.level) && out.level > 0)) fail("level: not a positive whole number");
};
// The troops that make one platoon: a whole number above zero.
VERIFY["followers.platoonSize"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.troops) && !(Number.isInteger(out.troops) && out.troops > 0)) fail("troops: not a positive whole number");
};
// The Followers by Class grid: the rows hold their stated places, and every row keeps its label, a
// stronghold cell that reads into a name and a positive whole value, a Gained cell whose every clause
// reads (a stated own-class noun opens with the class's last word, less its last letter, and no other
// noun does) and a special rules cell that reads.
VERIFY["followers.classGrid"] = (out, extraction, fail) => {
  const rows = Object.entries(out ?? {});
  if (!rows.length) fail("no row read");
  sealProblems(rows.map(([, row]) => row), { label: true }).forEach(fail);
  for (const [key, row] of rows) {
    if (row?.__missing) { fail(`row ${key}: __missing placeholder`); continue; }
    if (!isText(row?.label)) fail(`row ${key}: no label`);
    const spans = row?.spans;
    strongholdProblems(row?.stronghold, spans?.stronghold).forEach((p) => fail(`row ${key}: stronghold ${p}`));
    const stronghold = readStronghold(row?.stronghold, spans?.stronghold);
    if (stronghold && !(Number.isInteger(stronghold.value) && stronghold.value > 0)) fail(`row ${key}: stronghold value is not a positive whole number`);
    grantsProblems(row?.gained, spans?.gained).forEach((p) => fail(`row ${key}: gained ${p}`));
    if (!spans?.gained?.read?.length) fail(`row ${key}: no clause is stated`);
    const own = cellText(row?.label).toLowerCase().split(" ").at(-1) ?? "";
    const tokens = hoardTokenRuns(cellText(row?.gained));
    for (const clause of spans?.gained?.read ?? []) {
      const noun = tokens[clause.noun?.[0]]?.token.toLowerCase() ?? "";
      if ((clause.sameAs === "label") !== (own.length > 1 && noun.startsWith(own.slice(0, -1)))) fail(`row ${key}: a clause's noun does not stand for ${clause.sameAs === "label" ? "" : "no "}own class`);
    }
    loyaltyProblems(row?.special, spans?.special).forEach((p) => fail(`row ${key}: special ${p}`));
    if (!isText(row?.special)) fail(`row ${key}: no special rules cell`);
  }
};
// A troop page: the rows hold their stated places, every row is a heading or a band that reads, and
// every group's bands run on from 1 without a gap.
for (const page of ["troopTypesA", "troopTypesB"]) {
  VERIFY[`followers.${page}`] = (out, extraction, fail) => {
    const rows = Object.values(out ?? {});
    sealProblems(rows).forEach(fail);
    rows.forEach((row, i) => {
      const spans = row?.spans;
      if (spans?.heading) headingProblems([row.label, row.type].map(cellText).filter(Boolean).join(" "), spans.heading).forEach((p) => fail(`row ${i + 1}: heading ${p}`));
      else if (spans?.band) {
        bandProblems(row.label, spans.band).forEach((p) => fail(`row ${i + 1}: band ${p}`));
        if (!isText(row.type)) fail(`row ${i + 1}: a band has no type`);
      } else fail(`row ${i + 1}: neither a heading nor a band is stated`);
    });
    const read = assembleTroopTypeTables({ [page]: out });
    if (!Object.keys(read.tables).length) fail("no group read");
    for (const message of read.blank) fail(message);
    for (const [id, bands] of Object.entries(read.tables)) {
      bands.forEach((band, i) => {
        if (band.min !== (i ? bands[i - 1].max + 1 : 1)) fail(`${id}: bands do not run on from 1 without a gap`);
        if (!isText(band.type)) fail(`${id}: a band has no type`);
      });
    }
  };
}
// The companion roll's bands read, and the whole import is checked across its four reads: nothing is
// blank, every troop-granting row links a group, every group is used, every heading name opens with the
// class row it names (its last word less its last two letters, as a plural forms) and every group's
// bands share one die. The counts print and are never asserted: a printing may differ.
VERIFY["followers.companionProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  companionProblems(out?.levelRoll, out?.spans).forEach((p) => fail(`levelRoll: ${p}`));
  const companion = assembleCompanionLevel({ companionProse: out });
  if (!companion) fail("levelRoll: no contiguous bands read");
  const raw = { classGrid: READS["followers.classGrid"], troopTypesA: READS["followers.troopTypesA"], troopTypesB: READS["followers.troopTypesB"], companionProse: out };
  const { engine, blank } = assembleFollowersTables(raw);
  for (const message of blank) fail(message);
  for (const key of ["followersByClass", "troopTypeTables", "companionLevel", "followerLoyalty"]) if (!engine[key]) fail(`${key}: not assembled`);
  const letters = (text) => String(text).toLowerCase().replaceAll(/\P{L}/gu, "");
  const classes = Object.values(raw.classGrid ?? {});
  for (const rowsOfPage of [raw.troopTypesA, raw.troopTypesB]) {
    for (const row of Object.values(rowsOfPage ?? {})) {
      const tokens = hoardTokenRuns([row.label, row.type].map(cellText).filter(Boolean).join(" ")).map((run) => run.token);
      for (const name of row.spans?.heading?.names ?? []) {
        const label = letters(classes[name.row - 1]?.label);
        if (!label || !letters(tokens.slice(name.at[0], name.at[1]).join("")).startsWith(label.slice(0, -2))) fail(`a heading name does not stand for class row ${name.row}`);
      }
    }
  }
  const rows = engine.followersByClass?.rows ?? [];
  const groups = Object.keys(engine.troopTypeTables?.tables ?? {});
  const used = new Set(rows.flatMap((r) => r.troopTables));
  for (const row of rows) if (row.grants.some((g) => g.kind === "troops") && !row.troopTables.length) fail("a troop-granting row links no group");
  for (const id of groups) if (!used.has(id)) fail(`${id}: no row links this group`);
  if (new Set(groups.map((id) => bandDie(engine.troopTypeTables.tables[id]))).size > 1) fail("the groups do not share one die");
  if (!bandDie(companion?.rows)) fail("the companion bands reach no die");
  const grants = rows.flatMap((r) => r.grants);
  const kinds = {};
  for (const g of grants) kinds[g.kind] = (kinds[g.kind] ?? 0) + 1;
  const bands = groups.reduce((n, id) => n + engine.troopTypeTables.tables[id].length, 0);
  console.log(`  followers counts: ${rows.length} rows; clauses ${JSON.stringify(kinds)}, ${grants.filter((g) => g.levelDie).length} ranged; ${groups.length} troop groups, ${bands} bands; ${rows.filter((r) => r.troopTables.length).length} rows link, ${used.size} groups used, most links on one row ${Math.max(0, ...rows.map((r) => r.troopTables.length))}; ${engine.followerLoyalty?.fanatic.classes.length ?? 0} loyalty-marked; ${companion?.rows.length ?? 0} companion bands`);
};
// The officer-role morale modifier: a positive whole number, the sign the reader keeps.
VERIFY["wages.officerMorale"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.modifier) && !(Number.isInteger(out.modifier) && out.modifier > 0)) fail("modifier: not a positive whole number");
};
// The non-officer specialists' base morale: three keys, each a whole number
// read by its own clause. Shape only; no figure is named.
VERIFY["wages.specialistMorale"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["standard", "crew", "navigators"]) if (isNum(out?.[key]) && !Number.isInteger(out[key])) fail(`${key}: not a whole number`);
};
// A mercenary officer's starting loyalty: a whole number below zero, the sign the reader keeps.
VERIFY["wages.baseLoyalty"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (!(Number.isInteger(out?.mercenaryOfficers) && out.mercenaryOfficers < 0)) fail("mercenaryOfficers: not a whole number below zero");
};
// The mercenary officers' grid: one row per declared title, each carrying a
// whole level above zero and a whole morale modifier. Shape only; no figure is named.
VERIFY["wages.mercenaryOfficers"] = (out, extraction, fail) => {
  for (const row of declaredRows(out, extraction, fail)) {
    if (!(Number.isInteger(row.level) && row.level > 0)) fail(`row ${row.title}: level is not a whole number above zero`);
    if (!Number.isInteger(row.moraleModifier)) fail(`row ${row.title}: moraleModifier is not a whole number`);
  }
};
// The henchman limit's base: a whole number the reader accepts as it stands.
VERIFY["wages.henchmanLimit"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.base) && !(Number.isInteger(out.base) && out.base > 0)) fail("base: not a positive whole number");
};
// A henchman's share: a fraction above zero and within the whole, which is
// what the reader accepts. Shape only; no value is named.
for (const id of ["wages.treasureShare", "wages.xpShare"]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (isNum(out?.share) && !(out.share > 0 && out.share <= 1)) fail("share: not a fraction above zero and within the whole");
  };
}
// The employer-level cap: rungs of whole levels, each starting one above the
// last, the allowances never falling, and only the last open, rising by a
// positive whole number per level.
VERIFY["wages.employerLevelCap"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const rungs = out?.rungs;
  if (!Array.isArray(rungs) || rungs.length < 2) return fail("rungs: fewer than two");
  const whole = (v) => Number.isInteger(v) && v >= 0;
  rungs.forEach((r, i) => {
    const last = i === rungs.length - 1;
    if (!whole(r.min) || !whole(r.cap)) fail(`rung ${i}: min or cap not a whole number`);
    if (last ? r.max !== null : !(whole(r.max) && r.max >= r.min)) fail(`rung ${i}: ${last ? "not open above" : "max not a whole number at or above min"}`);
    if (i && r.min !== rungs[i - 1].max + 1) fail(`rung ${i}: does not start one above the last`);
    if (i && r.cap < rungs[i - 1].cap) fail(`rung ${i}: allows less than the rung below`);
  });
  const top = rungs.at(-1);
  if (!(Number.isInteger(top?.perLevel) && top.perLevel > 0)) fail("open rung: perLevel not a positive whole number");
};
// The arrival shares henchmen's `arrivalShares` reads: two shares within the
// whole and a whole-number floor. Shape only; no value is named.
VERIFY["availability.arrivalProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const { firstShare: a, secondShare: b, secondMin: m } = out ?? {};
  if (!(isNum(a) && a > 0 && a <= 1)) fail("firstShare: not a share above zero and within the whole");
  if (!(isNum(b) && b > 0 && b <= 1)) fail("secondShare: not a share above zero and within the whole");
  if (isNum(a) && isNum(b) && a + b > 1 + 1e-9) fail("firstShare and secondShare: together past the whole");
  if (!(Number.isInteger(m) && m >= 0)) fail("secondMin: not a whole number");
};
// The senses figures lib/senses.mjs reads: each a number above zero, which
// is all its reader accepts. Shape only; no value is named.
for (const id of ["senses.shadowySensesProse", "senses.nightVisionProse", "senses.lightlessDefaultProse"]) {
  VERIFY[id] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    for (const v of extraction.values) if (isNum(out?.[v.key]) && !(out[v.key] > 0)) fail(`${v.key}: not above zero`);
  };
}
// Resistance's two figures lib/defenses.mjs reads: a share above none and within
// the whole, and a whole signed modifier. Shape only; no figure is named.
VERIFY["defenses.resistanceProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.fraction) && !(out.fraction > 0 && out.fraction <= 1)) fail("fraction: not a share above none and within the whole");
  if (isNum(out?.saveBonus) && !Number.isInteger(out.saveBonus)) fail("saveBonus: not a whole modifier");
};
// The natural-die figures lib/throws.mjs reads: each a whole number, and the
// succeeding one above the failing one. Shape only; no figure is named.
VERIFY["throws.throwProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["autoFailMax", "autoSucceedMin"]) if (isNum(out?.[key]) && !Number.isInteger(out[key])) fail(`${key}: not a whole number`);
  if (isNum(out?.autoFailMax) && isNum(out?.autoSucceedMin) && !(out.autoSucceedMin > out.autoFailMax)) fail("autoSucceedMin: not above autoFailMax");
};
// The size adjustment lib/throws.mjs `sizeStep` reads: a penalty and a bonus, whole numbers of
// opposite sign and one size. Shape only; no figure is named.
VERIFY["throws.sizeStep"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["smaller", "larger"]) if (isNum(out?.[key]) && !Number.isInteger(out[key])) fail(`${key}: not a whole number`);
  if (isNum(out?.smaller) && !(out.smaller < 0)) fail("smaller: not a penalty");
  if (isNum(out?.larger) && !(out.larger > 0)) fail("larger: not a bonus");
  if (isNum(out?.smaller) && isNum(out?.larger) && out.larger !== -out.smaller) fail("larger: not the size of smaller's penalty");
};
// The wounds codecs' round trip: the extraction written as the codec's RollTable data and read back through the documents' own columns is the table the readers parse. A failure names a band and a face, never a value.
const { codecFor, decodeTable, toDocsOf } = await import("../../scripts/lib/table-codecs.mjs");
await import("../../scripts/lib/wound-codecs.mjs");
const { WOUND_FACES: FACES, woundBand: bandOf, woundTableProblems } = await import("../../scripts/importer/transforms/wound-cells.mjs");
const { sameValue } = await import("../../scripts/importer/held-edits.mjs");
const words = (s) => String(s ?? "").replaceAll(/\s+/g, " ").trim();
/** `out` as the readers parse it after the codec wrote and read it, or null with the reason told to `fail`. */
function roundTrip(id, out, fail) {
  try {
    const docs = toDocsOf(codecFor(`wounds.${id}`), out, { idFor: (subKey) => subKey });
    const back = decodeTable(`wounds.${id}`, docs.map(({ subKey, data }) => ({ subKey, doc: data })));
    if (!back.unread.length) return back.table;
    fail("round trip: a column of the table's own reads blank");
  } catch (error) { fail(`round trip: the codec refused the table (${error?.constructor?.name ?? "Error"})`); }
  return null;
}
VERIFY["wounds.scarring"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const [k, min] of [["minorsPerNotable", 2], ["notablesPerGruesome", 2], ["notableImpersonation"], ["gruesomeIntimidation"], ["gruesomeOtherReactions"]]) if (isNum(out?.[k]) && !(Number.isInteger(out[k]) && !(out[k] < min))) fail(`${k}: not a whole number${min ? " above one" : ""}`);
  const table = roundTrip("scarring", out, fail);
  for (const k of ["minorsPerNotable", "notablesPerGruesome", "notableImpersonation", "gruesomeIntimidation", "gruesomeOtherReactions"]) if (table && table[k] !== (Number.isInteger(out?.[k]) ? out[k] : undefined)) fail(`round trip: ${k} reads differently`);
};
for (const id of Object.values((await import("../../scripts/lib/wounds.mjs")).WOUND_TABLES)) {
  VERIFY[`wounds.${id}`] = (out, extraction, fail) => {
    woundTableProblems(out, (other) => READS[`wounds.${other}`]).forEach(fail);
    const table = roundTrip(id, out, fail);
    for (const f of table ? FACES : []) if (table.head?.cells?.[f] !== out?.head?.cells?.[f]) fail(`round trip: head ${f} reads differently`);
    for (let i = 1; table && i <= 8; i++) {
      const [was, now] = [out?.[`band${i}`], table[`band${i}`]];
      if (was?.__missing) { if (!now?.__missing) fail(`round trip: band${i} loses its missing marker`); continue; }
      if (!was || !now) { if (Boolean(now) !== Boolean(was)) fail(`round trip: band${i} ${now ? "appears" : "is lost"}`); continue; }
      const edges = bandOf(was.label, { first: i === 1, last: i === 8 });
      if (words(now.label) !== words(was.label)) fail(`round trip: band${i} label reads differently`);
      if (now.min !== edges?.min || now.max !== edges?.max) fail(`round trip: band${i} edges differ from its label's`);
      for (const key of ["cond", ...FACES]) if (words(now.cells?.[key]) !== words(was.cells?.[key])) fail(`round trip: band${i} ${key} reads differently`);
      for (const f of FACES) if (!sameValue(now.spans?.[f], was.spans?.[f])) fail(`round trip: band${i} ${f} spans read differently`);
    }
  };
}
// The escape figures lib/escape.mjs reads, each block on its own page: the proficiency bonus a
// positive whole number, and the web's penalties negative, its bonuses positive and rising with
// size, its two Armor Classes whole numbers (zero is a figure), its fire a die formula and the
// rounds it lasts a whole number above zero. Shape only; no figure is named.
VERIFY["conditions.escape"] = (out, extraction, fail) => {
  for (const block of extraction.valueBlocks) {
    if (!out?.[block.id]) { fail(`block ${block.id}: not read`); continue; }
    proseKeys(out[block.id], block, fail);
  }
  const whole = (v) => isNum(v) && Number.isInteger(v);
  const free = out?.free ?? {};
  const web = out?.web ?? {};
  if (free.contortionism !== undefined && !(whole(free.contortionism) && free.contortionism > 0)) fail("contortionism: not a positive whole number");
  for (const key of ["breakPenalty", "grabbedAt"]) if (web[key] !== undefined && !(whole(web[key]) && web[key] < 0)) fail(`${key}: not a negative whole number`);
  const sizes = ["sizeBonusLarge", "sizeBonusHuge", "sizeBonusGigantic", "sizeBonusColossal"];
  for (const key of sizes) if (web[key] !== undefined && !(whole(web[key]) && web[key] > 0)) fail(`${key}: not a positive whole number`);
  for (let i = 1; i < sizes.length; i++) if (isNum(web[sizes[i - 1]]) && isNum(web[sizes[i]]) && !(web[sizes[i]] > web[sizes[i - 1]])) fail(`${sizes[i]}: not above ${sizes[i - 1]}`);
  for (const key of ["cutAc", "burnAc"]) if (web[key] !== undefined && !whole(web[key])) fail(`${key}: not a whole number`);
  if (web.burnDamage !== undefined && !/^\d+d\d+$/.test(String(web.burnDamage))) fail("burnDamage: not a formula of the shape NdM");
  if (web.burnRounds !== undefined && !(whole(web.burnRounds) && web.burnRounds >= 1)) fail("burnRounds: not a positive whole number");
};
// The expedition grid: every declared row read, a figure in both cells, and
// every row holding the same ratio between them (the binding takes that ratio
// and refuses a grid that disagrees with itself). The prose windows: each hours
// window holds a count of hours the binding reads, and the wilderness scale is
// a number above zero. Shape only; no figure is named.
VERIFY["travel.expeditionRows"] = (out, extraction, fail) => {
  for (const spec of extraction.rows) {
    const row = out?.[spec.key];
    if (!row || isMissingRow(row)) { fail(`${spec.key}: row not read`); continue; }
    for (const key of ["feet", "miles"]) if (parseFigure(row[key]) == null) fail(`${spec.key}: ${key} holds no figure`);
  }
  if (feetPerMilePerDay(out) == null) fail("rows: they do not all hold one ratio between feet and miles");
};
VERIFY["travel.expeditionProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["dedicatedDay", "forcedDay", "ancillaryDay"]) {
    if (out?.[key] !== undefined && parseHours(out[key]) == null) fail(`${key}: names no count of hours`);
  }
  if (isNum(out?.wildernessScale) && !(out.wildernessScale > 0)) fail("wildernessScale: not above zero");
};
// The monster size frontage row: the one declared row, every category's cell
// read and holding a figure the frontage reader takes. Shape only; no figure is
// named.
VERIFY["monsters.sizeFrontage"] = (out, extraction, fail) => {
  const row = out?.[extraction.rows[0].key];
  if (!row || isMissingRow(row)) return fail("squares: row not read");
  for (const col of extraction.cellColumns) {
    if (!isText(row[col.key])) fail(`${col.key}: empty or non-text`);
    else if (!parseFrontage(row[col.key])) fail(`${col.key}: parseFrontage reads no figure`);
  }
  for (const col of extraction.cellColumns) if (!SIZES[col.key]) fail(`${col.key}: not a size category the monsters feature declares`);
  for (const key of Object.keys(SIZES)) if (extraction.cellColumns.every((col) => !(col.key === key))) fail(`${key}: a declared size category the extraction does not read`);
};
// The size bands: a weight row and a height row, every category's cell read and
// holding a band `parseBand` takes, each row a ladder (open below at the smallest
// category, open above at the largest, a stated lower edge rising at every
// larger one), and the weight row read by `sizeOfWeight` places each category's
// own lower edge in that category. Shape only; no figure is named.
VERIFY["monsters.sizeBands"] = (out, extraction, fail) => {
  const keys = extraction.cellColumns.map((col) => col.key);
  for (const key of keys) if (!SIZES[key]) fail(`${key}: not a size category the monsters feature declares`);
  for (const key of Object.keys(SIZES)) if (!keys.includes(key)) fail(`${key}: a declared size category the extraction does not read`);
  const bands = {};
  for (const spec of extraction.rows) {
    const row = out?.[spec.key];
    if (!row || isMissingRow(row)) { fail(`${spec.key}: row not read`); continue; }
    bands[spec.key] = {};
    for (const key of keys) {
      if (!isText(row[key])) fail(`${spec.key}.${key}: empty or non-text`);
      else if (!(bands[spec.key][key] = parseBand(row[key]))) fail(`${spec.key}.${key}: parseBand reads no band`);
    }
  }
  for (const [rowKey, row] of Object.entries(bands)) {
    keys.forEach((key, i) => {
      const band = row[key];
      if (!band) return;
      if (i === 0 && band.min !== null) fail(`${rowKey}.${key}: the smallest category is not open below`);
      if (i > 0 && band.min === null) fail(`${rowKey}.${key}: no lower edge`);
      if (i > 0 && row[keys[i - 1]] && !(band.min > row[keys[i - 1]].min)) fail(`${rowKey}.${key}: lower edge does not rise past the category before`);
      if (i < keys.length - 1 && band.max === null) fail(`${rowKey}.${key}: no upper edge`);
      if (i === keys.length - 1 && band.max !== null) fail(`${rowKey}.${key}: the largest category is not open above`);
    });
  }
  if (bands.weight && keys.every((key) => bands.weight[key])) {
    resetTables();
    registerTable({ id: "monsters", tables: { sizeBands: out } }, { priority: PRIORITY.WORLD });
    keys.forEach((key) => {
      const edge = bands.weight[key].min;
      if (edge !== null && sizeOfWeight(edge + (bands.weight[key].minExclusive ? 0.01 : 0)) !== key) fail(`weight.${key}: sizeOfWeight does not place its own lower edge in it`);
    });
    resetTables();
  }
};
// The load rule: a multiple above one and a share between none and all, each a
// figure `loadRule` accepts. Shape only; no figure is named.
VERIFY["monsters.loadRule"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.maxMultiple) && !(out.maxMultiple > 1)) fail("maxMultiple: not above one");
  if (isNum(out?.speedShare) && !(out.speedShare > 0 && out.speedShare < 1)) fail("speedShare: not a share between none and all");
};
// The default attribute score: a whole figure above zero. Shape only.
VERIFY["monsters.defaultScore"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.score) && !(Number.isInteger(out.score) && out.score > 0)) fail("score: not a whole figure above zero");
};
// The Strength modifier grid: one header row whose cells each read as a band of
// average damage, ascending, then score rows keyed by a whole score, each cell a
// whole figure in every band column; fewer rows than the generic spec run, so the
// run was not exhausted. Shape only; no band and no figure is named.
VERIFY["monsters.strengthAttack"] = (out, extraction, fail) => {
  const rows = Object.entries(out ?? {});
  const heads = rows.filter(([, row]) => row?.header === true);
  if (heads.length !== 1) return fail(`${heads.length} header row(s), not one`);
  const columns = extraction.cellColumns.map((col) => col.key);
  for (const key of columns) if (!isText(heads[0][1][key])) fail(`header ${key}: empty or non-text`);
  resetTables();
  registerTable({ id: "monsters", tables: { strengthAttack: out } }, { priority: PRIORITY.WORLD });
  const bands = strengthBands();
  resetTables();
  if (!bands) fail("a header cell reads as no band");
  else {
    if (bands.length !== columns.length) fail("a column reads as no band");
    if (bands[0].min !== null || bands.at(-1).max !== null) fail("the first band is not open below or the last not open above");
    bands.slice(1).forEach((band, i) => {
      if (!(band.min > (bands[i].max ?? Infinity))) fail(`${band.key}: not above the band before it`);
    });
  }
  const scores = rows.filter(([, row]) => row?.header !== true);
  if (!scores.length) fail("no score row read");
  if (rows.length >= extraction.rows.length) fail("as many rows as specs: the run may have stopped short");
  let last = -Infinity;
  for (const [key, row] of scores) {
    if (isMissingRow(row)) fail(`row ${key}: read missing`);
    else if (!/^\d+$/.test(key) || Number(key) <= last) fail(`row ${key}: not a whole score above the one before`);
    else for (const col of columns) if (!Number.isInteger(row[col])) fail(`row ${key}: ${col} is not a whole figure`);
    last = Number(key);
  }
};
// The natural weapons per damage type: at least one row read, each a damage
// type the vocabulary declares holding a list of plain words. Shape only; no
// weapon is named.
VERIFY["monsters.naturalWeaponDamage"] = (out, extraction, fail) => {
  const rows = Object.entries(out ?? {}).filter(([, row]) => !isMissingRow(row));
  if (!rows.length) fail("no damage-type row read");
  for (const [type, row] of rows) {
    if (!Object.hasOwn(DAMAGE_TYPES, type)) fail(`row ${type}: not a damage type the vocabulary declares`);
    else if (!Array.isArray(row.weapons) || !row.weapons.length) fail(`row ${type}: weapons is not a non-empty list`);
    else if (row.weapons.some((w) => !isText(w) || /[,()“”]/.test(w))) fail(`row ${type}: a weapon word carries list punctuation`);
  }
};
// The body forms: rows minted from the print, so each key is the slug of the
// row's own label and each row holds a text sample cell; fewer rows than the
// generic spec run, so the run was not exhausted; and every glyph the band
// wears is keyed to a row that was read. Shape only; no form is named.
VERIFY["monsters.bodyForms"] = (out, extraction, fail) => {
  const rows = Object.entries(out ?? {});
  if (!rows.length) fail("no row read");
  if (rows.length >= extraction.rows.length) fail("as many rows as specs: the run may have stopped short");
  for (const [key, row] of rows) {
    if (isMissingRow(row)) fail(`row ${key}: read missing`);
    else if (!isText(row.label) || slugLabel(row.label) !== key) fail(`row ${key}: key is not the slug of its label`);
    else if (!isText(row.example)) fail(`row ${key}: no sample text`);
    else if (/\d/.test(row.example) || row.example.length > 120) fail(`row ${key}: sample is not a plain list of names`);
  }
  const hashes = new Set(rows.map(([key]) => printKey(key)));
  const unread = Object.keys(BODY_FORM_ICONS).filter((hash) => !hashes.has(hash));
  if (unread.length) fail(`${unread.length} glyph key(s) match no row read`);
};
// The organisation tables (breed columns): rows minted from the print, one
// column per header word on every row, and each column key the slug of a
// Variant of the beastman family, which is what `monsters/organisation.mjs`
// and the template's axes address a breed by. `cell` checks one cell's shape,
// `ladder` that a roll column's bands run on from 1 without a gap or an
// overlap, `rows` the count of rows the page prints. Shape only; no row, breed
// or figure is named.
const FAMILY_VARIANT_KEYS = (() => {
  const book = JSON.parse(fs.readFileSync(new URL("../../cookbook/mm.json", import.meta.url), "utf8"));
  return new Set((book.families?.["mm.familyBeastman"]?.members ?? []).map((m) => slugLabel(m.variant)));
})();
const organisationGrid = (out, extraction, fail, { cell, ladder = false, rows: expected }) => {
  const rows = Object.entries(out ?? {});
  if (!rows.length) return fail("no row read");
  if (rows.length >= extraction.rows.length) fail("as many rows as specs: the run may have stopped short");
  if (rows.length !== expected) fail(`${rows.length} rows read, the page prints ${expected}`);
  const columns = Object.keys(rows[0][1]).filter((k) => k !== "label");
  if (columns.length < 2) fail("fewer than two breed columns read");
  for (const col of columns) if (!FAMILY_VARIANT_KEYS.has(col)) fail(`column ${col}: not a Variant key of the family`);
  for (const [key, row] of rows) {
    if (isMissingRow(row)) { fail(`row ${key}: read missing`); continue; }
    if (!isText(row.label) || slugLabel(row.label) !== key) fail(`row ${key}: key is not the slug of its label`);
    const own = Object.keys(row).filter((k) => k !== "label");
    if (own.length !== columns.length || own.some((k) => !columns.includes(k))) fail(`row ${key}: its columns differ from the table's`);
    for (const col of columns) if (row[col] !== null && !cell(row[col])) fail(`row ${key}, column ${col}: unexpected cell shape`);
  }
  if (!ladder) return;
  for (const col of columns) {
    const bands = rows.map(([, row]) => row[col]).filter(Boolean).sort((a, b) => a.min - b.min);
    if (!bands.length) fail(`column ${col}: no band`);
    else if (bands[0].min !== 1 || bands.some((b, i) => i && b.min !== bands[i - 1].max + 1)) fail(`column ${col}: bands do not run on from 1 without a gap or an overlap`);
  }
};
const isBand = (b) => Number.isInteger(b?.min) && Number.isInteger(b?.max) && b.min >= 1 && b.min <= b.max;
VERIFY["monsters.beastmanVillage"] = (out, extraction, fail) => organisationGrid(out, extraction, fail, { cell: isText, rows: 7 });
VERIFY["monsters.beastmanLeaders"] = (out, extraction, fail) => organisationGrid(out, extraction, fail, {
  cell: (c) => Number.isInteger(c.ac) && isText(c.armour) && isText(c.hd) && Number.isInteger(c.hp) && c.hp > 0 && isText(c.die) && (c.dmg === null || Number.isInteger(c.dmg)),
  rows: 3,
});
VERIFY["monsters.beastmanSpecialTroops"] = (out, extraction, fail) => organisationGrid(out, extraction, fail, { cell: isBand, ladder: true, rows: 7 });
VERIFY["monsters.beastmanTraits"] = (out, extraction, fail) => organisationGrid(out, extraction, fail, { cell: isBand, ladder: true, rows: 10 });
// The paragraphs under those tables and the optional equipment (`rowsFrom`):
// a row per table row, under the table's own key; a row per equipment heading;
// the count of figures each paragraph prints (by ordinal, in print order); and
// the kind of each figure. No row, item, breed or figure is named here, and no
// value is asserted: a count is how many figures a paragraph prints.
const isSigned = (v) => Number.isInteger(v) && v !== 0;
const isDiceText = (v) => typeof v === "string" && /^\d+d\d+$/.test(v);
const isPlainText = (v) => isText(v) && /^[a-z][a-z -]*$/.test(v);
const isPct = (v) => Number.isInteger(v) && v > 0 && v <= 100;
const rowFigures = (row) => Object.keys(row).filter((k) => k !== "label" && k !== "figuresFrom");
const FIGURE_KINDS = {
  attack: isSigned, acReduction: Number.isInteger, armourBump: isSigned, xpAbilities: Number.isInteger,
  vulnerableAttack: isSigned, damageDiceTimes: Number.isInteger, opponentSurprise: isSigned, initiative: isSigned,
  avoidSurprise: isSigned, overrunPenaltyCut: Number.isInteger, opponentSave: isSigned, proficiency: isPlainText,
  morale: isSigned, strategy: isSigned, proficiencyRanks: Number.isInteger, treasurePct: isPct, beastDice: isDiceText,
  saveQualifier: isPlainText, saveCircumstance: isPlainText,
  subjectKinds: isPlainText, whileEngaged: isPlainText,
  saveKind: isPlainText, immunityTurns: Number.isInteger, condition: isPlainText, durationTurns: Number.isInteger,
  durationMinutes: Number.isInteger, round: Number.isInteger, riderDice: isDiceText, wearerLevel: Number.isInteger,
  throw: Number.isInteger, fuseDice: isDiceText, fumble: Number.isInteger, saveFraction: (v) => v > 0 && v < 1,
  saveMod: isSigned, radius: Number.isInteger, penalty: isSigned, healDice: isDiceText, successHealDice: isDiceText,
  swigs: isDiceText, ac: isSigned, reductionPerDie: Number.isInteger, delayTurns: Number.isInteger, bonus: isSigned,
  outnumberedMorale: isSigned, targetCondition: isPlainText, targetBand: isPlainText, waivesCharge: isPlainText, waivesRun: isPlainText,
  outnumber: (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isInteger),
  damage: (v) => Number.isInteger(v) || isDiceText(v),
  naturalDice: (v) => Boolean(v) && typeof v === "object" && Object.values(v).every((d) => Array.isArray(d) && d.length > 0 && d.every(isText)),
  blast: (v) => Array.isArray(v) && v.length > 1 && v.every((b) => Number.isInteger(b.lb) && isDiceText(b.dice) && Number.isInteger(b.radius) && Array.isArray(b.types) && b.types.length > 0 && b.types.every((t) => DAMAGE_TYPES[t])),
};
const READS = {};
const paragraphRows = (out, extraction, fail, { counts, keysFrom }) => {
  const rows = Object.entries(out ?? {});
  if (rows.length !== counts.length) fail(`${rows.length} rows read, the page prints ${counts.length}`);
  if (keysFrom) {
    const table = Object.keys(READS[keysFrom] ?? {});
    if (!table.length) fail(`the table ${keysFrom} was not read`);
    else if (rows.map(([k]) => k).join() !== table.join()) fail(`the row keys are not ${keysFrom}'s`);
  }
  rows.forEach(([key, row], i) => {
    const n = `row ${i + 1}`;
    if (!isText(row.label) || (keysFrom ? false : slugLabel(row.label) !== key)) fail(`${n}: no printed label, or a key that is not its slug`);
    const figures = rowFigures(row);
    if (figures.length !== counts[i]) fail(`${n}: ${figures.length} figures read, the page prints ${counts[i]}`);
    for (const k of figures) {
      const ok = FIGURE_KINDS[k];
      if (ok && !ok(row[k])) fail(`${n}: figure ${k} has an unexpected shape`);
    }
    for (const k of ["ranks", "troops", "kinds"]) if (row[k] !== undefined && !(Array.isArray(row[k]) && row[k].length && row[k].every(isText))) fail(`${n}: ${k} is not a list of keys`);
    for (const rank of row.ranks ?? []) if (!ROLE_ORDER.includes(rank)) fail(`${n}: ${rank} is not a role key`);
    for (const breed of [...Object.keys(row.mounts ?? {}), ...Object.keys(row.alongside ?? {}), ...Object.keys(row.sizes ?? {}), ...Object.keys(row.naturalDice ?? {})]) {
      if (!FAMILY_VARIANT_KEYS.has(breed)) fail(`${n}: ${breed} is not a Variant key of the family`);
    }
    for (const c of Array.isArray(row.carry) ? row.carry : []) if (!isPct(c.pct) || (c.scope !== undefined && !["gang", "warband", "village", "lair"].includes(c.scope))) fail(`${n}: a carry chance has an unexpected shape`);
    if (row.carry && !Array.isArray(row.carry)) {
      const items = Object.keys(READS["monsters.beastmanEquipment"] ?? {});
      for (const [item, pct] of Object.entries(row.carry)) if (!items.includes(item) || !isPct(pct)) fail(`${n}: a carry share names no equipment row, or is not a percentage`);
    }
  });
};
VERIFY["monsters.beastmanTroopRules"] = (out, extraction, fail) => paragraphRows(out, extraction, fail, { counts: [5, 5, 2, 4, 4, 3, 2], keysFrom: "monsters.beastmanSpecialTroops" });
VERIFY["monsters.beastmanTraitRules"] = (out, extraction, fail) => {
  paragraphRows(out, extraction, fail, { counts: [1, 5, 2, 2, 4, 2, 2, 1, 1, 7], keysFrom: "monsters.beastmanTraits" });
  // The one paragraph that calls a save of those it engages names who (read as the page's words, every word of which folds onto a kind key) and that the subject is held engaged; no other paragraph holds either key.
  const rows = Object.values(out ?? {});
  const engaging = rows.filter((r) => r.saveKind !== undefined);
  if (engaging.length !== 1) fail("exactly one trait paragraph should call a save");
  else {
    const [row] = engaging;
    const { kinds, unresolved } = matchKinds(row.subjectKinds ?? "", Object.keys(MONSTER_TYPES));
    if (!kinds.length || unresolved.length) fail("the engaged paragraph's subjects do not all fold onto kind keys");
    if (!isPlainText(row.whileEngaged)) fail("the engaged paragraph's hold on its subject was not read");
    if (!condition(row.condition)) fail("the engaged paragraph's condition does not fold onto the conditions catalogue");
  }
  if (rows.filter((r) => r.subjectKinds !== undefined || r.whileEngaged !== undefined).length !== engaging.length) fail("a paragraph with no save holds a subject or an engagement key");
};
VERIFY["monsters.beastmanEquipment"] = (out, extraction, fail) => {
  paragraphRows(out, extraction, fail, { counts: [5, 10, 5, 7, 7, 4, 3, 6, 7] });
  const rows = Object.values(out ?? {});
  const kinds = rows.filter((r) => r.reachKind !== undefined);
  if (kinds.length !== 2 || kinds.some((r) => typeof r.reachKind !== "string" || !isText(r.reachKind))) fail("the reach qualifier is read as a word for the two paragraphs that name who a reach meets");
  // The two words a saving-throw bonus is against: one paragraph names both, and both resolve through the generator's own resolver (the circumstance onto the catalogue, the qualifier onto the magic flag).
  const against = rows.filter((r) => r.saveQualifier !== undefined || r.saveCircumstance !== undefined);
  if (against.length !== 1 || against[0].saveQualifier === undefined || against[0].saveCircumstance === undefined) fail("exactly one paragraph should name both the circumstance and the qualifier a saving-throw bonus is against");
  else if (!resolveSaveWhen(against[0], { circumstance: circumstanceOf })) fail("the saving-throw bonus's circumstance and qualifier do not both resolve to the catalogue and the magic flag");
  if (rows.filter((r) => r.proficiency !== undefined).length !== 1) fail("exactly one paragraph should name the proficiency its throw is made with");
  if (rows.filter((r) => r.figuresFrom).length !== 1) fail("exactly one paragraph should point at the extraction that reads its figures");
  if (rows.some((r) => !Array.isArray(r.carry) || !r.carry.length)) fail("a paragraph prints no carry chance");
  for (const r of rows) for (const t of r.troops ?? []) if (!Object.keys(READS["monsters.beastmanSpecialTroops"] ?? {}).includes(t)) fail("a troop key is not a row of the special-troop table");
};
VERIFY["monsters.beastmanOrganisation"] = (out, extraction, fail) => {
  const want = { split: 7, speech: 2, elite: 5 };
  for (const [id, n] of Object.entries(want)) {
    if (!out?.[id]) { fail(`block ${id}: not read`); continue; }
    const figs = Object.entries(out[id]);
    if (figs.length !== n) fail(`block ${id}: ${figs.length} figures read, the page prints ${n}`);
    for (const [k, v] of figs) if (!(typeof v === "number" || (typeof v === "string" && isText(v)))) fail(`block ${id}: figure ${k} has an unexpected shape`);
  }
  if (out?.split && !["up", "down"].includes(out.split.archerRound)) fail("block split: a rounding is not read");
  if (out?.elite && !/^[A-Z]+ p\.\d+$/.test(out.elite.battleCite ?? "")) fail("block elite: the page reference is not read as a citation");
};
// The armour limits on abilities: a skill list the binding can split, a phrase
// holding a ladder word the consumer maps to a rung, and a shield window. Shape
// only; no skill, rung or rule is named.
VERIFY["acks.classBuilder.thiefLimits"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const limits = parseArmourLimits(out);
  if (!limits?.names.length) fail("skills: no name read");
  else if (limits.names.some((n) => !/^[A-Z][A-Z' -]*$/i.test(n))) fail("skills: a name carries punctuation or a figure");
  if (!limits?.armourMax) fail("forbidden: names no ladder word the consumer maps to a rung");
  if (limits?.noShield === null) fail("noShield: nothing read");
};
// The weapon-narrowing penalty: the fighting value it starts from and the
// experience it adds per power gained, each a positive whole number the
// builder's assembly prices a row from. Shape only; no figure is named.
VERIFY["acks.classBuilder.tradeoffPenalty"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const key of ["minFighting", "perPower"]) if (isNum(out?.[key]) && !(Number.isInteger(out[key]) && out[key] > 0)) fail(`${key}: not a positive whole number`);
};
// Prose tables with nothing beyond declared keys and finite numbers.
for (const id of [
  "availability.marketRulesProse", "availability.bargainingProse", "magicItems.priceProse",
  "mercantile.impactProse", "mercantile.priceShiftProse", "influence.agingRule",
]) VERIFY[id] = (out, extraction, fail) => proseKeys(out, extraction, fail);
// The jumping passages: every window must read through the binding's own
// parsers into the figures formation/jumping.mjs takes (the Acrobatics ceiling
// and bonus bands included). Shape only; no figure is named.
/** Names each key of `keys` the assembled table does not hold. */
const missingFigures = (table, keys, fail) => {
  for (const key of keys) if (table?.[key] === undefined) fail(`${key}: the binding reads no figure from the window`);
};
VERIFY["formation.jumpingProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  missingFigures(assembleJumping(out, {}), ["leapPlus", "leapMinimum", "jumpDie", "feetPerStone", "runUpFeet", "standingShare"], fail);
};
// The Squeezing passage: every window must read through the binding's own
// parsers into its figure, each a positive number. Shape only; no figure is named.
VERIFY["formation.squeezingProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const figures = assembleSqueezing(out);
  missingFigures(figures, ["chokepointFeet", "contortionismBonus", "escapeFeet", "escapePenaltyStep", "squeezeBotchBand"], fail);
  for (const [key, n] of Object.entries(figures)) if (!(n > 0)) fail(`${key}: not above zero`);
};
// The faster-pace paragraphs: each window must read through the binding's own
// parser into its pair of sizes, both above zero, and the same paragraph into
// the speed each pace moves at: the base window the exploration-speed branch,
// the pace window two shares of a named speed that agree with the sizes' order.
// Shape only; no figure is named.
for (const [table, key, rateKey] of [
  ["climbPaceProse", "climbPacePenalties", "climbPaceRates"],
  ["crawlPaceProse", "crawlPacePenalties", "crawlPaceRates"],
  ["balancePaceProse", "balancePacePenalties", "balancePaceRates"],
]) {
  VERIFY[`formation.${table}`] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const pair = assemblePacePenalties({ [table]: out })[key];
    if (!pair) return fail(`${key}: the window did not read as two sizes`);
    if (pair.length !== 2 || pair.some((n) => !(n > 0))) fail(`${key}: not two sizes above zero`);
    const rates = assemblePaceRates({ [table]: out })[rateKey] ?? {};
    for (const pace of ["normal", "faster", "fastest"]) {
      if (!rates[pace]) fail(`${rateKey}.${pace}: the window did not read as a share of a speed`);
    }
    if (rates.normal && rates.normal.speed !== "exploration") fail(`${rateKey}.normal: not the exploration speed`);
    if (pair[0] === pair[1]) fail(`${key}: the two sizes collide`);
  };
}
VERIFY["formation.jumpingLandingProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const landing = assembleJumping({}, out);
  missingFigures(landing, ["creatureSpeedBase", "creatureDex", "shortfallDie", "acrobaticsDexCap", "extendedDexBands"], fail);
  // The bands are rows of whole numbers, ascending and apart, and the ceiling a whole number above zero.
  const bands = landing.extendedDexBands;
  if (bands !== undefined && !(Array.isArray(bands) && bands.every((b, i) => [b.min, b.max, b.mod].every(Number.isInteger) && b.max >= b.min && (i === 0 || b.min > bands[i - 1].max)))) {
    fail("extendedDexBands: not ascending whole-number rows");
  }
  if (landing.acrobaticsDexCap !== undefined && !(Number.isInteger(landing.acrobaticsDexCap) && landing.acrobaticsDexCap > 0)) {
    fail("acrobaticsDexCap: not a positive whole number");
  }
  missingFigures(assembleFall(out?.fall), ["die", "feetPerDie"], fail);
};
// The Spelunking grids: every row read, and the binding takes a stretch, a
// target or a refusal, a helplessness, a botch band and a success rate for
// each of the six obstacles.
VERIFY["formation.spelunkingGrid"] = (out, extraction, fail) => {
  for (const spec of extraction.rows) if (!out?.[spec.key] || isMissingRow(out[spec.key])) fail(`${spec.key}: row not read`);
  const table = assembleSpelunking(out);
  if (table.stretchFeet == null) fail("stretchFeet: the binding reads no distance from the grids");
  for (const kind of SPELUNKING_COLUMNS.flat()) {
    if (table.adventuring?.[kind] === undefined) fail(`${kind}: the binding reads no target or refusal`);
    if (typeof table.vulnerable?.[kind] !== "boolean") fail(`${kind}: the binding reads no helplessness`);
    if (!table.botchBand?.[kind]) fail(`${kind}: the binding reads no botch band`);
    if (!table.progress?.[kind]?.success) fail(`${kind}: the binding reads no success rate`);
  }
};
// The same grids' failed- and botched-throw rows: every row read, and the
// binding takes both outcomes for each of the six obstacles, and a slower
// failed-throw rate for at least one (the grid prints it for one).
VERIFY["formation.spelunkingOutcomeGrid"] = (out, extraction, fail) => {
  for (const spec of extraction.rows) if (!out?.[spec.key] || isMissingRow(out[spec.key])) fail(`${spec.key}: row not read`);
  const table = assembleSpelunkingOutcomes(out);
  for (const kind of SPELUNKING_COLUMNS.flat()) {
    for (const which of ["fail", "botch"]) if (!table[kind]?.[which]) fail(`${kind}.${which}: the binding reads no outcome`);
  }
  const rates = assembleSpelunking({}, out).progress ?? {};
  if (Object.values(rates).every((rate) => !rate.fail)) fail("progress: no failed-throw cell reads a rate");
  // A duration is read only from a cell that counts rounds, and at least one outcome prints one.
  const counted = SPELUNKING_COLUMNS.flat().flatMap((kind) => ["fail", "botch"].map((which) => table[kind]?.[which])).filter((cell) => cell && "rounds" in cell);
  if (!counted.length) fail("rounds: no outcome cell reads a duration");
  if (counted.some((cell) => !(Number.isInteger(cell.rounds) && cell.rounds > 0))) fail("rounds: not a positive whole number");
  if (counted.some((cell) => !/round/i.test(cell.text))) fail("rounds: read from a cell that names no round");
};
// The door grid: the rows are minted by ordinal over a generic run, so the run
// must not be exhausted; every row read holds a label and a notes cell, the
// binding keeps every one, ordinals are the rows' places in print order, and a
// batter, where a notes cell names one, is a count of turns or rounds with a
// tool word. The grid prints a batter for some doors and none for others. Shape
// only; no door, count or tool is named.
VERIFY["formation.doorGrid"] = (out, extraction, fail) => {
  const rows = Object.entries(out ?? {}).filter(([, row]) => !isMissingRow(row));
  if (rows.length < 2) fail("fewer than two door rows read");
  if (rows.length >= extraction.rows.length) fail("as many rows as specs: the run may have stopped short");
  rows.forEach(([key, row], i) => {
    if (key !== `door${i + 1}`) fail(`${key}: not the ordinal of its place`);
    if (!isText(row.label) || row.label.length > 120) fail(`${key}: label empty or too long to be one row's`);
    if (!isText(row.notes)) fail(`${key}: notes cell empty or non-text`);
  });
  const doors = assembleDoors(out);
  if (doors.length !== rows.length) fail("the binding keeps fewer rows than the grid read");
  doors.forEach((d, i) => { if (d.ordinal !== i + 1) fail(`row ${i + 1}: ordinal is not its place`); });
  if (new Set(doors.map((d) => `${d.ordinal} ${d.label}`)).size !== doors.length) fail("two rows share an ordinal and label");
  const batters = doors.filter((d) => d.batter);
  if (!batters.length) fail("no row names a batter");
  if (batters.length === doors.length) fail("every row names a batter: a notes cell may have welded another's");
  for (const { ordinal, batter } of batters) {
    if (!(Number.isInteger(batter.count) && batter.count > 0)) fail(`row ${ordinal}: batter count is not a positive whole number`);
    if (!["turn", "round"].includes(batter.unit)) fail(`row ${ordinal}: batter unit is neither turn nor round`);
    if (!isText(batter.tool)) fail(`row ${ordinal}: batter tool is empty`);
  }
};
// The bash paragraph: every window reads through the binding's own parsers into
// its figure, each a whole number or a magnitude above zero. Shape only; no
// figure is named.
VERIFY["formation.bashProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const figures = assembleBash(out);
  missingFigures(figures, ["bashStrengthFactor", "bashPairBonus", "bashCrowbarBonus", "bashSizeBonus", "bashSizePenalty", "bashSpikePenalty", "doorSpikeMax", "bashBotchBand", "bashReboundDamage"], fail);
  for (const [key, n] of Object.entries(figures)) if (!(n > 0)) fail(`${key}: not above zero`);
  for (const key of ["doorSpikeMax", "bashBotchBand", "bashReboundDamage"]) if (figures[key] !== undefined && !Number.isInteger(figures[key])) fail(`${key}: not a whole number`);
};
// The grappling hook paragraph: each window must read through the binding's own
// parsers, the bands as ascending whole-number rows. Shape only; no figure is named.
VERIFY["formation.grappleProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const figures = assembleGrapple(out);
  missingFigures(figures, ["grappleRangePenalties", "grappleCounterweightAc", "grappleSlipBand"], fail);
  const bands = figures.grappleRangePenalties;
  if (bands !== undefined && bands.some((b, i) => !([b.min, b.max, b.penalty].every(Number.isInteger) && b.penalty > 0 && (i === 0 || b.min > bands[i - 1].max)))) fail("grappleRangePenalties: not ascending whole-number rows");
  if (figures.grappleSlipBand !== undefined && !(figures.grappleSlipBand >= 1)) fail("grappleSlipBand: not a natural result");
};
// Rigging: each window must read through the binding's own parsers into its
// figure, the rounds whole numbers and the load above zero. Shape only; no
// figure is named.
VERIFY["formation.rappelRigProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  missingFigures(assembleRigging(out), ["rappelSecureRounds"], fail);
};
VERIFY["formation.crawlRigProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const figures = assembleRigging({}, out);
  missingFigures(figures, ["traverseSecureRounds", "traverseTightenRounds", "traverseLoadPerRope"], fail);
  for (const key of ["traverseSecureRounds", "traverseTightenRounds"]) if (figures[key] !== undefined && !Number.isInteger(figures[key])) fail(`${key}: not a whole number`);
};
// Belaying: both windows must read through the binding's own parser, the band a
// natural result and the margin a whole number. Shape only; no figure is named.
VERIFY["formation.belayProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const figures = assembleBelay(out);
  missingFigures(figures, ["belayDangerBand", "belayDangerMargin"], fail);
  if (figures.belayDangerBand !== undefined && !(figures.belayDangerBand >= 1)) fail("belayDangerBand: not a natural result");
};
// The street's two dice: each window must name a die the binding rebuilds.
VERIFY["cityTravel.streetDieProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (parseDie(out?.die) === null) fail("die: names no dice");
};
VERIFY["cityTravel.afterDarkProse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (parseDie(out?.die) === null) fail("die: names no dice");
  if (!/adding\s+\d+\s+to\s+the\s+roll/i.test(String(out?.shift ?? ""))) fail("shift: names no figure added to the roll");
};

/* ------------------------- the weapon prose windows ------------------------ */

// Each window must hold the shape its list parser reads: the numbered options
// yield nouns, the focus sentence yields a group, a damage type's sentence
// yields the weapons it is dealt by, a flask or torch yields a die and an icon's
// type, and the description folios yield text that cuts into entries.
const nonEmptyWindow = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const v of extraction.values) if (out?.[v.key] !== undefined && !isText(out[v.key])) fail(`${v.key}: empty or non-text window`);
};
for (const id of ["weaponProse.martialProse", "weaponProse.narrowProse"]) {
  VERIFY[id] = (out, extraction, fail) => {
    nonEmptyWindow(out, extraction, fail);
    const options = parseOptions(out?.options);
    if (options.length < 2) fail("options: fewer than two numbered options read");
    if (options.every((nouns) => !nouns.length)) fail("options: no option yields a noun");
  };
}
// The Martial Training window must read as one contiguous marked list.
const verifyMartialMarkers = VERIFY["weaponProse.martialProse"];
VERIFY["weaponProse.martialProse"] = (out, extraction, fail) => {
  verifyMartialMarkers(out, extraction, fail);
  if (!parseMarkedOptions(out?.options).length) fail("options: the markers do not run from 1 without a gap");
};
// The selection window must hold all three lists, each agreeing with the total its own sentence prints.
VERIFY["weaponProse.selectionProse"] = (out, extraction, fail) => {
  nonEmptyWindow(out, extraction, fail);
  const levels = parseSelection(out?.levels);
  for (const level of ["restricted", "narrow", "broad"]) {
    if (!levels[level]) fail(`levels: the ${level} list did not read, or its total disagrees with its options`);
  }
  if (!/\bunrestricted:/i.test(String(out?.levels ?? ""))) fail("levels: the window ends before the unrestricted head");
};
VERIFY["weaponProse.focusProse"] = (out, extraction, fail) => {
  nonEmptyWindow(out, extraction, fail);
  if (!Object.keys(parseFocus(out?.list)).length) fail("list: no weapon focus group read");
};
for (const id of ["weaponProse.twoHandsFirst", "weaponProse.twoHandsSecond"]) {
  VERIFY[id] = (out, extraction, fail) => {
    nonEmptyWindow(out, extraction, fail);
    if (!/(?:^|\.\s)[a-z][a-z-]*(?:,\s[a-z-]+)?:\s/.test(String(out?.entries ?? ""))) fail("entries: no entry head in the window");
  };
}
VERIFY["weaponProse.throwableProse"] = (out, extraction, fail) => {
  nonEmptyWindow(out, extraction, fail);
  for (const v of extraction.values) {
    const read = parseThrowable(out?.[v.key]);
    if (v.key === "oil" && !read.damage) fail(`${v.key}: no die read`);
    if (!read.types?.length) fail(`${v.key}: no damage-type icon read`);
  }
};
VERIFY["weaponProse.damageTypeProse"] = (out, extraction, fail) => {
  nonEmptyWindow(out, extraction, fail);
  for (const v of extraction.values) if (!parseDealtBy(out?.[v.key]).length) fail(`${v.key}: no weapon list read`);
};

/* ------------------- the equipment document's one-sentence figures ------------------- */

VERIFY["equipment.weaponFinesse"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  const sizes = out?.sizes;
  if (!Array.isArray(sizes) || !sizes.length) return fail("sizes: no size word read");
  if (sizes.some((s) => !["tiny", "small", "medium", "large"].includes(s))) fail("sizes: a word outside the size vocabulary");
};
VERIFY["equipment.unarmedStrike"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (!/^\d+d\d+$/.test(String(out?.damage ?? ""))) fail("damage: not a dice expression");
};
VERIFY["equipment.itemLoss"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.threshold) && out.threshold >= 0) fail("threshold: not below zero");
  for (const key of ["step", "clothingStones", "lightMax", "heavyMin", "acPerStone"]) {
    if (isNum(out?.[key]) && out[key] <= 0) fail(`${key}: not a positive figure`);
  }
  if (isNum(out?.lightMax) && isNum(out?.heavyMin) && out.heavyMin < out.lightMax) fail("heavyMin: below lightMax");
};
// A manoeuvre's penalty is a modifier, so it is a signed figure below zero; a
// reduction or a bonus is above zero; a save modifier is either sign but not 0.
VERIFY["equipment.maneuverDisarm"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.disarm) && !(out.disarm < 0)) fail("disarm: not below zero");
  if (isNum(out?.twoHandedSave) && !(out.twoHandedSave > 0)) fail("twoHandedSave: not above zero");
};
VERIFY["equipment.maneuverPenalties"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const v of extraction.values) if (isNum(out?.[v.key]) && !(out[v.key] < 0)) fail(`${v.key}: not below zero`);
  if (isNum(out?.sunder) && isNum(out?.sunderShaft) && out.sunder === out.sunderShaft) fail("sunder: the shaft figure was read twice");
};
VERIFY["equipment.combatTrickery"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.reduction) && !(out.reduction > 0)) fail("reduction: not above zero");
  if (isNum(out?.noSaveReduction) && !(out.noSaveReduction > 0)) fail("noSaveReduction: not above zero");
  if (isNum(out?.saveMod) && out.saveMod === 0) fail("saveMod: zero");
  if (isNum(out?.reduction) && isNum(out?.noSaveReduction) && out.reduction === out.noSaveReduction) fail("noSaveReduction: the first reduction was read twice");
};
VERIFY["equipment.maneuverQualities"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const v of extraction.values) if (isNum(out?.[v.key]) && !(out[v.key] > 0)) fail(`${v.key}: not above zero`);
};
VERIFY["equipment.hookedWeapon"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.reduction) && !(out.reduction > 0)) fail("reduction: not above zero");
  if (isNum(out?.saveMod) && out.saveMod === 0) fail("saveMod: zero");
};
// The scavenged penalty cap is a floor, so a signed figure below zero.
VERIFY["equipment.scavengedCaps"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.penalty) && !(out.penalty < 0)) fail("penalty: not below zero");
};
// A spell book's figures are whole counts and prices: pages above zero, a price and a per-level value not below it.
VERIFY["equipment.spellBookPages"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  if (isNum(out?.pages) && !(Number.isInteger(out.pages) && out.pages > 0)) fail("pages: not a positive whole number");
};
for (const [table, key] of [["spellBookBlank", "value"], ["spellBookScribing", "perLevel"]]) {
  VERIFY[`equipment.${table}`] = (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (isNum(out?.[key]) && out[key] < 0) fail(`${key}: below zero`);
  };
}
// The weapon-switch costs: every declared step reads, each an ACCESS_COSTS id (`action` or `free`), and no step the page prints no cost for is invented.
VERIFY["equipment.weaponSwitch"] = (out, extraction, fail) => {
  proseKeys(out, extraction, fail);
  for (const v of extraction.values) if (out?.[v.key] !== undefined && !["action", "free"].includes(out[v.key])) fail(`${v.key}: not an access cost id`);
  const declared = new Set(extraction.values.map((v) => v.key));
  for (const key of Object.keys(out ?? {})) if (!declared.has(key)) fail(`${key}: a step no value declares`);
};
VERIFY["equipment.itemLossMaterials"] = (out, extraction, fail) => {
  for (const { key, row } of keyedRows(out, extraction, fail)) {
    if (!Array.isArray(row.materials)) fail(`row ${key}: materials is not a list`);
    else if (row.materials.some((m) => !isText(m) || /[,()“”]/.test(m))) fail(`row ${key}: a material word carries list punctuation`);
  }
};

/* ------------------------------- the domain ------------------------------- */

/** A dice expression `dice` and `diceFormula` return. */
const DICE = /^\d+d\d+$/;
/** A `gpRate` cell: a positive range in gp per a named unit. */
const isRate = (v) => isNum(v?.min) && isNum(v?.max) && v.min > 0 && v.max >= v.min && isText(v.per);
/** A `countBand` closed at both ends, or open on the side the options name. */
function isCountBand(b, { openAbove = false, openBelow = false } = {}) {
  if (!b || typeof b !== "object") return false;
  const lowOk = openBelow ? b.min === null : isNum(b.min) && b.min >= 0;
  const highOk = openAbove ? b.max === null : isNum(b.max) && (!isNum(b.min) || b.max >= b.min);
  return lowOk && highOk;
}

/** A keyed extraction (no `emit` container): every declared row present and not a placeholder. */
function keyedRows(out, extraction, fail) {
  return extraction.rows.flatMap((spec) => {
    const row = out?.[spec.key];
    if (row == null) return fail(`row ${spec.key}: absent`) ?? [];
    if (isMissingRow(row)) return fail(`row ${spec.key}: __missing placeholder`) ?? [];
    return [{ key: spec.key, row }];
  });
}

/** A `valueBlocks` extraction: every block read, and every value it declares present. */
function blockKeys(out, extraction, fail) {
  for (const block of extraction.valueBlocks) {
    const got = out?.[block.id];
    if (!got) { fail(`block ${block.id}: not read`); continue; }
    proseKeys(got, block, (msg) => fail(`block ${block.id}: ${msg}`));
  }
}

/** A ladder open above: every band bounded below, each next starting one past the last, the top one open. */
function openLadder(rows, fail) {
  rows.forEach((r, i) => {
    const label = r.key ?? i + 1;
    if (!isNum(r.min)) fail(`row ${label}: band has no finite minimum`);
    const next = rows[i + 1];
    if (!next) { if (r.max != null) fail(`row ${label}: top band is not open above`); return; }
    if (!isNum(r.max)) fail(`row ${label}: band has no finite maximum`);
    else if (next.min !== r.max + 1) fail(`row ${next.key ?? i + 2}: band does not follow the one before`);
  });
}

/** Strictly ascending finite numbers; a failure names the entry as `what` and its place. */
function ascending(values, what, fail) {
  values.forEach((v, i) => {
    if (!isNum(v)) fail(`${what} ${i + 1}: not a finite number`);
    else if (i && isNum(values[i - 1]) && !(v > values[i - 1])) fail(`${what} ${i + 1}: does not rise past the one before`);
  });
}

/**
 * Every declared rate row read: a rate, or null for a word in its cell. At
 * least one row is a rate, and every rate is per the same unit — a column
 * misbound to prose reads a null or a stray unit, never a full set of rates.
 */
function rateRows(out, extraction, fail) {
  const rates = [];
  for (const spec of extraction.rows) {
    const v = out?.[spec.key];
    if (v === undefined) fail(`${spec.key}: absent`);
    else if (v !== null && !isRate(v)) fail(`${spec.key}: neither a gp rate nor a word`);
    else if (v) rates.push(v);
  }
  if (!rates.length) fail("rows: no row reads a rate");
  if (new Set(rates.map((r) => r.per)).size > 1) fail("rows: the rates are per different units");
}

/**
 * A ladder largest first: the top band open above, the bottom one open below,
 * each band ending one below the floor of the band above it.
 */
function descendingLadder(rows, fail) {
  rows.forEach((r, i) => {
    const label = r.key ?? i + 1;
    const top = i === 0;
    const bottom = i === rows.length - 1;
    if (!isCountBand(r, { openAbove: top, openBelow: bottom })) fail(`row ${label}: not a band${top ? " open above" : bottom ? " open below" : ""}`);
    else if (!top && isNum(rows[i - 1].min) && r.max !== rows[i - 1].min - 1) fail(`row ${label}: band does not end below the one above`);
  });
}

Object.assign(VERIFY, {
  "domain.strongholdMinimum": (out, extraction, fail) => {
    for (const { key, row } of keyedRows(out, extraction, fail)) {
      const cells = extraction.cellColumns.map((c) => row[c.key]);
      // The header row is each column's hex across, in miles; the body rows are gp.
      const whole = key !== "hexMiles";
      if (cells.some((c) => !(isNum(c) && c > 0 && (!whole || Number.isInteger(c))))) fail(`row ${key}: a hex cell is not a positive ${whole ? "whole " : ""}number`);
      else ascending(cells, `row ${key} hex`, fail);
    }
  },
  "domain.growth": (out, extraction, fail) => {
    blockKeys(out, extraction, fail);
    for (const id of ["landValue", "investment"]) if (out?.[id]?.die != null && !DICE.test(out[id].die)) fail(`block ${id}: die is not a dice expression`);
    const die = out?.limits?.die;
    if (die != null && !/^\d+d\d+x?$/.test(die)) fail("block limits: die is not a roll formula");
    for (const [id, block] of Object.entries(out ?? {})) {
      for (const [k, v] of Object.entries(block ?? {})) if (isNum(v) && !(v > 0)) fail(`block ${id}: ${k} is not above zero`);
    }
  },
  "domain.prestigeImmigration": (out, extraction, fail) => {
    const rows = declaredRows(out, extraction, fail);
    for (const r of rows) if (!DICE.test(r.dice ?? "")) fail(`row ${r.key}: dice is not a dice expression`);
    openLadder(rows, fail);
  },
  "domain.revenue": rateRows,
  "domain.expenses": rateRows,
  "domain.settlementExpenses": rateRows,
  "domain.peace": (out, extraction, fail) => {
    blockKeys(out, extraction, fail);
    const s = out?.stronghold ?? {};
    for (const n of [1, 2, 3]) {
      if (isNum(s[`band${n}`]) && !(s[`band${n}`] < 0)) fail(`block stronghold: band${n} is not below zero`);
      const f = s[`band${n}Fraction`];
      if (f !== undefined && !(isNum(f) && f > 0 && f < 1)) fail(`block stronghold: band${n}Fraction is not a share between none and all`);
    }
    ascending([s.band3, s.band2, s.band1], "block stronghold band (worst first)", fail);
    if ([1, 2, 3].every((n) => isNum(s[`band${n}Fraction`])) && !(s.band1Fraction > s.band2Fraction && s.band2Fraction >= s.band3Fraction)) {
      fail("block stronghold: the fractions do not fall as the band worsens");
    }
    for (const k of ["borderlandsTroops", "outlandsTroops1", "outlandsTroops2"]) {
      if (isNum(s[k]) && !(s[k] > 0)) fail(`block stronghold: ${k} is not above zero`);
      if (isNum(s[`${k}Gp`]) && !(s[`${k}Gp`] > 0)) fail(`block stronghold: ${k}Gp is not above zero`);
    }
    const o = out?.occupation ?? {};
    if (isNum(o.perMonth) && isNum(o.max) && !(o.max <= o.perMonth && o.perMonth < 0)) fail("block occupation: the cap is not at or below a monthly penalty below zero");
  },
  "domain.magistrateShare": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (out?.share !== undefined && !(isNum(out.share) && out.share > 0 && out.share < 100)) fail("share: not a percentage between none and all");
  },
  "domain.titles": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail);
    for (const { key, row } of rows) {
      if (!(Number.isInteger(row.personalFamilies) && row.personalFamilies > 0)) fail(`row ${key}: personalFamilies is not a positive whole number`);
      for (const col of ["domains", "realmFamilies"]) {
        if (!(isCountBand(row[col]) || isCountBand(row[col], { openAbove: true })) || !(row[col].min > 0)) fail(`row ${key}: ${col} is not a band of counts`);
      }
      if (!(isText(row.title) && /^[a-z][a-z' -]*$/i.test(row.title))) fail(`row ${key}: title is not a word`);
    }
    rows.forEach(({ key, row }, i) => {
      const prev = rows[i - 1]?.row;
      if (!prev) return;
      if (isNum(prev.personalFamilies) && isNum(row.personalFamilies) && row.personalFamilies > prev.personalFamilies) fail(`row ${key}: personalFamilies rises below a higher rank`);
      for (const col of ["domains", "realmFamilies"]) {
        if (isNum(prev[col]?.min) && isNum(row[col]?.min) && !(row[col].min < prev[col].min)) fail(`row ${key}: ${col} does not fall below a higher rank`);
      }
    });
  },
  "domain.tribute": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (out?.exponent !== undefined && !(isNum(out.exponent) && out.exponent > 0 && out.exponent <= 1)) fail("exponent: not a power between none and one");
    for (const k of ["coefficientGp", "roundingGp"]) if (isNum(out?.[k]) && !(out[k] > 0)) fail(`${k}: not above zero`);
  },
  "domain.tributeInefficiency": (out, extraction, fail) => {
    const rows = declaredRows(out, extraction, fail);
    descendingLadder(rows, fail);
    const shares = rows.map((r) => r.sharePct);
    if (shares.some((v) => isNum(v) && !(v > 0 && v <= 100))) fail("share: a share is not a percentage");
    ascending(shares, "share (largest band first)", fail);
  },
  "domain.baseMoraleModifiers": (out, extraction, fail) => {
    for (const spec of extraction.rows) {
      const list = out?.[spec.key];
      if (!(Array.isArray(list) && list.length && list.every(Number.isInteger))) fail(`${spec.key}: not a list of whole-number modifiers`);
      else if (new Set(list.map(Math.sign)).size > 1) fail(`${spec.key}: a list mixes bonuses and penalties`);
    }
  },
  "domain.personalAuthority": (out, extraction, fail) => {
    const rows = Object.fromEntries(keyedRows(out, extraction, fail).map(({ key, row }) => [key, row.byIncome]));
    const low = rows.incomeLow ?? [];
    const high = rows.incomeHigh ?? [];
    if (low.length !== extraction.marketCells) fail("incomeLow: not one figure per income band");
    if (high.length !== extraction.marketCells - 2) fail("incomeHigh: not one ceiling per closed band");
    if (![...low, ...high].every(Number.isInteger)) fail("income header: a band edge is not a whole number");
    else {
      if (low[1] !== low[0] + 1) fail("income header: the second band does not follow the first band's ceiling");
      high.forEach((h, j) => { if (low[j + 2] !== h + 1) fail(`income header: band ${j + 3} does not follow band ${j + 2}`); });
    }
    for (const spec of extraction.rows.slice(2)) {
      const cells = rows[spec.key];
      if (cells && !(cells.length === extraction.marketCells && cells.every(Number.isInteger))) fail(`row ${spec.key}: not one whole-number modifier per income band`);
    }
  },
  "domain.moraleRoll": (out, extraction, fail) => {
    blockKeys(out, extraction, fail);
    const r = out?.result ?? {};
    bandLadder(r.bands, "block result: bands", fail, 5);
    if (isNum(r.floor) && isNum(r.ceiling) && !(r.floor < 0 && r.ceiling > 0)) fail("block result: the bounds do not straddle zero");
    if (isNum(r.naturalLow) && isNum(r.naturalHigh) && !(r.naturalLow < r.naturalHigh)) fail("block result: the natural extremes are out of order");
    for (const k of ["shift1", "shift2", "shift3", "shift4", "shift5", "naturalLowShift", "naturalHighShift"]) if (isNum(r[k]) && !(r[k] > 0)) fail(`block result: ${k} is not above zero`);
    for (const [k, v] of Object.entries(out?.monthly ?? {})) if (k.endsWith("Gp") && !(v > 0)) fail(`block monthly: ${k} is not above zero`);
  },
  "domain.moraleLevels": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail);
    for (const { key, row } of rows) if (!(isText(row.level) && /^[a-z]+$/i.test(row.level))) fail(`row ${key}: level is not one word`);
    rows.forEach(({ key, row }, i) => {
      if (!Number.isInteger(row.score)) fail(`row ${key}: score is not a whole number`);
      else if (i && Number.isInteger(rows[i - 1].row.score) && row.score !== rows[i - 1].row.score + 1) fail(`row ${key}: score does not follow the rung below`);
    });
    if (new Set(rows.map(({ row }) => String(row.level).toLowerCase())).size !== rows.length) fail("rows: two rungs share a level");
  },
  "domain.moraleEffects": (out, extraction, fail) => {
    blockKeys(out, extraction, fail);
    for (const block of extraction.valueBlocks) {
      for (const v of block.values) {
        const got = out?.[block.id]?.[v.key];
        if (got === undefined) continue;
        if (v.take === "dice" && !DICE.test(got)) fail(`block ${block.id}: ${v.key} is not a dice expression`);
        if (v.take === "pct" && !(got > 0 && got <= 100)) fail(`block ${block.id}: ${v.key} is not a percentage`);
        if (v.take === "wordInt" && !(got > 0)) fail(`block ${block.id}: ${v.key} is not a count`);
      }
    }
  },
  "domain.settlementInvestment": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail).map(({ row }) => row);
    if (rows.some((r) => !(Number.isInteger(r.investmentGp) && Number.isInteger(r.maxFamilies)))) fail("rows: a step is not two whole numbers");
    ascending(rows.map((r) => r.investmentGp), "step investmentGp", fail);
    ascending(rows.map((r) => r.maxFamilies), "step maxFamilies", fail);
  },
  "domain.settlementRevenue": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail).map(({ key, row }) => ({ key, ...row, ...row.families }));
    for (const r of rows) {
      if (!isCountBand(r.families)) fail(`row ${r.key}: families is not a closed band`);
      if (!(isNum(r.tradeGp) && r.tradeGp > 0)) fail(`row ${r.key}: tradeGp is not above zero`);
      if (!Number.isInteger(r.marketClass) || r.marketClass < 1 || r.marketClass > 6) fail(`row ${r.key}: marketClass is not a class numeral`);
    }
    rows.forEach((r, i) => {
      const next = rows[i + 1];
      if (next && isNum(r.max) && isNum(next.min) && next.min !== r.max + 1) fail(`row ${next.key}: band does not follow the one before`);
    });
  },
  // Each culture's name lists are non-empty runs of names, and every colour list a block declares was read.
  "people.cultures": (out, extraction, fail) => {
    for (const b of extraction.blocks) {
      const got = out[b.cultureId];
      if (!got) { fail(`culture ${b.cultureId}: not read`); continue; }
      for (const field of ["male", "female"]) {
        if (!Array.isArray(got[field]) || !got[field].length) fail(`culture ${b.cultureId}: ${field} list is empty`);
        else if (!got[field].every(isText)) fail(`culture ${b.cultureId}: ${field} list holds a non-text entry`);
      }
    }
  },
  // The caste split: three shares, each a percentage, together short of the whole
  // (the fourth caste is the remainder, printed nowhere), and four words, each a
  // single word whose key is the one the extraction found it by. Shape only; no word or
  // figure is named.
  "people.dwarvenCastes": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const shares = Object.keys(out ?? {}).filter((k) => /^caste\d+Pct$/.test(k) && out[k] !== null).map((k) => out[k]);
    if (shares.length !== 3) fail(`shares: ${shares.length} read, expected 3`);
    if (shares.some((v) => !(isNum(v) && v > 0 && v < 100))) fail("shares: one is not a percentage between none and all");
    else if (!(shares.reduce((a, b) => a + b, 0) < 100)) fail("shares: together leave no remainder for the fourth caste");
    for (const v of extraction.values.filter((x) => x.take === "anchor")) {
      const word = out?.[v.key];
      if (!isText(word)) fail(`${v.key}: no word read`);
      else if (printKey(word) !== v.findKey) fail(`${v.key}: the word read does not carry the key it was found by`);
      else if (/\s/.test(word)) fail(`${v.key}: more than one word`);
    }
    if (out?.caste4Pct !== null) fail("caste4Pct: the remainder is not left to the consumer");
    if (!Array.isArray(out?.order) || out.order.length !== 4) fail("order: not the four castes");
  },
  // The gnostic tables (a supplement): shape only. The performance grid's
  // header scale ascends and every body row descends along it and ascends down
  // its column; the pace rows hold five cells of the shapes their columns carry;
  // the ceremony bands tile; the mishap table has a row per face, each cell a
  // whole sentence (a line joined to the wrong row opens mid-sentence); the
  // implement costs ascend by level.
  "gnosis.performanceGrid": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail).map(({ key, row }) => ({ key, cells: Array.from({ length: 10 }, (_, i) => row[`c${i + 1}`]) }));
    const scale = rows.find((r) => r.key === "columns")?.cells.map(Number);
    if (!scale || scale.some((n, i) => !(Number.isInteger(n) && (!i || n === scale[i - 1] + 1)))) fail("columns: the header is not an ascending scale of whole numbers");
    const body = rows.filter((r) => r.key !== "columns").map((r) => r.cells.map((c) => (/^-?\d+\+$/.test(String(c)) ? parseInt(c, 10) : NaN)));
    body.forEach((cells, i) => {
      if (cells.some(Number.isNaN)) fail(`row r${i + 1}: a cell is not a signed whole number and a plus`);
      else if (cells.some((n, j) => !(!j || n < cells[j - 1]))) fail(`row r${i + 1}: cells do not fall along the row`);
      else if (i && cells.some((n, j) => !(n > body[i - 1][j]))) fail(`row r${i + 1}: cells do not rise down the column`);
    });
  },
  "gnosis.paceTable": (out, extraction, fail) => {
    for (const { key, row } of keyedRows(out, extraction, fail)) {
      for (const cell of ["pace", "time", "throwModifier", "automaticFailure", "mishapDegree"]) if (!isText(row[cell])) fail(`row ${key}: ${cell} is empty`);
      if (!/^[-+]?\d+$/.test(row.throwModifier ?? "")) fail(`row ${key}: throwModifier is not a signed whole number`);
      if (!/^\d+(?:-\d+)?$/.test(row.automaticFailure ?? "")) fail(`row ${key}: automaticFailure is not a number or a band`);
      if (!/\d/.test(row.time ?? "")) fail(`row ${key}: time holds no figure`);
    }
  },
  "gnosis.ceremonyDegree": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail).map(({ row }) => row);
    rows.forEach((r, i) => {
      if (!isText(r.degree) || /\s/.test(r.degree)) fail(`row r${i + 1}: degree is not one word`);
      if (!(Number.isInteger(r.min) && Number.isInteger(r.max) && r.min <= r.max)) fail(`row r${i + 1}: the band is not two whole numbers in order`);
      else if (i && r.min !== rows[i - 1].max + 1) fail(`row r${i + 1}: band does not follow the one before`);
    });
  },
  "gnosis.mishapTable": (out, extraction, fail) => {
    keyedRows(out, extraction, fail).forEach(({ key, row }, i) => {
      if (row.label !== i + 1) fail(`row ${key}: the face is not the next whole number`);
      for (const cell of ["c1", "c2", "c3"]) {
        if (!isText(row[cell])) fail(`row ${key}: ${cell} is empty`);
        else if (!/^[A-Z]/.test(row[cell]) || !/[.*]$/.test(row[cell])) fail(`row ${key}: ${cell} is not a whole sentence`);
      }
    });
  },
  "gnosis.implementCosts": (out, extraction, fail) => {
    const rows = keyedRows(out, extraction, fail).map(({ row }) => row);
    rows.forEach((r, i) => {
      if (r.label !== i + 1) fail(`row r${i + 1}: the level is not the next whole number`);
      if (!/^[\d,]+gp$/.test(r.cost ?? "")) fail(`row r${i + 1}: cost is not a figure and gp`);
    });
    ascending(rows.map((r) => parseInt(String(r.cost).replaceAll(",", ""), 10)), "cost", fail);
  },
  // The gnostic prose figures: each count and multiplier a whole number above
  // zero (the multipliers are an amount of times, never a fraction), and the two
  // purification times kept as text that holds a figure.
  "gnosis.botchProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (isNum(out?.damageOnBotch) && !(Number.isInteger(out.damageOnBotch) && out.damageOnBotch > 0)) fail("damageOnBotch: not a whole number above zero");
  },
  "gnosis.corruptionProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (isNum(out?.creates) && !(Number.isInteger(out.creates) && out.creates > 0)) fail("creates: not a whole number above zero");
  },
  "gnosis.purificationProse": (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    for (const key of ["stigmaOnFailure", "souls"]) if (isNum(out?.[key]) && !(Number.isInteger(out[key]) && out[key] > 0)) fail(`${key}: not a whole number above zero`);
    for (const key of ["rest", "rite"]) {
      if (!isText(out?.[key])) fail(`${key}: no text read`);
      else if (!/\d/.test(out[key])) fail(`${key}: holds no figure`);
    }
  },
  "people.cultureAppearance": (out, extraction, fail) => {
    for (const b of extraction.valueBlocks) {
      for (const v of b.values) {
        const got = out[b.id]?.[v.key];
        if (v.take === "patronym") {
          // A name template: a string holding one `{parent}`, for each sex.
          for (const sex of ["male", "female"]) {
            const t = got?.[sex];
            if (typeof t !== "string" || t.split("{parent}").length !== 2) fail(`culture ${b.id}: the ${sex} name template is absent or holds no single {parent}`);
          }
        } else if (!Array.isArray(got) || !got.length) fail(`culture ${b.id}: ${v.key} is absent or empty`);
        else if (!got.every(isText)) fail(`culture ${b.id}: ${v.key} holds a non-text entry`);
      }
    }
  },
});

// The treasure tables (JJ ch. 4): every row found with its cells filled, and a
// band list's labels parsed. The bands tiling their die is
// `check-treasure-tables.mjs`, which reads them across their segments.
for (const id of Object.keys(TABLE_EXTRACTIONS.treasure.tables)) {
  VERIFY[`treasure.${id}`] = (out, extraction, fail) => {
    const rows = Object.entries(out ?? {});
    if (!rows.length) return fail("no rows read");
    const band = extraction.rows.some((r) => r.labelPattern === "rollBand");
    const letters = extraction.rows.every((r) => !r.optional);
    if (letters && rows.length !== extraction.rows.length) fail("rows: count differs from the declared rows");
    for (const [key, row] of rows) {
      if (isMissingRow(row)) { fail(`row ${key}: __missing placeholder`); continue; }
      // A special-treasure list's first row is its caption, read as the label.
      if (key === "caption") { if (!isText(row.label)) fail("caption is empty"); continue; }
      if (band && !(isNum(row.min) && isNum(row.max) && row.min <= row.max)) fail(`row ${key}: band label did not parse`);
      for (const c of extraction.cellColumns) if (!isText(row[c.key])) fail(`row ${key}: ${c.key} is empty`);
    }
  };
}

// The magic-item and arms tables (JJ ch. 4): every row found with a band that
// parsed. A tail's outer face stands alone, and an arms grid's dash cells and
// two header lines are read raw, so cells are checked only where a row prints
// one; the tiling, the hops and the setting names are
// `check-magic-item-tables.mjs`, which reads them across their segments.
for (const id of Object.keys(TABLE_EXTRACTIONS.magicItemTables.tables)) {
  VERIFY[`magicItemTables.${id}`] = (out, extraction, fail) => {
    const rows = Object.entries(out ?? {});
    if (!rows.length) return fail("no rows read");
    const arms = extraction.rows.some((r) => r.key === "head1");
    for (const [key, row] of rows) {
      if (isMissingRow(row)) { fail(`row ${key}: __missing placeholder`); continue; }
      if (key === "caption") { if (!isText(row.label)) fail("caption is empty"); continue; }
      if (arms) {
        for (const c of extraction.cellColumns) if (!isText(row[c.key])) fail(`row ${key}: ${c.key} is empty`);
        continue;
      }
      if (!(isNum(row.min) && isNum(row.max) && row.min <= row.max)) fail(`row ${key}: band label did not parse`);
    }
  };
}

/* ------------------------- magic research tables -------------------------- */

/** The extraction of one table, handed to a reader of magic/research-tables.mjs as the registry would. */
const readVia = (tableId, out) => ({ table: (_doc, id) => (id === tableId ? out : null), citeOf: () => null, isOverridden: () => false });
/** Names each key of `figures` that is null: a field the reader could not parse out of the extraction. */
const unread = (figures, fail, where) => {
  for (const [key, v] of Object.entries(figures)) if (v === null || v === undefined) fail(`${where}${key}: the reader parses no figure from the extraction`);
};
/** Cost lists that must hold the same levels, in rising order. */
const sameLevels = (lists, fail) => {
  const keys = (l) => (l ?? []).map((c) => c.level).join(",");
  const first = keys(lists[0]);
  if (!first) fail("a cost list is empty");
  lists.forEach((l, i) => { if (keys(l) !== first) fail(`cost list ${i + 1} holds other levels than list 1`); });
};
const RESEARCH_VERIFY = {
  researchLadder: (out, extraction, fail) => {
    const rows = Object.entries(out ?? {});
    if (!rows.length) fail("no rung read");
    for (const [key, row] of rows) {
      if (isMissingRow(row)) { fail(`row ${key}: __missing placeholder`); continue; }
      if (RT.figure(row.label) === null) fail(`row ${key}: level did not parse`);
      if (RT.parseGp(row.rate) === null) fail(`row ${key}: rate did not parse`);
      if (RT.parseThrow(row.throw) === null) fail(`row ${key}: throw did not parse`);
    }
    const ladder = RT.readLadder(readVia("researchLadder", out));
    if (ladder.rungs.length !== rows.length) fail("the reader keeps fewer rungs than the table read");
    ladder.rungs.forEach((r, i) => { if (i && !(r.level > ladder.rungs[i - 1].level)) fail(`rung ${i + 1}: level does not rise`); });
    // The footnote's mark: every rung answers it, and the footnote marks some rungs and not all.
    for (const [key, row] of rows) if (typeof row?.marked !== "boolean") fail(`row ${key}: mark not read`);
    const marks = ladder.rungs.filter((r) => r.marked === true).length;
    if (!marks) fail("no rung carries the footnote's mark");
    if (marks === ladder.rungs.length) fail("every rung carries the footnote's mark");
  },
  researchLadderNote: (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const ladder = RT.readLadder(readVia("researchLadderNote", out));
    if (!(ladder.otherProjectsRate > 0)) fail("otherProjectsRate: not above zero");
    // The projects the footnote names: a list of word phrases, the cut ending where the sentence does.
    if (!ladder.markedProjects?.length) fail("markedProjects: no list read after the last mark");
    for (const phrase of ladder.markedProjects ?? []) if (/\d/.test(phrase) || !/\p{L}/u.test(phrase)) fail("markedProjects: a phrase is not words, so the cut ran into the table");
  },
  arcaneLifetime: (out, extraction, fail) => {
    if (!isText(out?.unit)) fail("unit: absent");
  },
  researchProse: (out, extraction, fail) => {
    for (const v of extraction.values) if (out?.[v.key] === undefined) fail(`${v.key}: absent`);
    const p = RT.readResearchProse(readVia("researchProse", out));
    unread({ ancillary: p.ancillary, autoFail: p.autoFail, penalty: p.penalty, penaltyMinimum: p.penaltyMinimum }, fail, "");
    if (p.autoFail && p.autoFail.min > p.autoFail.max) fail("autoFailBand: minimum exceeds maximum");
  },
  assistantProse: (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const { present, cite, byHand, ...figures } = RT.readAssistants(readVia("assistantProse", out));
    unread(figures, fail, "");
  },
  libraryProse: (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const f = RT.readFacility("library", readVia("libraryProse", out));
    unread({ minimum: f.minimum, step: f.step, share: f.share, ...f.bonus }, fail, "");
  },
  sampleProse: (out, extraction, fail) => proseKeys(out, extraction, fail),
  workshopProse: (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    const via = readVia("workshopProse", out);
    const w = RT.readFacility("workshop", via);
    unread({ minimum: w.minimum, step: w.step, ...w.bonus }, fail, "workshop ");
    const id = RT.readIdentification(via);
    unread({ minimumLevel: id.minimumLevel, material: id.material, research: id.research, ...id.library.bonus }, fail, "identification ");
  },
  ritualCostProse: (out, extraction, fail) => {
    for (const v of extraction.values) if (out?.[v.key] === undefined) fail(`${v.key}: absent`);
    const via = readVia("ritualCostProse", out);
    const c = RT.readRitualCosts(via);
    const f = RT.readFacility("ritualLibrary", via);
    unread({ ...c.learn, ...c.cast, minimums: f.minimums, ...f.bonus }, fail, "");
    sameLevels([c.learn.material, c.learn.research, c.cast.component, c.cast.material, c.cast.research, f.minimums], fail);
  },
  ritualWorkshopProse: (out, extraction, fail) => {
    for (const v of extraction.values) if (out?.[v.key] === undefined) fail(`${v.key}: absent`);
    const f = RT.readFacility("ritualWorkshop", readVia("ritualWorkshopProse", out));
    unread({ minimums: f.minimums, ...f.bonus }, fail, "");
  },
  sacrificeTraits: (out, extraction, fail) => {
    const rows = Object.entries(out ?? {});
    if (!rows.length) fail("no row read");
    for (const [key, row] of rows) if (isMissingRow(row)) fail(`row ${key}: __missing placeholder`);
    const s = RT.readSacrificeTraits(readVia("sacrificeTraits", out));
    if (s.rows.length !== rows.length) fail("the reader keeps fewer rows than the table read");
    s.rows.forEach((r, i) => { if (r.times === null) fail(`row ${i + 1}: no factor parsed`); });
    if (new Set(s.rows.map((r) => r.label)).size !== s.rows.length) fail("two rows share a label");
  },
  divineLifetime: (out, extraction, fail) => {
    proseKeys(out, extraction, fail);
    if (!isText(out?.unit)) fail("unit: absent");
  },
  powerOfSacrifice: (out, extraction, fail) => proseKeys(out, extraction, fail),
};
for (const [id, verify] of Object.entries(RESEARCH_VERIFY)) VERIFY[`magicResearch.${id}`] = verify;

/* --------------------------------- the run -------------------------------- */

const docs = {};
const open = async (book) => (docs[book] ??= (await openBook(fs.readFileSync(FILES[book]))).doc);

const failures = [];
let checkedTables = 0;

for (const [docId, ids] of Object.entries(TABLES)) {
  for (const tableId of ids) {
    const name = `${docId}.${tableId}`;
    const mine = [];
    const fail = (msg) => { mine.push(`${name}: ${msg}`); };
    const extraction = TABLE_EXTRACTIONS[docId]?.tables?.[tableId];
    if (extraction?.optional && !haveBook(extraction.book)) {
      console.log(`  skip ${name} (${extraction.book} absent)`);
      continue;
    }
    if (!extraction) { fail("no such extraction"); } else if (!VERIFY[name]) { fail("no verifier registered for this table"); } else {
      try {
        const doc = await open(extraction.book);
        if (extraction.blocks) {
          // A culture block is located by its first name's key and read over
          // the located page and the next, as the import reads it.
          const out = {};
          const searches = extractionLocates(extraction);
          for (const block of extraction.blocks) {
            const bookId = block.book ?? extraction.book;
            if (!FILES[bookId] || !fs.existsSync(FILES[bookId])) continue;
            const bdoc = await open(bookId);
            const page = await locatePageNumber(bdoc, searches.find((s) => s.id === block.cultureId).args);
            if (page == null) { fail(`block ${block.cultureId}: page not found`); continue; }
            const span = [(await pageItems(bdoc, page)).items];
            if (page < bdoc.numPages) span.push((await pageItems(bdoc, page + 1)).items);
            out[block.cultureId] = cultureNames(span, extraction, block);
          }
          VERIFY[name](out, { ...extraction, blocks: extraction.blocks.filter((b) => b.cultureId in out) }, fail);
        } else if (extraction.valueBlocks) {
          // Each block searches its own page (`extractionLocates`) and is read
          // with the extraction's settings over its own values and column, as the
          // import reads a block.
          const out = {};
          for (const { id, args } of extractionLocates(extraction)) {
            const page = await locatePageNumber(doc, args);
            if (page == null) { fail(`block ${id}: page not found`); continue; }
            const block = extraction.valueBlocks.find((b) => b.id === id);
            const { items } = await pageItems(doc, page);
            // A value that reads on past its page is handed the next page, as the import does.
            const runOn = block.values.some((v) => v.runOn) && page < doc.numPages ? (await pageItems(doc, page + 1)).items : undefined;
            out[id] = extractTable(items, { ...extraction, valueBlocks: null, emit: null, values: block.values, column: block.column ?? extraction.column, yMin: block.yMin ?? extraction.yMin, yMax: block.yMax ?? extraction.yMax, section: block.section, runOn });
          }
          READS[name] = out;
          VERIFY[name](out, extraction, fail);
        } else {
          const page = await locatePageNumber(doc, extraction);
          if (page == null) fail("page not found");
          else {
            const { items } = await pageItems(doc, page);
            // An extraction handed a span (`pageSpan`, `readPages`) is read over its pages, as the import reads it.
            const span = [items];
            for (let k = 1; k < extractionPages(extraction) && page + k <= doc.numPages; k++) span.push((await pageItems(doc, page + k)).items);
            const read = extractPlain(extractionPages(extraction) > 1 ? span : items, extraction);
            READS[name] = read;
            VERIFY[name](read, extraction, fail);
          }
        }
      } catch (error) {
        fail(`extraction threw (${error?.constructor?.name ?? "Error"})`);
      }
    }
    checkedTables++;
    console.log(`  ${mine.length ? "FAIL" : "ok  "} ${name}${mine.length ? ` (${mine.length})` : ""}`);
    failures.push(...mine);
  }
}

assert.deepStrictEqual(failures, [], `test-extraction-content: ${failures.length} failed:\n  ${failures.join("\n  ")}`);
console.log(`test-extraction-content: ${checkedTables} tables read the expected shape.`);
