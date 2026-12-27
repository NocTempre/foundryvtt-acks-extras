/**
 * The Battlemap group on the Judge's scene controls and the travel system a
 * map declares on its navigation card. A capture tool arms the setup window and
 * a press on the group's own button, after a visit to another control, rests the
 * group at its off tool; the Country brush is drawn off, with its reason, on a
 * scene with no hex grid, opens its palette clear of the middle of the map, and closing the palette puts the
 * group back at rest; a grid change on the scene in view redraws the tools and
 * moves an open setup window's family, parity and units. Each scene card in the
 * navigation bar carries one icon for a Judge (none on a level row), a click on
 * it picks the declared system and a right click clears it, the record's other
 * fields survive, the setup window's select follows, and a press on the icon
 * never views its scene. A player's seat has neither the group nor an icon.
 * Every scene is the test's own and is swept at its end.
 */
import { test, expect, live, label, openSheet, shut, stored, tab, viewScene, tagOf, redrawn } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
/** Foundry's grid types for flat-topped hexes in odd and in even columns (`CONST.GRID_TYPES`). */
const [HEX_ODD_COLUMNS, HEX_EVEN_COLUMNS] = [4, 5];
const FLAG = "flags.acks-extras.battlemap";
const SYSTEMS = ["delve", "journey", "settlement"];
const MODES = ["square", "corners", "scale", "eraser"];
/** @type {(key: string, data?: Record<string, string>) => string} */
const B = (key, data) => label(`ACKS-BATTLEMAP.${key}`, data);

/** A control button of the scene controls, the Battlemap group's among them. */
const control = (page, name) => page.locator(`button[data-action="control"][data-control="${name}"]`);
const group = (page) => control(page, "acksBattlemap");
/** A tool button of the control that is open. */
const tool = (page, name) => page.locator(`button[data-action="tool"][data-tool="${name}"]`);
const assistant = (page) => page.locator('[id="acks-extras-battlemap"]');
const palette = (page) => page.locator('[id="acks-extras-terrain-palette"]');
/** @type {(page: import("@playwright/test").Page) => import("@playwright/test").Locator} */
const mapModes = (page) => page.locator('[id="acks-extras-map-modes"]');
/** The setup window's stop button, there only while a capture mode is armed. */
const armedRow = (win) => win.locator('[data-action="disarm"]');
const isOn = (button, on = true) => expect(button).toHaveAttribute("aria-pressed", String(on));

/** Leave for another control and press the group's button, as a Judge returns to it; the setup window opens. */
async function reenter(page) {
  await control(page, "walls").click();
  await isOn(control(page, "walls"));
  await group(page).click();
  await isOn(group(page));
}

/** Drag a window clear of the navigation bar by its header. */
async function park(win) {
  const bar = await win.locator("header").first().boundingBox();
  const [x, y] = [bar.x + bar.width / 2, bar.y + bar.height / 2];
  const { mouse } = win.page();
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + 520, y + 40, { steps: 12 });
  await mouse.up();
}

/** What the navigation bar shows of `scene`: its card (a level row shares the scene's id and is left out) and the icon on it. */
const card = (page, scene) => page.locator(`#scene-navigation [data-scene-id="${scene.id}"][data-action="viewScene"]`);
const icon = (page, scene) => card(page, scene).locator("button[data-system]");
/** The face an icon speaks for a declared system, or for none. */
const face = (key) => B("nav.face", { system: key === "none" ? B("nav.none") : B(`system.${key}`) });
/** The picker's entry for `system` (a system key, or "none" for the clearing entry). */
const entry = (page, system) => page.locator("#context-menu li").filter({ hasText: system === "none" ? B("setup.systemNone") : B(`system.${system}`) });

/** Open the card's icon and press one entry of the picker. */
async function pick(page, scene, system) {
  await icon(page, scene).click();
  await entry(page, system).click();
}

/** A card that sits among the inactive scenes shows once the bar is expanded. */
async function expanded(page, scene) {
  if (!(await card(page, scene).isVisible())) await page.locator('[data-action="toggleExpand"]').click();
  await expect(card(page, scene)).toBeVisible();
}

/** @type {(ledger: {create: (kind: string, data: object) => Promise<{id: string, uuid: string}>}, name: string, data?: object) => Promise<{id: string, uuid: string}>} */
const makeScene = (ledger, name, data = {}) => ledger.create("Scene", { name: `${name} ${tagOf()}`, navigation: true, ownership: { default: OBSERVER }, ...data });

test("each capture tool arms the setup window and a press on the group's button after another control arms nothing", { annotation: { type: "replaces", description: "test-battlemap-controls" } }, async ({ judge, ledger }) => {
  const map = await makeScene(ledger, "Battlemap controls");
  await viewScene(judge, map.id);
  await reenter(judge);
  const win = assistant(judge);
  await expect(win).toBeVisible();

  // The group is entered at rest.
  await isOn(tool(judge, "off"));
  await expect(armedRow(win)).toHaveCount(0);

  for (const mode of MODES) {
    // A press on the tool arms it, and opens no brush palette.
    await tool(judge, mode).click();
    await isOn(tool(judge, mode));
    await expect(armedRow(win)).toBeVisible();
    await expect(palette(judge)).toHaveCount(0);

    // The resting tool disarms.
    await tool(judge, "off").click();
    await isOn(tool(judge, "off"));
    await expect(armedRow(win)).toHaveCount(0);

    // Leaving the group disarms; coming back to it re-activates the tool last used there and arms nothing.
    await tool(judge, mode).click();
    await expect(armedRow(win)).toBeVisible();
    await control(judge, "walls").click();
    await expect(armedRow(win)).toHaveCount(0);
    await group(judge).click();
    await isOn(tool(judge, "off"));
    await isOn(tool(judge, mode), false);
    await expect(armedRow(win)).toHaveCount(0);
  }
});

test("the Country brush is off on a scene with no hex grid, and on a hex scene it opens its palette whose close puts the group at rest", { annotation: { type: "replaces", description: "test-battlemap-controls" } }, async ({ judge, ledger }) => {
  const flat = await makeScene(ledger, "Brush flat");
  const hex = await makeScene(ledger, "Brush hex", { grid: { type: HEX_ODD_COLUMNS } });
  const brush = tool(judge, "terrain");
  const hint = palette(judge).getByText(B("terrain.disarmedHint"));

  // Drawn off with its reason, which is also its tooltip.
  await viewScene(judge, flat.id);
  await reenter(judge);
  await expect(brush).toBeDisabled();
  await expect(brush).toHaveAttribute("aria-disabled", "true");
  await expect(brush).toHaveAttribute("aria-description", B("terrain.hexOnly"));
  await expect(judge.locator("li").filter({ has: judge.locator('button[data-tool="terrain"]') })).toHaveAttribute("data-tooltip-text", B("terrain.hexOnly"));

  // A hex scene turns it back on, with no reason left.
  await viewScene(judge, hex.id);
  await reenter(judge);
  await expect(brush).toBeEnabled();
  await expect(brush).not.toHaveAttribute("aria-disabled");
  await expect(brush).not.toHaveAttribute("aria-description");

  // The tool arms the brush and opens the palette.
  await brush.click();
  await expect(palette(judge)).toBeVisible();
  await isOn(brush);
  await expect(hint).toHaveCount(0);

  // The middle of the map stays free of Map setup, of the palette and of the map modes a layer opens beside them: a press there paints.
  await expect(assistant(judge)).toBeVisible();
  await palette(judge).locator('[data-action="pickLayer"][data-layer="territory"]').click();
  await palette(judge).locator('[data-action="pickBrush"][data-brush="borderlands"]').click();
  await expect(mapModes(judge)).toBeVisible();
  const { width, height } = judge.viewportSize();
  await judge.mouse.click(width / 2, height / 2);
  await stored(judge, hex.uuid, "regions.0.flags.acks-extras.territory").toBe("borderlands");
  await shut(mapModes(judge));
  await palette(judge).locator('[data-action="pickLayer"][data-layer="terrain"]').click();

  // Escape puts the brush down and the group at rest, and leaves the palette open; a swatch arms it again.
  await judge.keyboard.press("Escape");
  await expect(hint).toBeVisible();
  await isOn(tool(judge, "off"));
  await isOn(brush, false);
  await palette(judge).locator('[data-action="pickBrush"][data-brush="erase"]').click();
  await expect(hint).toHaveCount(0);
  await shut(palette(judge));
  await isOn(tool(judge, "off"));

  // Another tool of the group puts the brush down, and the palette's close then leaves that tool as it is.
  await brush.click();
  await expect(palette(judge)).toBeVisible();
  await tool(judge, "square").click();
  await expect(hint).toBeVisible();
  await shut(palette(judge));
  await isOn(tool(judge, "square"));
  await tool(judge, "off").click();

  // A palette closed after the Judge went to another control leaves that control current.
  await brush.click();
  await expect(palette(judge)).toBeVisible();
  await control(judge, "walls").click();
  await shut(palette(judge));
  await isOn(control(judge, "walls"));
  await isOn(group(judge), false);

  // Back in the group the remembered brush tool arms nothing and opens no palette.
  await group(judge).click();
  await isOn(tool(judge, "off"));
  await expect(palette(judge)).toHaveCount(0);

  // A palette closed over the toolbar's brush puts the group back at rest.
  await brush.click();
  await expect(palette(judge)).toBeVisible();
  await shut(palette(judge));
  await isOn(tool(judge, "off"));
  await isOn(brush, false);
});

test("a grid change on the scene in view redraws the tools and moves the open setup window's family, parity and units", { annotation: [{ type: "replaces", description: "test-battlemap-controls" }, { type: "replaces", description: "test-battlemap-scene-nav" }] }, async ({ judge, ledger }) => {
  const map = await makeScene(ledger, "Battlemap grid");
  await viewScene(judge, map.id);
  await reenter(judge);
  const win = assistant(judge);
  await park(win);
  await expect(win.locator('select[name="gridFamily"]')).toHaveValue("square");
  await expect(tool(judge, "terrain")).toBeDisabled();

  /**
   * Scene configuration's Grid tab: set the grid type and, where given, the
   * units, and save; answered once core's redraw for the grid is done, so the
   * sweep never deletes the scene under a draw.
   */
  const configure = async (type, units) => {
    const sheet = await openSheet(judge, map.uuid);
    await tab(sheet, "grid");
    await sheet.locator('select[name="grid.type"]').selectOption(String(type));
    if (units) await sheet.locator('input[name="grid.units"]').fill(units);
    await redrawn(judge, async () => {
      await sheet.locator('button[type="submit"]').click();
      await expect(sheet).toHaveCount(0);
    });
  };

  await configure(HEX_ODD_COLUMNS, "mi");
  await expect(win.locator('select[name="gridFamily"]')).toHaveValue("hexCols");
  await expect(win.locator('select[name="units"]')).toHaveValue("mi");
  await expect(win.locator('input[name="hexEven"]')).not.toBeChecked();
  // The canvas redraws with the grid; the Judge is back in the group where core left it, or returns.
  if ((await group(judge).getAttribute("aria-pressed")) !== "true") await group(judge).click();
  await expect(tool(judge, "terrain")).toBeEnabled();

  await configure(HEX_EVEN_COLUMNS);
  await expect(win.locator('input[name="hexEven"]')).toBeChecked();
  await expect(win.locator('select[name="gridFamily"]')).toHaveValue("hexCols");
});

test("a card's icon declares the map's system from its picker, a right click clears it, and the record's other fields and the setup window follow", { annotation: { type: "replaces", description: "test-battlemap-scene-nav" } }, async ({ judge, ledger }) => {
  const viewed = await makeScene(ledger, "Nav viewed");
  const other = await makeScene(ledger, "Nav other");
  await viewScene(judge, viewed.id);

  // The Scene configuration's own checkbox writes the record's autoScale; the picker must leave it be.
  const sheet = await openSheet(judge, viewed.uuid);
  await sheet.locator(`input[name="${FLAG}.autoScale"]`).check();
  await sheet.locator('button[type="submit"]').click();
  await stored(judge, viewed.uuid, `${FLAG}.autoScale`).toBe(true);

  await reenter(judge);
  const win = assistant(judge);
  await park(win);

  // A map that declares nothing says so and offers nothing to clear.
  await expect(icon(judge, viewed)).toHaveAttribute("data-system", "none");
  await expect(icon(judge, viewed)).toHaveAttribute("aria-label", face("none"));
  await expect(icon(judge, viewed)).toHaveAttribute("aria-haspopup", "menu");
  await expect(icon(judge, viewed)).not.toHaveAttribute("title");
  await icon(judge, viewed).click();
  for (const system of SYSTEMS) await expect(entry(judge, system)).toHaveCount(1);
  await expect(entry(judge, "none")).toHaveCount(0);
  await entry(judge, "delve").click();

  let before = null;
  for (const system of SYSTEMS) {
    if (before) {
      // The navigation redraws after a write and a redraw closes an open picker: press again until one stays.
      await expect(async () => {
        await icon(judge, viewed).click();
        await expect(entry(judge, before)).toHaveClass(/scene-system-current/u, { timeout: 2000 });
        await expect(entry(judge, "none")).toHaveCount(1, { timeout: 2000 });
      }).toPass();
      await entry(judge, system).click();
    }
    before = system;
    await stored(judge, viewed.uuid, `${FLAG}.mapSystem`).toBe(system);
    await stored(judge, viewed.uuid, `${FLAG}.autoScale`).toBe(true);
    // The card is redrawn with one icon, and the open setup window follows without a render of the scene.
    await expect(icon(judge, viewed)).toHaveCount(1);
    await expect(icon(judge, viewed)).toHaveAttribute("data-system", system);
    await expect(icon(judge, viewed)).toHaveAttribute("aria-label", face(system));
    await expect(win.locator('select[name="mapSystem"]')).toHaveValue(system);
  }

  // The icon's tooltip says what a click and a right click do.
  await icon(judge, viewed).hover();
  await expect(judge.getByRole("tooltip")).toContainText(B("nav.tip.settlement"));

  // A right click clears, with no scene menu from the card under it.
  await icon(judge, viewed).click({ button: "right" });
  await stored(judge, viewed.uuid, `${FLAG}.mapSystem`).toBe(null);
  await stored(judge, viewed.uuid, `${FLAG}.autoScale`).toBe(true);
  await expect(icon(judge, viewed)).toHaveAttribute("data-system", "none");
  await expect(win.locator('select[name="mapSystem"]')).toHaveValue("");
  await expect(judge.locator("#context-menu")).toHaveCount(0);

  // A scene among the inactive ones is declared from its own card, and the press views nothing.
  await expanded(judge, other);
  await pick(judge, other, "journey");
  await stored(judge, other.uuid, `${FLAG}.mapSystem`).toBe("journey");
  await expect(icon(judge, other)).toHaveAttribute("data-system", "journey");
  await expect(judge.locator(`#scene-navigation-viewed [data-scene-id="${viewed.id}"][data-action="viewScene"]`)).toHaveCount(1);
  await expect(judge.locator(`#scene-navigation-inactive [data-scene-id="${other.id}"]`)).toHaveCount(1);
});

test("a level row of the viewed scene carries no icon, and the scene's card carries one", { annotation: { type: "replaces", description: "test-battlemap-scene-nav" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const stacked = await makeScene(ledger, "Nav levels", {
    levels: [
      { name: `Lower ${tag}`, elevation: { bottom: 0, top: 10 } },
      { name: `Upper ${tag}`, elevation: { bottom: 10, top: 20 } },
    ],
  });
  await viewScene(judge, stacked.id);
  await expect(judge.locator('#scene-navigation-levels [data-action="viewLevel"]')).toHaveCount(2);
  await expect(judge.locator("#scene-navigation-levels button[data-system]")).toHaveCount(0);
  await expect(icon(judge, stacked)).toHaveCount(1);
});

test("a player's seat has no Battlemap group and no icon on a declared scene's card", { annotation: [{ type: "replaces", description: "test-battlemap-controls" }, { type: "replaces", description: "test-battlemap-scene-nav" }] }, async ({ judge, player, ledger }) => {
  const map = await makeScene(ledger, "Nav seats");
  await viewScene(judge, map.id);
  await pick(judge, map, "delve");
  await stored(judge, map.uuid, `${FLAG}.mapSystem`).toBe("delve");

  // The Judge sees the icon and the group.
  await expect(icon(judge, map)).toBeVisible();
  await expect(group(judge)).toBeVisible();

  // The player sees the card, and neither the icon nor the group among controls that are there.
  await expanded(player, map);
  await expect(icon(player, map)).toHaveCount(0);
  await expect(player.locator('button[data-action="control"]').first()).toBeVisible();
  await expect(group(player)).toHaveCount(0);
});
