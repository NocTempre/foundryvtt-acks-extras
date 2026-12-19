// @ts-check
/**
 * The places guide walked as written: each section's numbered steps done on the
 * Judge's seat, and what they leave in the world read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, stored, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

/** @type {(judge: Seats["judge"]) => Promise<Row[]>} The places in the Actors directory. */
async function places(judge) {
  /** @type {unknown} */
  const rows = await actorRows(judge, "acks-extras.location", ["system.parentUuid", "system.stack.count"]);
  return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
}

test("Make a place", { annotation: { type: "replaces", description: "guide:location#make-a-place" } }, async ({ judge, ledger }) => {
  const before = new Set((await places(judge)).map((r) => r.uuid));
  const made = async () => (await places(judge)).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "location", "make-a-place");
    await expect.poll(async () => (await made()).some((r) => r.at["system.stack.count"] === 8)).toBe(true);
    const rows = await made();
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => rows.some((p) => p.uuid === r.at["system.parentUuid"]))).toHaveLength(1);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Store goods there", { annotation: { type: "replaces", description: "guide:location#store-goods-there" } }, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: "Riverside Inn", type: "acks-extras.location" });
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const rope = await ledger.create("Item", { name: "Rope", type: "item" }, { parent: marcus.uuid });
  await openSheet(judge, place.uuid);
  await walkGuide(judge, "location", "store-goods-there");
  await stored(judge, rope.uuid, "name").toBe(null);
});

test("Add a market", { annotation: { type: "replaces", description: "guide:location#add-a-market" } }, async ({ judge, ledger }) => {
  const town = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "add-a-market");
  await stored(judge, town.uuid, "system.market.marketClassOverride").toBe(4);
});
