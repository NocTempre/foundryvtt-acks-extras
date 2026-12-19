// @ts-check
/**
 * The factions guide walked as written: a faction made, a relation set and a
 * row of standing recorded, each read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, stored, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Make a faction", { annotation: { type: "replaces", description: "guide:factions#make-a-faction" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The factions in the Actors directory. */
  const factions = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.faction", ["system.kind"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await factions()).map((r) => r.uuid));
  const made = async () => (await factions()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "factions", "make-a-faction");
    await expect.poll(async () => (await made()).map((r) => r.at["system.kind"])).toEqual(["guild"]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Who deals with whom", { annotation: { type: "replaces", description: "guide:factions#who-deals-with-whom" } }, async ({ judge, ledger }) => {
  await ledger.create("Actor", { name: "Night Market", type: "acks-extras.faction" });
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "who-deals-with-whom");
  await stored(judge, uuid, "system.relations.0.note").toBe("The harbour trade");
});

test("Keep the ledger", { annotation: { type: "replaces", description: "guide:factions#keep-the-ledger" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Lamplighters", type: "acks-extras.faction" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "factions", "keep-the-ledger");
  await stored(judge, uuid, "system.standing.0.reason").toBe("Lit the docks");
});
