// @ts-check
/** The monsters guide walked as written: a group made, a monster dropped in it, and its Roll opened. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, actorRows, expect, live, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("A group of monsters", { annotation: { type: "replaces", description: "guide:monsters#groups-of-monsters" } }, async ({ judge, ledger }) => {
  await ledger.create("Actor", { name: "Bog runner", type: "monster", system: { details: { appearing: { w: "2d4" } } } });
  /** @returns {Promise<Row[]>} The groups in the Actors directory. */
  const groups = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.group", ["system.stacks"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await groups()).map((r) => r.uuid));
  try {
    await walkGuide(judge, "monsters", "groups-of-monsters");
    await expect.poll(async () => (await groups()).find((r) => !before.has(r.uuid))?.at["system.stacks"]).toHaveLength(1);
  } finally {
    for (const row of await groups()) if (!before.has(row.uuid)) await ledger.track(row.uuid, "Actor");
  }
});
