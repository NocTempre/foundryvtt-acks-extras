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
import { test, expect, live, label, openSheet, opens, tab, sidebarTab, shut, stored } from "../fixtures.mjs";

live(import.meta.url);

const FLAGS = "flags.acks-extras";
/** The Item sub-type a variation is, and the library key of the masterwork tier the weapon holds. */
const VARIATION = "acks-extras.variation";
const TIER = "weaponBoth";
const TIER_KEY = "masterwork.weaponBoth";
/** The strip writes to every actor of the world before it is done. */
const STRIP_MS = 120_000;

/** The list a weapon's Construction shows under `key`. */
const listOf = (sheet, key) => sheet.getByLabel(label(key), { exact: true });

/** Choose the last answer a Construction list offers that declares something, and answer its value. */
async function declare(sheet, key) {
  const value = await listOf(sheet, key).locator('option:not([value="auto"]):not([value="none"])').last().getAttribute("value");
  await listOf(sheet, key).selectOption(value);
  return value;
}

/** The sheet of an item on its Details tab, armed for editing. */
async function details(judge, item) {
  const sheet = await openSheet(judge, item.uuid);
  await sheet.locator('[data-action="edit"]').click();
  await tab(sheet, "details");
  return sheet;
}

/** The entry `selector` names in a directory, with every closed folder that holds it opened, outermost first. */
async function unfolded(directory, selector) {
  const entry = directory.locator(selector);
  await entry.waitFor({ state: "attached" });
  for (const folder of await directory.locator("[data-folder-id]").filter({ has: directory.page().locator(selector) }).all()) {
    if (!(await entry.isVisible())) await folder.locator('> [data-action="toggleFolder"]').click();
  }
  return entry;
}

/** Run the strip macro from its compendium: its prompt, open. */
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
  const tag = Math.random().toString(36).slice(2, 8);
  const owner = await ledger.create("Actor", { name: `Strip owner ${tag}`, type: "character", system: {} });
  const held = await ledger.create("Item", { name: `Strip held ${tag}`, type: "weapon", system: { equipped: true, melee: true } }, { parent: owner.uuid });
  const packed = await ledger.create("Item", { name: `Strip packed ${tag}`, type: "weapon", system: { melee: true } }, { parent: owner.uuid });
  const box = await ledger.create("Item", { name: `Strip box ${tag}`, type: "item" }, { parent: owner.uuid });
  const refusal = `Refused ${tag}`;

  // Equipment's own, on the weapon: its class, size and grips. Beside them a masterwork variation, which is a document of its own and which other features read.
  await ledger.create("Item", { name: `Strip tier ${tag}`, type: VARIATION, system: { key: TIER_KEY }, flags: { "acks-extras": { containedIn: packed.id } } }, { parent: owner.uuid });
  const weapon = await details(judge, packed);
  // The grip that goes with no size is one hand; the second is declared beside it before a size changes that.
  await weapon.getByRole("button", { name: label("ACKS-EQUIPMENT.grip.2h"), exact: true }).click();
  await stored(judge, packed.uuid, `${FLAGS}.grips`).toBe("versatile");
  const category = await declare(weapon, "ACKS-EQUIPMENT.props.weaponClass");
  await stored(judge, packed.uuid, `${FLAGS}.category`).toBe(category);
  const size = await declare(weapon, "ACKS-EQUIPMENT.props.weaponSize");
  await stored(judge, packed.uuid, `${FLAGS}.size`).toBe(size);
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
  const inBox = (win) => win.locator(`[data-item-id="${box.id}"] [data-item-id="${packed.id}"]`);
  const mainHand = (win) => win.locator('[data-weapon-set-slot][data-set="melee"][data-slot="main"]');
  await sheet.locator('[data-action="weaponSetRemember"][data-set="melee"]').click();
  await expect(mainHand(sheet)).toHaveValue(held.id);
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets.melee.main`).toBe(held.id);
  await sheet.locator('[data-action="cycleAc"]').click();
  await stored(judge, owner.uuid, `${FLAGS}.sheet.acMode`).toBe("armour");
  await sheet.locator('[data-action="cycleAc"]').click();
  await stored(judge, owner.uuid, `${FLAGS}.sheet.acMode`).toBe("none");
  const bare = await sheet.locator('[data-action="cycleAc"]').getAttribute("data-tooltip");
  // The target is brought into view first: a sheet that scrolls under a held button starts no drag.
  const pack = sheet.locator(`[data-drop="container:${box.id}"]`);
  await pack.scrollIntoViewIfNeeded();
  await sheet.locator(`[data-item-id="${packed.id}"]`).dragTo(pack);
  await expect(inBox(sheet)).toBeVisible();
  await stored(judge, packed.uuid, `${FLAGS}.containedIn`).toBe(box.id);
  await shut(sheet);

  /** The key of the masterwork variation the weapon holds, as stored. */
  const tierKey = () => expect.poll(() => judge.evaluate(async (ref) => {
    const weapon = await fromUuid(ref);
    return weapon.parent.items.find((i) => i.type === "acks-extras.variation" && i._source.flags["acks-extras"]?.containedIn === weapon.id)?._source.system.key ?? null;
  }, packed.uuid));

  /** What the other features keep, as stored. */
  const kept = async () => {
    await tierKey().toBe(TIER_KEY);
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
  await stored(judge, packed.uuid, `${FLAGS}.size`).toBe(size);
  await stored(judge, packed.uuid, `${FLAGS}.grips`).toBe("versatile");
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets.melee.main`).toBe(held.id);

  // Confirmed: equipment's own is gone from the character and from the weapon.
  const second = await runStrip(judge);
  await second.prompt.locator('[data-action="ok"]').click();
  for (const win of second.windows) await shut(win);
  const after = await openSheet(judge, owner.uuid);
  await tab(after, "equipment");
  await expect(mainHand(after)).toHaveValue("", { timeout: STRIP_MS });
  await stored(judge, owner.uuid, `${FLAGS}.weaponSets`).toBe(null);
  for (const key of ["category", "size", "grips"]) await stored(judge, packed.uuid, `${FLAGS}.${key}`).toBe(null);

  // Everything else on the same documents stands and shows.
  await kept();
  await expect(inBox(after)).toBeVisible();
  await expect(after.locator('[data-action="cycleAc"]')).toHaveAttribute("data-tooltip", bare);
  await shut(after);
  const weaponAfter = await details(judge, packed);
  for (const key of ["ACKS-EQUIPMENT.props.weaponClass", "ACKS-EQUIPMENT.props.weaponSize"]) await expect(listOf(weaponAfter, key)).toHaveValue("auto");
  await expect(listOf(weaponAfter, "ACKS-EQUIPMENT.props.masterwork")).toHaveValue(TIER);
  await shut(weaponAfter);
  const boxAfter = await details(judge, box);
  await expect(boxAfter.locator(`input[name="${FLAGS}.container.refusal"]`)).toHaveValue(refusal);
  await shut(boxAfter);
});
