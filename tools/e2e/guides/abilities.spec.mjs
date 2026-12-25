// @ts-check
/** The abilities guide walked as written on a character's own ability, each section on what the ones before it left. */
// owner-asked: "anything that is a thing to do needs converted"
import { test, chooseClass, heldItem, label, live, openSheet, stored, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */

const EXTRAS = "flags.acks-extras.extras";

/** @type {(ledger: Seats["ledger"]) => Promise<{ holder: string, uuid: string }>} Marcus and his Tracking. */
async function tracking(ledger) {
  const holder = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const { uuid } = await ledger.create("Item", { name: "Tracking", type: "ability", system: { proficiencytype: "general" } }, { parent: holder.uuid });
  return { holder: holder.uuid, uuid };
}

test("Type in a throw", { annotation: { type: "replaces", description: "guide:abilities#typing-in-a-throw, #a-throw-against-an-ability-score, #level-tables" } }, async ({ judge, ledger }) => {
  const { uuid } = await tracking(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "typing-in-a-throw");
  await walkGuide(judge, "abilities", "a-throw-against-an-ability-score");
  await walkGuide(judge, "abilities", "level-tables");
  await stored(judge, uuid, `${EXTRAS}.rolls.0.label`).toBe("Read the trail");
  await stored(judge, uuid, `${EXTRAS}.rolls.0.score.times`).toBe(4);
});

test("Roll a throw, change it, remove it", { annotation: { type: "replaces", description: "guide:abilities#show-an-ability-to-the-table, #roll-a-throw, #change-or-remove-a-throw" } }, async ({ judge, ledger }) => {
  const { holder, uuid } = await tracking(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "typing-in-a-throw");
  await openSheet(judge, holder);
  await walkGuide(judge, "abilities", "show-an-ability-to-the-table");
  await walkGuide(judge, "abilities", "roll-a-throw");
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "change-or-remove-a-throw");
  await stored(judge, uuid, `${EXTRAS}.rolls.length`).toBe(0);
});

test("Add a row, put it on, remove it", { annotation: { type: "replaces", description: "guide:abilities#add-or-correct-a-row, #put-a-modifier-on-as-an-effect, #remove-a-row" } }, async ({ judge, ledger }) => {
  const { uuid } = await tracking(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "add-or-correct-a-row");
  await stored(judge, uuid, `${EXTRAS}.effects.0.value`).toBeTruthy();
  await walkGuide(judge, "abilities", "put-a-modifier-on-as-an-effect");
  await walkGuide(judge, "abilities", "remove-a-row");
  await stored(judge, uuid, `${EXTRAS}.effects.length`).toBe(0);
});

test("Find Update Abilities", { annotation: { type: "replaces", description: "guide:abilities#bring-old-abilities-up-to-the-current-import" } }, async ({ judge, ledger }) => {
  const { uuid } = await tracking(ledger);
  await walkGuide(judge, "abilities", "bring-old-abilities-up-to-the-current-import");
  await stored(judge, uuid, "name").toBe("Tracking");
});

test("Add a proficiency by hand", { annotation: { type: "replaces", description: "guide:abilities#add-a-proficiency-by-hand" } }, async ({ judge, ledger }) => {
  const { holder } = await tracking(ledger);
  await openSheet(judge, holder);
  await walkGuide(judge, "abilities", "add-a-proficiency-by-hand");
  await stored(judge, holder, "items.length").toBeGreaterThan(1);
});

test("Say which", { annotation: { type: "replaces", description: "guide:abilities#selections" } }, async ({ judge, ledger }) => {
  const { uuid } = await tracking(ledger);
  await openSheet(judge, uuid);
  await walkGuide(judge, "abilities", "selections");
  await stored(judge, uuid, `${EXTRAS}.selections.length`).toBe(2);
});

test("Fill an open language slot", { annotation: { type: "replaces", description: "guide:abilities#fill-an-open-language-slot" } }, async ({ judge, ledger }) => {
  const cls = await ledger.create("Item", { name: "Reed Warden", type: "acks-extras.class", system: { key: "reedWarden", hitDie: "1d6", levels: [{ level: 1, xp: 0, title: "", hd: "1d6" }], languages: { granted: [], count: 3 } } });
  const { uuid } = await ledger.create("Actor", { name: "Marcus", type: "character" });
  const sheet = await openSheet(judge, uuid);
  await chooseClass(sheet, cls.uuid);
  const slots = await heldItem(judge, uuid, label("ACKS-CLASSES.languages.openName"));
  await openSheet(judge, slots);
  await walkGuide(judge, "abilities", "fill-an-open-language-slot");
  await stored(judge, slots, "flags.acks-extras.languageSlots.filled.length").toBe(1);
});
