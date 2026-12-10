/**
 * The trap item sheet's views, on the Judge's seat. The level strip says each
 * level's state in words and moves with the level on screen; the pit's damage
 * line and the trigger band carry the world's imported figures with the page
 * each was read from. Every figure the import holds is read off the sheet
 * (its text, its placeholder and its tooltips) and never typed here; the
 * figures the tests type (a depth, a band) are the tests' own. Every document
 * here is the test's and is swept at its end.
 */
import { test, expect, live, label, openSheet, stored, blocked } from "../fixtures.mjs";

live(import.meta.url);

const T = (key, data) => label(`ACKS-FORMATION.traps.${key}`, data);
const LEVELS = 6;
const JOIN = " · ";

/** The pattern of a lang string with named slots filled by `fixed` or left open, so a figure the world holds is read, not typed. */
function shape(key, slots, fixed = {}) {
  const data = { ...fixed, ...Object.fromEntries(slots.map((slot) => [slot, `@${slot}@`])) };
  const body = label(key, data).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return slots.reduce((text, slot) => text.replace(`@${slot}@`, `(?<${slot}>.+?)`), body);
}

/** One level row as the trap's schema stores it, with `over` stated: the ledger reads back the whole row. */
const tier = (over = {}) => ({ text: "", resolution: "automatic", onSuccess: "half", saveKey: "", attackThrow: 0, damageFormula: "", pitDepthFeet: 0, spiked: false, radiusFeet: 0, rider: "", ...over });
const blank = tier();

/** The strip's step for a level in a state: the sheet says it in words, and the step on screen carries `aria-current`. */
const step = (win, state, level) => win.getByRole("list", { name: T("strip.label") }).getByRole("listitem").filter({ hasText: T(`strip.${state}`, { level }) });

/** The summary line under the strip. */
const summary = (win, level, filled) => win.getByText(T("strip.summary", { level, max: LEVELS, filled }), { exact: true });

test("the level strip says each level's state in words and follows the level on screen", { annotation: { type: "replaces", description: "test-trap-sheet-view" } }, async ({ judge, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  // A level counts as filled by its text, its damage formula, its attack throw or its pit depth; a trap always holds six rows.
  const rows = [tier({ text: "a line" }), blank, tier({ damageFormula: "2d6" }), tier({ attackThrow: 11 }), tier({ pitDepthFeet: 30 }), blank];
  const trap = await ledger.create("Item", { name: `Trap strip ${tag}`, type: "acks-extras.trap", system: { level: 3, levels: rows } });
  const win = await openSheet(judge, trap.uuid);

  await expect(step(win, "filled", 1)).toHaveCount(1);
  await expect(step(win, "blank", 2)).toHaveCount(1);
  await expect(step(win, "currentFilled", 3)).toHaveAttribute("aria-current", "step");
  await expect(step(win, "filled", 4)).toHaveCount(1);
  await expect(step(win, "filled", 5)).toHaveCount(1);
  await expect(step(win, "blank", 6)).toHaveCount(1);
  await expect(summary(win, 3, 4)).toBeVisible();

  // The level on screen is picked on the sheet: the blank row reads as blank and on screen, and the row the Judge fills turns filled.
  await win.locator('input[name="system.level"]').fill("2");
  await win.locator('input[name="system.level"]').blur();
  await stored(judge, trap.uuid, "system.level").toBe(2);
  await expect(step(win, "currentBlank", 2)).toHaveAttribute("aria-current", "step");
  await expect(step(win, "filled", 3)).toHaveCount(1);
  await expect(summary(win, 2, 4)).toBeVisible();
  await win.locator('textarea[name="system.levels.1.text"]').fill("a second line");
  await win.locator('textarea[name="system.levels.1.text"]').blur();
  await stored(judge, trap.uuid, "system.levels.1.text").toBe("a second line");
  await expect(step(win, "currentFilled", 2)).toHaveAttribute("aria-current", "step");
  await expect(summary(win, 2, 5)).toBeVisible();

  // A trap the Judge only named holds six empty rows and none is filled.
  const bare = await ledger.create("Item", { name: `Trap bare ${tag}`, type: "acks-extras.trap" });
  const empty = await openSheet(judge, bare.uuid);
  await expect(step(empty, "currentBlank", 1)).toHaveAttribute("aria-current", "step");
  await expect(summary(empty, 1, 0)).toBeVisible();
});

test("a pit's damage line carries the world's fall and spike dice with the page of each @corpus", { annotation: { type: "replaces", description: "test-trap-sheet-view" } }, async ({ judge, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  const depth = 10 + 5 * Math.floor(Math.random() * 8);
  const trap = await ledger.create("Item", { name: `Trap pit ${tag}`, type: "acks-extras.trap", system: { level: 1, levels: [tier({ pitDepthFeet: depth, spiked: true }), blank, blank, blank, blank, blank] } });
  const win = await openSheet(judge, trap.uuid);
  const line = win.locator("p[data-tooltip-text]").filter({ hasText: T("derivedDamage") });
  const tip = async () => (await line.getAttribute("data-tooltip-text")).split(JOIN);
  const refFall = label("ACKS-FORMATION.crossing.ref.jumping");
  const refSpikes = T("ref.spikes");

  // The depth is the Judge's own entry; the dice and their pages are the import's, and a part the world does not hold is its page reference alone.
  const parts = await tip();
  expect(parts[0]).toBe(`${label("ACKS-FORMATION.crossing.fallPart.depth")} ${depth}`);
  if (parts[1] === refFall) blocked("needs import: the fall table");
  if (parts.at(-1) === refSpikes) blocked("needs import: the pit spike figures");
  expect(parts).toHaveLength(3);
  const fall = new RegExp(`^${shape("ACKS-FORMATION.crossing.tip.fallDice", ["count", "faces", "feet"])} \\((?<page>.+)\\)$`, "u").exec(parts[1]);
  expect(fall, "the fall dice and the page they were read off").not.toBeNull();
  expect(fall.groups.page).not.toBe(refFall);
  const spikes = new RegExp(`^${shape("ACKS-FORMATION.traps.pit.spikes", ["count", "faces"])} \\((?<page>.+)\\)$`, "u").exec(parts[2]);
  expect(spikes, "the spike dice and the page they were read off").not.toBeNull();
  expect(spikes.groups.page).not.toBe(refSpikes);
  // The line's figure is the dice themselves.
  await expect(line).toHaveText(/\d/u);

  // An unspiked pit names no spikes, and keeps the fall's figure and page.
  await win.locator('input[name="system.levels.0.spiked"]').uncheck();
  await stored(judge, trap.uuid, "system.levels.0.spiked").toBe(false);
  await expect.poll(async () => (await tip()).length).toBe(2);
  expect((await tip())[1]).toBe(parts[1]);
});

test("the trigger band shows the typed figure over the import's, and the import's when blank @corpus", { annotation: { type: "replaces", description: "test-trap-sheet-view" } }, async ({ judge, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 8);
  const trap = await ledger.create("Item", { name: `Trap band ${tag}`, type: "acks-extras.trap" });
  const win = await openSheet(judge, trap.uuid);
  const field = win.locator('input[name="system.triggerOn"]');
  const line = win.locator("p[data-tooltip-text]").filter({ hasText: T("bandInForce") });
  const figure = line.locator("span");
  const ref = T("ref.trap");
  const typed = async (value) => {
    await field.fill(value);
    await field.blur();
  };

  // Blank: the band the import holds, read off the field's placeholder, with its page; nothing held is blank and the page reference alone.
  const imported = await field.getAttribute("placeholder");
  if (imported === "") {
    await expect(figure).toHaveText("");
    await expect(line).toHaveAttribute("data-tooltip-text", ref);
    blocked("needs import: the trap trigger band");
  }
  await expect(figure).toHaveText(imported);
  const read = new RegExp(`^${shape("ACKS-FORMATION.traps.band.imported", ["page"])}$`, "u").exec(await line.getAttribute("data-tooltip-text"));
  expect(read, "the band's tooltip names the page it was read off").not.toBeNull();

  // A figure typed on the trap is its own and names the imported one it stands over.
  const own = Number(imported) > 0 ? Number(imported) - 1 : Number(imported) + 1;
  await typed(String(own));
  await stored(judge, trap.uuid, "system.triggerOn").toBe(own);
  await expect(figure).toHaveText(String(own));
  const over = new RegExp(`^${shape("ACKS-FORMATION.traps.band.ownOver", ["page"], { band: imported })}$`, "u");
  await expect(line).toHaveAttribute("data-tooltip-text", over);

  // A typed 0 is a figure in force, and stays one.
  await typed("0");
  await stored(judge, trap.uuid, "system.triggerOn").toBe(0);
  await expect(figure).toHaveText("0");

  // Blanked again, it is stored as none and reads the import once more.
  await typed("");
  await stored(judge, trap.uuid, "system.triggerOn").toBe(null);
  await expect(figure).toHaveText(imported);
});
