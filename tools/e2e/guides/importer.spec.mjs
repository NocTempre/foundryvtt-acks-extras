// @ts-check
/** The importer guide walked as written: its window opened from the settings and its tabs turned. Nothing is imported, which takes the Judge's books. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Manage imports", { annotation: { type: "replaces", description: "guide:importer#managing-imports" } }, async ({ judge }) => {
  await walkGuide(judge, "importer", "managing-imports");
  await expect(judge.locator(`[data-action="clearUnused"]`)).toBeEnabled();
});
