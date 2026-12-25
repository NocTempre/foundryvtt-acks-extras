// @ts-check
/**
 * The skirmish figures (SKS 2-8): how the article's sentences become the three
 * tables (`transforms/skirmish.mjs`), and that a Judge can make each of them by
 * hand (`lib/rules/catalog/skirmish.mjs`). Every figure below is INVENTED; the
 * real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { assembleSkirmish } from "../scripts/importer/transforms/skirmish.mjs";
import { codecFor } from "../scripts/lib/table-codecs.mjs";
import "../scripts/lib/rules/catalog.mjs";
import { passed, test as t } from "./suite.mjs";

/** @typedef {{rows: Record<string, unknown>[]}} Rows */
const made = (/** @type {Record<string, object>} */ raw) => /** @type {{formations: Rows, sizes: Rows, figures: Record<string, unknown>}} */ (/** @type {unknown} */ (assembleSkirmish(raw)));

t("two formations of one paragraph share its figures, a square counts both ways, and a formation nobody printed is blank", () => {
  const { rows } = made({
    footProse: { formedFootFront: 77, formedFootAbreast: 9, formedFootAbreastPer: 70, formedFootRanks: 3, formedFootRanksPer: 7, looseFootAbreast: 4, looseFootAbreastPer: 11 },
    mountedProse: { looseMountedSide: 1.5 },
  }).formations;
  const row = (/** @type {string} */ id) => rows.find((entry) => entry["id"] === id);
  assert.deepEqual({ ...row("irregularFoot"), id: "formedFoot" }, row("formedFoot"));
  assert.deepEqual(row("looseFoot"), { id: "looseFoot", sideFeet: null, behindFeet: null, frontFeet: null, depthFeet: null, abreast: 4, abreastPer: 11, ranks: 4, ranksPer: 11 });
  assert.deepEqual([row("irregularMounted")?.["sideFeet"], row("formedMounted")?.["sideFeet"], row("flyer")?.["sideFeet"]], [1.5, null, null]);
});

t("what was not read is blank, and nothing read makes no table", () => {
  const { sizes, figures } = made({ unitProse: { hugeMost: 8 }, heroProse: { heroLevel: 6 } });
  assert.deepEqual(sizes.rows.at(-1), { id: "huge", counts: null, most: 8, felled: null });
  assert.deepEqual([figures["heroLevel"], figures["reachPer"], figures["proneDice"]], [6, null, ""]);
  assert.deepEqual(made({}), {});
});

t("each table can be made by hand, its rows picked from the kinds there are", () => {
  for (const [id, key] of /** @type {const} */ ([["formations", "flyer"], ["sizes", "huge"]])) {
    const codec = codecFor(`skirmish.${id}`);
    assert.ok(codec?.grow);
    const table = codec.grow({ rows: [] }, key, null);
    assert.deepEqual(table, { rows: [{ id: key }] });
    assert.equal(codec.grow(table, key, null), null, "a kind stands once");
    assert.equal(codec.grow({ rows: [] }, "frogs", null), null);
  }
  assert.ok(codecFor("skirmish.figures")?.columns.some(({ key }) => key === "reachPer"));
});

console.log(`skirmish figures: ${passed} assertions passed`);
