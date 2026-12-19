// @ts-check
/**
 * The domains guide walked as written: a domain made, then each tab's numbered
 * steps done on one domain, and the figures they type read back.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, stored, actorRows, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ uuid: string, pack: string | null, at: Record<string, unknown> }} Row */

test("Make a domain", { annotation: { type: "replaces", description: "guide:domains#make-a-domain" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} The domains in the Actors directory. */
  const domains = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.domain", ["system.title", "system.morale.base"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await domains()).map((r) => r.uuid));
  const made = async () => (await domains()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "domains", "make-a-domain");
    await expect.poll(async () => (await made()).map((r) => [r.at["system.title"], r.at["system.morale.base"]])).toEqual([["Baron", 1]]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("Territory", { annotation: { type: "replaces", description: "guide:domains#territory" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "territory");
  await stored(judge, uuid, "system.territory.0.families").toBe(120);
});

test("Holdings", { annotation: { type: "replaces", description: "guide:domains#holdings" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "holdings");
  await stored(judge, uuid, "system.structures.0.costGp").toBe(1000);
});

test("Ledger", { annotation: { type: "replaces", description: "guide:domains#ledger" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "ledger");
  await stored(judge, uuid, "system.revenue.land.peasantPer").toBe(3);
});

test("Realm", { annotation: { type: "replaces", description: "guide:domains#realm" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "domains", "realm");
  await stored(judge, uuid, "system.vassalRows.0.tributeGp").toBe(50);
});
