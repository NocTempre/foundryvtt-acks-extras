// @ts-check
/** The map setup guide walked as written: the window's first answer picked on a scene of the test's own. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, stored, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("What kind of map is this?", { annotation: { type: "replaces", description: "guide:battlemap#what-kind-of-map-is-this" } }, async ({ judge, ledger }) => {
  const { id, uuid } = await ledger.create("Scene", { name: "Reed fields", width: 1000, height: 1000 });
  await viewScene(judge, id);
  await judge.locator('button[data-action="control"][data-control="acksBattlemap"]').click();
  await walkGuide(judge, "battlemap", "what-kind-of-map-is-this");
  await stored(judge, uuid, "flags.acks-extras.battlemap").toBe(null);
});
