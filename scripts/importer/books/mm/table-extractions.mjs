/**
 * The Monstrous Manual's table extraction map for the `monsters` document: the
 * beastman organisation of MM pp. 47 and 54-57, the village makeup, leader,
 * special-troop and tribal-trait grids, the paragraphs and equipment under
 * them, and the split, speech and elite-wage blocks, which
 * `monsters/organisation.mjs` reads; and the Strength modifier grid of a
 * monster's natural attacks (MM p. 349), which `monsters/strength-attack.mjs`
 * reads; and the training roles of MM pp. 355-356. Geometry and anchors only; every figure, row and label is read from
 * the Judge's own copy at import (docs/importer/PIPELINE.md).
 *
 * The document's other extractions wait in the shared `table-extractions.mjs`, whose
 * `source.pages` covers the pages they read, so this folder's `pages` adds the
 * pages only these read. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

// The beastman organisation grids (MM pp. 55, 57), declared once because the
// paragraph extractions beneath them (`BEASTMAN_*_RULES`) read the same page: the
// rows a table prints are the rows a paragraph is bound to, so a key is the
// table's key and nothing is named twice. Nothing in this block is named by the
// extraction: row keys are minted from the printed labels (`keyByLabel`), column
// keys from the printed header words (`headerColumns`, which are the family
// template's Variant option keys), and the specs are a generic run longer than
// any table.
const BEASTMAN_TROOP_GRID = {
  shape: "gridRows",
  book: "mm",
  printedPage: 55,
  locate: "Beastman Special Troops",
  column: { xMin: 60, xMax: 590, yMin: 85, yMax: 190 },
  labelMaxX: 150,
  smallCaps: 1.5,
  labelGap: 1,
  keyByLabel: true,
  headerColumns: { labelRe: "^role$", cellPattern: "rollBand" },
  rows: Array.from({ length: 14 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
};
const BEASTMAN_TRAIT_GRID = {
  shape: "gridRows",
  book: "mm",
  printedPage: 57,
  locate: "Beastman Tribal Traits",
  column: { xMin: 60, xMax: 590, yMin: 92, yMax: 226 },
  labelMaxX: 150,
  smallCaps: 1.5,
  labelGap: 1,
  keyByLabel: true,
  headerColumns: { labelRe: "^trait$", cellPattern: "rollBand" },
  rows: Array.from({ length: 16 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
};

// The beastman equipment paragraphs (MM pp. 55-57): one run-in titled
// paragraph per item, found on the page (`rowsFrom.runins`), its key minted from
// its heading and its words kept as the label. Each window is the part of a page
// the items stand in: the right column below the section heading, the lower text
// of the next page, and the left column above the traits table's own section.
// `ranks` and `troops` are who may carry an item, as the module's role keys and
// the troop table's keys; `carry` its chances. A paragraph that `hookedWeapon`
// already reads figures from points there (`figuresFrom`), so its maneuver
// figures are read once. The anchors are clauses naming a figure, never the
// figure or the item.
const BEASTMAN_EQUIPMENT_RULES = {
  shape: "proseValues",
  book: "mm",
  printedPage: 55,
  pageSpan: 3,
  locate: "Beastman Special Troops",
  rowsFrom: { runins: true },
  vocab: BEASTMAN_TROOP_GRID,
  defer: [{ table: "hookedWeapon", locate: "Hooked Weapons.", keep: ["ranks", "troops", "kinds", "carry"] }],
  windows: [
    { page: 0, column: { xMin: 300, xMax: 590 }, yMin: 200 },
    { page: 1, column: { xMin: 40, xMax: 590 }, yMin: 600 },
    { page: 2, column: { xMin: 40, xMax: 300 }, yMin: 232, yMax: 410 },
  ],
  values: [
    { key: "ranks", find: "", take: "ranks", span: 4000 },
    { key: "troops", find: "", take: "troops", span: 4000 },
    { key: "kinds", find: "", take: "kinds", kinds: ["archer", "warrior"], span: 4000 },
    { key: "carry", find: "", take: "chances", span: 4000 },
    { key: "riderDice", find: "an additional", take: "dice", span: 10 },
    { key: "wearerLevel", find: "unproficient", take: "int", span: 8 },
    { key: "sizes", find: "", take: "respectively", unit: "lb", span: 4000 },
    { key: "throw", find: "proficiency throw of", take: "int", span: 6 },
    { key: "fuseDice", find: "initiative in", take: "dice", span: 12 },
    { key: "fumble", find: "unmodified", take: "int", span: 4 },
    { key: "blast", find: "", take: "matches", re: "(\\d+)\\s*lb\\s+\\w+\\s+deals\\s+(\\d+d\\d+)([^.]*?)within\\s+(\\d+)", fields: ["lb", "dice", "types", "radius"], span: 4000 },
    // The proficiency a throw is made with: the words between the article and "proficiency throw".
    { key: "proficiency", findRe: "make an? ([a-z]+(?: [a-z]+){0,2}) proficiency throw", group: 1, take: "text" },
    { key: "saveKind", findRe: "(?:can|must) make an? ([a-z]+) saving throw", group: 1, take: "text" },
    { key: "saveKind", findRe: "make an? ([a-z]+) save\\b", group: 1, take: "text" },
    { key: "saveFraction", find: "saving throw to reduce the damage by", take: "fractionWord", span: 8 },
    { key: "saveMod", find: "saving throw at", take: "signed", span: 6 },
    { key: "radius", find: "subordinate beastmen within", take: "int", span: 6 },
    { key: "radius", find: "or moves within", take: "int", span: 8 },
    { key: "radius", find: "village within", take: "int", span: 6 },
    // The printed qualifier of who a reach meets (the kind its sentence names), read as the
    // word and folded to a kind key at generation (`monsters/gear-run.mjs`).
    { key: "reachKind", findRe: "subordinate ([a-z]+) within", group: 1, take: "text" },
    { key: "reachKind", findRe: "([a-z]+) gain a\\b", group: 1, take: "text" },
    { key: "damage", find: "damage on their next attack", before: true, take: "signed", span: 8 },
    { key: "damage", find: "or suffer", take: "dice", span: 8 },
    { key: "immunityTurns", findRe: "battlefield for (\\d+) turn", group: 1, take: "int" },
    { key: "condition", findRe: "fails, the creature becomes ([a-z]+) until", group: 1, take: "text" },
    { key: "condition", findRe: "begins ([a-z]+) until", group: 1, take: "text" },
    { key: "penalty", find: "suffers a", take: "signed", span: 6 },
    { key: "healDice", findRe: "heals (?:\\w+ ){1,2}of (\\d+d\\d+)", group: 1, take: "text" },
    { key: "successHealDice", find: "the creature heals", take: "dice", span: 8 },
    { key: "swigs", find: "will contain", take: "dice", span: 8 },
    { key: "ac", find: "bonus to ac", before: true, take: "signed", span: 6 },
    { key: "reductionPerDie", findRe: "taken by (\\d+) points? per die", group: 1, take: "int" },
    { key: "delayTurns", find: "damage after", take: "int", span: 6 },
    { key: "bonus", find: "beastmen gain a", take: "signed", span: 6 },
    // What a saving-throw bonus is against: the qualifier and the circumstance, the two words after
    // the anchor, read as printed and resolved at generation (`monsters/gear-run.mjs`).
    { key: "saveQualifier", findRe: "saving throws against ([a-z]+)\\s+[a-z]+", group: 1, take: "text" },
    { key: "saveCircumstance", findRe: "saving throws against [a-z]+\\s+([a-z]+)", group: 1, take: "text" },
  ],
};

// The beastman troop paragraphs (MM p. 55) and tribal-trait paragraphs (MM
// p. 57), bound to the rows of the tables above them (`rowsFrom.grid`). A
// figure is a clause's own: the bonus or penalty it prints, read with its sign.
// `carry` is the share of a troop kind that bears an item, keyed by the item's
// own key (`itemsFrom`).
const BEASTMAN_TROOP_RULES = {
  shape: "proseValues",
  book: "mm",
  printedPage: 55,
  readPages: 3,
  locate: "Beastman Special Troops",
  rowsFrom: { grid: BEASTMAN_TROOP_GRID },
  vocab: BEASTMAN_TROOP_GRID,
  itemsFrom: BEASTMAN_EQUIPMENT_RULES,
  windows: [{ page: 0, column: { xMin: 60, xMax: 300 }, yMin: 193, yMax: 625 }],
  values: [
    { key: "attack", find: "to their attack throws", before: true, take: "signed", span: 6 },
    { key: "acReduction", find: "reduce their ac by", take: "int", span: 4 },
    { key: "armourBump", find: "heavier armor (", take: "signed", span: 5 },
    { key: "xpAbilities", find: "special ability", before: true, take: "wordInt", span: 8 },
    { key: "carry", find: "", take: "itemShares", span: 4000 },
    { key: "vulnerableAttack", find: "to attack throws and deal", before: true, take: "signed", span: 6 },
    { key: "damageDiceTimes", find: "the ordinary damage dice", before: true, take: "times", span: 14 },
    { key: "opponentSurprise", find: "penalty to surprise", before: true, take: "signed", span: 6 },
    { key: "targetCondition", findRe: "attacking ([a-z]+) enemies", group: 1, take: "text" },
    { key: "targetBand", findRe: "missile weapons at ([a-z]+) range", group: 1, take: "text" },
    { key: "waivesCharge", findRe: "penalty to ac when (charging)", group: 1, take: "text" },
    { key: "waivesRun", findRe: "penalty to ac when (?:charging or )?(running)", group: 1, take: "text" },
    { key: "initiative", find: "bonus to initiative", before: true, take: "signed", span: 6 },
    { key: "avoidSurprise", find: "bonus to avoid surprise", before: true, take: "signed", span: 6 },
    { key: "overrunPenaltyCut", find: "reduced by", take: "int", span: 4 },
    { key: "opponentSave", find: "penalty to his saving throw", before: true, take: "signed", span: 6 },
    { key: "proficiency", findRe: "([a-z]+(?: [a-z]+)?) equipment \\(as the proficiency\\)", group: 1, take: "text" },
    { key: "proficiency", findRe: "can ([a-z]+) \\(as the proficiency\\)", group: 1, take: "text" },
    { key: "mounts", find: "", take: "byBreed", verb: "ride", span: 4000 },
    { key: "alongside", find: "", take: "byBreed", verb: "alongside \\(but not on\\)", span: 4000 },
  ],
};
const BEASTMAN_TRAIT_RULES = {
  shape: "proseValues",
  book: "mm",
  printedPage: 57,
  locate: "Beastman Tribal Traits",
  rowsFrom: { grid: BEASTMAN_TRAIT_GRID },
  vocab: BEASTMAN_TRAIT_GRID,
  windows: [
    { page: 0, column: { xMin: 60, xMax: 300 }, yMin: 232 },
    { page: 0, column: { xMin: 300, xMax: 590 }, yMin: 232, yMax: 620 },
  ],
  values: [
    { key: "naturalDice", find: "", take: "breedDice", verb: "deals?", span: 4000 },
    { key: "outnumber", find: "outnumber", take: "ratio", span: 40 },
    { key: "attack", find: "to all attack throws", before: true, take: "signed", span: 6 },
    { key: "damage", find: "damage rolls", before: true, take: "signed", span: 30 },
    { key: "morale", find: "penalty to morale", before: true, take: "signed", span: 6 },
    { key: "attack", find: "bonus to its attack throw", before: true, take: "signed", span: 6 },
    { key: "attack", find: "bonus to attack throws", before: true, take: "signed", span: 6 },
    { key: "outnumberedMorale", find: "penalty to morale rolls anytime", before: true, take: "signed", span: 6 },
    { key: "targetCondition", findRe: "attacks the ([a-z]+) target", group: 1, take: "text" },
    { key: "waivesRun", findRe: "penalty to ac when (?:charging or )?(running)", group: 1, take: "text" },
    { key: "round", findRe: "on the (first|second|third|fourth|fifth) round", group: 1, take: "ordinalWord" },
    { key: "damage", find: "bonus to damage", before: true, take: "signed", span: 6 },
    { key: "strategy", find: "bonus to their strategic ability", before: true, take: "signed", span: 6 },
    { key: "proficiencyRanks", find: "ranks of", before: true, take: "wordInt", span: 12 },
    { key: "proficiency", findRe: "ranks of ([a-z]+(?: [a-z]+)?)\\)", group: 1, take: "text" },
    { key: "treasurePct", find: "treasure rolled by", take: "pct", span: 8 },
    { key: "beastDice", find: "served by an additional", take: "dice", span: 10 },
    { key: "morale", find: "bonus to morale", before: true, take: "signed", span: 6 },
    { key: "armourBump", find: "granting", take: "signed", span: 6 },
    { key: "saveKind", findRe: "must make an? ([a-z]+) saving throw", group: 1, take: "text" },
    { key: "immunityTurns", findRe: "save again for (\\w+) turn", group: 1, take: "wordInt" },
    { key: "condition", findRe: "becomes ([a-z]+) for", group: 1, take: "text" },
    { key: "durationTurns", findRe: "becomes [a-z]+ for (\\w+) turn", group: 1, take: "wordInt" },
    { key: "durationMinutes", findRe: "\\((\\d+) minutes\\)", group: 1, take: "int" },
    // Who a reach of engagement names (the words before the clause that sets the moment), read as printed and folded onto kind keys at generation (`monsters/organisation.mjs`); and whether the paragraph holds its subject to being engaged, the word as printed, present or absent.
    { key: "subjectKinds", findRe: "\\ban? ([a-z- ]+?) that begins its initiative engaged", group: 1, take: "text" },
    { key: "whileEngaged", findRe: "initiative (engaged) (?:by|to)\\b", group: 1, take: "text" },
  ],
};

// The equipment each beastman breed's entry prints under Combat (MM pp. 48-53), one
// sentence per loadout (`rowsFrom.sentences`): the words before the anchor clause
// name whose it is and the words after it, to the sentence's end, are what it
// holds, read as the page prints them. Each breed's entry opens on one page and
// carries its Combat paragraph in one column, the right on the first page of the
// span and the left on the next, so the windows alternate. The anchor is the
// clause that introduces a loadout, never a name or a figure.
// `monsters/kits.mjs` reads them.
const BEASTMAN_LOADOUTS = {
  shape: "proseValues",
  book: "mm",
  printedPage: 48,
  pageSpan: 6,
  locate: "equipped with",
  rowsFrom: { sentences: { anchor: "equipped\\s+with", set: { book: "mm" } } },
  values: [],
  windows: Array.from({ length: 6 }, (_, i) => ({ page: i, column: i % 2 ? { xMin: 40, xMax: 300 } : { xMin: 300, xMax: 590 } })),
};

// The loadouts other entries print in the same words, read the same way: one extraction
// for each entry or family whose Combat paragraph is its own column of its own page
// (MM pp. 207, 217-231, 244). A window is the column, cut below the Combat heading and
// above the Ecology heading, which opens the leaders' and guards' gear: those sentences
// are read by the extractions after the loadouts of the Man family, one for each, so that a
// rank's gear is never read as the rank and file's. `scope` is the cookbook id of the
// family or entry the rows belong to, so only that import mints them; a row whose words
// name none of the scope's variants is minted by none. `extra` is set on every row as well:
// `member` (the cookbook id of the family member the gear is for, which binds the row to that
// variant and to no other) and `rank` (`leader` or `guard`, a rank a kit lists and no stack is,
// `monsters/kit-logic.mjs` KIT_RANKS). Pages that print a loadout but are not read here, and
// why, are in `docs/monsters/ROADMAP.md`.
const LEFT = { xMin: 40, xMax: 300 };
const RIGHT = { xMin: 300, xMax: 590 };
const scopedLoadouts = (printedPage, scope, windows, extra = {}, anchor = "equipped\\s+with") => ({
  shape: "proseValues",
  book: "mm",
  printedPage,
  pageSpan: Math.max(...windows.map((w) => w.page)) + 1,
  locate: "equipped with",
  rowsFrom: { sentences: { anchor, set: { book: "mm", scope, ...extra } } },
  values: [],
  windows,
});
const MAN_LOADOUTS = scopedLoadouts(217, "mm.familyMan", [
  { page: 0, column: LEFT, yMax: 365 },
  { page: 2, column: LEFT, yMax: 305 },
  { page: 4, column: LEFT, yMax: 245 },
  { page: 8, column: LEFT, yMin: 180, yMax: 275 },
  { page: 9, column: RIGHT, yMax: 255 },
  { page: 11, column: RIGHT, yMax: 505 },
  { page: 13, column: RIGHT, yMin: 170, yMax: 265 },
  { page: 14, column: LEFT, yMin: 210, yMax: 305 },
]);
const LIZARDMAN_LOADOUTS = scopedLoadouts(207, "mm.lizardman", [{ page: 0, column: LEFT, yMax: 365 }]);
const NEANDERTHAL_LOADOUTS = scopedLoadouts(244, "mm.neanderthal", [{ page: 0, column: RIGHT, yMax: 345 }]);

// The gear a Man variant's leaders and its caravan guards are printed with, an extraction for
// each sentence's column (pp. 219, 221, 225, 231; p. 226 prints none a sentence names, its
// leaders being dressed as their patrols are). The window holds the sentence alone, from
// its first line to its last, and the anchor tolerates the one place the page misspells
// the clause. `member` names the variant the gear is for and `rank` the rank, so the row
// binds to that variant whatever its words say.
const rankedLoadouts = (printedPage, member, rank, yMin, yMax) =>
  scopedLoadouts(printedPage, "mm.familyMan", [{ page: 0, column: LEFT, yMin, yMax }], { member, rank }, "equip+ed\\s+with");
const LEADER_219_LOADOUTS = rankedLoadouts(219, "mm.manBrigand", "leader", 436, 481);
const LEADER_221_LOADOUTS = rankedLoadouts(221, "mm.manMerchant", "leader", 311, 336);
const GUARD_221_LOADOUTS = rankedLoadouts(221, "mm.manPatroller", "guard", 371, 426);
const LEADER_225_LOADOUTS = rankedLoadouts(225, "mm.manNomad", "leader", 456, 485);
const LEADER_231_LOADOUTS = rankedLoadouts(231, "mm.manTribalWarrior", "leader", 470, 495);

// The training roles of a tamed monster (MM pp. 355-356): one run-in titled
// paragraph per role, its heading ending in a parenthesised code before the colon.
// `trainingRoles` keeps each label alone, keyed `role<n>` in print order; the first
// window is the right column below the section's introduction, the second the left
// column of the next page above its epigraph. `lib/animal-training.mjs` names the table.
const TRAINING_ROLES = {
  shape: "proseValues",
  book: "mm",
  printedPage: 355,
  pageSpan: 2,
  locate: "Roles",
  rowsFrom: { runins: true, keyPrefix: "role" },
  windows: [
    { page: 0, column: { xMin: 300, xMax: 590 }, yMin: 440 },
    { page: 1, column: { xMin: 40, xMax: 300 }, yMin: 80, yMax: 640 },
  ],
};

/**
 * The Monstrous Manual's contribution, `{docId: {pages, tables}}`: the
 * beastman organisation tables and the paragraph extractions bound to their rows,
 * and the training roles.
 */
export const tableExtractions = {
  monsters: {
    pages: "MM 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 207, 217, 219, 221, 225, 226, 228, 230, 231, 244, 355, 356",
    tables: {
      // The beastman organisation tables (MM pp. 54-55, 57). Each is a grid of
      // option rows by breed columns, and nothing in it is named here: the row
      // keys are minted from the printed labels (`keyByLabel`), the column keys
      // from the printed header words (`headerColumns`, which are the family
      // template's Variant option keys), and the specs are a generic run longer
      // than any table. A cell the page prints as a dash reads null.
      // `monsters/organisation.mjs` reads them.
      //
      // The village makeup: what a village holds, one row per kind of
      // inhabitant, a cell per breed, kept as printed text. The page stacks the
      // breeds in two blocks of three, each under its own header.
      beastmanVillage: {
        shape: "gridRows",
        book: "mm",
        printedPage: 54,
        locate: "Beastman Village Makeup",
        column: { xMin: 40, xMax: 600, yMin: 322, yMax: 518 },
        labelMaxX: 115,
        smallCaps: 1.5,
        labelGap: 1,
        keyByLabel: true,
        headerColumns: { labelRe: "^inhabitants$", cellPattern: "raw" },
        rows: Array.from({ length: 14 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
      },
      // The leader table: a rank per row, and per breed its armour class with
      // the armour in brackets, its Hit Dice and hit points, and its damage die
      // and modifier (`leaderStats`). Each cell prints over three lines with
      // the rank on the middle one, and the page stacks the breeds in two
      // blocks of three. These leaders are a grade apart from the breed pages'
      // own: a separate table, never a replacement.
      beastmanLeaders: {
        shape: "gridRows",
        book: "mm",
        printedPage: 54,
        locate: "Beastman Champion and Chieftain Characteristics",
        column: { xMin: 40, xMax: 600, yMin: 535, yMax: 748 },
        labelMaxX: 115,
        smallCaps: 1.5,
        labelGap: 1,
        wrapRows: { centered: true, tol: 12 },
        keyByLabel: true,
        headerColumns: { labelRe: "^leader\\s*type$", cellPattern: "leaderStats" },
        rows: Array.from({ length: 8 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
      },
      // The special-troop table: a troop role per row, and per breed the band of
      // the roll that picks it (`rollBand`: `{min, max}`, a lone figure both).
      beastmanSpecialTroops: BEASTMAN_TROOP_GRID,
      // The tribal-trait table: a trait per row, read as the special troops are.
      beastmanTraits: BEASTMAN_TRAIT_GRID,
      // The paragraphs under those tables and the optional equipment between them
      // (MM pp. 55-57), read figure by figure by `importer/prose-rows.mjs`: a row per
      // troop kind, per item and per trait, each holding only what its paragraph
      // prints, keyed as the tables above are. `monsters/organisation.mjs` reads them.
      beastmanTroopRules: BEASTMAN_TROOP_RULES,
      beastmanEquipment: BEASTMAN_EQUIPMENT_RULES,
      beastmanLoadouts: BEASTMAN_LOADOUTS,
      loadoutsPage207: LIZARDMAN_LOADOUTS,
      loadoutsPages217To231: MAN_LOADOUTS,
      loadoutsPage244: NEANDERTHAL_LOADOUTS,
      loadoutsLeader219: LEADER_219_LOADOUTS,
      loadoutsLeader221: LEADER_221_LOADOUTS,
      loadoutsGuard221: GUARD_221_LOADOUTS,
      loadoutsLeader225: LEADER_225_LOADOUTS,
      loadoutsLeader231: LEADER_231_LOADOUTS,
      beastmanTraitRules: BEASTMAN_TRAIT_RULES,
      trainingRoles: TRAINING_ROLES,
      // The shares and rounding of the optional three-way split and the chieftain's
      // morale bonus (MM p. 54), the chance of speaking Common (MM p. 47), and the
      // elite-troop sidebar's wage and battle-turn bonus (MM p. 55, which cites the
      // Revised Rulebook page for the bonus: read as a citation). One block per
      // page, its id the module's own name for what it holds.
      beastmanOrganisation: {
        shape: "proseValues",
        book: "mm",
        valueBlocks: [
          {
            id: "split",
            printedPage: 54,
            locate: "Special Troops (Optional)",
            column: { xMin: 40, xMax: 590 },
            yMax: 315,
            values: [
              { key: "archerShare", find: "will be archers", before: true, take: "pct", span: 40 },
              { key: "archerRound", find: "will be archers", take: "roundWord", span: 20 },
              { key: "warriorShare", find: "will be warriors", before: true, take: "pct", span: 30 },
              { key: "warriorRound", find: "will be warriors", take: "roundWord", span: 20 },
              { key: "specialShare", find: "will be special troops", before: true, take: "pct", span: 30 },
              { key: "specialRound", find: "will be special troops", before: true, take: "roundWord", span: 30 },
              { key: "moraleWhileChieftain", find: "bonus to morale rolls", before: true, take: "signed", span: 6 },
            ],
          },
          {
            id: "speech",
            printedPage: 47,
            locate: "of speaking Common",
            column: { xMin: 40, xMax: 590 },
            values: [
              { key: "commonWarrior", findRe: "warrior has a (\\d+)%", group: 1, take: "int" },
              { key: "commonLeaderPerHd", findRe: "(\\d+)% chance per hd of speaking", group: 1, take: "int" },
            ],
          },
          {
            id: "elite",
            printedPage: 55,
            locate: "elite troops",
            column: { xMin: 60, xMax: 300 },
            yMin: 630,
            values: [
              { key: "wageExtra", find: "an additional", take: "gp", span: 8 },
              { key: "wageEvery", find: "for every", take: "gp", span: 8 },
              { key: "wageMin", find: "minimum additional monthly wage of", take: "gp", span: 8 },
              { key: "battleAttack", find: "bonus to their attack throws during", before: true, take: "signed", span: 6 },
              { key: "battleCite", findRe: "rr p\\.\\s*\\d+", group: 0, take: "cite" },
            ],
          },
        ],
      },
      // The Strength modifiers for a monster's natural attacks (MM Rules
      // p. 349, Attributes for Monsters): an attribute score down the side, a
      // band of the attack's average damage across the top, the attack-throw
      // and damage modifier in each cell. The header row is read as a row
      // (`header: true`), so which band each column stands for is the page's,
      // each header cell a two-line label joined whole; every other row is
      // keyed by its own label (`keyByLabel`), the score. The window ends above
      // the worked examples. `monsters/strength-attack.mjs` reads the bands and
      // the cells.
      strengthAttack: {
        shape: "gridRows",
        book: "mm",
        printedPage: 349,
        locate: "Monster Attack Throw",
        column: { xMin: 70, xMax: 310, yMin: 462, yMax: 672 },
        labelMaxX: 115,
        keyByLabel: true,
        wrapRows: { centered: true },
        cellColumns: [
          { key: "col1", x: 125, w: 33, row: true },
          { key: "col2", x: 160, w: 30, row: true },
          { key: "col3", x: 197, w: 30, row: true },
          { key: "col4", x: 232, w: 38, row: true },
          { key: "col5", x: 273, w: 37, row: true },
        ],
        rows: [
          { key: "header", labelRe: "^a\\s*t\\s*t\\s*r", cellPattern: "raw", set: { header: true } },
          ...Array.from({ length: 24 }, (_, i) => ({ key: `score${i + 1}`, labelRe: "^\\d+$", optional: true, cellPattern: "intDash" })),
        ],
      },
    },
  },
};
