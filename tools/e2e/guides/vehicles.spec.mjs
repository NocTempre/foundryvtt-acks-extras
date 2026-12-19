// @ts-check
/** The vehicles guide walked as written: one made and filled in, then deployed as a place and struck. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, actorRows, live, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Set one up, deploy it", { annotation: { type: "replaces", description: "guide:vehicles#setting-one-up, #deploying-it-as-a-place" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The vehicles in the Actors directory. */
  const vehicles = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.vehicle", ["system.kind"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await vehicles()).map((r) => r.uuid));
  const made = async () => (await vehicles()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "vehicles", "setting-one-up");
    await expect.poll(async () => (await made()).length).toBe(1);
    const uuid = (await made())[0]?.uuid ?? "";
    await stored(judge, uuid, "system.cargo.capacityStone").toBe(500);
    await stored(judge, uuid, "system.ac").toBe(5);
    await walkGuide(judge, "vehicles", "deploying-it-as-a-place");
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});
