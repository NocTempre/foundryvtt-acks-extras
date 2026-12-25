/**
 * The token status palette: the editor a Judge opens from the module's
 * settings menu, what it stores, and what a token's HUD then offers. The
 * editor is a Judge's alone (the menu is restricted); a player's settings hold
 * no such entry. What a seat sees is asserted (the editor's tiles, the HUD's
 * status tiles, the character sheet's Armor Class) and so is the stored
 * document (the setting, an actor's effects). The registry the HUD reads and
 * the system's own conditions and combat states are an oracle only: they
 * supply the figures, names and images a surface or a stored effect is
 * compared with, and are never what an assertion is about. A token's HUD is
 * opened by the pointer on a token of a scene the Judge views; toggling a tile
 * writes an effect on the token's actor. The arrangement is a world setting:
 * each test that moves it presses Reset and Save first and leaves the palette
 * at its defaults. Every document is the test's own and is swept at its end.
 */
import { test, expect, live, blocked, label, opens, shut, sidebarTab, stored, storedSetting, statusRegistry, tokenPoint, openSheet, tab, viewScene, dialog, tagOf } from "../fixtures.mjs";

live(import.meta.url);

const replaces = { annotation: { type: "replaces", description: "test-status-palette" } };
/** @typedef {{ id: string, _id: string, name: string, img: string, hud?: boolean, statuses?: string[], system?: { changes?: Record<string, unknown>[] } }} Status a status the world registers */
/** @typedef {{ registered: Status[], shipped: Status[] }} Registry */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const P = (key, data) => label(`ACKS-LIB.statusPalette.${key}`, data);
const MENU = 'button[data-key="acks-extras.statusPaletteEditor"]';
const AC = "system.ac.mod";
/** The HUD's status tiles: core's token HUD lists them in its effects palette, hidden until the palette button is pressed. */
const TILES = '[data-palette="effects"] img[data-action="effect"][data-status-id]';

const tileIn = (win, zone, id) => win.locator(`[data-zone="${zone}"] [data-status="${id}"]`);
const onTiles = (win) => win.locator('[data-zone="on"] [data-status]');
const offTiles = (win) => win.locator('[data-zone="off"] [data-status]');
const idsOf = async (tiles, attribute) => Promise.all((await tiles.all()).map((tile) => tile.getAttribute(attribute)));
const save = (win) => win.getByRole("button", { name: P("save"), exact: true });

/** Game Settings, then the module's palette editor from its menu: both windows, newest last. */
async function openEditor(page) {
  const settings = await opens((await sidebarTab(page, "settings")).locator('[data-app="configure"]'));
  await page.locator('nav [data-tab="acks-extras"]').first().click();
  return { win: await opens(page.locator(MENU)), settings };
}

/** Close what `openEditor` opened, the editor first. */
async function closeEditor({ win, settings }) {
  await shut(win);
  await shut(settings);
}

/** Press the tile's button for `action` (its `data-action`): the tile is hovered first, since its buttons show on hover. */
async function act(win, zone, id, action) {
  const tile = tileIn(win, zone, id);
  await tile.hover();
  await tile.locator(`[data-action="${action}"]`).click();
}

/** Reset to default and Save, so the palette is as it comes. */
async function plain(win) {
  await win.getByRole("button", { name: P("reset"), exact: true }).click();
  await save(win).click();
  await expect(save(win)).toBeDisabled();
}

/** The palette put at its defaults through a window of its own. */
async function defaults(page) {
  const editor = await openEditor(page);
  await plain(editor.win);
  await closeEditor(editor);
}

/**
 * A character with a token on a scene the Judge views.
 * @type {(judge: import("@playwright/test").Page, ledger: import("../guide.mjs").Seats["ledger"], tag: string) => Promise<{ actor: { id: string, uuid: string, name: string }, token: { id: string, uuid: string } }>}
 */
async function staged(judge, ledger, tag) {
  const name = `Palette hero ${tag}`;
  const actor = await ledger.create("Actor", { name, type: "character" });
  const scene = await ledger.create("Scene", { name: `Palette scene ${tag}`, width: 2000, height: 2000 });
  const token = await ledger.create("Token", { name, actorId: actor.id, x: 900, y: 900, actorLink: true }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  return { actor: { ...actor, name }, token };
}

/**
 * The token's HUD (core's `#token-hud`), opened with the pointer (a press selects the token, a right press opens its HUD) unless it is open already.
 * @type {(page: import("@playwright/test").Page, token: { id: string }) => Promise<import("@playwright/test").Locator>}
 */
async function openHud(page, token) {
  const hud = page.locator("#token-hud");
  if (!(await hud.isVisible())) {
    const at = await tokenPoint(page, token.id);
    await page.mouse.click(at.x, at.y);
    await page.mouse.click(at.x, at.y, { button: "right" });
  }
  await expect(hud).toBeVisible();
  await expect(hud.locator(TILES).first()).toBeAttached();
  return hud;
}

/** The HUD tile of status `id`. */
const hudTile = (hud, id) => hud.locator(`${TILES}[data-status-id="${id}"]`);

/** The ids the HUD lists, in its order. */
const hudIds = (hud) => idsOf(hud.locator(TILES), "data-status-id");

/** Press the HUD tile of status `id`, opening the effects palette first where its tiles are hidden. */
async function toggle(hud, id) {
  const tile = hudTile(hud, id);
  if (!(await tile.isVisible())) await hud.locator('[data-action="togglePalette"][data-palette="effects"]').click();
  await tile.click();
}

/**
 * The character sheet's Effects tab, opened and closed again, lists the effect named `name` (`present`) or does not. A token's status icon animates when
 * its effect is made or removed, and the canvas throws if the token it belongs to is changed or deleted before that ends: a test reads the sheet
 * after each press, as a user checks what the press did, before the next one.
 * @type {(page: import("@playwright/test").Page, actor: { uuid: string }, name: string, present: boolean) => Promise<void>}
 */
async function effectListed(page, actor, name, present) {
  const win = await openSheet(page, actor.uuid);
  await tab(win, "effects");
  const row = win.locator('[data-tab="effects"]').getByText(name, { exact: true });
  if (present) await expect(row.first()).toBeVisible();
  else await expect(row).toHaveCount(0);
  await shut(win);
}

const sumAc = (rows) => rows.filter((row) => row.key === AC).reduce((sum, row) => sum + Number(row.value), 0);

/**
 * The Armor Class the character's sheet shows, read from its Stats tab: the figure beside the "without the shield" caption, which is the whole Armor Class
 * of a character holding no shield. The sheet is opened for the read and closed again, so it never covers the HUD.
 * @type {(page: import("@playwright/test").Page, actor: { uuid: string }) => Promise<number>}
 */
async function armorClass(page, actor) {
  const win = await openSheet(page, actor.uuid);
  await tab(win, "stats");
  const caption = win.getByText(label("ACKS-CHARACTER.vitals.acArmour"), { exact: true });
  const figure = caption.locator("xpath=..").locator("[data-tooltip-text]");
  await expect(figure).toHaveText(/^\s*-?\d+\s*$/u);
  const value = Number(await figure.textContent());
  await shut(win);
  return value;
}

test("the editor opens from the module's settings menu for a Judge and not a player, and groups the palette by the source of each status", replaces, async ({ judge, player }) => {
  const prefs = await opens((await sidebarTab(player, "settings")).locator('[data-app="configure"]'));
  await expect(prefs.locator("nav [data-tab]").first()).toBeVisible();
  await expect(player.locator(MENU)).toHaveCount(0);
  await shut(prefs);

  const editor = await openEditor(judge);
  const { win } = editor;
  await expect(judge.locator(MENU)).toHaveCount(1);
  await expect(win.getByRole("heading", { name: P("title") })).toBeVisible();
  await plain(win);

  // The palette's count is its tiles; nothing is unsaved until a tile moves.
  const on = await idsOf(onTiles(win), "data-status");
  expect(on.length).toBeGreaterThan(3);
  await expect(win.getByRole("heading", { name: P("onLabel", { count: on.length }), level: 2 })).toBeVisible();
  await expect(win.getByText(P("unsaved"))).toHaveCount(0);

  // Off the palette by default: the combat tracker's marks the system keeps off the HUD, under their own group.
  const tracker = win.locator("section").filter({ has: judge.getByRole("heading", { name: P("source.system"), level: 3 }) });
  for (const id of ["done", "overnumbering"]) await expect(tracker.locator(`[data-status="${id}"]`)).toHaveCount(1);
  await expect(tracker.getByRole("button", { name: P("act.addAllOf", { source: P("source.system") }), exact: true })).toBeVisible();
  // On it by default: the marks the tracker uses, the module's own states and the conditions, each tile saying where it comes from.
  for (const id of ["readied", "delayed"]) await expect(tileIn(win, "on", id)).toHaveAttribute("data-tooltip-text", new RegExp(`\\(${P("source.system")}\\)$`, "u"));
  for (const source of ["state", "condition"]) await expect(win.locator(`[data-zone="on"] [data-tooltip-text$="(${P(`source.${source}`)})"]`).first()).toBeVisible();
  // A status is known once, and the ids earlier versions used are gone.
  for (const id of ["readied", "delayed", "done"]) await expect(win.locator(`[data-status="${id}"]`)).toHaveCount(1);
  for (const old of ["concentratingStationary", "covered", "coveredGreater"]) await expect(win.locator(`[data-status="${old}"]`)).toHaveCount(0);

  // A tile moved is unsaved, and Save is live only then.
  await expect(save(win)).toBeDisabled();
  await act(win, "on", on[1], "moveLater");
  await expect(win.getByText(P("unsaved"))).toBeVisible();
  await expect(save(win)).toBeEnabled();
  await plain(win);
  await closeEditor(editor);
});

test("a token's HUD lists the palette's statuses once each, the system's with its own image and name, and none that is off the palette", replaces, async ({ judge, ledger }) => {
  const { token } = await staged(judge, ledger, tagOf());
  const editor = await openEditor(judge);
  await plain(editor.win);
  const on = await idsOf(onTiles(editor.win), "data-status");
  const off = await idsOf(offTiles(editor.win), "data-status");
  await closeEditor(editor);
  expect(off.length, "some statuses are off the palette by default").toBeGreaterThan(0);

  const hud = await openHud(judge, token);
  const listed = await hudIds(hud);
  expect(new Set(listed).size, "a status is listed once").toBe(listed.length);
  expect([...listed].sort()).toEqual([...on].sort());
  for (const id of off) await expect(hudTile(hud, id), `${id} is off the palette`).toHaveCount(0);
  // Nothing is arranged, so the HUD lists by name.
  const names = (await idsOf(hud.locator(TILES), "data-tooltip-text")).filter(Boolean);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));

  // Each status the system ships, where the palette has it, shows the system's image and name.
  const registry = /** @type {Registry} */ (await statusRegistry(judge));
  const shipped = registry.shipped.filter((status) => on.includes(status.id));
  expect(shipped.length).toBeGreaterThan(0);
  for (const status of shipped) {
    await expect(hudTile(hud, status.id), `${status.id} shows the system's image`).toHaveAttribute("src", status.img);
    await expect(hudTile(hud, status.id), `${status.id} shows the system's name`).toHaveAttribute("data-tooltip-text", status.name);
  }
  // The engine's own dead mark is the module's, whichever way Foundry's list reads.
  if (on.includes("dead")) await expect(hudTile(hud, "dead")).toHaveAttribute("src", "icons/svg/skull.svg");
});

test("arranging tiles and pressing Save stores the order, and a token's HUD lists the palette in it without what was taken off", replaces, async ({ judge, ledger }) => {
  const { token } = await staged(judge, ledger, tagOf());
  const editor = await openEditor(judge);
  const { win } = editor;
  await plain(win);
  const start = await idsOf(onTiles(win), "data-status");
  if (start.length < 4) blocked("the palette holds too few statuses to arrange");
  const [first, second, third] = start;
  // The third moves two places earlier, the second is taken off, and the tracker's Done is put on at the end.
  await act(win, "on", third, "moveEarlier");
  await act(win, "on", third, "moveEarlier");
  await act(win, "on", second, "takeOff");
  await act(win, "off", "done", "putOn");
  const expected = [third, first, ...start.slice(3), "done"];
  expect(await idsOf(onTiles(win), "data-status")).toEqual(expected);
  await expect(tileIn(win, "off", second)).toHaveCount(1);
  await save(win).click();
  await expect(save(win)).toBeDisabled();
  await storedSetting(judge, "acks-extras", "statusPalette").toMatchObject({ layout: expected, off: [second] });
  await closeEditor(editor);

  // The HUD lists them in that order, and not the one taken off.
  const hud = await openHud(judge, token);
  expect(await hudIds(hud)).toEqual(expected);
  await expect(hudTile(hud, second)).toHaveCount(0);

  // Reset and Save put it back: Done is off the HUD again and the second status is listed.
  const again = await openEditor(judge);
  await plain(again.win);
  await closeEditor(again);
  const restored = await openHud(judge, token);
  await expect.poll(() => hudIds(restored)).toContain(second);
  await expect.poll(() => hudIds(restored)).not.toContain("done");
});

test("a status of the Judge's own is made in a dialog, refused an id that is reserved or taken, stored, offered by the HUD, and gone once deleted", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { actor, token } = await staged(judge, ledger, tag);
  const editor = await openEditor(judge);
  const { win } = editor;
  await plain(win);
  const before = await idsOf(onTiles(win), "data-status");
  const ask = async (name, id) => {
    await win.getByRole("button", { name: P("newStatus"), exact: true }).click();
    const form = dialog(judge, P("edit.newTitle"));
    await expect(form).toBeVisible();
    await form.locator('input[name="name"]').fill(name);
    await form.locator('input[name="id"]').fill(id);
    return form;
  };

  // An id Foundry's list answers to is refused with the question asked again; with the id emptied one is made from the name.
  const own = `Own mark ${tag}`;
  let form = await ask(own, "length");
  await form.locator('[data-action="ok"]').click();
  await expect(judge.getByText(P("edit.idError.reserved", { id: "length" }))).toBeVisible();
  // The question asked again opens while the answered one is still closing: act once one is left.
  form = dialog(judge, P("edit.newTitle"));
  await expect(form).toHaveCount(1);
  await expect(form.locator('input[name="name"]')).toHaveValue(own);
  await form.locator('input[name="id"]').fill("");
  await form.locator('[data-action="ok"]').click();
  await expect(form).toHaveCount(0);
  await expect(onTiles(win)).toHaveCount(before.length + 1);
  const [slug] = (await idsOf(onTiles(win), "data-status")).filter((id) => !before.includes(id));
  expect(slug).toMatch(/^[a-z][a-z0-9-]*$/u);
  expect(slug).toContain(tag);

  // An id another status holds is refused too; the status then takes an id of its own choosing.
  const twin = `Twin mark ${tag}`;
  const chosen = `second-${tag}`;
  form = await ask(twin, slug);
  await form.locator('[data-action="ok"]').click();
  await expect(judge.getByText(P("edit.idError.taken", { id: slug }))).toBeVisible();
  form = dialog(judge, P("edit.newTitle"));
  await expect(form).toHaveCount(1);
  await form.locator('input[name="id"]').fill(chosen);
  await form.locator('[data-action="ok"]').click();
  await expect(form).toHaveCount(0);
  await expect(tileIn(win, "on", chosen)).toHaveCount(1);
  await save(win).click();
  await expect(save(win)).toBeDisabled();
  await storedSetting(judge, "acks-extras", "statusPalette").toMatchObject({
    layout: [],
    custom: expect.arrayContaining([expect.objectContaining({ id: slug, name: own, img: expect.any(String) }), expect.objectContaining({ id: chosen, name: twin, img: expect.any(String) })]),
  });
  await closeEditor(editor);

  // Offered by the HUD under their own names, and toggled onto the token's actor as an effect naming it.
  const hud = await openHud(judge, token);
  expect(await hudIds(hud)).toEqual(expect.arrayContaining([slug, chosen]));
  await expect(hudTile(hud, slug)).toHaveAttribute("data-tooltip-text", own);
  await expect(hudTile(hud, chosen)).toHaveAttribute("data-tooltip-text", twin);
  await toggle(hud, slug);
  await stored(judge, actor.uuid, "effects").toMatchObject([{ name: own, statuses: [slug] }]);

  // Deleted: gone from the stored setting and off the HUD, while the effect already on the token stays.
  const again = await openEditor(judge);
  for (const [id, name] of [[slug, own], [chosen, twin]]) {
    await act(again.win, "on", id, "deleteStatus");
    await dialog(judge, P("delete", { name })).locator('[data-action="yes"]').click();
    await expect(tileIn(again.win, "on", id)).toHaveCount(0);
  }
  await save(again.win).click();
  await expect(save(again.win)).toBeDisabled();
  await storedSetting(judge, "acks-extras", "statusPalette").not.toMatchObject({ custom: expect.arrayContaining([expect.objectContaining({ id: slug })]) });
  await storedSetting(judge, "acks-extras", "statusPalette").not.toMatchObject({ custom: expect.arrayContaining([expect.objectContaining({ id: chosen })]) });
  await closeEditor(again);
  const gone = await openHud(judge, token);
  await expect.poll(() => hudIds(gone)).not.toEqual(expect.arrayContaining([slug]));
  await expect.poll(() => hudIds(gone)).not.toEqual(expect.arrayContaining([chosen]));
  await stored(judge, actor.uuid, "effects").toMatchObject([{ statuses: [slug] }]);
});

test("a status toggled from the HUD makes an effect holding the system's change rows, and a state that brings others holds its closure under its static id", replaces, async ({ judge, ledger }) => {
  const { actor, token } = await staged(judge, ledger, tagOf());
  await defaults(judge);
  const registry = /** @type {Registry} */ (await statusRegistry(judge));
  const shown = registry.registered.filter((s) => s.hud !== false);
  const plainOne = shown.find((s) => s.statuses === undefined && s.system?.changes?.length);
  const bringing = shown.find((s) => s.statuses?.length && s._id);
  if (!plainOne || !bringing) blocked("the system ships no condition with change rows, or no state that brings others");
  const rowsOf = (entry) => expect.arrayContaining((entry.system?.changes ?? []).map((row) => expect.objectContaining(row)));

  await toggle(await openHud(judge, token), plainOne.id);
  await stored(judge, actor.uuid, "effects").toMatchObject([{ statuses: [plainOne.id], system: { changes: rowsOf(plainOne) } }]);
  await effectListed(judge, actor, plainOne.name, true);
  await toggle(await openHud(judge, token), plainOne.id);
  await stored(judge, actor.uuid, "effects").toEqual([]);
  await effectListed(judge, actor, plainOne.name, false);

  await toggle(await openHud(judge, token), bringing.id);
  await stored(judge, actor.uuid, "effects").toMatchObject([{
    _id: bringing._id,
    statuses: expect.arrayContaining([bringing.id, ...bringing.statuses]),
    ...(bringing.system?.changes?.length ? { system: { changes: rowsOf(bringing) } } : {}),
  }]);
  await effectListed(judge, actor, bringing.name, true);
  await toggle(await openHud(judge, token), bringing.id);
  await stored(judge, actor.uuid, "effects").toEqual([]);
  await effectListed(judge, actor, bringing.name, false);
});

test("a condition set by hand and the same condition brought by a state counts its Armor Class change once on the character sheet", replaces, async ({ judge, ledger }) => {
  const { actor, token } = await staged(judge, ledger, tagOf());
  await defaults(judge);
  const registry = /** @type {Registry} */ (await statusRegistry(judge));
  const shown = new Map(registry.registered.filter((s) => s.hud !== false).map((s) => [s.id, s]));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let found = null;
  for (const state of shown.values()) {
    for (const id of state.statuses ?? []) {
      const hand = shown.get(id);
      const rows = hand?.system?.changes ?? [];
      if (hand && !hand._id && sumAc(rows) !== 0 && rows.every((row) => (state.system?.changes ?? []).some((merged) => same(merged, row)))) found ??= { state, hand };
    }
  }
  if (!found) blocked("no state brings a condition whose changes move Armor Class");
  const { state, hand } = found;
  const acRows = [...state.system.changes, ...hand.system.changes].filter((row) => row.key === AC);
  expect(acRows.every((row) => row.type === "add"), "the Armor Class rows add").toBe(true);

  const base = await armorClass(judge, actor);
  const hud = await openHud(judge, token);
  await toggle(hud, hand.id);
  await stored(judge, actor.uuid, "effects").toHaveLength(1);
  expect(await armorClass(judge, actor)).toBe(base + sumAc(hand.system.changes));
  // The state brings the same rows again: its own and the later copy of the hand's, so the hand's count once.
  await toggle(await openHud(judge, token), state.id);
  await stored(judge, actor.uuid, "effects").toHaveLength(2);
  expect(await armorClass(judge, actor)).toBe(base + sumAc(state.system.changes));
});
