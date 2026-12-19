// @ts-check
/** The scene search guide walked as written: a trap dragged onto a place and given the clue its check yields. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Key a place", { annotation: { type: "replaces", description: "guide:scene-search#key-a-place" } }, async ({ judge, ledger }) => {
  await ledger.create("Item", { name: "Loose flagstone", type: "acks-extras.trap" });
  const { uuid } = await ledger.create("Actor", { name: "Old cellar", type: "acks-extras.location" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "scene-search", "key-a-place");
  await stored(judge, uuid, "flags.acks-extras.things").toEqual([expect.objectContaining({ layers: expect.objectContaining({ hasty: expect.objectContaining({ yields: expect.objectContaining({ clue: "The mortar is fresh" }) }) }) })]);
});
