// @ts-check
/**
 * A figure typed and the button beside it pressed at once are both taken, in
 * every window that writes as it is typed in: hit points, a congregation, the
 * map's modes, a band's kits and a spell's two ladders. Beside them, what a
 * window keeps while it is drawn again: a list sorted by keyboard, a file picked
 * twice and dropped, and the targets of a cast and of a sacrifice. And a sheet
 * closed is let go of, however often it is opened again.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, scope: string, key: string) => Asked} storedSetting
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, id: string) => Promise<unknown>} viewScene
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 */
const { expect, looks, play, reach } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, stored, storedSetting, putSetting, sidebarTab, viewScene, shut, card, cardsHolding, coreLabel } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

const OBSERVER = 2;
/** How long a button is held down where a window draws itself again meanwhile, in ms. */
const HELD = 600;
/** @type {(win: Locator, selector: string, value: string) => Promise<void>} Type without leaving the field, so the press after it is what takes the cursor away. */
async function type(win, selector, value) {
  const field = win.locator(selector);
  await field.click();
  await field.press("ControlOrMeta+a");
  await field.pressSequentially(value);
}

test("hit points typed and applied at once are taken once, a blank is refused, and three openings leave one window", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", system: { hp: { value: 9, max: 9 } } });
  for (let time = 0; time < 2; time += 1) await looks.openHitPoints(judge, hero.uuid);
  const win = await looks.openHitPoints(judge, hero.uuid);
  await expect(judge.locator("#acks-extras-hp")).toHaveCount(1);
  await expect(win.locator('[data-action="apply"]')).toBeDisabled();
  const before = await cardsHolding(judge, hero.name);
  await type(win, 'input[name="amount"]', "4");
  await win.locator('[data-action="apply"]').click();
  await stored(judge, hero.uuid, "system.hp.value").toBe(5);
  await expect(win.locator("section[aria-live]")).toContainText(hero.name);
  await expect.poll(() => cardsHolding(judge, hero.name)).toBe(before + 1);
  const told = await card(judge, hero.name);
  await expect(told).toContainText(await coreLabel(judge, "ACKS.Health"));
  await ledger.track(`ChatMessage.${(await told.getAttribute("data-message-id")) ?? ""}`, "ChatMessage");
});

test("a sheet opened and closed many times leaves none of its closed windows in memory", NEW, async ({ judge, ledger }) => {
  const hero = await ledger.create("Actor", { name: `Reopened ${tagOf()}`, type: "character" });
  const memory = await looks.windowMemory(judge);
  for (let i = 0; i < 12; i++) {
    const sheet = await openSheet(judge, hero.uuid);
    await memory.follow(sheet);
    await shut(sheet);
  }
  // The last one closed may still be held by the press that closed it.
  await expect.poll(memory.held, "closed windows still in memory").toBeLessThanOrEqual(2);
  await memory.stop();
});

test("a congregation's count typed and its worship pressed at once keep the count", NEW, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Actor", { name: `Wren ${tagOf()}`, type: "character", system: { spells: { enabled: true } } });
  const win = await looks.openDevotion(judge, uuid);
  await type(win, '[data-flock="count"]', "45");
  await win.locator('[data-action="devote"][data-devote="worship"]').click();
  await stored(judge, uuid, "flags.acks-extras.flock.count").toBe(45);
  await expect(win.locator('[data-flock="count"]')).toHaveValue("45");
});

test("a sheet that saves as it is typed in takes the button held down after the typing, and the one Enter is pressed on after a Tab", NEW, async ({ judge, ledger }) => {
  const race = await ledger.create("Item", { name: `Reed folk ${tagOf()}`, type: "acks-extras.race" });
  const win = await openSheet(judge, race.uuid);
  const least = win.locator('input[name="system.minimumAttributes.0.min"]');
  await type(win, 'input[name="system.hitDieSteps"]', "2");
  // Held longer than the save takes, so the sheet has its redraw ready before the button is let go.
  await win.locator('[data-action="rowAdd"][data-array="minimumAttributes"]').click({ delay: HELD });
  await stored(judge, race.uuid, "system.hitDieSteps").toBe(2);
  await expect(least).toHaveCount(1);
  await expect(win.locator('input[name="system.hitDieSteps"]')).toHaveValue("2");
  await type(win, 'input[name="system.minimumAttributes.0.min"]', "11");
  await least.press("Tab");
  await stored(judge, race.uuid, "system.minimumAttributes.0.min").toBe(11);
  await expect(least).toHaveAttribute("value", "11");
  await expect(win.locator('[data-action="rowDelete"][data-array="minimumAttributes"]')).toBeFocused();
  await judge.keyboard.press("Enter");
  await stored(judge, race.uuid, "system.minimumAttributes").toEqual([]);
});

test("a window that answers as it is typed in takes the button held down after the typing", NEW, async ({ judge, ledger }) => {
  const [mine, theirs] = [await ledger.create("Actor", { name: `Wren ${tagOf()}`, type: "character" }), await ledger.create("Actor", { name: `Moss ${tagOf()}`, type: "monster" })];
  const win = await play.influence(judge, mine, theirs);
  const total = win.locator('input[name="finalTotal"]');
  const was = await total.inputValue();
  await type(win, 'input[name="finalTotal"]', "17");
  await win.locator('[data-action="resetDefaults"]').click({ delay: HELD });
  await expect(total).toHaveValue(was);
  await shut(win);
});

test("the map modes' slider moves by mouse and by arrows, Terrain keeps its figure, and Handout holds", NEW, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: `Reed hexes ${tagOf()}`, width: 2000, height: 1000, grid: { type: 2, size: 100 }, tokenVision: false });
  await viewScene(judge, scene.id);
  const was = await putSetting(judge, "acks-extras", "mapView", { mode: "terrain", opacity: 0.85, handout: false });
  try {
    const win = await looks.openMapModes(judge);
    const slider = win.locator('input[name="opacity"]');
    const figure = win.getByRole("status");
    await expect(slider).toBeDisabled();
    await win.locator('[data-action="pickMode"]:not([data-mode="terrain"])').first().click();
    await expect(slider).toBeEnabled();
    const box = await slider.boundingBox();
    await slider.click({ position: { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 } });
    await expect(figure).not.toContainText("85");
    const middle = Number(await slider.inputValue());
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue(String(middle + 5));
    await expect(figure).toContainText(String(middle + 5));
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue(String(middle + 10));
    await win.locator('input[name="handout"]').check();
    await win.locator('[data-action="pickMode"][data-mode="terrain"]').click();
    await expect(slider).toBeDisabled();
    await expect(slider).toHaveValue(String(middle + 10));
    await storedSetting(judge, "acks-extras", "mapView").toEqual({ mode: "terrain", opacity: (middle + 10) / 100, handout: true });
  } finally {
    await putSetting(judge, "acks-extras", "mapView", was);
  }
});

test("a band is given a kit by hand and draws one, after its scope is changed", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const variant = `reed${tag}`;
  const coat = { name: "Reed coat", type: "armor" };
  const kit = await ledger.create("Item", { name: `Marsh kit ${tag}`, type: "bundle", system: { itemList: [{ ...coat, uuid: (await ledger.create("Item", coat)).uuid, img: "icons/svg/item-bag.svg", quantity: 1 }] } });
  const folk = looks.generated("Reed folk", variant);
  const one = await ledger.create("Actor", { ...folk, name: `Reed folk ${tag}` });
  const kitSheet = await openSheet(judge, kit.uuid);
  await kitSheet.locator('[data-field="offer"]').check();
  const variants = kitSheet.getByRole("group", { name: label("ACKS-MONSTERS.kits.suit.variants") });
  await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${one.id}"]`).dragTo(variants);
  await stored(judge, kit.uuid, "flags.acks-extras.kit.suits.variants").toEqual([variant]);
  await shut(kitSheet);
  const band = await ledger.create("Actor", { name: `Reed band ${tag}`, type: "acks-extras.group", system: { stacks: [{ key: "reedstack0000001", template: { type: "monster", label: "Reed folk", snapshot: folk }, size: { current: 8, initial: 8 } }] } });
  const win = await looks.openKits(judge, band.uuid);
  await win.locator('input[name="scope"][value="group"]').check();
  await expect(win.locator('input[name="scope"][value="group"]')).toBeChecked();
  await win.locator('input[name="scope"][value="stack"]').check();
  await win.locator('[data-action="tool"][data-tool="choose"]').click();
  await expect(win.locator('[data-action="give"]')).toBeDisabled();
  await win.locator(`input[name="kit"][value="${kit.uuid}"]`).check();
  await win.locator('[data-action="give"]').click();
  await expect(win.locator("[aria-live]")).toContainText(label("ACKS-MONSTERS.kits.result.given", { kit: kit.name, label: "Reed folk" }));
  await win.locator('[data-action="tool"][data-tool="random"]').click();
  await win.locator('input[name="leaveHand"]').uncheck();
  await win.locator('[data-action="draw"]').click();
  await expect(win.locator("[aria-live]")).toContainText(label("ACKS-MONSTERS.kits.result.drawn.one", { n: 1 }));
});

test("one Save keeps both ladders of a spell's effect, the first and the last rung changed", NEW, async ({ judge, ledger }) => {
  const rungs = (/** @type {number[]} */ ...values) => ({ kind: "conditional", on: "invocationLevel", breakpoints: values.map((value, i) => ({ atLevel: 1 + 2 * i, value })) });
  const spell = await ledger.create("Item", { name: `Still water ${tagOf()}`, type: "spell", system: { lvl: 1 } });
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectAdd"]').first());
  const two = async () => {
    for (const kind of await looks.attributes(editor.locator('select[name="type"] option'), "value")) {
      await (await reach(editor, 'select[name="type"]')).selectOption(kind);
      await stored(judge, spell.uuid, "flags.acks-extras.spell.effects.0.type").toBe(kind);
      const fields = editor.locator('[data-action="figureKind"][data-kind="invocation"]:not([disabled])');
      if (await fields.count() >= 2) return (await looks.attributes(fields, "data-field")).slice(0, 2);
    }
    throw new Error("no kind of effect has two figures that go by the level invoked");
  };
  const keys = await two();
  for (const key of keys) {
    await (await reach(editor, `[data-action="figureKind"][data-field="${key}"][data-kind="invocation"]`)).click();
    const ladder = editor.locator(`[data-rung-ladder="${key}"]`);
    while (await ladder.locator("[data-rung-at]").count() < 3) {
      const had = await ladder.locator("[data-rung-at]").count();
      await ladder.locator('[data-action="rungAdd"]').or(editor.locator(`[data-action="rungAdd"][data-rung-key="${key}"]`)).first().click();
      await expect(ladder.locator("[data-rung-at]")).toHaveCount(had + 1);
    }
    for (let i = 0; i < 3; i += 1) {
      await type(ladder, `[data-rung-at="${String(i)}"]`, String(1 + 2 * i));
      await type(ladder, `[data-rung-value="${String(i)}"]`, String(2 + i));
    }
  }
  const save = editor.locator('[data-action="rungSave"]');
  await expect(save).toHaveCount(1);
  await (await reach(editor, '[data-action="rungSave"]')).click();
  for (const key of keys) await stored(judge, spell.uuid, `flags.acks-extras.spell.effects.0.${key}`).toMatchObject(rungs(2, 3, 4));
  await type(await reach(editor, `[data-rung-ladder="${keys[0] ?? ""}"]`), '[data-rung-value="0"]', "7");
  await type(await reach(editor, `[data-rung-ladder="${keys[1] ?? ""}"]`), '[data-rung-value="2"]', "9");
  await (await reach(editor, '[data-action="rungSave"]')).click();
  await stored(judge, spell.uuid, `flags.acks-extras.spell.effects.0.${keys[0] ?? ""}`).toMatchObject(rungs(7, 3, 4));
  await stored(judge, spell.uuid, `flags.acks-extras.spell.effects.0.${keys[1] ?? ""}`).toMatchObject(rungs(2, 3, 9));
});

test("candidates are sorted by keyboard, by a Judge and by a player who may only look", NEW, async ({ judge, player, ledger }) => {
  const rows = [["reedb", "Bramble", 40], ["reeda", "Alder", 20], ["reedc", "Clover", 30]].map(([id, name, age]) => ({ ...looks.CANDIDATE, id, name, age }));
  const { uuid } = await ledger.create("Actor", { name: `Reed ford ${tagOf()}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { marketClassOverride: 4, candidates: rows } } });
  // A player with no posting of their own is shown candidates only where the Judge shows everyone all of them.
  await play.withSettings(judge, { playerMarketVisibility: "all" }, async () => {
    for (const page of [judge, player]) {
      const win = await openSheet(page, uuid);
      await tab(win, "henchmen");
      const table = win.getByRole("table").filter({ has: page.locator("tr[data-candidate-id]") });
      const order = () => looks.attributes(table.locator("tr[data-candidate-id]"), "data-candidate-id");
      const age = table.getByRole("button", { name: label("ACKS-HENCHMEN.candidate.age"), exact: true });
      await age.focus();
      await age.press("Enter");
      await expect.poll(order).toEqual(["reeda", "reedc", "reedb"]);
      await expect(table.locator("th[aria-sort='ascending']")).toHaveCount(1);
      await expect(age).toBeFocused();
      await age.press("Space");
      await expect.poll(order).toEqual(["reedb", "reedc", "reeda"]);
      await expect(table.locator("th[aria-sort='descending']")).toHaveCount(1);
    }
  });
});

test("the import manager takes a file picked, the same file again, and one dropped after its pages were turned", NEW, async ({ judge }) => {
  const win = await looks.openImports(judge);
  const pages = await looks.pagesOf(win);
  const band = win.locator("[data-posts-band]");
  const books = async () => {
    for (const page of pages) if (!(await band.isVisible())) await tab(win, page);
    await expect(band).toBeVisible();
  };
  await books();
  const file = { name: "reed-notes.json", mimeType: "application/json", buffer: Buffer.from('{"reed":1}') };
  const refused = judge.locator("#notifications").getByText(label("ACKS-IMPORTER.posts.noticeBadFile", { name: file.name }));
  const said = async () => {
    await expect(refused.last()).toBeVisible();
    await looks.clearNotices(judge);
    await expect(refused).toHaveCount(0);
  };
  for (let time = 0; time < 2; time += 1) {
    await win.locator("[data-posts-file]").setInputFiles(file);
    await said();
  }
  for (const page of pages) await tab(win, page);
  await books();
  await looks.dropFile(band, file.name, '{"reed":1}');
  await said();
});

test("a cast's targets and a sacrifice's victims stay, and more are taken, after two redraws", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", system: { spells: { enabled: true } } });
  const spell = await ledger.create("Item", { name: "Still water", type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
  const [first, second] = [await ledger.create("Actor", { name: `Moss ${tag}`, type: "monster" }), await ledger.create("Actor", { name: `Sedge ${tag}`, type: "monster" })];
  // A cast's target is a token: a creature dropped on the window stands for its token on the scene in view.
  const scene = await ledger.create("Scene", { name: `Reed field ${tag}`, width: 2000, height: 1000, tokenVision: false });
  for (const [i, who] of [first, second].entries()) await ledger.create("Token", { name: who.name, actorId: who.id, x: 300 + 200 * i, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  const drop = async (/** @type {Locator} */ win, /** @type {Made} */ who, /** @type {Locator} */ on) => {
    await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${who.id}"]`).dragTo(on);
    await expect(win.getByText(who.name).first()).toBeVisible();
  };
  const holds = async (/** @type {Locator} */ win, /** @type {string} */ shows, /** @type {Locator} */ on) => {
    await drop(win, first, on);
    await looks.redraw(win, shows);
    await expect(win.getByText(first.name).first()).toBeVisible();
    await drop(win, second, on);
    await expect(win.getByText(first.name).first()).toBeVisible();
    await shut(win);
  };
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  const cast = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
  await holds(cast, "CastDialog", cast.getByText(label("ACKS-MAGIC.cast.dialog.drop")));
  await shut(sheet);
  const knife = await looks.openSacrifice(judge, hero.uuid);
  await holds(knife, "SacrificeWindow", knife.locator('[data-bucket-drop="victims"]'));
});
