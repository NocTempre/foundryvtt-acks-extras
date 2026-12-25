// @ts-check
/**
 * Examine craftsmanship, on a player's seat. A character holds a weapon whose
 * quality and one other variation the Judge has concealed with the eye toggle;
 * the player opens the weapon's sheet (Details tab, Variations), with the
 * pencil off, and presses Examine with the character's Art/Craft throw. The
 * variations are added on the weapon's sheet and the throw on the ability's
 * Rolls tab, its figure the test's own, since the dice are rigged: a failure writes nothing, a success shows the quality and
 * leaves the other variation concealed, and a secret throw writes nothing and
 * tells the Judge alone. A plain item shows the same row and the same failure.
 * The row is greyed with its reason where no character holds Art/Craft and
 * where the copy states no throw. A click rolls at once and posts the throw's
 * card; a right click opens the figures, which roll once or are kept.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ tag: string, owner: Made, weapon: Made, quality: Made, other: Made, craft: Made }} Ground */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, tab, card, rig, shut, stored, coreLabel } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OWNER = 3;
/** The target the test states: reached by the highest face, missed by the lowest. */
const TARGET = "12";
const HIGH = 0;
const LOW = 0.999;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const T = (key, data) => label(`ACKS-EQUIPMENT.examine.${key}`, data);

/** @type {(judge: Page, sheet: Locator, holder: Made, name: string, key: string) => Promise<Made>} A variation made on the open weapon's sheet, under the key it is known by. */
async function vary(judge, sheet, holder, name, key) {
  const rows = sheet.locator('[data-action="toggleVariationHidden"][data-variation]');
  /** @type {() => Promise<(string | null)[]>} The variations the sheet lists. */
  const ids = async () => Promise.all((await rows.all()).map((row) => row.getAttribute("data-variation")));
  const before = await ids();
  const made = await opens(sheet.locator('[data-action="addVariation"]'));
  await expect(rows).toHaveCount(before.length + 1);
  const id = (await ids()).find((one) => !before.includes(one)) ?? "";
  const uuid = `${holder.uuid}.Item.${id}`;
  // The name is typed key by key while the sheet saves the first field and redraws: nothing typed may be lost to that.
  await made.locator('input[name="system.key"]').fill(key);
  await made.locator('input[name="name"]').fill("");
  await made.locator('input[name="name"]').pressSequentially(name, { delay: 30 });
  await made.locator('input[name="name"]').press("Tab");
  await stored(judge, uuid, "system.key").toBe(key);
  await stored(judge, uuid, "name").toBe(name);
  await shut(made);
  return { id, uuid, name };
}

/** @type {(judge: Page, craft: Made, secret: boolean) => Promise<void>} The craft's throw, typed in on the ability's Rolls tab. */
async function giveThrow(judge, craft, secret) {
  const sheet = await openSheet(judge, craft.uuid);
  await tab(sheet, "rolls");
  const editor = await opens(sheet.locator('[data-action="addRoll"]'));
  await editor.locator('input[name="target.flat"]').fill(TARGET);
  await editor.locator('input[name="target.flat"]').blur();
  await stored(judge, craft.uuid, "flags.acks-extras.extras.rolls.0.target.flat").toBe(Number(TARGET));
  if (secret) {
    await editor.locator('select[name="secrecy"]').selectOption("secret");
    await stored(judge, craft.uuid, "flags.acks-extras.extras.rolls.0.secrecy").toBe("secret");
  }
  await shut(editor);
  await shut(sheet);
}

/** @type {(judge: Page, ledger: Ledger, options?: { secret?: boolean }) => Promise<Ground>} A character the player owns, a weapon it holds with two variations, and an Art/Craft copy with the stated throw. */
async function ground(judge, ledger, { secret = false } = {}) {
  const tag = tagOf();
  const owner = await ledger.create("Actor", { name: `Examine owner ${tag}`, type: "character", system: {}, ownership: { default: OWNER } });
  const weapon = await ledger.create("Item", { name: `Examine weapon ${tag}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  const sheet = await openSheet(judge, weapon.uuid);
  await sheet.locator('[data-action="edit"]').click();
  await tab(sheet, "details");
  const quality = await vary(judge, sheet, owner, `Examine quality ${tag}`, "masterwork.weaponToHit");
  const other = await vary(judge, sheet, owner, `Examine other ${tag}`, "appearance.examineSpec");
  await shut(sheet);
  const craft = await ledger.create("Item", { name: `Art/Craft (spec ${tag})`, type: "ability" }, { parent: owner.uuid });
  await giveThrow(judge, craft, secret);
  return { tag, owner, weapon, quality, other, craft };
}

/** @type {(judge: Page, weapon: Made, variations: Made[]) => Promise<void>} The Judge conceals each variation with the eye toggle on the weapon's sheet, as a Judge does. */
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

/** @type {(player: Page, item: Made) => Promise<Locator>} The player's sheet of the item on its Details tab, the pencil off. */
async function details(player, item) {
  const sheet = await openSheet(player, item.uuid);
  await tab(sheet, "details");
  return sheet;
}

/** @type {(sheet: Locator) => Locator} */
const examineOf = (sheet) => sheet.locator('[data-action="examineCraft"]');

/** @type {(key: string, data?: Record<string, unknown>) => string} */
const B = (key, data) => label(`ACKS-LIB.throwDialog.${key}`, data);

/** @type {(natural: number, by: number, named: string) => string} The card's line of a die and the one change made to it. */
const audit = (natural, by, named) => label("ACKS-LIB.rollDialog.audit", { natural, terms: ` + ${by} (${named})`, total: natural + by });

/** @type {(page: Page, craft: Made) => Locator} The cards the craft's throws posted, on a seat whose chat is open. */
const throwsOf = (page, craft) => page.locator("#chat [data-message-id]").filter({ hasText: craft.name });

/** @type {(player: Page, sheet: Locator, craft: Made, thrown: { nth: number, total: string, verdict: string }) => Promise<void>} Press Examine: with nothing asked, the craft's `nth` card shows the die, the target it had to meet and the verdict. */
async function examine(player, sheet, craft, { nth, total, verdict }) {
  await examineOf(sheet).click();
  await card(player, craft.name);
  const cards = throwsOf(player, craft);
  await expect(cards).toHaveCount(nth);
  await expect(player.getByRole("dialog")).toHaveCount(0);
  await expect(cards.last()).toContainText(`${TARGET}+`);
  await expect(cards.last()).toContainText(await coreLabel(player, verdict));
  await expect(cards.last().getByText(total, { exact: true }).filter({ visible: true }).first()).toBeVisible();
}

test("a player examines a held item: a failure writes nothing, a success shows the quality alone", { annotation: { type: "replaces", description: "T-1206" } }, async ({ judge, player, ledger }) => {
  const { owner, weapon, quality, other, craft } = await ground(judge, ledger);
  const plain = await ledger.create("Item", { name: `Examine plain ${owner.name}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  await conceal(judge, weapon, [quality, other]);

  // The row is there with the pencil off, and the player is shown no variation.
  const sheet = await details(player, weapon);
  const pick = sheet.locator('[data-pick="craftExaminer"]');
  await expect(pick).toBeEnabled();
  await expect(sheet.locator('[data-action="examineCraft"]')).toBeEnabled();
  await expect(sheet.getByText(label("ACKS-EQUIPMENT.itemSheet.variations.none"), { exact: true })).toBeVisible();
  await expect(sheet.getByText(quality.name)).toHaveCount(0);

  // The lowest face: the notice says so, and both variations stay concealed.
  await rig(player, LOW);
  await examine(player, sheet, craft, { nth: 1, total: "1", verdict: "ACKS.Failure" });
  await expect(await card(player, T("failed", { name: owner.name, item: weapon.name }))).toBeVisible();
  await stored(judge, quality.uuid, "system.hidden").toBe(true);
  await stored(judge, other.uuid, "system.hidden").toBe(true);

  // The same failure, in the same words, on an item that conceals nothing, with the same row.
  const bare = await details(player, plain);
  await expect(bare.locator('[data-pick="craftExaminer"]')).toBeEnabled();
  await examine(player, bare, craft, { nth: 2, total: "1", verdict: "ACKS.Failure" });
  await expect(await card(player, T("failed", { name: owner.name, item: plain.name }))).toBeVisible();
  // Windows overlap: the plain item's sheet would cover the weapon's Examine.
  await shut(bare);

  // A right click opens the figures and rolls nothing; closed, it has done nothing.
  const cards = throwsOf(player, craft);
  /** @type {(win: Locator, head: string) => Locator} */
  const figure = (win, head) => win.getByRole("spinbutton", { name: `${owner.name}: ${B(head)}`, exact: true });
  await shut(await opens(examineOf(sheet), "right"));
  const board = await opens(examineOf(sheet), "right");
  await expect(figure(board, "modifier")).toHaveValue("0");
  await expect(figure(board, "target")).toHaveValue(TARGET);
  await expect(cards).toHaveCount(2);

  // Roll once throws with what the board holds, and the card says what was changed.
  await figure(board, "modifier").fill("3");
  await figure(board, "target").fill("15");
  await board.getByRole("button", { name: B("once"), exact: true }).click();
  await expect(cards).toHaveCount(3);
  await expect(cards.last()).toContainText("15+");
  await expect(cards.last()).toContainText(audit(1, 3, label("ACKS-LIB.rollDialog.situational")));
  await expect(cards.last()).toContainText(B("changed", { changes: [B("changedModifier", { from: "+0", to: "+3" }), B("changedTarget", { from: TARGET, to: "15" })].join(", ") }));
  await stored(judge, quality.uuid, "system.hidden").toBe(true);

  // Save changes rolls nothing and is kept, where Roll once was not.
  const again = await opens(examineOf(sheet), "right");
  await expect(figure(again, "modifier")).toHaveValue("0");
  await expect(figure(again, "target")).toHaveValue(TARGET);
  await figure(again, "modifier").fill("2");
  await again.getByRole("button", { name: B("save"), exact: true }).click();
  await expect(again).toHaveCount(0);
  const kept = await opens(examineOf(sheet), "right");
  await expect(figure(kept, "modifier")).toHaveValue("2");
  await shut(kept);
  await expect(cards).toHaveCount(3);

  // The highest face: the quality is shown, the other variation is not, and the player's sheet draws the chip.
  await rig(player, HIGH);
  await examine(player, sheet, craft, { nth: 4, total: "22", verdict: "ACKS.Success" });
  await expect(cards.last()).toContainText(audit(20, 2, B("savedTerm")));
  await expect(cards.last()).toContainText(B("savedLine", { changes: B("changedModifier", { from: "+0", to: "+2" }) }));
  await stored(judge, quality.uuid, "system.hidden").toBe(false);
  await stored(judge, other.uuid, "system.hidden").toBe(true);
  await expect(await card(player, T("found", { name: owner.name, item: weapon.name, found: quality.name }))).toBeVisible();
  await expect(sheet.getByText(quality.name).first()).toBeVisible();
  await expect(sheet.getByText(other.name)).toHaveCount(0);

  // The Judge reads the same notice.
  await expect(await card(judge, T("found", { name: owner.name, item: weapon.name, found: quality.name }))).toBeVisible();
});

test("a secret throw writes nothing and tells the Judge alone", { annotation: { type: "replaces", description: "T-1206" } }, async ({ judge, player, ledger }) => {
  const { owner, weapon, quality, other, craft } = await ground(judge, ledger, { secret: true });
  await conceal(judge, weapon, [quality, other]);

  const sheet = await details(player, weapon);
  await rig(player, HIGH);
  await examineOf(sheet).click();

  // The player's one line names the throw and says who holds the result, with nothing asked.
  await expect(await card(player, craft.name)).toContainText(label("ACKS-LIB.rollAudience.toJudges"));
  await expect(player.getByRole("dialog")).toHaveCount(0);
  await expect(throwsOf(player, craft)).toHaveCount(1);
  await expect(throwsOf(player, craft)).not.toContainText(`${TARGET}+`);
  // The Judge's card holds the figures.
  const held = await card(judge, `${TARGET}+`);
  await expect(held).toContainText(craft.name);
  await expect(held).toContainText(await coreLabel(judge, "ACKS.Success"));

  // The Judge is told what a success would have shown; the player is told nothing of it, and nothing is written.
  const told = T("secret", { name: owner.name, item: weapon.name, found: quality.name });
  await expect(await card(judge, told)).toBeVisible();
  await expect(await card(player, told)).toHaveCount(0);
  await stored(judge, quality.uuid, "system.hidden").toBe(true);
  await stored(judge, other.uuid, "system.hidden").toBe(true);
});

test("the row is greyed with its reason where no character examines or no throw is imported", { annotation: { type: "replaces", description: "T-1206" } }, async ({ player, ledger }) => {
  const tag = tagOf();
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
