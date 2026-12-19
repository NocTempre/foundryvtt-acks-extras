// @ts-check
/** The markets guide walked as written: a market made from the sidebar, classed, and its shop opened. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Make a market", { annotation: { type: "replaces", description: "guide:markets#make-a-market" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.location", ["system.market.marketClassOverride"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "markets", "make-a-market");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.market.marketClassOverride": 4 }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});
