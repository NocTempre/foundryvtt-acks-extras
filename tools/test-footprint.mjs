// @ts-check
/**
 * The ground a creature's size takes and the token that covers it
 * (`scripts/battlemap/footprint.mjs`, `scripts/monsters/sizes.mjs`, MM 11).
 * The frontages below are INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { SIZE_DOC, SIZE_ROW, SIZE_TABLE, SQUARE_TABLE, parseFrontage } from "../scripts/monsters/sizes.mjs";
import { footprintFeet, scaleMismatch, sizeChips, tokenSpan } from "../scripts/battlemap/footprint.mjs";
import { passed, test as t } from "./suite.mjs";

t("with nothing imported a size has no footprint, and a typed one still stands", () => {
  resetTables();
  assert.equal(footprintFeet({ sizeKey: "large" }), null);
  assert.deepEqual(footprintFeet({ sizeKey: "large", override: { w: 7, h: 9 } }), { w: 7, h: 9 });
});

t("a printed frontage reads as squares, and part of a square takes a whole one", () => {
  assert.deepEqual(["3 × 5 or 5 × 3 sq.", "1/3 square", "7 squares or less", "none"].map((cell) => parseFrontage(cell)), [{ w: 3, h: 5 }, { w: 1, h: 1 }, { w: 7, h: 7 }, null]);
});

t("a size's squares become feet by the size of a square, and a token by the map's scale", () => {
  registerTable({ id: SIZE_DOC, tables: { [SIZE_TABLE]: { [SIZE_ROW]: { small: "1/2 square", large: "3 × 5 squares" } }, [SQUARE_TABLE]: { [SIZE_ROW]: { feet: 4 } } } }, { priority: PRIORITY.WORLD });
  assert.deepEqual([footprintFeet({ sizeKey: "small" }), footprintFeet({ sizeKey: "large" }), footprintFeet({ sizeKey: "vast" })], [{ w: 4, h: 4 }, { w: 12, h: 20 }, null]);
  assert.deepEqual(sizeChips({ keys: ["small", "vast", "large"], feetPerCell: 8 }).map(({ key, span }) => [key, span.w, span.h]), [["small", 0.5, 0.5], ["large", 1.5, 2.5]]);
});

t("a token keeps to quarter cells and never vanishes, and one of the wrong size is told which way", () => {
  assert.deepEqual([tokenSpan(12, 10), tokenSpan(1, 100), tokenSpan(12, 0)], [1.25, 0.25, 0.25]);
  const way = (/** @type {number} */ width, /** @type {number} */ height) => scaleMismatch({ feet: { w: 20, h: 20 }, feetPerCell: 10, width, height })?.dir ?? null;
  assert.deepEqual([way(2, 2), way(3, 3), way(1, 2), way(1, 3)], [null, "larger", "smaller", "mixed"]);
});

console.log(`footprint: ${passed} passed`);
