// @ts-check
/** The magic items guide walked as written: one rolled from the window its macro opens. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, card, live, openSheet, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Roll one", { annotation: { type: "replaces", description: "guide:magic-items#rolling-one" } }, async ({ judge }) => {
  await openSheet(judge, "Compendium.acks-extras.macros.Macro.acksMagItemRoll0");
  await walkGuide(judge, "magic-items", "rolling-one");
  await expect(await card(judge, "Magic Item")).toContainText(/\d/u);
});
