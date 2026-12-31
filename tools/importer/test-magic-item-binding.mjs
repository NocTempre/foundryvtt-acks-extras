/**
 * The magic-item tables' extractions and assembler on invented pages: no book is
 * read, and every caption, name and figure here is made up. The list builder
 * runs on runs laid out the way the printed lists are set (a small-capital
 * initial as a lone lower-case run, an outer face beside the middle of a tail's
 * inner bands, alone on a row between them, or repeated beside every one); the
 * binding joins segments, nests the tails, tiles the bands, matches a row's
 * words to a caption and refuses a lost row; and the shipped extractions are held
 * to the anchor rule (no printed figure in one). `check-magic-item-tables.mjs`
 * reads the real pages.
 */
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { MAGIC_ITEM_EXTRACTIONS, list, settingGrid } from "../../scripts/importer/table-extractions-magic-items.mjs";
import { LISTS, PRODUCES, declarationsOf, assembleMagicItemTables, assembleNested, applyMagicItemImport, listCitesOf, magicItemPlacement } from "../../scripts/importer/magic-item-binding.mjs";
import { linkBands } from "../../scripts/importer/item-links.mjs";
import { LIST_UNITS } from "../../scripts/lib/rules/magic-item-lists.mjs";
import { MAGIC_ITEM_DOC_ID, ARMS_KIND_ID } from "../../scripts/lib/rules/table-ids.mjs";
import { ARMS_RAW_KEYS, armsBands, armsCaptions, assembleArms, assembleSettings, bandOf } from "../../scripts/importer/transforms/arms-grids.mjs";
import { itemKey, printKey } from "../../scripts/importer/printed-name.mjs";
import * as services from "../../scripts/lib/services.mjs";
import { PRIORITY, registerTable, resetTables } from "../../scripts/lib/tables.mjs";
import { assembleLegend, assembleSpecialPer, assembleTypeUnits } from "../../scripts/importer/treasure-binding.mjs";
import { armsLinkOf, bonusNoun, draftArms, leadsCaption } from "./draft-hoard-spans.mjs";
import { holds as check, passed as pass, same as eq } from "../suite.mjs";

const run = (str, x, y, w = str.length * 5) => ({ str, x, y, w, h: 9 });

/* --- the shipped extractions ----------------------------------------------------- */
const merged = TABLE_EXTRACTIONS[MAGIC_ITEM_DOC_ID];
eq("the shared extractions are joined into the doc under its id, ahead of any book's", Object.keys(merged.tables).slice(0, Object.keys(MAGIC_ITEM_EXTRACTIONS.tables).length), Object.keys(MAGIC_ITEM_EXTRACTIONS.tables));
check("every shared table is the shared extraction", Object.entries(MAGIC_ITEM_EXTRACTIONS.tables).every(([id, t]) => merged.tables[id] === t));
const tables = MAGIC_ITEM_EXTRACTIONS.tables;
for (const [id, extraction] of Object.entries(tables)) {
  const anchors = [extraction.locate, extraction.startAfter, extraction.stopAt, extraction.locateKey, extraction.locateHeadingKey].filter((a) => a != null);
  check(`${id}: names a page by a phrase`, Boolean(extraction.locate));
  check(`${id}: no anchor holds a figure`, anchors.every((a) => !/\d/.test(a)));
  check(`${id}: reads the Judges Journal`, extraction.book === "jj");
  if (extraction.over) {
    const over = extraction.over;
    check(`${id}: its overlay reads the Treasure Tome`, over.book === "tt");
    check(`${id}: its overlay names a page by a phrase with no figure in it`, Boolean(over.locate) && !/\d/.test(over.locate));
    check(`${id}: its overlay is a whole extraction`, over.shape === "gridRows" && Boolean(over.rows) && Boolean(over.cellColumns) && Number.isFinite(over.printedPage));
  }
}
eq("the rules read the lists the binding writes", LIST_UNITS.map((u) => u.lists), declarationsOf().units.map((u) => Object.keys(u.columns)));
check("every raw key the binding names has an extraction", [...Object.values(LISTS).flatMap((c) => Object.values(c).flat()), ...Object.values(ARMS_RAW_KEYS)].every((k) => k in tables));
check("a table's raw keys are all produced", Object.keys(PRODUCES[MAGIC_ITEM_DOC_ID]).includes("classicType"));

/* --- a list laid out as printed ---------------------------------------------- */
const grid = list({ page: 1, locate: "Qq", column: { xMin: 0, xMax: 600, yMin: 0 }, labelMaxX: 95, cells: [["item", 100, 200], ["cues", 320, 200]], caption: true });
const page = (rows) => rows.flat();
const base = [
  run("Qqq Caption", 40, 80, 60),
  run("roll d9", 60, 92),
  run("1-50", 62, 100, 20), run("a", 100, 100, 5), run("lpha one", 105, 100, 40), run("sweet, odd", 320, 100),
  run("51-99", 62, 112, 20), run("Beta two", 100, 112, 40),
];
const rowsOf = (extra) => Object.values(extractTable(page([base, extra]), grid));
const fieldsOf = (rows) => rows.filter((r) => r.min != null).map(({ min, max, item, cues, parent, sub }) => ({ min, max, item, ...(cues ? { cues } : {}), ...(parent ? { parent, sub } : {}) }));

eq("a caption is read as data and a small capital rises", rowsOf([]).slice(0, 3).map((r) => r.label ?? r.item), ["Qqq Caption", "Alpha one", "Beta two"]);
eq("the header above the first row is not a wrapped line of it", rowsOf([])[1].item, "Alpha one");

// Shape A: the outer face beside the middle inner band.
const shapeA = [
  run("1-33", 66, 124, 20), run("Gamma", 100, 124),
  run("100", 40, 136, 15), run("34-66", 62, 136, 25), run("Delta", 100, 136),
  run("67-100", 60, 148, 28), run("Epsilon", 100, 148),
];
eq("an outer face beside the middle inner band reads as one nested band", assembleNested([extractTable(page([base, shapeA]), grid)]).at(-1), { min: 100, max: 100, sub: [{ min: 1, max: 33, item: "Gamma" }, { min: 34, max: 66, item: "Delta" }, { min: 67, max: 100, item: "Epsilon" }] });
check("the main bands before the tail tile from 1", assembleNested([extractTable(page([base, shapeA]), grid)]).slice(0, 2).every((b) => b.sub === undefined));
check("a label read gap-aware keeps the face and the band two numbers", fieldsOf(rowsOf(shapeA)).some((r) => r.parent === 100 && r.sub.min === 34 && r.sub.max === 66));

// Shape B: the outer face alone on a row between two inner bands.
const shapeB = [
  run("1-50", 66, 124, 20), run("Gamma", 100, 124),
  run("100", 40, 131, 15),
  run("51-100", 60, 138, 28), run("Delta", 100, 138),
];
eq("an outer face on a row of its own joins the group around it", assembleNested([extractTable(page([base, shapeB]), grid)]).at(-1), { min: 100, max: 100, sub: [{ min: 1, max: 50, item: "Gamma" }, { min: 51, max: 100, item: "Delta" }] });

// Shape C: the outer face repeated beside every inner band, and two faces.
const shapeC = [
  run("100", 40, 124, 15), run("1-50", 66, 124, 20), run("Gamma", 100, 124),
  run("100", 40, 136, 15), run("51-100", 60, 136, 28), run("Delta", 100, 136),
];
eq("a face beside every inner band is one group", assembleNested([extractTable(page([base, shapeC]), grid)]).at(-1).sub.length, 2);
eq("a printed face that is not the one the order gives refuses the table", assembleNested([{
  b0: { min: 1, max: 9, item: "Aa" },
  b1: { min: 10, max: 10, parent: 11, sub: { min: 1, max: 100 }, item: "Bb" },
}]), null);
eq("bands that leave a gap are refused", assembleNested([{ b0: { min: 1, max: 4, item: "Aa" }, b1: { min: 6, max: 9, item: "Bb" } }]), null);
eq("nothing read assembles nothing", assembleNested([{}]), null);
check("a single face with inner bands that do not restart is refused", assembleNested([{ b0: { min: 1, max: 9, item: "Aa" }, b1: { min: 1, max: 40, item: "Bb" }, b2: { min: 42, max: 100, item: "Cc" } }]) === null);
eq("the cells of the first row read in their windows", fieldsOf(rowsOf([]))[0], { min: 1, max: 50, item: "Alpha one", cues: "sweet, odd" });

/* --- hops -------------------------------------------------------------------- */
const raw = {
  randomTypeRaw: { caption: { label: "Qq Kinds" }, b0: { min: 1, max: 6, item: "Zz Potions" }, b1: { min: 7, max: 9, item: "Zz Rings" }, b2: { min: 10, max: 10, item: "Zz Sundries" } },
  potionsRaw: { caption: { label: "Zz Potions" }, b0: { min: 1, max: 100, item: "Aa" } },
  ringsRaw: { caption: { label: "ZZ  rings" }, b0: { min: 1, max: 100, item: "Bb" } },
  scrollsRaw: { caption: { label: "Zz Rings" }, b0: { min: 1, max: 100, item: "Cc" } },
  heroicCommonRaw: { caption: { label: "Common Zz" }, b0: { min: 1, max: 20, item: "Dd" } },
};
const made = assembleMagicItemTables(raw);
eq("a row naming one caption hops to that list", made.classicType.bands[0].hop, "classic.potions");
eq("a row naming two captions has no hop", made.classicType.bands[1].hop, null);
eq("a row naming no caption has no hop", made.classicType.bands[2].hop, null);
eq("the captions are kept as printed, by list", made.captions["classic.potions"], "Zz Potions");
eq("the lists a page held assemble and the rest are left out", Object.keys(made).sort(), ["captions", "classic", "classicType", "heroic"]);

/* --- per-list cites ---------------------------------------------------------- */
const segCites = { randomTypeRaw: "ZZ p.5", potionsRaw: "ZZ p.7", potionsMoreRaw: "ZZ p.8", ringsRaw: "ZZ p.8", scrollsRaw: "ZZ p.6; TT p.40", scrollsMoreRaw: "TT p.41" };
const listCites = listCitesOf(segCites);
eq("a list's cite is its segments' pages joined", listCites["classic.potions"], "ZZ p.7-8");
eq("a list's cite is its own, not its table's", [listCites["classic.rings"], listCites["classicType.bands"]], ["ZZ p.8", "ZZ p.5"]);
eq("each book's pages merge once", listCites["classic.scrolls"], "ZZ p.6; TT p.40-41");
eq("a list whose segments carry no cite is left out", "classic.misc" in listCites, false);
eq("no cites, no list cites", listCitesOf(), {});
check("PRODUCES names the captions and no longer a table of list cites", !("listCites" in PRODUCES[MAGIC_ITEM_DOC_ID]) && "captions" in PRODUCES[MAGIC_ITEM_DOC_ID]);

{
  // The import writes each list's pages as the document's sub cites, and a table of one list takes its list's pages as its own.
  let written = null;
  services.register("ruledata-import", { importDoc: async (doc) => { written = doc; } });
  resetTables();
  registerTable({ id: MAGIC_ITEM_DOC_ID, source: { book: "test" }, cites: { randomTypeRaw: "ZZ p.5", potionsRaw: "ZZ p.7", ringsRaw: "ZZ p.8" }, tables: { ...raw, listCites: { stale: "ZZ p.1" } } }, { priority: PRIORITY.WORLD });
  await applyMagicItemImport();
  eq("the import writes each list's pages as sub cites", written.subCites, { classic: { potions: "ZZ p.7", rings: "ZZ p.8" } });
  eq("a table cites its raw pages joined", written.cites.classic, "ZZ p.7-8");
  eq("a table of one list takes its list's pages and carries no sub cite", [written.cites.classicType, "classicType" in written.subCites], ["ZZ p.5", false]);
  check("a list-cites table an earlier import left is dropped", !("listCites" in written.tables) && !("listCites" in written.cites));
  check("the raw tables stay beside them", written.tables.potionsRaw != null && written.tables.classic != null);
  resetTables();
}

/* --- arms grids -------------------------------------------------------------- */
const armsRaw = {
  head1: Object.fromEntries(["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((s, i) => [s, `Qq${i}`])),
  head2: Object.fromEntries(["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((s, i) => [s, `Zz${i}`])),
  r0: { label: "Aa", ...Object.fromEntries(["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((s) => [s, "1-12"])) },
  r1: { label: "Bb", ...Object.fromEntries(["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((s) => [s, "13-20"])) },
};
eq("an arms grid is one band list per setting column", assembleArms(armsRaw).s1, [{ min: 1, max: 12, type: "Aa" }, { min: 13, max: 20, type: "Bb" }]);
eq("a dash is no band, so a column that loses its last band ends early", assembleArms({ ...armsRaw, r1: { ...armsRaw.r1, s3: "-" } }).s3, [{ min: 1, max: 12, type: "Aa" }]);
eq("a column that does not start at 1 is refused", assembleArms({ ...armsRaw, r0: { ...armsRaw.r0, s2: "-" } }), null);
eq("the two header lines read as one setting name per column", assembleSettings({ armorTypeRaw: armsRaw }).s4, "Qq3 Zz3");
eq("a single number is a band of one", bandOf("7"), { min: 7, max: 7 });
eq("a dash is no band cell", bandOf("-"), null);

/* --- the treasure doc's additions -------------------------------------------- */
eq("a special list's lot unit is what follows its caption's 'per'", assembleSpecialPer({ specialCpRaw: { caption: { label: "Special Treasure per Qq (9zz)", lotAt: 3 } } }), { cp: "Qq (9zz)" });
eq("no caption read leaves no unit", assembleSpecialPer({ specialCpRaw: {} }), null);
eq("the unit under each coin column is kept as printed", assembleTypeUnits({ typeClassicUnitsRaw: { units: { cp: "9zz", sp: "9zz" } } }), { classic: { cp: "9zz", sp: "9zz" } });
eq("a legend row is its dice, its average and its kind", assembleLegend({ d0: { label: "9d9", avg: "avg. 5", type: "Qq" }, d1: { __missing: true } }), [{ dice: "9d9", avg: "avg. 5", kind: "Qq" }]);

/* --- a book's list map: placement, key sets, hops by id --------------------------- */
// Every caption, name and figure below is made up. The shared extractions stand for
// one book's printing; the invented book `zz` prints its own chain.
const seg = (label, ...rows) => ({ ...(label ? { caption: { label } } : {}), ...Object.fromEntries(rows.map((r, i) => [`b${i}`, r])) });
const one = (item, min = 1, max = 100) => ({ min, max, item });
const inner = (item, min, max, face) => ({ min, max, parent: face, sub: { min, max }, item });
const zz = (alsoKeys = {}) => ({
  zz: {
    magicItemLists: {
      lists: {
        classicType: { hops: "classic", lists: { bands: ["zzTypeRaw"] } },
        classic: { hops: "subtables", lists: { potions: ["zzPotionsRaw"], rings: ["zzRingsRaw"] } },
        subtables: { lists: { potions1: ["zzSub1Raw"], potions2: ["zzSub2Raw"] } },
        scrollSpellLevels: { whole: true, lists: { col1: ["zzLv1Raw"], col2: ["zzLv2Raw"] } },
      },
      alsoKeys,
    },
  },
});
const BLADE = { "classic.swords": [printKey("Zz Blade")] };
const sharedRaw = () => ({
  randomTypeRaw: seg("Qq Kinds", one("Zz Potions", 1, 5), one("Zz Rings", 6, 8), one("Zz Swords", 9, 10)),
  potionsRaw: seg("Zz Potions", one("Shared potion")),
  ringsRaw: seg("Zz Rings", one("Shared ring")),
  swordsRaw: seg("Zz Swords", one("Shared sword")),
});
const zzRaw = () => ({
  zzTypeRaw: seg("Qq Kinds", one("Zz Draughts", 1, 5), one("Zz Rings", 6, 8), one("Zz Blade", 9, 10)),
  zzPotionsRaw: seg("Zz Draughts", one("Zz Draughts One", 1, 9), inner("Zz Draughts Two", 1, 50, 10), inner("Zz Draughts One", 51, 100, 10)),
  zzSub1Raw: seg("Zz Draughts One", one("Item a")),
  zzSub2Raw: seg("Zz Draughts Two", one("Item b")),
});
const place = (raw, books = zz(BLADE)) => magicItemPlacement(raw, { books });

{
  const p = place({ ...sharedRaw(), ...zzRaw() });
  eq("a placed book list replaces the shared list under its id, a tail's inner bands carrying their own hop", p.engine.classic.potions, [
    { min: 1, max: 9, item: "Zz Draughts One", hop: "subtables.potions1" },
    { min: 10, max: 10, hop: null, sub: [{ min: 1, max: 50, item: "Zz Draughts Two", hop: "subtables.potions2" }, { min: 51, max: 100, item: "Zz Draughts One", hop: "subtables.potions1" }] },
  ]);
  eq("the book's subtables are an engine table of their own", Object.keys(p.engine.subtables).sort(), ["potions1", "potions2"]);
  eq("a shared list the book's list does not replace stands, with no hop on it", [p.engine.classic.swords, p.engine.classic.rings], [[{ min: 1, max: 100, item: "Shared sword" }], [{ min: 1, max: 100, item: "Shared ring" }]]);
  eq("a book list whose pages were not read is not reported", p.unplaced, []);
  eq("the book's type list places once its hops resolve, into a book's list and a shared one", p.engine.classicType.bands.map((b) => b.hop), ["classic.potions", "classic.rings", "classic.swords"]);
  eq("the placed type list is the book's", p.engine.classicType.bands.map((b) => b.item), ["Zz Draughts", "Zz Rings", "Zz Blade"]);
  eq("a caption and a cite follow the list that stands", [p.engine.captions["classic.potions"], p.engine.captions["classic.rings"], p.keysOf["classic.potions"], p.keysOf["classic.rings"]], ["Zz Draughts", "Zz Rings", ["zzPotionsRaw"], ["ringsRaw"]]);
  eq("listCites read the standing lists' own raw segments", listCitesOf({ zzPotionsRaw: "ZZ p.5", potionsRaw: "XX p.9", ringsRaw: "XX p.8" }, p.keysOf)["classic.potions"], "ZZ p.5");
}
{
  // A hop names an id by every caption either book prints for it, so the shared
  // type list still reaches the id the book's potions list replaced.
  const raw = { ...sharedRaw(), ...zzRaw() };
  delete raw.zzTypeRaw;
  const p = place(raw);
  eq("a shared type list keeps its hop into an id whose list the book replaced", p.engine.classicType.bands.map((b) => b.hop), ["classic.potions", "classic.rings", "classic.swords"]);
  check("and that id holds the book's list", Array.isArray(p.engine.classic.potions[1].sub));
  eq("a book's type list reaches the id a shared list still stands under", place({ ...sharedRaw(), ...zzRaw() }).engine.classicType.bands[1].hop, "classic.rings");
}
{
  const p = place({ ...sharedRaw(), ...zzRaw() }, zz());
  eq("a spelling no caption or hashed key names has no hop, so the book's type list waits", [p.unplaced, p.engine.classicType.bands.map((b) => b.item)], [["classicType.bands"], ["Zz Potions", "Zz Rings", "Zz Swords"]]);
}
{
  // A hop never leaves its declared table: a row naming a classic caption is no subtable.
  const p = place({ ...sharedRaw(), zzRingsRaw: seg("Zz Rings", one("Zz Rings")), zzSub1Raw: seg("Zz Draughts One", one("Item a")) });
  eq("a row naming a caption of another tier does not resolve, and its list is not placed", [p.unplaced, p.engine.classic.rings[0].item], [["classic.rings"], "Shared ring"]);
}
{
  // A key two ids share is no hop, so the list that names it waits.
  const p = place({ ...sharedRaw(), ...zzRaw(), zzSub2Raw: seg("Zz Draughts One", one("Item b")) });
  eq("a key shared by two ids is no hop and the list is not placed", [p.unplaced, p.engine.classic.potions[0].item], [["classic.potions"], "Shared potion"]);
}
{
  const p = place({ ...sharedRaw(), zzPotionsRaw: zzRaw().zzPotionsRaw });
  eq("a list waits for the subtables it names, and the shared list stands", [p.unplaced, p.engine.classic.potions], [["classic.potions"], [{ min: 1, max: 100, item: "Shared potion" }]]);
}
{
  const lv = (n) => seg(null, one(n, 1, 100));
  const shared = { ...sharedRaw(), spellLevel1Raw: lv("1"), spellLevel2Raw: lv("2"), spellLevel3Raw: lv("3") };
  const whole = place({ ...shared, zzLv1Raw: lv("4"), zzLv2Raw: lv("5") });
  eq("a whole grid replaces every column of the shared table", Object.keys(whole.engine.scrollSpellLevels).sort(), ["col1", "col2"]);
  const part = place({ ...shared, zzLv1Raw: lv("4"), zzLv2Raw: seg(null, one("5", 1, 100), one("6", 102, 110)) });
  eq("a grid with a list that does not tile replaces none", [Object.keys(part.engine.scrollSpellLevels).sort(), part.unplaced], [["col1", "col2", "col3"], ["scrollSpellLevels.col1", "scrollSpellLevels.col2"]]);
}
/* --- ref: a row linked to its own book's entry ---------------------------------------- */
{
  const raw = { ...sharedRaw(), ...zzRaw() };
  const idx = { zz: { [`potions:${itemKey("Item a")}`]: "zz.item1", [`potions:${itemKey("Item b")}`]: null }, jj: { [`rings:${itemKey("Shared ring")}`]: "jj.item4", [itemKey("Item a")]: "jj.item9" } };
  const cites = { ringsRaw: "JJ p.8", potionsRaw: "JJ p.9", swordsRaw: "JJ p.10", zzSub1Raw: "ZZ p.1" };
  const p = magicItemPlacement(raw, { books: zz(BLADE), keys: idx, cites });
  eq("a placed book's subtable row links to that book's entry", p.engine.subtables.potions1, [{ min: 1, max: 100, item: "Item a", ref: "zz.item1" }]);
  eq("a key the book's entries share (null) gives a null ref", p.engine.subtables.potions2, [{ min: 1, max: 100, item: "Item b", ref: null }]);
  eq("a shared list's row links within the book its cite names, not another book that holds the key", [p.engine.classic.rings[0].ref, p.engine.classic.swords[0].ref], ["jj.item4", null]);
  check("a hopping list's rows, the type list's and a tail's outer face carry no ref", p.engine.classic.potions.every((b) => !("ref" in b)) && p.engine.classicType.bands.every((b) => !("ref" in b)));
  check("a tail's inner bands of a hopping list carry no ref", p.engine.classic.potions[1].sub.every((s) => !("ref" in s)));
  check("a row's own book decides: the same words in the other book's index do not link a placed list", p.engine.subtables.potions1[0].ref !== "jj.item9");
  const none = magicItemPlacement(raw, { books: zz(BLADE) });
  check("with no keys passed no row is linked at all", !JSON.stringify(none.engine).includes("\"ref\""));
}
{
  const bands = [{ min: 1, max: 3, item: "Zz Alpha [ab]" }, { min: 4, max: 4, sub: [{ min: 1, max: 5, item: "Zz Beta" }, { min: 6, max: 9 }] }];
  const linked = linkBands(bands, { [itemKey("Zz Alpha")]: "zz.item3", [itemKey("Zz Beta")]: "zz.item4" });
  eq("a row's bracketed marker is dropped from its key; inner bands are linked; a tail's outer band is not", linked, [
    { min: 1, max: 3, item: "Zz Alpha [ab]", ref: "zz.item3" },
    { min: 4, max: 4, sub: [{ min: 1, max: 5, item: "Zz Beta", ref: "zz.item4" }, { min: 6, max: 9, ref: null }] },
  ]);
  eq("an index with no entry for a row gives null, and a key such as 'constructor' is never inherited", linkBands([{ min: 1, max: 1, item: "constructor" }], {}), [{ min: 1, max: 1, item: "constructor", ref: null }]);
}
{
  resetTables();
  const imported = [];
  services.register("ruledata-import", { importDoc: async (d) => imported.push(d) });
  registerTable({ id: MAGIC_ITEM_DOC_ID, cites: { ringsRaw: "JJ p.8" }, tables: sharedRaw() }, { priority: PRIORITY.WORLD });
  await applyMagicItemImport({ keys: { jj: { [`rings:${itemKey("Shared ring")}`]: "jj.item4" } } });
  eq("the import writes the linked ref into the assembled tables", imported.at(-1).tables.classic.rings[0].ref, "jj.item4");
  await applyMagicItemImport();
  eq("an import with no keys links nothing", imported.at(-1).tables.classic.rings[0].ref, undefined);
  services.resetServices();
  resetTables();
}
/* --- arms: a row named by its bonuses alone is linked to the grid that types it ------------ */
{
  // The header lines of a grid keep their left cells as labels, which are the grid's caption.
  const hg = settingGrid({ page: 1, locate: "Qq", yMin: 0, yMax: 200, labelMaxX: 100, starts: [100, 160], end: 220 });
  const header = [
    run("Tine", 40, 84, 20), run("Kind", 64, 84, 20), run("Aa", 105, 84, 10), run("Bb", 165, 84, 10),
    run("(roll d9)", 42, 96, 45), run("Cc", 105, 96, 10), run("Dd", 165, 96, 10),
    run("Mm", 40, 108, 10), run("1-9", 105, 108, 15), run("1-9", 165, 108, 15),
  ];
  const read = extractTable(header, hg);
  eq("a grid's header lines keep their left cells as labels", [read.head1.label, read.head2.label], ["Tine Kind", "(roll d9)"]);
  eq("their setting cells are read as before", [read.head1.s1, read.head2.s2], ["Aa", "Dd"]);
}
eq("the grid caption is its two header lines as printed", armsCaptions({ swordTypeRaw: { head1: { label: "Tine Kind" }, head2: { label: "Type (roll d9)" } } }), { armsSword: "Tine Kind Type (roll d9)" });
eq("a grid whose first header line was not read has no caption", armsCaptions({ swordTypeRaw: { head1: { __missing: true }, head2: { label: "(roll d9)" } } }), {});
eq("a first line alone is a caption", armsCaptions({ axeTypeRaw: { head1: { label: "Cleaver Kind" } } }), { armsAxe: "Cleaver Kind" });

eq("a number of either form leads, and a whole word does", [leadsCaption("Tines", "Tine Kind"), leadsCaption("Tine", "Tines Kind"), leadsCaption("tine", "TINE  kind (roll d9)")], [true, true, true]);
eq("every word of a noun leads in order, the last in either number", [leadsCaption("Odd Gears", "Odd Gear Kind"), leadsCaption("Gear Odd", "Odd Gear Kind")], [true, false]);
eq("a prefix of a word is no lead, nor is a word inside the caption, nor a noun longer than it", [leadsCaption("Ti", "Tine Kind"), leadsCaption("Kind", "Tine Kind"), leadsCaption("Tine Kind Extra", "Tine Kind"), leadsCaption("", "Tine Kind")], [false, false, false, false]);

eq("a row of bonuses alone has its noun", [bonusNoun("Tine +1"), bonusNoun("Odd Gear +1, +2 versus X"), bonusNoun("Tine +1/+2 versus X"), bonusNoun("Pellet +1 (2d6)")], ["Tine", "Odd Gear", "Tine", "Pellet"]);
eq("a part that opens on a word is a row with a figure of its own", [bonusNoun("Tine +1, Shiny"), bonusNoun("Tine +1, +2 versus X, Shiny"), bonusNoun("Tine +0, Shiny^"), bonusNoun("Shiny Tine +1, Shiny")], [null, null, null, null]);
eq("a row with no signed figure has no noun", [bonusNoun("Tine"), bonusNoun("Tine 1"), bonusNoun("+1"), bonusNoun(""), bonusNoun(null)], [null, null, null, null, null]);
eq("a minus is a signed figure too, in the page's marks", [bonusNoun("Tine -1"), bonusNoun("Tine −2"), bonusNoun("Tine –2, +1")], ["Tine", "Tine", "Tine"]);

{
  const heads = { armsArmor: "Mesh Kind", armsAmmo: "Pellet Kind", armsAxe: "Cleaver Kind", armsBludgeon: "Thump Kind", armsBow: "Twang Kind", armsSpear: "Prong Kind", armsSword: "Tines Kind", armsOther: "Odd Gear Kind" };
  const gridRaws = (omit = []) => Object.fromEntries(Object.entries(ARMS_RAW_KEYS).filter(([id]) => !omit.includes(id)).map(([id, rawKey]) => [rawKey, { head1: { label: heads[id] }, head2: { label: "(roll d9)" } }]));
  const kindBook = { zk: { magicItemLists: { lists: { weaponKinds: { lists: { bands: ["zkKindRaw"] } } }, alsoKeys: {} } } };
  const listsRaw = () => ({
    swordsRaw: seg("Zz Swords", one("Tine +1", 1, 20), one("Tine +1, +2 versus X", 21, 40), one("Tine +1, Shiny", 41, 60), one("Tine -1, +2", 61, 80), one("Plain Tine", 81, 100)),
    weaponsRaw: seg("Zz Weapons", one("Weapon +2", 1, 30), one("Cleaver +1", 31, 50), one("Pellet +1 (2d6)", 51, 70), one("Weapon +1, Keen", 71, 85), one("Odd Gear +3", 86, 100)),
    armorsRaw: seg("Zz Armors", one("Mesh +1", 1, 50), one("Ward +1", 51, 100)),
  });
  const kindRaw = () => ({ zkKindRaw: seg("d9 Kinds", one("Cleaver", 1, 2), one("Pellet", 3, 4), one("Twang", 5, 6), one("Odd Gear", 7, 8), one("Zork", 9, 9)) });
  const armsOf = (bands) => Object.fromEntries(bands.map((b) => [b.item, b.arms ?? null]));
  // Each list's links as its words draft them with every grid read, which is what an extraction states.
  const lists = Object.fromEntries(Object.entries(listsRaw()).map(([key, table]) => [key, draftArms(table, gridRaws(), { weapons: key === "weaponsRaw" })]));
  const kindList = { zkKindRaw: draftArms(kindRaw().zkKindRaw, gridRaws(), { kinds: true }) };
  const withTome = magicItemPlacement({ ...lists, ...gridRaws(), ...kindList }, { books: kindBook }).engine;
  const bare = magicItemPlacement({ ...lists, ...gridRaws() }, { books: kindBook }).engine;

  eq("a row of bonuses whose noun leads one caption links that grid, in either number of the header", armsOf(withTome.classic.swords), {
    "Tine +1": { grid: "armsSword" },
    "Tine +1, +2 versus X": { grid: "armsSword" },
    "Tine +1, Shiny": null,
    "Tine -1, +2": { grid: "armsSword" },
    "Plain Tine": null,
  });
  eq("a weapons list's noun that leads no caption links the kind list; one that leads a caption links its grid", armsOf(withTome.classic.weapons), {
    "Weapon +2": { kind: ARMS_KIND_ID },
    "Cleaver +1": { grid: "armsAxe" },
    "Pellet +1 (2d6)": null,
    "Weapon +1, Keen": null,
    "Odd Gear +3": { grid: "armsOther" },
  });
  eq("with no kind list the generic weapon row links nothing, and the rows that lead a caption still do", [armsOf(bare.classic.weapons)["Weapon +2"], armsOf(bare.classic.weapons)["Cleaver +1"]], [null, { grid: "armsAxe" }]);
  eq("any other noun names its own arm once all eight captions are read", armsOf(withTome.classic.armors), { "Mesh +1": { grid: "armsArmor" }, "Ward +1": { name: true } });
  eq("with a caption unread the nouns that lead none link nothing", armsOf(magicItemPlacement({ ...lists, ...gridRaws(["armsBow"]) }, { books: kindBook }).engine.classic.armors), { "Mesh +1": { grid: "armsArmor" }, "Ward +1": null });
  eq("the ammunition grid is refused by its key", armsOf(withTome.classic.weapons)["Pellet +1 (2d6)"], null);

  eq("the kind list's rows link the grid their words lead, the ammunition kind and an unnamed kind none", armsOf(withTome.weaponKinds.bands), {
    "Cleaver": { grid: "armsAxe" },
    "Pellet": null,
    "Twang": { grid: "armsBow" },
    "Odd Gear": { grid: "armsOther" },
    "Zork": null,
  });
  check("a row that does not link carries no arms key at all", !("arms" in withTome.classic.swords.find((b) => b.item === "Plain Tine")) && !("arms" in withTome.weaponKinds.bands.find((b) => b.item === "Pellet")));
  eq("the grid captions are kept beside the list captions, by grid id", [withTome.captions.armsSword, withTome.captions["classic.swords"]], ["Tines Kind (roll d9)", "Zz Swords"]);
  check("no grid read, no arms and no caption of a grid", !JSON.stringify(magicItemPlacement({ ...lists, ...kindList }, { books: kindBook }).engine).includes("\"arms\"") && !("armsSword" in (magicItemPlacement(lists).engine.captions ?? {})));
  eq("the engine's kind list id is the one a weapons row names", Object.keys(withTome.weaponKinds), ["bands"]);

  // No map states a link on a hopping list's row.
  eq("a row of a hopping list is never linked", magicItemPlacement({ randomTypeRaw: seg("Zz Kinds", one("Tine +1", 1, 5), one("Zz Swords", 6, 10)), swordsRaw: seg("Zz Swords", one("Tine +2")), ...gridRaws() }).engine.classicType.bands.some((b) => "arms" in b), false);
  eq("armsBands leaves a tail's outer face and a row without text alone and links the inner bands", armsBands([{ min: 1, max: 1, item: "Tine +1", arms: { grid: "armsSword" } }, { min: 2, max: 2, sub: [{ min: 1, max: 9, item: "Tine +2", arms: { grid: "armsSword" } }, { min: 10, max: 10 }] }], { captions: armsCaptions(gridRaws()), kind: null }), [
    { min: 1, max: 1, item: "Tine +1", arms: { grid: "armsSword" } },
    { min: 2, max: 2, sub: [{ min: 1, max: 9, item: "Tine +2", arms: { grid: "armsSword" } }, { min: 10, max: 10 }] },
  ]);
  eq("a noun that leads two captions is linked to neither", armsLinkOf("Tine", { captions: { armsSword: "Tine Kind", armsAxe: "Tine Kind", armsOther: "Odd" }, weapons: true }), null);
}
check("PRODUCES names the arms raw tables as sources of the captions", Object.values(ARMS_RAW_KEYS).every((k) => PRODUCES[MAGIC_ITEM_DOC_ID].captions.includes(k)));
check("PRODUCES names the Tome's kind list among its raw tables", PRODUCES[MAGIC_ITEM_DOC_ID].weaponKinds?.includes("tomeWeaponKindRaw"));

{
  const { contentFields, contentProblems } = await import("../../scripts/importer/transforms/item-contents.mjs");
  const scrolls = { noun: { from: 0, to: 2 }, plural: true, count: 2, ritual: 3, n: 5 };
  eq("a row's places give what it holds", contentFields("Odd Leaves (2d9 17 zz)", scrolls), { holds: { kind: "scroll", name: "Odd Leave", count: "2d9", ritual: 17 } });
  eq("a map names its types and how often", contentFields("Odd Chart (11 X)", { noun: { from: 0, to: 2 }, times: 2, types: { from: 3, to: 4 }, n: 4 }).holds, { kind: "map", name: "Odd Chart", types: ["X"], times: 11 });
  eq("another printing's row does not read", [contentFields("Odd Leaves (2d9 17)", scrolls), contentProblems("Odd Leaves (2d9 17 5)", scrolls).length > 0], [{}, true]);
  const bands = assembleNested([{ b0: { min: 1, max: 9, item: "Odd Leaf (17 zz)", spans: { noun: { from: 0, to: 2 }, levels: 2, n: 4 } }, b1: { min: 10, max: 10, item: "Qq", spans: { mask: "clueCode" } } }]);
  eq("the band carries the fields and never the places", bands, [{ min: 1, max: 9, item: "Odd Leaf (17 zz)", holds: { kind: "scroll", name: "Odd Leaf", levels: 17 } }, { min: 10, max: 10, item: "Qq", mask: "clueCode" }]);
  eq("a scroll links by the name it holds", JSON.stringify(linkBands(bands, { [itemKey("Odd Leaf")]: "zz.leaf" })).match(/"ref":[^}]*/gu), ['"ref":"zz.leaf"', '"ref":null']);
}

eq("no book's map: no list is unplaced and no subtables table", [place(sharedRaw(), {}).unplaced, "subtables" in place(sharedRaw(), {}).engine], [[], false]);
check("PRODUCES carries the engine tables the Journal's lists make", Object.keys(PRODUCES[MAGIC_ITEM_DOC_ID]).includes("classicType"));

console.log(`test-magic-item-binding: ${pass} checks passed.`);
