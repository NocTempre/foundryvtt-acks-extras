// @ts-check
/** The magic guide's spell sheet walked as written: a list, a type and a range given to a blank spell. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("The spell sheet", { annotation: { type: "replaces", description: "guide:magic#the-spell-sheet" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: "Ember", type: "spell" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "magic", "the-spell-sheet");
  await stored(judge, uuid, "flags.acks-extras.spell.lists.0.level").toBe(1);
});
