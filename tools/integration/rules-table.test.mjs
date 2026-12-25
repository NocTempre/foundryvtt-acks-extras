// @ts-check
/** A rules table through the rules compendium: written, read back, written again, and edited by the Judge between two imports. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { EQUIPMENT_DOC_ID } from "../../scripts/lib/equipment-codecs.mjs";
import { codecFor, decodeTable, registerCodec } from "../../scripts/lib/table-codecs.mjs";
import { col, gridRowsCodec, rowListCodec } from "../../scripts/lib/table-shapes.mjs";
import { addPack, reset, said, writes } from "./world.mjs";

/** @typedef {import("../../scripts/lib/table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./world.mjs").Held} Held */

const { writeCodecTables } = await import("../../scripts/location/table-import.mjs");
const { RULES_PACK_ID, declareLibraryIndexFields } = await import("../../scripts/lib/library.mjs");
declareLibraryIndexFields();

const NARROW = [col("mark", "string"), col("size", "integer")];
const narrow = gridRowsCodec("proof", "mark", NARROW);
const wide = { ...gridRowsCodec("proof", "mark", [...NARROW, col("note", "string")]), later: ["note"] };
const READ = [{ mark: "salt & iron", size: 2 }, { mark: "tin", size: 4 }];
const PAGE = { rows: [...READ, { mark: "wax", __missing: true }] };
const WIDER = { rows: READ.map((row) => ({ ...row, note: "new" })) };

const rulesPack = () => {
  reset();
  return addPack(RULES_PACK_ID.replace("world.", ""), "RollTable");
};
/** @type {(codec: TableCodec, table: object, tableId?: string, docId?: string) => Promise<{unchanged: string[], held: object[]}>} */
const importIt = async (codec, table, tableId = "proof", docId = "trial") => {
  registerCodec(`${docId}.${tableId}`, codec);
  const report = /** @type {{unchanged: string[], held: object[], refused: string[]}} */ (await writeCodecTables({ id: docId, cites: { [tableId]: "RR p. 1" }, tables: {} }, [{ tableId, table, codec }]));
  assert.deepEqual({ refused: report.refused, said }, { refused: [], said: [] });
  return report;
};
/** @type {(pack: Held, key?: string) => unknown} */
const readBack = (pack, key = "trial.proof") => decodeTable(key, [...pack.values()].map((doc) => ({ subKey: null, doc: doc.toObject() })))?.table;
/** @type {(pack: Held) => import("./world.mjs").Doc} */
const only = (pack) => {
  const [doc] = pack.values();
  assert.ok(doc);
  return doc;
};

await test("the compendium holds what the import read, a row it could not read included", async () => {
  const pack = rulesPack();
  await importIt(narrow, PAGE);
  assert.deepEqual(readBack(pack), PAGE);
});

await test("a scavenged grid keeps the place of a row the import could not read", async () => {
  const pack = rulesPack();
  const table = { b0: { category: "Bent", effect: "none", value: "half", min: 1, max: 4 }, b1: { __missing: true } };
  const codec = codecFor(`${EQUIPMENT_DOC_ID}.scavengedArmorEquipment`);
  assert.ok(codec);
  await importIt(codec, table, "scavengedArmorEquipment", EQUIPMENT_DOC_ID);
  assert.deepEqual(readBack(pack, `${EQUIPMENT_DOC_ID}.scavengedArmorEquipment`), table);
});

await test("the same import again writes nothing", async () => {
  rulesPack();
  await importIt(narrow, PAGE);
  writes.length = 0;
  const again = await importIt(narrow, PAGE);
  assert.deepEqual(again.unchanged, ["proof"]);
  assert.deepEqual(writes, []);
});

await test("a re-import fills a column the codec gained and holds only the row the Judge edited", async () => {
  const pack = rulesPack();
  await importIt(narrow, { rows: READ });
  const [edited] = only(pack).results.values();
  await edited?.update({ "flags.acks-extras.row.size": 9 });
  const report = await importIt(wide, WIDER);
  assert.equal(report.held.length, 1);
  const { rows: [held, rewritten] } = /** @type {{rows: object[]}} */ (readBack(pack));
  assert.partialDeepStrictEqual(held, { size: 9 });
  assert.deepEqual(rewritten, WIDER.rows[1]);
});

await test("a die or words the Judge changed are held and listed where every row stands as imported", async () => {
  const pack = rulesPack();
  await importIt(narrow, PAGE);
  await only(pack).update({ formula: "1d100", description: "<p>Ask the smith.</p>" });
  writes.length = 0;
  const report = await importIt(narrow, PAGE);
  assert.deepEqual(report.held.map((edit) => /** @type {{path: string}} */ (edit).path), ["formula", "description"]);
  assert.deepEqual(writes, []);
  assert.partialDeepStrictEqual(only(pack).toObject(), { formula: "1d100", description: "<p>Ask the smith.</p>" });
});

// The columns below are of today and the rows of a codec that had neither `note` nor the missing mark, as an update once left them.
await test("rows an older import left under the new columns are rewritten, not held", async () => {
  const pack = rulesPack();
  await importIt(wide, WIDER);
  const { columns, cookbook } = only(pack).toObject().flags["acks-extras"] ?? {};
  pack.clear();
  await importIt(rowListCodec("proof", { columns: NARROW, nullBlank: true }), { rows: READ });
  await only(pack).update({ flags: { "acks-extras": { columns, cookbook } } });
  const report = await importIt(wide, WIDER);
  assert.deepEqual(report.held, []);
  assert.deepEqual(readBack(pack), WIDER);
});
