// @ts-check
/** The equipment guide walked as written: a variation made by hand. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, indexRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Write a variation", { annotation: { type: "replaces", description: "guide:equipment#writing-your-own" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.variation", ["system.key", "system.deltas.bonus", "system.cost.add"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "equipment", "writing-your-own");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.key": "quality.heirloom", "system.deltas.bonus": 1, "system.cost.add": 50 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});
