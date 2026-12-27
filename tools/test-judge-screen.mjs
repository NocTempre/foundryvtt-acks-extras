// @ts-check
/**
 * The Judge's screen from the import to the drawn page, with no shape made up on
 * the way: words laid where the page map puts them, read by the importer's own
 * extraction, written and read back by the catalog's own tables, held by the
 * registry, and drawn from `optTable`. Every word and figure is INVENTED.
 */
import assert from "node:assert/strict";
import { tableExtractions } from "../scripts/importer/books/jsi/table-extractions.mjs";
import { extractPageCells } from "../scripts/importer/page-cells.mjs";
import { ACTION_CONDITIONS, blocksOn, PAGES } from "../scripts/judge-screen/blocks.mjs";
import { pageView } from "../scripts/judge-screen/page-view.mjs";
import { LINES_DOC, readBlock } from "../scripts/judge-screen/pages.mjs";
import { clearPlace, mostTall, panelsIn, within } from "../scripts/judge-screen/place.mjs";
import { CONDITION_IDS } from "../scripts/lib/conditions.mjs";
import "../scripts/lib/rules/catalog.mjs";
import { codecFor, decodeTable, toDocsOf } from "../scripts/lib/table-codecs.mjs";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { passed, test } from "./suite.mjs";

/** @typedef {import("../scripts/importer/page-cells.mjs").Run} Run */
/** @typedef {{spots: readonly import("../scripts/importer/page-cells.mjs").CellBlock[]}} Extraction */

const WORDS = ["1-3", "4+", "2d6", "+1", "5 gp", "a<b & c", "14 or less", "0", "Zog"];
const EXTRACTIONS = /** @type {Record<string, Extraction>} */ (tableExtractions.judgeScreen.tables);

/**
 * A page printed with one word in every cell.
 * @param {number} page
 * @returns {Run[]}
 */
const printed = (page) => blocksOn(page).flatMap(({ xs, ys }) => ys.slice(1).flatMap((foot, row) => xs.slice(1).map((edge, col) => {
  const [left, top] = [Number(xs[col]), Number(ys[row])];
  return { str: WORDS[(row + col) % WORDS.length] ?? "", x: left + 1, y: (top + foot) / 2 + 1, w: Math.min(8, edge - left - 3), h: 3 };
})));

/** The pages' lines as the import read them, and as the world's documents give them back. */
const read = Object.fromEntries(PAGES.map((page) => [`p${String(page)}`, extractPageCells(printed(page), /** @type {Extraction} */ (EXTRACTIONS[`p${String(page)}`]))]));
const tables = Object.fromEntries(Object.entries(read).map(([id, lines]) => {
  const key = `${LINES_DOC}.${id}`;
  const codec = codecFor(key);
  assert.ok(codec, `${id} is in the catalog`);
  return [id, decodeTable(key, structuredClone(toDocsOf(codec, lines)).map(({ subKey, data }) => ({ subKey, doc: data })))?.table];
}));

const from = { read: readBlock, artOf: () => "", label: () => "", tip: () => "", held: /** @type {Set<string>} */ (new Set()), changed: /** @type {Set<string>} */ (new Set()) };

test("every page the import wrote is drawn, each cell as it was read", () => {
  registerTable({ id: LINES_DOC, tables }, { priority: PRIORITY.WORLD });
  for (const page of PAGES) {
    const lines = new Map(read[`p${String(page)}`]?.map(({ key, cells }) => [key, cells]));
    for (const block of blocksOn(page)) {
      const { lines: got } = readBlock(block);
      assert.deepEqual(got, block.ys.slice(1).map((_, row) => lines.get(`${block.id}.${String(row)}`)), block.id);
    }
    for (const { id, art, head, body } of pageView(page, from)) assert.ok(art !== null || head.length + body.length > 0, `${id} draws no line`);
  }
});

test("a page nobody imported draws no line", () => {
  resetTables();
  for (const { head, body } of PAGES.flatMap((page) => pageView(page, from))) assert.equal(head.length + body.length, 0);
});

test("every tool can be pressed: by the title over its table, by a heading line, or on any line", () => {
  /** The least room a printed title takes over its table, in points. */
  const TITLE = 9;
  const shut = PAGES.flatMap((page) => blocksOn(page)).filter(({ tool, press, head, box, ys }) => tool !== undefined && press !== true && head === 0 && Number(ys[0]) - Number(box[1]) < TITLE);
  assert.deepEqual(shut.map(({ id }) => id), []);
});

test("a line the page map joins reads on, one it opens starts anew, and the room says the rest", () => {
  const lines = ["Reeds bend to", "the water", "Herons: fish at dusk and at dawn, by the mill", "Eels: hide"];
  const items = lines.map((str, i) => ({ str, x: 10, y: 10 + i * 10, w: str.length * 4, h: 6 }));
  const textOf = (/** @type {object} */ stated) => extractPageCells(items, /** @type {Extraction} */ (/** @type {unknown} */ ({ spots: [{ id: "note", box: [0, 0, 200, 80], xs: [0, 200], ys: [0, 80], ...stated }] })))[0]?.cells[0]?.text;
  assert.equal(textOf({}), "Reeds bend to\nthe water\nHerons: fish at dusk and at dawn, by the mill Eels: hide");
  assert.equal(textOf({ joins: [[0, 0, 1]], opens: [[0, 0, 3]] }), "Reeds bend to the water\nHerons: fish at dusk and at dawn, by the mill\nEels: hide");
});

test("what an action of the round leaves on somebody is a condition of the catalogue", () => {
  assert.deepEqual(Object.values(ACTION_CONDITIONS).filter((id) => !CONDITION_IDS.includes(id)), []);
});

test("the tab stands in the first gap at the foot of the window, and over the lowest thing where none is wide enough", () => {
  const players = { left: 16, right: 216, rise: 70 };
  const bar = { left: 400, right: 1000, rise: 60 };
  assert.deepEqual(clearPlace(100, 1200, []), { left: 0, lift: 0 });
  assert.deepEqual(clearPlace(100, 1200, [bar, players]), { left: 216, lift: 0 });
  assert.deepEqual(clearPlace(100, 1200, [{ ...players, rise: 400 }, bar]), { left: 216, lift: 0 }, "an opened list");
  assert.deepEqual(clearPlace(190, 1200, [players, bar]), { left: 1000, lift: 0 });
  assert.deepEqual(clearPlace(190, 1100, [players, bar]), { left: 216, lift: 60 });
  assert.deepEqual(clearPlace(300, 250, [players]), { left: 0, lift: 70 }, "a window narrower than the tab");
});

test("a place kept by hand stays inside a smaller window", () => {
  assert.equal(within(900, 0, 700), 700);
  assert.equal(within(-5, 0, 700), 0);
  assert.equal(within(900, 0, -40), 0);
});

test("a page is dragged no higher than it fits, and a higher one leaves room for fewer panels", () => {
  assert.equal(mostTall(1570, 1080), 0.75);
  assert.ok(mostTall(700, 1080) * 1080 * 792 / 556 <= 700.001);
  assert.equal(mostTall(200, 1080), 0.3);
  assert.deepEqual([0, 300, 540, 600].map((tall) => panelsIn(1570, tall)), [2, 2, 2, 1]);
  assert.equal(panelsIn(400, 0), 1);
});

console.log(`judge screen: ${String(passed)} assertions passed`);
