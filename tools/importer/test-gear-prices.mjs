/** LOCAL-ONLY: gear/clothing price extraction vs the real RR PDF. Skips w/o ref lib. */
import assert from "node:assert";
import fs from "node:fs";
import { openBook, pageItems } from "../../scripts/importer/extract.mjs";
import { FILES, referenceComplete } from "./reference-lib.mjs";
import { priceRowsOf, priceMapOf, priceFor, parseCost, labelCapacity, capacityFor, labelDays, daysFor, PRICE_TABLES } from "../../scripts/importer/gear-prices.mjs";
import { readGrid, sideLines, recordsOf } from "../../scripts/importer/grid-press.mjs";
import { rowsOf } from "../../scripts/importer/transforms/price-grid-records.mjs";

/** The price rows of a page's items read through the press's side reader, its records, the transform and the parser. */
const extractPrices = (items, extraction) => {
  const lines = sideLines(items, extraction);
  return priceRowsOf(rowsOf({ records: recordsOf({ book: "rr", grid: "t", sides: extraction.sides }, lines), reason: null }), "t");
};

let pass = 0;
const check = (label, cond) => { assert.ok(cond, label); pass++; };

// Unit: coin conversion (1gp = 10sp = 100cp), verified against core costs.
check("parseCost 10gp → 10", parseCost("10gp") === 10);
check("parseCost 3sp → 0.3", Math.abs(parseCost("3sp") - 0.3) < 1e-9);
check("parseCost 2cp → 0.02", Math.abs(parseCost("2cp") - 0.02) < 1e-9);
check("parseCost '5gp/60gp value' → 5", parseCost("5gp/60gp value") === 5);
check("parseCost Varies → null", parseCost("Varies") === null);

// A price at or above a thousand carries a separator, and the unit follows its
// digits with no boundary between them. Read without allowing for that, every
// such price came back as its last three digits — 1,500gp priced at 500gp,
// wrong by an order of magnitude and entirely ordinary-looking.
check("parseCost 1,500gp → 1500", parseCost("1,500gp") === 1500);
check("parseCost 2,000gp → 2000", parseCost("2,000gp") === 2000);
check("parseCost 1,200gp → 1200", parseCost("1,200gp") === 1200);
// The run gap that separates words also lands after the thousands comma.
check("parseCost '1, 500gp' → 1500", parseCost("1, 500gp") === 1500);
check("parseCost 1000gp → 1000", parseCost("1000gp") === 1000);
// A three-digit price must be untouched by the separator handling.
check("parseCost 500gp → 500", parseCost("500gp") === 500);

// Unit: the capacity a row's own label states, in stone. The figures are INVENTED.
check("labelCapacity reads a whole figure", labelCapacity("Crate (holds 9 stone)") === 9);
check("labelCapacity reads a fraction", labelCapacity("Crate/Box (holds 1/3 stone)") === 1 / 3);
check("labelCapacity reads the abbreviated unit", labelCapacity("Crate, Banded (holds 8 st.)") === 8);
check("labelCapacity reads a decimal", labelCapacity("Crate (holds 2.5 stone)") === 2.5);
check("a label that states no capacity reads none", labelCapacity("Quiver, 7 Arrows") === null && labelCapacity("Barrel (20 gallon)") === null && labelCapacity("Holds") === null);
check("a stated capacity of nothing is a capacity", labelCapacity("Crate (holds 0 stone)") === 0);
check("a figure in a parenthesis that does not open with holds is no capacity", labelCapacity("Crate (9 stone)") === null && labelCapacity("Crate (weighs 9 stone)") === null);
{
  const R = { rowTol: 3, sides: [{ nameX0: 40, nameX1: 240, costX: 250, encX: 300 }] };
  const run = (str, x, y) => ({ str, x, y });
  const rows = extractPrices([run("Crate (holds 9 stone)", 40, 10), run("1gp", 250, 10), run("1", 300, 10), run("Rope", 40, 20), run("1gp", 250, 20), run("1", 300, 20)], R);
  check("an extracted row carries the capacity its label states, and none otherwise", rows.find((r) => r.name.startsWith("Crate"))?.capacity === 9 && rows.find((r) => r.name === "Rope")?.capacity === null);
}
{
  const exact = { name: "Crate (holds 9 stone)", capacity: 9 };
  const variant = { name: "Crate, Iron (holds 9 stone)", capacity: 9 };
  check("a row that IS the entry states its capacity", capacityFor(exact, "Crate") === 9);
  check("a variant the prefix lookup fell back to does not state the entry's", capacityFor(variant, "Crate") === null);
  check("a row with no stated capacity, or no row, states none", capacityFor({ name: "Rope", capacity: null }, "Rope") === null && capacityFor(null, "Rope") === null);
}

// Unit: the days a unit lasts that a row's own label states. The figures are INVENTED.
check("labelDays reads a word count of weeks, a week being seven days", labelDays("Loaf, Dry (two weeks)") === 14 && labelDays("Loaf, Dry (one week)") === 7);
check("labelDays reads digits, and days", labelDays("Loaf, Dry (3 days)") === 3 && labelDays("Loaf, Dry (1 day)") === 1 && labelDays("Loaf, Dry (2 weeks)") === 14);
check("labelDays reads a hyphenated count and any case", labelDays("Loaf (Three-Day)") === 3 && labelDays("Loaf (TWELVE WEEKS)") === 84);
check("a label with no duration reads none", labelDays("Crate (holds 9 stone)") === null && labelDays("Loaf") === null && labelDays("Loaf (dry)") === null);
check("a parenthetical that is not a whole count of weeks or days reads none", labelDays("Loaf (several days)") === null && labelDays("Loaf (a week)") === null && labelDays("Loaf (0 days)") === null && labelDays("Loaf (2.5 days)") === null && labelDays("Loaf (a week or two)") === null);
check("a name outside a parenthesis states no duration", labelDays("One Week Loaf") === null && labelDays(null) === null);
{
  const R = { rowTol: 3, sides: [{ nameX0: 40, nameX1: 240, costX: 250, encX: 300 }] };
  const run = (str, x, y) => ({ str, x, y });
  const rows = extractPrices([run("Loaf, Dry (two weeks)", 40, 10), run("1gp", 250, 10), run("1", 300, 10), run("Rope", 40, 20), run("1gp", 250, 20), run("1", 300, 20)], R);
  check("an extracted row carries the days its label states, and none otherwise", rows.find((r) => r.name.startsWith("Loaf"))?.days === 14 && rows.find((r) => r.name === "Rope")?.days === null);
  const exact = { name: "Loaf, Dry (two weeks)", days: 14 };
  check("a row that IS the entry states its days, and a variant's are not the entry's", daysFor(exact, "Loaf, Dry") === 14 && daysFor({ name: "Loaf, Dry, Spiced (two weeks)", days: 14 }, "Loaf, Dry") === null && daysFor(null, "Loaf") === null);
  check("a price bled into the text after the duration does not make the row another's", daysFor({ name: "Loaf, Dry (two weeks) 9cp –", days: 14 }, "Loaf, Dry") === 14);
}

// Unit: a grid that stacks SECTIONS. One extraction reads the second price page,
// which prints clothing, then livestock, then provisions — so a row's name is
// not what says which kind of thing it is, and a row that does not carry its
// section imports as ordinary inventory whatever the page called it.
{
  const R = { rowTol: 3, sides: [{ nameX0: 40, nameX1: 240, costX: 250, encX: null }, { nameX0: 300, nameX1: 480, costX: 490, encX: null }] };
  const run = (str, x, y) => ({ str, x, y });
  const rows = extractPrices([
    run("Clothing", 40, 10),                                    // section heading
    run("Clothing", 40, 20), run("Cost", 250, 20),              // column heading, both sides
    run("Clothing", 300, 20), run("Cost", 490, 20),
    run("Belt/Sash, Leather", 40, 30), run("1sp", 250, 30),
    run("Loincloth", 300, 30), run("1sp", 490, 30),
    run("Domesticated Animals", 40, 40),                        // next section
    run("Animal", 40, 50), run("Cost", 250, 50),
    run("Animal", 300, 50), run("Cost", 490, 50),
    run("Cow", 40, 60), run("10gp", 250, 60),
  ], R);
  const at = (name) => rows.find((r) => r.name === name);
  check("every priced row survives sectioning", rows.length === 3);
  check("a clothing row carries the clothing heading", at("Belt/Sash, Leather")?.section === "Clothing");
  check("so does the row beside it in the other column", at("Loincloth")?.section === "Clothing");
  check("a later section replaces the earlier one", at("Cow")?.section === "Domesticated Animals");
  // The column-heading line repeats across every column; only a line with the
  // first column alone is a heading, or the grid re-sections on every table.
  check("the column-heading line is not read as a section", at("Cow")?.section !== "Animal");
}

// Unit: a price that starts left of the name band's edge. A range, or a figure
// printed wide, begins inside the name band; its runs belong to the cost cell
// and the name keeps only its own text. The names and figures are INVENTED.
{
  const R = { rowTol: 3, sides: [{ nameX0: 40, nameX1: 240, costX: 250, encX: 300 }] };
  const run = (str, x, y, w) => ({ str, x, y, w });
  const rows = extractPrices([
    run("g", 40, 10, 6), run("ruel, Thin (two days)", 46, 10, 80), run("7cp – 9gp", 225, 10), run("1", 300, 10),
    run("Sundial", 40, 20), run("4 – 80 gp", 228, 20), run("1+", 300, 20),
    run("Vial", 40, 30), run("2gp/30gp value", 226, 30), run("By Weight", 290, 30),
    run("Pennant", 40, 40), run("5gp", 250, 40), run("1", 300, 40),
  ], R);
  const at = (name) => rows.find((r) => r.name === name);
  check("a range that begins inside the name band leaves the name whole", at("Gruel, Thin (two days)") && at("Sundial") && at("Vial"));
  check("no name carries a price or a dash", rows.every((r) => !/\d\s*(gp|sp|cp)|[–—]/i.test(r.name)));
  check("a range reads its lower bound, wherever the range begins", Math.abs(at("Gruel, Thin (two days)").cost - 0.07) < 1e-9 && at("Sundial").cost === 4);
  check("a price opening with its own coin units is the cost, and the row survives its blank weight", at("Vial")?.cost === 2);
  check("the days of the label survive the split", at("Gruel, Thin (two days)").days === 2);
  check("a row whose price starts inside the cost column is untouched", at("Pennant")?.cost === 5 && rows.length === 4);
}

if (!referenceComplete()) {
  console.log(`test-gear-prices: ${pass} unit checks passed; reference PDFs absent — extraction skipped.`);
  process.exit(0);
}

const { doc } = await openBook(fs.readFileSync(FILES.rr));
/** Every price row of the book: each grid found by its columns, in the order of PRICE_TABLES. */
const bookRows = async () => {
  const out = [];
  for (const recipe of Object.values(PRICE_TABLES)) {
    const found = await readGrid(doc, recipe, pageItems);
    out.push(...priceRowsOf(rowsOf({ records: recordsOf(recipe, found.rows), reason: found.reason }), recipe.grid));
  }
  return out;
};
const map = priceMapOf(await bookRows());

check(`built a substantial price map (${map.size})`, map.size >= 150);

// Known gear reads a positive cost, and a weighed one a whole weight6.
const at = priceFor(map, "Archery Target");
check("Archery Target reads a positive cost", Number.isFinite(at?.cost) && at.cost > 0);
check("Archery Target reads a whole weight6", Number.isInteger(at?.weight6) && at.weight6 > 0);
check("Lock reads a positive cost", priceFor(map, "Lock")?.cost > 0);
check("Backpack reads a positive cost", priceFor(map, "Backpack")?.cost > 0);

// Clothing (cost only).
check("Belt/Sash, Leather reads a positive cost", priceFor(map, "Belt/Sash, Leather")?.cost > 0);

// A general multi-variant category returns null, not a guessed variant.
check("'Army Emblem' (Silver + Gold variants) stays unpriced", priceFor(map, "Army Emblem") === null);

// The real grid, sectioned. A belt and a cow are printed under one extraction and
// must not come back as the same kind of thing: core files clothing on its own
// part of the sheet and leaves it out of encumbrance.
const priced = await bookRows();
const sectionOf = (name) => priced.find((r) => r.name === name)?.section ?? "";
const sections = new Set(priced.filter((r) => r.table === "clothing").map((r) => r.section));
check(`the clothing extraction reads three sections (${sections.size})`, sections.size === 3);
check("every row carries a section", priced.every((r) => r.section));
check("a belt is clothing", sectionOf("Belt/Sash, Leather") === sectionOf("Loincloth"));
check("a cow is not", sectionOf("Cow (550 lbs)") !== sectionOf("Belt/Sash, Leather"));
check("nor is a foodstuff", sectionOf("Salt (1 lb)") !== sectionOf("Cow (550 lbs)"));
// The gear page is one section, and the extractions disagree about which page they
// read — so `table` cannot stand in for `section` and both are carried.
check("the gear page is a single section", new Set(priced.filter((r) => r.table === "gear").map((r) => r.section)).size === 1);
const backpackRow = priced.find((r) => /^backpack/i.test(r.name))?.name ?? "";
check("the gear section is not the clothing one", sectionOf(backpackRow) !== sectionOf("Belt/Sash, Leather"));
// Seven rows of the gear grid state what they hold in their own label; the
// count is the page's, the figures are not asserted.
check(`${priced.filter((r) => r.capacity != null).length} price rows state a capacity (7 expected)`, priced.filter((r) => r.capacity != null).length === 7);
check("every row that states one is on the gear page", priced.filter((r) => r.capacity != null).every((r) => r.table === "gear"));
// Two provision rows state how long a unit lasts in their own label, and the
// lookup for each entry reaches its row; the count is the page's, the figures are not asserted.
check(`${priced.filter((r) => r.days != null).length} price rows state a duration (2 expected)`, priced.filter((r) => r.days != null).length === 2);
check("both provision entries read a size from their rows", ["Rations, Iron", "Rations, Standard"].every((n) => daysFor(priceFor(map, n), n) > 0));
// A name holds only its name: a range or a wide figure printed beside it starts
// left of the name band's edge and must reach the cost cell instead.
check("no row's name ends in a price or a dash", priced.every((r) => !/\d\s*(gp|sp|cp)\b/i.test(r.name) && !/[–—-]\s*$/.test(r.name)));
check("a price row whose cost begins inside the name band keeps its row", priceFor(map, "Metamphora")?.cost > 0);
// The subtype lookup is CONFIG's, not ours — but the heading it is asked about
// has to be the word the system's own vocabulary knows, or nothing matches and
// every clothing row silently stays plain inventory.
check("the clothing heading folds to the core subtype key", sectionOf("Belt/Sash, Leather").toLowerCase().replace(/[^a-z0-9]/g, "") === "clothing");
check("both price pages were found", new Set(priced.map((r) => r.table)).size === Object.keys(PRICE_TABLES).length);

console.log(`\ntest-gear-prices: all ${pass} checks passed (price map ${map.size} entries)`);
