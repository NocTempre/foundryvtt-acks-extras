// @ts-check
/** The magic guide walked as written: a spell filled in, given a light row and cast, and the strip macro found. */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

test("The spell sheet", { annotation: { type: "replaces", description: "guide:magic#the-spell-sheet" } }, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: "Ember", type: "spell" });
  await openSheet(judge, uuid);
  await walkGuide(judge, "magic", "the-spell-sheet");
  await stored(judge, uuid, "flags.acks-extras.spell.lists.0.level").toBe(1);
  await stored(judge, uuid, "flags.acks-extras.spell.reversedName").toBe("Dim");
});

test("Add a light row and cast it", { annotation: { type: "replaces", description: "guide:magic#add-an-effect-row, #cast-a-spell" } }, async ({ judge, ledger }) => {
  const holder = await ledger.create("Actor", { name: "Marcus", type: "character", system: { spells: { enabled: true } } });
  const { uuid } = await ledger.create("Item", { name: "Ember", type: "spell" }, { parent: holder.uuid });
  await openSheet(judge, uuid);
  await walkGuide(judge, "magic", "add-an-effect-row");
  await stored(judge, uuid, "flags.acks-extras.spell.effects.0.lightBands.bright").toBe(35);
  await openSheet(judge, holder.uuid);
  await walkGuide(judge, "magic", "cast-a-spell");
});

test("Find the strip", { annotation: { type: "replaces", description: "guide:magic#disabling" } }, async ({ judge }) => {
  const macro = "Compendium.acks-extras.macros.Macro.acksMagicStrip00";
  await openSheet(judge, macro);
  await walkGuide(judge, "magic", "disabling");
  await stored(judge, macro, "name").toBe("Uninstall — Strip Spell Data");
});
