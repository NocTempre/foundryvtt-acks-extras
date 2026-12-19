// @ts-check
/**
 * The influence guide walked as written: a character's sheet opens the roller,
 * a tone is picked and the roll reaches the chat.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, openSheet, card, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Make a roll", { annotation: { type: "replaces", description: "guide:influence#make-a-roll" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, marcus.uuid);
  await walkGuide(judge, "influence", "make-a-roll");
  expect(await card(judge, "Marcus")).toBeTruthy();
});
