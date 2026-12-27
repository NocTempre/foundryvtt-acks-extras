/**
 * The item sheet's Quantity and its fighting-style row, on a Judge's seat.
 *
 * Quantity: a weapon, a suit of armour and a piece of gear are opened from the
 * Items directory. The Record field is locked until the pencil is pressed; a
 * fraction is stored as a whole number and a negative count as none. A container's Contents tab, filled by dragging held
 * gear into it from the character's sheet, draws a count above one and always
 * for coin.
 *
 * Style row: a character holding two equipped melee weapons fights with two
 * weapons. The weapon's Effects tab names the style by its label, and the
 * row's source tag follows what trains it: nothing, an effect, a proficiency
 * item, or the character's own class line once training is pressed on.
 */
import { test, editing, expect, live, label, openSheet, opens, shut, sidebarTab, stored, tab, reach } from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

live(import.meta.url);

const QUANTITY = { annotation: { type: "replaces", description: "test-item-sheet-quantity" } };
const PAGES = { annotation: { type: "replaces", description: "hand check: a plain item's pages" } };
const STYLE = { annotation: { type: "replaces", description: "test-item-sheet-style-grant" } };

const SHEET = "ACKS-EQUIPMENT.itemSheet.";
const FLAGS = "flags.acks-extras";
const TAB_BUTTON = '[data-action="tab"][data-tab="details"]';
const tagOf = () => Math.random().toString(36).slice(2, 8);

test("a stack's count is typed in the Record field, locked until the pencil, stored whole", QUANTITY, async ({ judge, ledger }) => {
  const tag = tagOf();
  const directory = /** @type {Locator} */ (await sidebarTab(judge, "items"));
  for (const type of ["weapon", "armor", "item"]) {
    // The weapon is drawn, so its Record is the equipped row's.
    const piece = await ledger.create("Item", { name: `Count ${type} ${tag}`, type, system: { quantity: 3, ...(type === "weapon" ? { equipped: true } : {}) } });
    const sheet = await opens(directory.locator(`[data-entry-id="${piece.id}"]`));
    // Gear that fights or wears has a Details tab; plain gear draws its Record in the sheet itself.
    if (await sheet.locator(TAB_BUTTON).count()) await tab(sheet, "details");
    const field = sheet.locator('input[name="system.quantity"]');
    const pencil = sheet.locator('[data-action="edit"]');

    // Locked, whole numbers from zero, one tooltip.
    await expect(field).toHaveValue("3");
    await expect(field).toBeDisabled();
    await expect(field).toHaveAttribute("min", "0");
    await expect(field).toHaveAttribute("step", "1");
    const tip = label(`${SHEET}band.quantity`);
    // A has-locator is read inside the outer one, so it names the field from the page, not from the sheet; the field itself carries the lock's tooltip.
    await expect(sheet.locator("label", { has: judge.locator('input[name="system.quantity"]') }).locator("span[data-tooltip]")).toHaveAttribute("data-tooltip", tip);

    // Typed in the Record field: a fraction is stored whole.
    await pencil.click();
    await expect(field).toBeEnabled();
    // The other fields of the Record follow it unchanged, and only the count is a whole number.
    if (type === "weapon") {
      await expect(sheet.locator('input[name="system.damage.base.formula"]')).not.toHaveAttribute("step");
      await expect(sheet.locator('input[name="system.bonus.attack"]')).toHaveAttribute("step", "any");
      await expect(sheet.locator('input[name="system.bonus.attack"]')).not.toHaveAttribute("min");
    }
    if (type === "armor") await expect(sheet.locator('input[name="system.ac.value"]')).toBeEnabled();
    await field.fill("5");
    await field.blur();
    await stored(judge, piece.uuid, "system.quantity").toBe(5);
    await field.fill("6.4");
    await field.blur();
    await stored(judge, piece.uuid, "system.quantity").toBe(6);

    // The pencil locks it again.
    await pencil.click();
    await expect(field).toBeDisabled();

    // A negative count is none.
    await pencil.click();
    await field.fill("-2");
    await field.blur();
    await stored(judge, piece.uuid, "system.quantity").toBe(0);
    await expect(field).toHaveValue("0");
    await shut(sheet);
  }
});

test("a plain item of any kind shows its pages once the pencil is pressed", PAGES, async ({ judge, ledger }) => {
  const tag = tagOf();
  const kinds = [{ type: "item", page: "options" }, { type: "money", page: "options" }, { type: "item", system: { charges: { value: 2, max: 3 } }, page: "supply" }];
  for (const [n, { type, system = {}, page }] of kinds.entries()) {
    const piece = await ledger.create("Item", { name: `Plain ${String(n)} ${tag}`, type, system });
    const sheet = await openSheet(judge, piece.uuid);
    await editing(sheet);
    await tab(sheet, "details");
    await expect(sheet.locator('[name="system.quantity"]')).toBeVisible();
    await tab(sheet, page);
    await shut(sheet);
  }
});

test("a container's Contents tab counts a stack above one and a coin always", QUANTITY, async ({ judge, ledger }) => {
  const tag = tagOf();
  const owner = await ledger.create("Actor", { name: `Count owner ${tag}`, type: "character", system: {} });
  const mine = (/** @type {object} */ data) => ledger.create("Item", data, { parent: owner.uuid });
  const box = await mine({ name: `Count box ${tag}`, type: "item" });
  const stack = await mine({ name: `Count stack ${tag}`, type: "item", system: { quantity: 3 } });
  const single = await mine({ name: `Count single ${tag}`, type: "item", system: { quantity: 1 } });
  const empty = await mine({ name: `Count empty purse ${tag}`, type: "money", system: { quantity: 0 } });
  const one = await mine({ name: `Count one coin ${tag}`, type: "money", system: { quantity: 1 } });

  // The box is declared a container, as a Judge does with the pencil.
  const boxSheet = await openSheet(judge, box.uuid);
  await boxSheet.locator('[data-action="edit"]').click();
  await (await reach(boxSheet, '[data-action="toggleHolds"]')).click();
  await stored(judge, box.uuid, `${FLAGS}.gear.holds`).toBe(true);
  await shut(boxSheet);

  // The gear goes in by dragging it onto the box on the character's sheet.
  const sheet = await openSheet(/** @type {Page} */ (judge), owner.uuid);
  await tab(sheet, "equipment");
  const pack = sheet.locator(`[data-drop="container:${box.id}"]`);
  for (const piece of [stack, single, empty, one]) {
    await pack.scrollIntoViewIfNeeded();
    await sheet.locator(`[data-item-id="${piece.id}"]`).dragTo(pack);
    await stored(judge, piece.uuid, `${FLAGS}.containedIn`).toBe(box.id);
  }
  await shut(sheet);

  const contents = await openSheet(judge, box.uuid);
  await tab(contents, "contents");
  const row = (piece) => contents.locator(`[data-action="openContent"][data-item="${piece.id}"]`).locator("..");
  await expect(row(stack)).toContainText("×3");
  await expect(row(stack).locator("[data-tooltip-text]")).toHaveAttribute("data-tooltip-text", label("ACKS-LIB.stack.countTip", { n: 3 }));
  await expect(row(single)).toBeVisible();
  await expect(row(single)).not.toContainText("×");
  await expect(row(single).locator("[data-tooltip-text]")).toHaveCount(0);
  await expect(row(empty)).toContainText("×0");
  await expect(row(one)).toContainText("×1");
});

/** A character holding two equipped melee weapons, which is fighting with two weapons; the first weapon is answered. */
async function twoWeapons(/** @type {{create: (kind: string, data: object, options?: object) => Promise<{uuid: string}>}} */ ledger, /** @type {string} */ tag, details = {}, /** @type {object[]} */ effects = []) {
  const owner = await ledger.create("Actor", { name: `Style owner ${tag}`, type: "character", system: Object.keys(details).length ? { details } : {}, effects });
  const blade = (n) => ledger.create("Item", { name: `Style blade ${n} ${tag}`, type: "weapon", system: { melee: true, equipped: true } }, { parent: owner.uuid });
  const weapon = await blade("one");
  await blade("two");
  return { owner, weapon };
}

/** The weapon's Effects tab, and the row it grants for the style: its label, and what it says of the training and its source. */
/** @type {(judge: Page, weapon: {uuid: string}) => Promise<{sheet: Locator, says: (detail: string, src: string) => Promise<void>}>} */
const styleRow = async (judge, weapon) => {
  const sheet = await openSheet(judge, weapon.uuid);
  await tab(sheet, "effects");
  const style = label(`${SHEET}grant.style`, { style: label("ACKS-EQUIPMENT.wear.style.dual") });
  const text = sheet.getByText(style, { exact: true });
  const row = text.locator("xpath=ancestor::div[1]");
  const says = async (/** @type {string} */ detail, /** @type {string} */ src) => {
    await expect(text).toBeVisible();
    await expect(row.getByText(label(`${SHEET}grant.${detail}`), { exact: true })).toBeVisible();
    await expect(row.getByText(src, { exact: true })).toBeVisible();
  };
  return { sheet, says };
};

test("the style row names the style by its label and its source by what trains it", STYLE, async ({ judge, ledger }) => {
  const tag = tagOf();
  // A character with no training record is unrestricted, so the record trains one weapon alone.
  const single = { name: `Single training ${tag}`, changes: [{ key: `${FLAGS}.styleProficient`, type: "add", value: "single", priority: 20 }] };
  const { owner, weapon } = await twoWeapons(ledger, tag, {}, [single]);
  const { sheet, says } = await styleRow(judge, weapon);

  // A record that does not train two weapons: untrained, and no class grants it.
  await says("styleUntrained", label(`${SHEET}src.noClass`));

  // An effect that trains the style: trained, tagged Proficiency.
  await ledger.create("ActiveEffect", { name: `Style training ${tag}`, changes: [{ key: `${FLAGS}.styleProficient`, type: "add", value: "dual", priority: 20 }] }, { parent: owner.uuid });
  await says("styleTrained", label(`${SHEET}src.proficiency`));

  // A proficiency item that trains the style, made on its own sheet: tagged Ability, which outranks the effect.
  const ability = await ledger.create("Item", { name: `Style ability ${tag}`, type: "ability" }, { parent: owner.uuid });
  const editor = await openSheet(judge, ability.uuid);
  await tab(editor, "classification");
  await editor.locator(`select[name="${FLAGS}.extras.category"]`).selectOption("fightingStyle");
  await stored(judge, ability.uuid, `${FLAGS}.extras.category`).toBe("fightingStyle");
  const picks = editor.locator(`input[name="${FLAGS}.extras.selections"]`);
  await picks.fill("dual");
  await picks.blur();
  await stored(judge, ability.uuid, `${FLAGS}.extras.selections`).toEqual(["dual"]);
  await shut(editor);
  await says("styleTrained", label(`${SHEET}src.ability`));
  await shut(sheet);
});

test("a style trained by hand on the character's sheet is tagged with the class line, or plain Class where none is named", STYLE, async ({ judge, ledger }) => {
  const tag = tagOf();
  const named = `Trainer ${tag}`;
  for (const className of [named, ""]) {
    const { owner, weapon } = await twoWeapons(ledger, `${tag}${className ? "n" : "b"}`, { class: className });
    const sheet = await openSheet(/** @type {Page} */ (judge), owner.uuid);
    await tab(sheet, "training");
    await editing(sheet);
    await sheet.locator('[data-action="toggleTraining"][data-group="styles"][data-slot="dual"]').click();
    await shut(sheet);
    const { sheet: blade, says } = await styleRow(judge, weapon);
    await says("styleTrained", className || label(`${SHEET}src.class`));
    await shut(blade);
  }
});
