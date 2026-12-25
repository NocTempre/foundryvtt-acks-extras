// @ts-check
/**
 * The strip macro takes equipment's own data and leaves every other feature's.
 * A weapon's class, size and grips are declared on its sheet (Details tab,
 * Construction) and a weapon set is remembered on the character sheet
 * (Equipment tab); the same weapon holds a masterwork variation and sits in a
 * pack that holds gear and has a refusal typed, and the same character has the armour class
 * reading turned on its right rail. The macro is run as a Judge runs it:
 * Compendium Packs, ACKS Extras Macros, the macro's sheet, Execute. Closing its
 * prompt changes nothing; confirming it takes the first kind and no more.
 *
 * It reaches every actor and item of the world, so it runs by name only.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect, editing } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, tab, sidebarTab, shut, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const FLAGS = "flags.acks-extras";
/** The library key of the masterwork tier the weapon holds. */
const TIER = "weaponBoth";
const TIER_KEY = "masterwork.weaponBoth";
const SCOPE = "acks-extras";

/** @type {(judge: Page, owner: Made, packed: Made) => Promise<void>} Expect the character's rows as stored to hold the tier inside the weapon `packed`. */
const tiered = (judge, owner, packed) => stored(judge, owner.uuid, "items").toEqual(expect.arrayContaining([expect.objectContaining({
  type: `${SCOPE}.variation`,
  system: expect.objectContaining({ key: TIER_KEY }),
  flags: expect.objectContaining({ [SCOPE]: expect.objectContaining({ containedIn: packed.id }) }),
})]));
/** The strip writes to every actor of the world before it is done. */
const STRIP_MS = 120_000;

/** @type {(sheet: Locator, key: string) => Locator} The list a weapon's Construction shows under `key`. */
const listOf = (sheet, key) => sheet.getByLabel(label(key), { exact: true });

/** @type {(sheet: Locator, key: string) => Promise<string | null>} Choose the last answer a Construction list offers that declares something, and answer its value. */
async function declare(sheet, key) {
  const value = await listOf(sheet, key).locator('option:not([value="auto"]):not([value="none"])').last().getAttribute("value");
  await listOf(sheet, key).selectOption(value);
  return value;
}

/** @type {(judge: Page, item: Made) => Promise<Locator>} The sheet of an item on its Details tab, armed for editing. */
async function details(judge, item) {
  const sheet = await openSheet(judge, item.uuid);
  await sheet.locator('[data-action="edit"]').click();
  await tab(sheet, "details");
  return sheet;
}

/** @type {(directory: Locator, selector: string) => Promise<Locator>} The entry `selector` names in a directory, with every closed folder that holds it opened, outermost first. */
async function unfolded(directory, selector) {
  const entry = directory.locator(selector);
  await entry.waitFor({ state: "attached" });
  for (const folder of await directory.locator("[data-folder-id]").filter({ has: directory.page().locator(selector) }).all()) {
    if (!(await entry.isVisible())) await folder.locator('> [data-action="toggleFolder"]').click();
  }
  return entry;
}

/** @type {(judge: Page) => Promise<{ prompt: Locator, windows: Locator[] }>} Run the strip macro from its compendium: its prompt, open. */
async function runStrip(judge) {
  const directory = await sidebarTab(judge, "compendium");
  const pack = await unfolded(directory, '[data-pack="acks-extras.macros"]');
  const shown = await opens(pack.locator('[data-action="activateEntry"]'));
  const entry = await unfolded(shown, '[data-entry-id="acksEqUninstall0"]');
  const macro = await opens(entry.locator('[data-action="activateEntry"]'));
  await macro.locator('[data-action="execute"]').click();
  const prompt = judge.getByRole("dialog").filter({ has: judge.locator('input[name="revert"]') });
  await expect(prompt).toBeVisible();
  return { prompt, windows: [macro, shown] };
}

test("the strip macro takes equipment's own data and no other feature's @world-wide", { annotation: { type: "replaces", description: "T-1076" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const owner = await ledger.create("Actor", { name: `Strip owner ${tag}`, type: "character", system: {} });
  const held = await ledger.create("Item", { name: `Strip held ${tag}`, type: "weapon", system: { equipped: true, melee: true } }, { parent: owner.uuid });
  const packed = await ledger.create("Item", { name: `Strip packed ${tag}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  const box = await ledger.create("Item", { name: `Strip box ${tag}`, type: "item" }, { parent: owner.uuid });
  const refusal = `Refused ${tag}`;

  // Equipment's own, on the weapon: its class, size and grips. Beside them a masterwork variation, which is a document of its own and which other features read.
  const weapon = await details(judge, packed);
  const tier = await opens(weapon.locator('[data-action="addVariation"]'));
  await tier.locator('input[name="system.key"]').fill(TIER_KEY);
  await tier.locator('input[name="system.key"]').blur();
  await tiered(judge, owner, packed);
  await shut(tier);
  // The grip that goes with no size is one hand; the second is declared beside it before a size changes that.
  await weapon.getByRole("button", { name: label("ACKS-EQUIPMENT.grip.2h"), exact: true }).click();
  await stored(judge, packed.uuid, `${FLAGS}.grips`).toBe("versatile");
  const category = await declare(weapon, "ACKS-EQUIPMENT.props.weaponClass");
  await stored(judge, packed.uuid, `${FLAGS}.category`).toBe(category);
  const size = await declare(weapon, "ACKS-EQUIPMENT.props.weaponSize");
  await stored(judge, packed.uuid, "system.size").toBe(size);
  await expect(listOf(weapon, "ACKS-EQUIPMENT.props.masterwork")).toHaveValue(TIER);
  await shut(weapon);

  // The pack: it holds gear, and the words it refuses with are its container record.
  const boxSheet = await openSheet(judge, box.uuid);
  await boxSheet.locator('[data-action="edit"]').click();
  // A plain item's sheet has no tabs and folds its details away; one that holds gear has tabs.
  await boxSheet.locator('[data-action="showDetails"]').click();
  await boxSheet.locator('[data-action="toggleHolds"]').click();
  await stored(judge, box.uuid, `${FLAGS}.gear.holds`).toBe(true);
  await tab(boxSheet, "details");
  const words = boxSheet.locator(`input[name="${FLAGS}.container.refusal"]`);
  await words.fill(refusal);
  await words.blur();
  await stored(judge, box.uuid, `${FLAGS}.container.refusal`).toBe(refusal);
  await shut(boxSheet);

  // The character: the hands are remembered as a set (equipment's own), the armour class reading is turned (the sheet's own), and the weapon goes into the pack.
  const sheet = await openSheet(judge, owner.uuid);
  await tab(sheet, "equipment");
  /** @type {(win: Locator) => Locator} */
  const inBox = (win) => win.locator(`[data-item-id="${box.id}"] [data-item-id="${packed.id}"]`);
  /** @type {(win: Locator) => Locator} */
  const mainHand = (win) => win.locator('[data-weapon-set-slot][data-set="melee"][data-slot="main"]');
  await editing(sheet);
  await sheet.locator('[data-action="weaponSetRemember"][data-set="melee"]').click();
  await expect(mainHand(sheet)).toHaveValue(held.id);
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets.melee.main`).toBe(held.id);
  await sheet.locator('[data-action="cycleAc"]').click();
  await stored(judge, owner.uuid, `${FLAGS}.sheet.acMode`).toBe("armour");
  await sheet.locator('[data-action="cycleAc"]').click();
  await stored(judge, owner.uuid, `${FLAGS}.sheet.acMode`).toBe("none");
  const bare = /** @type {string} */ (await sheet.locator('[data-action="cycleAc"]').getAttribute("data-tooltip"));
  // The target is brought into view first: a sheet that scrolls under a held button starts no drag.
  const pack = sheet.locator(`[data-drop="container:${box.id}"]`);
  await pack.scrollIntoViewIfNeeded();
  await sheet.locator(`[data-item-id="${packed.id}"]`).dragTo(pack);
  await expect(inBox(sheet)).toBeVisible();
  await stored(judge, packed.uuid, `${FLAGS}.containedIn`).toBe(box.id);
  await shut(sheet);

  /** @type {() => Promise<void>} What the other features keep, as stored. */
  const kept = async () => {
    await tiered(judge, owner, packed);
    await stored(judge, packed.uuid, `${FLAGS}.containedIn`).toBe(box.id);
    await stored(judge, box.uuid, `${FLAGS}.gear.holds`).toBe(true);
    await stored(judge, box.uuid, `${FLAGS}.container.refusal`).toBe(refusal);
    await stored(judge, owner.uuid, `${FLAGS}.sheet.acMode`).toBe("none");
  };

  // The prompt closed: nothing has changed.
  const first = await runStrip(judge);
  await shut(first.prompt);
  for (const win of first.windows) await shut(win);
  await kept();
  await stored(judge, packed.uuid, `${FLAGS}.category`).toBe(category);
  await stored(judge, packed.uuid, "system.size").toBe(size);
  await stored(judge, packed.uuid, `${FLAGS}.grips`).toBe("versatile");
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets.melee.main`).toBe(held.id);

  // Confirmed: equipment's own is gone from the character and from the weapon.
  const second = await runStrip(judge);
  await second.prompt.locator('[data-action="ok"]').click();
  for (const win of second.windows) await shut(win);
  const after = await openSheet(judge, owner.uuid);
  await tab(after, "equipment");
  await editing(after);
  await expect(mainHand(after)).toHaveValue("", { timeout: STRIP_MS });
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets`).toBe(null);
  for (const key of ["category", "grips"]) await stored(judge, packed.uuid, `${FLAGS}.${key}`).toBe(null);

  // Everything else on the same documents stands and shows.
  await kept();
  await expect(inBox(after)).toBeVisible();
  await expect(after.locator('[data-action="cycleAc"]')).toHaveAttribute("data-tooltip", bare);
  await shut(after);
  const weaponAfter = await details(judge, packed);
  await expect(listOf(weaponAfter, "ACKS-EQUIPMENT.props.weaponClass")).toHaveValue("auto");
  await stored(judge, packed.uuid, "system.size").toBe(size);
  await expect(listOf(weaponAfter, "ACKS-EQUIPMENT.props.masterwork")).toHaveValue(TIER);
  await shut(weaponAfter);
  const boxAfter = await details(judge, box);
  await expect(boxAfter.locator(`input[name="${FLAGS}.container.refusal"]`)).toHaveValue(refusal);
  await shut(boxAfter);
});
