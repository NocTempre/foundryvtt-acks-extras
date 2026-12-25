// @ts-check
/**
 * The influence guide walked as written: a character's sheet opens the roller,
 * a tone is picked and the roll reaches the chat.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, label, live, openSheet, card, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("Make a roll", { annotation: { type: "replaces", description: "guide:influence#make-a-roll" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  await openSheet(judge, marcus.uuid);
  await walkGuide(judge, "influence", "make-a-roll");
  expect(await card(judge, "Marcus")).toBeTruthy();
});

test("Set the modifiers of a morale roll @corpus", { annotation: { type: "replaces", description: "guide:influence#combat-morale" } }, async ({ judge, ledger }) => {
  const { id, uuid } = await ledger.create("Actor", { name: "Bog runner", type: "monster" });
  for (const status of ["inspired", "shaken"]) await ledger.create("ActiveEffect", { name: `Bog runner, ${status}`, statuses: [status] }, { parent: uuid });
  const small = await openSheet(judge, uuid);
  // A monster opens on its card, and the morale throw is on the full sheet behind it.
  await small.locator('[data-action="fcOpenFull"]').filter({ visible: true }).first().click();
  await expect(judge.locator(`[id*="${id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="statblock"]') })).toBeVisible();
  await walkGuide(judge, "influence", "combat-morale");
  await expect(judge.getByLabel(label("ACKS-INFLUENCE.mode.morale.judgeAdj"))).toHaveValue("1");
});

test("See a power on an obedience throw", { annotation: { type: "replaces", description: "guide:influence#see-a-power-on-an-obedience-throw" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const power = await ledger.create("Item", { name: "Stern voice", type: "ability" }, { parent: marcus.uuid });
  await ledger.create("ActiveEffect", { name: "Stern voice", changes: [{ key: "flags.acks-extras.moraleBase", type: "add", value: "1" }] }, { parent: power.uuid });
  await ledger.create("Actor", { name: "Hedda Crane", type: "character", system: { retainer: { wage: "15" } } });
  await openSheet(judge, marcus.uuid);
  await walkGuide(judge, "henchmen", "keep-a-retinue");
  await walkGuide(judge, "influence", "see-a-power-on-an-obedience-throw");
  await expect(judge.getByText(label("ACKS-INFLUENCE.mode.obedience.title")).filter({ visible: true }).first()).toBeVisible();
});
