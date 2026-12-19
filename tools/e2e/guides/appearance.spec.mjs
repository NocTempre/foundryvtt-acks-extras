// @ts-check
/**
 * The appearance guide walked as written: each setting it names is found in the
 * settings window, changed and saved, then put back as it was.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, putSetting, storedSetting, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Turn the ACKS look off", { annotation: { type: "replaces", description: "guide:appearance#turn-the-acks-look-off" } }, async ({ judge }) => {
  /** @type {unknown} */
  const was = await putSetting(judge, "acks-extras", "look", "world");
  try {
    await walkGuide(judge, "appearance", "turn-the-acks-look-off");
    await storedSetting(judge, "acks-extras", "look").toBe("core");
  } finally {
    await putSetting(judge, "acks-extras", "look", was);
  }
});

test("Choose how much styling the system's sheets take", { annotation: { type: "replaces", description: "guide:appearance#choose-how-much-styling-the-systems-sheets-take" } }, async ({ judge }) => {
  /** @type {unknown} */
  const was = await putSetting(judge, "acks-extras", "sheetStyle", "full");
  try {
    await walkGuide(judge, "appearance", "choose-how-much-styling-the-systems-sheets-take");
    await storedSetting(judge, "acks-extras", "sheetStyle").toBe("palette");
  } finally {
    await putSetting(judge, "acks-extras", "sheetStyle", was);
  }
});
