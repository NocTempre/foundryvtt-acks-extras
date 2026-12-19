// @ts-check
/**
 * The henchmen guide walked as written: a search posted at a place with a
 * market, read back off the place.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Post a search", { annotation: { type: "replaces", description: "guide:henchmen#post-a-search" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 100, coppervalue: 100 } }, { parent: marcus.uuid });
  const town = await ledger.create("Actor", { name: "Riverside", type: "acks-extras.location" });
  await openSheet(judge, town.uuid);
  await walkGuide(judge, "location", "add-a-market");
  await walkGuide(judge, "henchmen", "post-a-search");
  await stored(judge, town.uuid, "system.market.postings.0.employerUuid").toBe(marcus.uuid);
});
