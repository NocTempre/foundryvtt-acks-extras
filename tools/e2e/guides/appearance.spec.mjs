// @ts-check
/**
 * The appearance guide walked as written: each setting it names is found in the
 * settings window, changed and saved, then put back as it was.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, live, label, openSheet, putSetting, storedSetting, systemSheet, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Change the style", { annotation: { type: "replaces", description: "guide:appearance#change-the-style" } }, async ({ judge }) => {
  /** @type {unknown} */
  const was = await putSetting(judge, "acks-extras", "style", "acks");
  try {
    await walkGuide(judge, "appearance", "change-the-style");
    await storedSetting(judge, "acks-extras", "style").toBe("foundry");
  } finally {
    await putSetting(judge, "acks-extras", "style", was);
  }
});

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

test("Choose what the world opens on", { annotation: { type: "replaces", description: "guide:appearance#choose-what-the-world-opens-on" } }, async ({ judge }) => {
  await walkGuide(judge, "appearance", "choose-what-the-world-opens-on");
  await expect(judge.getByLabel(label("ACKS-LIB.settings.uiPreset.name")).locator("option:checked")).toHaveText(label("ACKS-LIB.settings.uiPreset.acksCore"));
});

test("Find the ACKS compendia", { annotation: { type: "replaces", description: "guide:appearance#where-the-acks-compendia-live" } }, async ({ judge }) => {
  await walkGuide(judge, "appearance", "where-the-acks-compendia-live");
  await expect(judge.locator("#compendium")).toBeVisible();
});

test("The system's sheet on a dark and a light seat", { annotation: { type: "replaces", description: "guide:appearance#a-dark-seat, #a-light-seat" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await systemSheet(judge, uuid);
  /** @type {unknown} */
  const found = await putSetting(judge, "acks-extras", "look", "book");
  const themed = (/** @type {"dark" | "light"} */ scheme) => ({ colorScheme: { applications: scheme, interface: scheme } });
  /** @type {unknown} */
  const was = await putSetting(judge, "core", "uiConfig", themed("dark"));
  try {
    await openSheet(judge, uuid);
    await walkGuide(judge, "appearance", "a-dark-seat");
    await putSetting(judge, "core", "uiConfig", themed("light"));
    await openSheet(judge, uuid);
    await walkGuide(judge, "appearance", "a-light-seat");
    await storedSetting(judge, "core", "uiConfig").toMatchObject(themed("light"));
  } finally {
    await putSetting(judge, "core", "uiConfig", was);
    await putSetting(judge, "acks-extras", "look", found);
  }
});
