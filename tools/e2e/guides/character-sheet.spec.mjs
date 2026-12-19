// @ts-check
/** The character sheet guide walked as written: a disguise put on, shown in the band, and taken off. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Disguise", { annotation: { type: "replaces", description: "guide:character-sheet#disguise" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "character-sheet", "disguise");
  await stored(judge, uuid, "name").toBe("Marcus");
});
