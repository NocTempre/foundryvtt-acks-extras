// @ts-check
/** The formations guide walked as written: a trap made by hand. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, indexRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Make a trap", { annotation: { type: "replaces", description: "guide:formation#making-one" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.trap", ["system.level", "system.trigger"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "formation", "making-one");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.level": 3, "system.trigger": "A step on the third stone" }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});
