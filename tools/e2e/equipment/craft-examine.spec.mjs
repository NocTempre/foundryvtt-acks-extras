/**
 * Examine craftsmanship, on a player's seat. A character holds a weapon whose
 * quality and one other variation the Judge has concealed with the eye toggle;
 * the player opens the weapon's sheet (Details tab, Variations), with the
 * pencil off, and presses Examine with the character's Art/Craft throw. The
 * throw's figure is the test's own, a flat target stated on the copy, since the
 * dice are rigged: a failure writes nothing, a success shows the quality and
 * leaves the other variation concealed, and a secret throw writes nothing and
 * tells the Judge alone. A plain item shows the same row and the same failure.
 * The row is greyed with its reason where no character holds Art/Craft and
 * where the copy states no throw.
 */
import { test, expect, live, label, openSheet, tab, card, rig, shut, stored } from "../fixtures.mjs";

live(import.meta.url);

const VARIATION = "acks-extras.variation";
const OWNER = 3;
/** The craft's key in the copy's throws, and the target the test states: reached by the highest face, missed by the lowest. */
const THROW = { key: "identify", label: "", formula: "1d20", rollType: "above", target: { kind: "flat", flat: 12 }, scale: "level" };
const HIGH = 0;
const LOW = 0.999;
const T = (key, data) => label(`ACKS-EQUIPMENT.examine.${key}`, data);

/** A character the player owns, a weapon it holds with two variations, and an Art/Craft copy with the stated throw. */
async function ground(ledger, { secret = false, throws = [THROW] } = {}) {
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await ledger.create("Actor", { name: `Examine owner ${tag}`, type: "character", system: {}, ownership: { default: OWNER } });
  const weapon = await ledger.create("Item", { name: `Examine weapon ${tag}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  const quality = await ledger.create("Item", { name: `Examine quality ${tag}`, type: VARIATION, system: { key: "masterwork.weaponToHit" }, flags: { "acks-extras": { containedIn: weapon.id } } }, { parent: owner.uuid });
  const other = await ledger.create("Item", { name: `Examine other ${tag}`, type: VARIATION, system: { key: "appearance.examineSpec" }, flags: { "acks-extras": { containedIn: weapon.id } } }, { parent: owner.uuid });
  const rolls = throws.map((roll) => (secret ? { ...roll, secrecy: "secret" } : roll));
  const craft = await ledger.create("Item", { name: `Art/Craft (spec ${tag})`, type: "ability", flags: { "acks-extras": { extras: { rolls } } } }, { parent: owner.uuid });
  return { tag, owner, weapon, quality, other, craft };
}

/** The Judge conceals each variation with the eye toggle on the weapon's sheet, as a Judge does. */
async function conceal(judge, weapon, variations) {
  const sheet = await openSheet(judge, weapon.uuid);
  await sheet.locator('[data-action="edit"]').click();
  await tab(sheet, "details");
  for (const variation of variations) {
    await sheet.locator(`[data-action="toggleVariationHidden"][data-variation="${variation.id}"]`).click();
    await stored(judge, variation.uuid, "system.hidden").toBe(true);
  }
  await shut(sheet);
}

/** The player's sheet of the item on its Details tab, the pencil off. */
async function details(player, item) {
  const sheet = await openSheet(player, item.uuid);
  await tab(sheet, "details");
  return sheet;
}

/** Press Examine and answer the roll dialog the throw asks first. */
async function examine(player, sheet) {
  await sheet.locator('[data-action="examineCraft"]').click();
  await player.getByRole("dialog").locator('[data-action="ok"]').click();
}

test("a player examines a held item: a failure writes nothing, a success shows the quality alone", { annotation: { type: "replaces", description: "T-1206" } }, async ({ judge, player, ledger }) => {
  const { owner, weapon, quality, other } = await ground(ledger);
  const plain = await ledger.create("Item", { name: `Examine plain ${owner.name}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  await conceal(judge, weapon, [quality, other]);

  // The row is there with the pencil off, and the player is shown no variation.
  const sheet = await details(player, weapon);
  const pick = sheet.locator('[data-pick="craftExaminer"]');
  await expect(pick).toBeEnabled();
  await expect(sheet.locator('[data-action="examineCraft"]')).toBeEnabled();
  await expect(sheet.locator(".acks-extras-item-sheet__variations")).toContainText(label("ACKS-EQUIPMENT.itemSheet.variations.none"));
  await expect(sheet.locator(".acks-extras-item-sheet__variations")).not.toContainText(quality.name);

  // The lowest face: the notice says so, and both variations stay concealed.
  await rig(player, LOW);
  await examine(player, sheet);
  await expect(await card(player, T("failed", { name: owner.name, item: weapon.name }))).toBeVisible();
  await stored(judge, quality.uuid, "system.hidden").toBe(true);
  await stored(judge, other.uuid, "system.hidden").toBe(true);

  // The same failure, in the same words, on an item that conceals nothing, with the same row.
  const bare = await details(player, plain);
  await expect(bare.locator('[data-pick="craftExaminer"]')).toBeEnabled();
  await examine(player, bare);
  await expect(await card(player, T("failed", { name: owner.name, item: plain.name }))).toBeVisible();
  // Windows overlap: the plain item's sheet would cover the weapon's Examine.
  await shut(bare);

  // The highest face: the quality is shown, the other variation is not, and the player's sheet draws the chip.
  await rig(player, HIGH);
  await examine(player, sheet);
  await stored(judge, quality.uuid, "system.hidden").toBe(false);
  await stored(judge, other.uuid, "system.hidden").toBe(true);
  await expect(await card(player, T("found", { name: owner.name, item: weapon.name, found: quality.name }))).toBeVisible();
  await expect(sheet.locator(".acks-extras-item-sheet__variations")).toContainText(quality.name);
  await expect(sheet.locator(".acks-extras-item-sheet__variations")).not.toContainText(other.name);

  // The Judge reads the same notice.
  await expect(await card(judge, T("found", { name: owner.name, item: weapon.name, found: quality.name }))).toBeVisible();
});

test("a secret throw writes nothing and tells the Judge alone", { annotation: { type: "replaces", description: "T-1206" } }, async ({ judge, player, ledger }) => {
  const { owner, weapon, quality, other } = await ground(ledger, { secret: true });
  await conceal(judge, weapon, [quality, other]);

  const sheet = await details(player, weapon);
  await rig(player, HIGH);
  await examine(player, sheet);

  // The Judge is told what a success would have shown; the player is told nothing of it, and nothing is written.
  const told = T("secret", { name: owner.name, item: weapon.name, found: quality.name });
  await expect(await card(judge, told)).toBeVisible();
  await expect(await card(player, told)).toHaveCount(0);
  await stored(judge, quality.uuid, "system.hidden").toBe(true);
  await stored(judge, other.uuid, "system.hidden").toBe(true);
});

test("the row is greyed with its reason where no character examines or no throw is imported", { annotation: { type: "replaces", description: "T-1206" } }, async ({ player, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await ledger.create("Actor", { name: `Examine bare ${tag}`, type: "character", system: {}, ownership: { default: OWNER } });
  const weapon = await ledger.create("Item", { name: `Examine bare weapon ${tag}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });

  // Nobody holds Art/Craft: the pick and the button are greyed and the row says why.
  const sheet = await details(player, weapon);
  await expect(sheet.locator('[data-pick="craftExaminer"]')).toBeDisabled();
  await expect(sheet.locator('[data-action="examineCraft"]')).toBeDisabled();
  await expect(sheet.getByText(T("none"))).toBeVisible();

  // A copy that states no throw: listed with "—", greyed, and the row names the book to import.
  const copy = await ledger.create("Item", { name: `Art/Craft (blank ${tag})`, type: "ability" }, { parent: owner.uuid });
  await expect(sheet.getByText(T("notImportedLine"))).toBeVisible();
  await expect(sheet.locator('[data-pick="craftExaminer"] option')).toHaveText(`${owner.name} — ${copy.name} — —`);
  await expect(sheet.locator('[data-pick="craftExaminer"]')).toBeDisabled();
  await expect(sheet.locator('[data-action="examineCraft"]')).toBeDisabled();
});
