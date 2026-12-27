// @ts-check
/**
 * The door window and the door types it holds: a type picked from the socket's
 * list, dropped, refused and taken off; how many may help at each; a door found
 * standing open; the type's own sheet and picture; a door an older world left
 * with a kind and no type; what a player may choose at a door; and the types the
 * imports file, once each, with a hand's edits kept.
 */
import { test, expect, live, play } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, OBSERVER, blocked, board, faces, field, fillSocket, importDoors, indexRows, label, olderDoor, openSheet, opens, party, person, picture, posts, put, refusedWrite,
  rollOnce, select, settingsMenus, shut, sidebarTab, stored, tab, tagOf, throughBoard, told, wholeOf,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: door types and the door window" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const D = (key, data) => label(`ACKS-FORMATION.doors.${key}`, data);
const DOOR = "acks-extras.door";
const LOCKED = 2;
const PICTURE = "icons/svg/door-steel.svg";

/** @type {(ledger: Ledger, name: string, system?: object) => Promise<Made>} */
const doorType = (ledger, name, system = {}) => ledger.create("Item", { name, type: DOOR, system });

/** @type {(judge: Page, ledger: Ledger, names: string[], door?: object) => Promise<{ win: Locator, wall: Made, people: Made[], group: Made & { sheet: Locator } }>} A party beside a stuck door, the first of them selected and the door's window open. */
async function atDoor(judge, ledger, names, door = {}) {
  const people = [];
  for (const name of names) people.push(await person(ledger, name));
  const group = await party(judge, ledger, `${names[0]} party`, people);
  const { scene, tokens } = await field(judge, ledger, `${names[0]} hall`, people.map((actor, at) => ({ actor, column: 7, row: 3 + at, side: FRIENDLY })));
  const wall = await ledger.create("Wall", { c: [900, 300, 900, 500], door: 1, ds: 0, ...door }, { parent: scene.uuid });
  await select(judge, "walls", wall.id);
  const win = await opens(judge.locator('button[data-tool="acksDoor"]'));
  await select(judge, "tokens", tokens[0]?.id ?? "");
  await expect(win.locator('[data-action="bash"]')).toBeEnabled();
  return { win, wall, people, group };
}
const socketOf = (/** @type {Locator} */ win) => win.locator('[data-bucket="doorType"]');

test("the type's socket lists the world's door types, takes a dropped one, refuses anything else and lets go", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [slab, gate, club] = [await doorType(ledger, `Moss slab ${tag}`), await doorType(ledger, `Moss gate ${tag}`), await ledger.create("Item", { name: `Reed club ${tag}`, type: "weapon" })];
  const { win, wall } = await atDoor(judge, ledger, [`Reed porter ${tag}`]);
  await expect(socketOf(win)).toBeVisible();
  const list = await opens(socketOf(win).locator('[data-action="socketList"]'));
  for (const made of [slab, gate]) await expect(list.locator(`input[name="choice"][value="${made.uuid}"]`)).toHaveCount(1);
  await expect(list.locator(`input[name="choice"][value="${club.uuid}"]`)).toHaveCount(0);
  await shut(list);
  await fillSocket(socketOf(win), slab.uuid);
  await stored(judge, wall.uuid, "flags.acks-extras.door.type").toBe(slab.uuid);
  await expect(socketOf(win)).toContainText(slab.name);

  const items = await sidebarTab(judge, "items");
  await items.locator(`[data-entry-id="${gate.id}"]`).dragTo(socketOf(win));
  await stored(judge, wall.uuid, "flags.acks-extras.door.type").toBe(gate.uuid);
  await items.locator(`[data-entry-id="${club.id}"]`).dragTo(socketOf(win));
  await expect(told(judge, D("typeRefused"))).toBeVisible();
  await stored(judge, wall.uuid, "flags.acks-extras.door.type").toBe(gate.uuid);
  await socketOf(win).locator('[data-action="socketClear"]').click();
  await expect(socketOf(win)).not.toContainText(gate.name);
});

test("as many may help as the door's type says, for one leaf and for two, and the rest are greyed out", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = ["heaver", "second", "third", "fourth", "fifth"].map((name) => `Reed ${name} ${tag}`);
  const { win } = await atDoor(judge, ledger, people);
  const helpers = win.locator('input[name^="helpers."]');
  await expect(helpers).toHaveCount(4);
  for (const [name, system, double, most] of /** @type {[string, object, boolean, number][]} */ ([
    ["slab", { helpers: { single: 3, double: 3 }, helpersAdd: true }, false, 3], ["bronze", { helpers: { single: 1, double: 2 } }, false, 1], ["bronze leaves", { helpers: { single: 1, double: 2 } }, true, 2], ["cedar", { helpers: { single: 0, double: 0 } }, false, 0],
  ])) {
    await test.step(name, async () => {
      const type = await doorType(ledger, `Moss ${name} ${tag}`, system);
      await fillSocket(socketOf(win), type.uuid);
      await win.locator('input[name="double"]').setChecked(double);
      for (const box of await helpers.all()) await box.setChecked(false);
      for (const box of (await helpers.all()).slice(0, most)) await box.check();
      await expect(win.locator('input[name^="helpers."]:checked')).toHaveCount(most);
      await expect(win.locator('input[name^="helpers."]:disabled')).toHaveCount(4 - most);
      if (most === 0) await expect(win.getByText(D("helpersNone"))).toBeVisible();
      for (const box of await helpers.all()) await box.setChecked(false);
    });
  }
});

test("a bash and a stands-open throw have their boards; a door found open opens, and a locked one is offered no such throw", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const type = await doorType(ledger, `Moss bronze ${tag}`, { openChance: 40 });
  const { win, wall } = await atDoor(judge, ledger, [`Reed opener ${tag}`]);
  await fillSocket(socketOf(win), type.uuid);
  const again = () => put(judge, wall.uuid, { ds: 0 });
  await throughBoard(judge, () => win.locator('[data-action="bash"]'), { text: D("bashFlavor"), again });
  await again();
  const open = win.locator('[data-action="standsOpen"]');
  for (const [face, line, state] of /** @type {[number, string, number][]} */ ([[90, "foundShut", 0], [10, "foundOpen", 1]])) {
    const chance = await board(open);
    await faces(judge, [[face, 100]]);
    const said = D(line, { name: type.name, total: face, target: 40 });
    await posts(judge, said, () => rollOnce(chance));
    await stored(judge, wall.uuid, "ds").toBe(state);
  }
  await put(judge, wall.uuid, { ds: LOCKED });
  await expect(open).toHaveCount(0);
});

test("a door an older world left with a kind still shows it in the socket", NEW, async ({ judge, ledger }) => {
  const { win } = await atDoor(judge, ledger, [`Reed elder ${tagOf()}`], olderDoor("bronze"));
  // The row's own words come from the imported grid; its stored kind stands in with none.
  await expect(socketOf(win).locator('[data-action="socketClear"]')).toBeVisible();
});

test("a door type's sheet edits every field and its picture, which then fills the frame in the door's window", NEW, async ({ judge, ledger }, info) => {
  const tag = tagOf();
  const type = await doorType(ledger, `Moss panel ${tag}`);
  const sheet = await openSheet(judge, type.uuid);
  for (const [name, value] of /** @type {[string, number | string][]} */ ([["openChance", 35], ["forceMod", -3], ["helpers.single", 2], ["helpers.double", 4], ["batter.count", 5], ["batter.tool", "a reed mallet"]])) {
    const box = sheet.locator(`[name="system.${name}"]`);
    await box.fill(String(value));
    await box.press("Tab");
    await stored(judge, type.uuid, `system.${name}`).toBe(value);
  }
  await sheet.locator('[name="system.helpersAdd"]').check();
  await stored(judge, type.uuid, "system.helpersAdd").toBe(true);
  await sheet.locator('select[name="system.batter.unit"]').selectOption("round");
  await stored(judge, type.uuid, "system.batter.unit").toBe("round");
  await put(judge, type.uuid, { img: PICTURE });
  await expect(sheet.locator(`img[src$="${PICTURE}"]`).first()).toBeVisible();
  await shut(sheet);
  const { win } = await atDoor(judge, ledger, [`Reed viewer ${tag}`]);
  await fillSocket(socketOf(win), type.uuid);
  await expect(socketOf(win)).toContainText(type.name);
  await expect(win.getByRole("img", { name: type.name }).and(win.locator(`img[src$="${PICTURE}"]`))).toBeVisible();
  await picture(info, "door-window-picture", win);
});

test("a player chooses to bash, batter or pick at a typed door for the member it owns, and the choice is thrown with the round", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const type = await doorType(ledger, `Moss plank ${tag}`, { batter: { count: 2, unit: "turn", tool: "a reed axe" } });
  const { win, wall, people, group } = await atDoor(judge, ledger, [`Reed chooser ${tag}`]);
  const [chooser] = people;
  if (!chooser) throw new Error("nobody at the door");
  await fillSocket(socketOf(win), type.uuid);
  await put(judge, wall.uuid, { ds: LOCKED });
  await shut(win);
  const scene = wall.uuid.slice(0, wall.uuid.lastIndexOf("Wall") - 1);
  await ledger.create("Token", { name: group.name, actorId: group.id, actorLink: true, x: 700, y: 300 }, { parent: scene });
  await put(judge, scene, { ownership: { default: OBSERVER } });
  const sheet = await openSheet(player, group.uuid);
  await tab(sheet, "plan");
  const row = sheet.locator(`[data-plan-actor="${chooser.id}"]`);
  const pick = row.getByRole("combobox");
  for (const key of ["doorBash", "batter", "pickMethodical", "pickHasty"]) await expect(pick.locator(`option[value^="${key}|"]`).first()).toBeAttached();
  // What a member cannot do is offered greyed out, never left out.
  await expect(pick.locator('option[value^="pickMethodical|"]').first()).toBeDisabled();
  await pick.selectOption(`doorBash|${wall.uuid}`);
  await row.locator('[data-action="planLock"]').click();
  await stored(judge, group.uuid, `flags.acks-extras.turnPlan.${chooser.id}.key`).toBe("doorBash");
  const theirs = await openSheet(judge, group.uuid);
  await tab(theirs, "plan");
  await posts(judge, chooser.name, () => theirs.locator('[data-tab="plan"] [data-action="advanceRound"]').click());
});

test("the imports file each door type once, and a second import and a repair keep a hand's edits and picture @corpus", NEW, async ({ judge }) => {
  const stamp = "flags.acks-extras.cookbook.id";
  // Imports file into the library's compendium, or into the Items directory where the world keeps them there.
  const rows = async () => (await indexRows(judge, DOOR, [stamp])).filter(({ at }) => at[stamp]).map(({ uuid, name, at }) => ({ uuid, name, id: String(at[stamp]) }));
  const before = await rows();
  // The import pressed below makes the doors a book describes itself; the rows of the door table (`door.<n>`) come with the tables.
  const first = before.find(({ id }) => !/^door\.\d+$/u.test(id));
  if (!first) {
    blocked("needs import: an adventure that describes its own doors (AX2 or AX6)");
    return;
  }
  expect(new Set(before.map(({ name }) => name)).size, "no door type is filed twice").toBe(before.length);
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(judge, first.uuid));
  const { img, system } = /** @type {{ img: string, system: { openChance?: number | null } }} */ (whole);
  try {
    expect(await refusedWrite(judge, first.uuid, { "img": PICTURE, "system.openChance": 37 })).toBe("");
    const imports = await opens((await settingsMenus(judge)).filter({ hasText: label("ACKS-IMPORTER.manager.menuLabel") }));
    await tab(imports, "tools");
    const picker = await opens(imports.locator('[data-action="entries"]'));
    await expect(picker.getByText(`${label("ACKS-IMPORTER.ui.reimportKindDoors")} (`)).toHaveCount(1);
    await shut(picker);
    await shut(imports);
    await importDoors(judge);
    expect(new Set((await rows()).map(({ uuid }) => uuid))).toEqual(new Set(before.map(({ uuid }) => uuid)));
    expect(await rows()).toHaveLength(before.length);
    await stored(judge, first.uuid, "img").toBe(PICTURE);
    await stored(judge, first.uuid, "system.openChance").toBe(37);
  } finally {
    await refusedWrite(judge, first.uuid, { img, "system.openChance": system.openChance ?? null });
  }
});
