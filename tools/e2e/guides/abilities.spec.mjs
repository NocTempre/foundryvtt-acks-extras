// @ts-check
/** The abilities guide walked as written: a throw typed in on a character's ability, then set against a score, and read back. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Type in a throw", { annotation: { type: "replaces", description: "guide:abilities#typing-in-a-throw, #a-throw-against-an-ability-score" } }, async ({ judge, ledger }) => {
  const holder = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Item", { name: "Tracking", type: "ability" }, { parent: holder.uuid });
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "typing-in-a-throw");
  await walkGuide(judge, "abilities", "a-throw-against-an-ability-score");
  await stored(judge, uuid, "flags.acks-extras.extras.rolls.0.label").toBe("Read the trail");
});
