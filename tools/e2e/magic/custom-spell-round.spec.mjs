// @ts-check
/**
 * An outside round's cases against the spell builder: rows left behind by an
 * effect, an effect's own save, a spell behind its build, the preview's odd
 * levels, a cast against its preview, and who may press what. Every piece and
 * figure is the test's own, so no book is needed but where a level is read.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {Parameters<typeof import("../play.mjs").person>[0]} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, not: { toBe: (want: unknown) => Promise<void> } }} Asked */
/** @typedef {{ key: string, part: string, label: string, figure: number | null, times: boolean, to: string, piece: string, numbers: string, kind: string }} BuildRow */
/** @typedef {{ build: { rows: BuildRow[] }, effects?: { type: string, saveEffect?: string }[] }} Spell */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string) => Promise<{uuid: string}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, face: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string) => Promise<unknown>} removeDoc
 * @property {(page: Page) => Promise<{ player: string }>} playerIds
 * @property {(reason: string) => never} blocked
 * @property {() => string} tagOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, fillSocket, tab, shut, stored, rig, removeDoc, playerIds, blocked, tagOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
const { PART, recorded } = fixtures.casts;
const { beast, chat, field, person, put, target, OBSERVER, OWNER } = fixtures.play;

live(import.meta.url);

const PIECE = "acks-extras.spellPiece";
const FLAG = "flags.acks-extras.spell";
const says = (/** @type {string} */ key, data = {}) => label(`ACKS-MAGIC.build.${key}`, data);
/** @type {(text: string) => { flags: { "acks-extras": { spell: Spell } } }} */
const parse = JSON.parse;
const spellOf = async (/** @type {Page} */ page, /** @type {Doc} */ { uuid }) => parse(await wholeOf(page, uuid)).flags["acks-extras"].spell;

/** @type {(key: string, part: string, piece: string, more?: Partial<BuildRow>) => BuildRow} */
const row = (key, part, piece, more = {}) => ({ key, part, piece, label: `Row ${key}`, figure: 1, times: part !== "effect", to: "", numbers: "", kind: "", ...more });
const HURT = row("hurt", "effect", "damageLevel", { figure: 30, numbers: "1d6", kind: "fire" });
const BLIND = row("blind", "effect", "conditionHeld", { figure: 20, kind: "blinded" });
const MOST = row("most", "effect", "damageMost", { times: true, numbers: "3" });
const SHAPE = [row("two", "target", "creatures", { numbers: "2" }), row("span", "duration", "rounds", { numbers: "2" }), row("far", "range", "feet", { numbers: "60" })];
const HALF = row("half", "save", "saveHalf");
const NONE = row("none", "save", "saveNone");

/** A blast spell's data whose build holds these rows. */
const built = (/** @type {string} */ name, /** @type {BuildRow[]} */ rows, more = {}) => recorded({ name, type: "spell", system: { lvl: 1 }, ...more }, { spell: { type: "blast", build: { school: "blast", bonus: null, rows } } });
const bucket = (/** @type {Locator} */ sheet, /** @type {string} */ part) => sheet.locator(`[data-bucket="${part}"]`);
const rowOf = (/** @type {Locator} */ sheet, /** @type {BuildRow} */ { part, label: text }) => bucket(sheet, part).locator(PART.bucketRow).filter({ has: sheet.page().getByText(text, { exact: true }) });
const takeOff = async (/** @type {Locator} */ sheet, /** @type {BuildRow} */ one) => {
  await rowOf(sheet, one).locator('[data-action="socketClear"]').click();
  await expect(rowOf(sheet, one)).toHaveCount(0);
};
const once = async (/** @type {Locator} */ board) => {
  await board.locator('[data-action="once"]').click();
  await expect(board).toHaveCount(0);
};
const comesTo = (/** @type {Locator} */ sheet, /** @type {number} */ points) => expect(sheet.locator(PART.points)).toContainText(`· ${says("pointsTotal", { points })}`);
const write = (/** @type {Locator} */ sheet) => sheet.locator('[data-action="buildWrite"]');
/** Press Write and wait for its card, which posts once the spell is written. */
async function written(/** @type {Page} */ page, /** @type {Locator} */ sheet, /** @type {Doc} */ spell, /** @type {() => Promise<unknown>} */ press = () => write(sheet).click()) {
  const cards = chat(page, spell.name).filter({ hasText: says("writtenTitle") });
  const had = await cards.count();
  await press();
  await expect(cards).toHaveCount(had + 1);
}
const saves = async (/** @type {Page} */ page, /** @type {Doc} */ spell) => ((await spellOf(page, spell)).effects ?? []).map(({ type, saveEffect }) => `${type} ${saveEffect}`);

/** The preview's level box, and the first figure of its table. */
const level = (/** @type {Locator} */ sheet) => sheet.locator("[data-preview-level]");
const figure = (/** @type {Locator} */ sheet) => sheet.locator('table[aria-live="polite"] tbody td').first();
const at = async (/** @type {Locator} */ sheet, /** @type {string} */ typed) => {
  await level(sheet).fill(typed);
  await level(sheet).press("Tab");
};

test("a modifier left behind by its effect is marked and not counted until another effect is picked or dropped", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: B4, B5" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const part = row("part", "effect", "", { times: true, figure: 0.5, to: HURT.key });
  const piece = await ledger.create("Item", { name: `Scald ${tag}`, type: PIECE, system: { types: ["blast"], part: "effect", figure: 8, piece: "damageLevel", numbers: "1d4", kind: "fire" } });
  const spell = await ledger.create("Item", built(`Left behind ${tag}`, [HURT, BLIND, part, ...SHAPE, HALF]));
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  const idle = sheet.getByText(says("idle"), { exact: true });
  await comesTo(sheet, 35);
  await expect(idle).toHaveCount(0);
  await takeOff(sheet, HURT);
  await expect(rowOf(sheet, part), "the row says so too").toContainText(says("onNothing", { words: "" }).trim());
  await comesTo(sheet, 20);
  await expect(idle.first(), "the row stays, and says it works on nothing").toBeVisible();
  const board = await opens(rowOf(sheet, part).locator('[data-action="buildEdit"]'));
  await board.locator('select[name="to"]').selectOption({ label: BLIND.label });
  await once(board);
  await comesTo(sheet, 10);
  await expect(idle).toHaveCount(0);
  await takeOff(sheet, BLIND);
  await expect(idle.first()).toBeVisible();
  await fillSocket(bucket(sheet, "effect"), piece.uuid);
  await comesTo(sheet, 4);
  await expect(idle, "the first new effect takes it up").toHaveCount(0);
});

test("an effect keeps a save of its own and its place, a save left unticked changes no row, and the tab says when the spell is behind", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: W1, W2, W7, M5" } }, async ({ judge, ledger }) => {
  const own = row("own", "save", "saveNegates", { to: BLIND.key });
  const worse = row("worse", "save", "saveWorse", { numbers: "2" });
  const spell = await ledger.create("Item", built(`Two saves ${tagOf()}`, [HURT, BLIND, ...SHAPE, HALF, own, worse]));
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  const behind = sheet.getByText(says("notWritten"), { exact: true });
  await expect(behind, "nothing was ever written").toHaveCount(0);
  await written(judge, sheet, spell);
  expect(await saves(judge, spell), "the penalty to the save is a reminder of its own").toEqual(["damage half", "conditionGrant negates", "limitation none"]);
  await stored(judge, spell.uuid, `${FLAG}.save.modifier.flat`).toBe(-2);
  await expect(behind).toHaveCount(0);

  await tab(sheet, "mechanics");
  await sheet.locator('[data-action="effectEdit"][data-index="1"]').press("Alt+ArrowUp");
  await stored(judge, spell.uuid, `${FLAG}.effects.0.type`).toBe("conditionGrant");
  await tab(sheet, "build");
  await expect(behind, "another order is no other spell").toHaveCount(0);
  await written(judge, sheet, spell);
  expect(await saves(judge, spell), "the order made by hand stays").toEqual(["conditionGrant negates", "damage half", "limitation none"]);

  await takeOff(sheet, own);
  await takeOff(sheet, worse);
  await expect(behind).toBeVisible();
  await written(judge, sheet, spell, async () => {
    const board = await opens(write(sheet), "right");
    await board.locator('input[name="save"]').uncheck();
    await once(board);
  });
  expect(await saves(judge, spell), "no save was written").toEqual(["conditionGrant negates", "damage half"]);
  await expect(behind).toBeVisible();
  await written(judge, sheet, spell);
  expect(await saves(judge, spell)).toEqual(["conditionGrant half", "damage half"]);
  await stored(judge, spell.uuid, `${FLAG}.save.modifier.flat`).toBe(null);
  await expect(behind).toHaveCount(0);
});

test("the tab says when the spell stands at another level than its build, and a level typed by hand stays @corpus", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: X1, X2" } }, async ({ judge, ledger }) => {
  const spell = await ledger.create("Item", built(`Own level ${tagOf()}`, [{ ...HURT, figure: 200 }, ...SHAPE, HALF]));
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  await expect(sheet.locator(PART.points)).toBeVisible();
  if ((await sheet.locator(PART.points).textContent())?.includes(says("levelUnknown"))) blocked("needs import: the points a spell level takes (Judges Journal)");
  const other = sheet.getByText(says("otherLevel", { level: 1 }), { exact: true });
  await expect(other).toBeVisible();
  await sheet.locator('[data-action="buildLevel"]').click();
  await stored(judge, spell.uuid, "system.lvl").not.toBe(1);
  await expect(other).toHaveCount(0);
  await put(judge, spell.uuid, { "system.lvl": 1 });
  await expect(other).toBeVisible();
  await written(judge, sheet, spell);
  await stored(judge, spell.uuid, "system.lvl").toBe(1);
});

test("the preview holds a whole level of one or more whatever is typed, and saves none of it", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: M1, M2, M9" } }, async ({ judge, ledger }) => {
  const spell = await ledger.create("Item", built(`Odd levels ${tagOf()}`, [HURT, MOST, ...SHAPE, HALF]));
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  await written(judge, sheet, spell);
  const before = await spellOf(judge, spell);
  await tab(sheet, "mechanics");
  for (const [typed, held, dice] of /** @type {const} */ ([["5", "5", "3d6"], ["", "1", "1d6"], ["3", "3", "3d6"], ["0", "1", "1d6"], ["2.5", "2", "2d6"], ["-3", "1", "1d6"], ["99", "99", "3d6"]])) {
    await at(sheet, typed);
    await expect(level(sheet), `"${typed}" typed`).toHaveValue(held);
    await expect(figure(sheet), `"${typed}" typed`).toContainText(dice);
  }
  expect(await spellOf(judge, spell)).toEqual(before);
  await shut(sheet);
  const again = await openSheet(judge, spell.uuid);
  await tab(again, "mechanics");
  await expect(level(again)).toHaveValue("1");
});

test("a built spell's cast does what its preview shows, at the caster's level and at one typed, and Undo takes it back", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C1, C2, C10" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Caster ${tag}`, { details: { level: 2 }, spells: { enabled: true } });
  const foe = await beast(ledger, `Foe ${tag}`);
  const spell = await ledger.create("Item", built(`Cast ${tag}`, [HURT, MOST, ...SHAPE, NONE]), { parent: hero.uuid });
  const { tokens } = await field(judge, ledger, `Cast field ${tag}`, [{ actor: hero, column: 4 }, { actor: foe, column: 6 }]);
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  await written(judge, sheet, spell);
  await tab(sheet, "mechanics");
  await expect(level(sheet), "the owner's level").toHaveValue("2");
  await expect(figure(sheet)).toContainText("2d6");
  await at(sheet, "5");
  await expect(figure(sheet)).toContainText("3d6");
  await shut(sheet);

  await target(judge, tokens.find(({ name }) => name === foe.name)?.id ?? "");
  const open = await openSheet(judge, hero.uuid);
  await tab(open, "magic");
  // Every die shows its highest face, so three dice of the preview are eighteen.
  await rig(judge, 0);
  for (const [typed, dealt] of /** @type {const} */ ([["2", 12], ["5", 18]])) {
    const dialog = await opens(open.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`), "right");
    await dialog.locator('input[name="casterLevel"]').fill(typed);
    await dialog.locator('input[name="casterLevel"]').press("Tab");
    await dialog.locator('[data-action="cast"]').click();
    await expect(dialog).toHaveCount(0);
    await stored(judge, foe.uuid, "system.hp.value").toBe(30 - dealt);
    await chat(judge, spell.name).filter({ has: judge.locator("table") }).last().locator('[data-action="magicCastUndo"]').first().click();
    await stored(judge, foe.uuid, "system.hp.value").toBe(30);
  }
});

test("a player who may make no items types a piece for the spell alone", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: X7" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const spell = await ledger.create("Item", built(`Player's own ${tag}`, [HURT, ...SHAPE], { ownership: { default: 0, [ids.player]: OWNER } }));
  const had = (await indexRows(judge, PIECE)).length;
  const sheet = await openSheet(player, spell.uuid);
  await tab(sheet, "build");
  const board = await opens(bucket(sheet, "effect").locator('[data-action="socketMake"]'));
  await board.locator('input[name="label"]').fill(`Typed ${tag}`);
  await board.locator('input[name="figure"]').fill("4");
  await once(board);
  await comesTo(sheet, 34);
  expect((await spellOf(judge, spell)).build.rows.at(-1)).toMatchObject({ label: `Typed ${tag}`, figure: 4 });
  expect(await indexRows(judge, PIECE), "the library is as it was; the Player seat must be one that may make no items").toHaveLength(had);
});

test("who may only read a built spell sees its pieces and points and can press nothing that writes", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: X6" } }, async ({ player, ledger }) => {
  const spell = await ledger.create("Item", built(`Read only ${tagOf()}`, [HURT, BLIND, ...SHAPE, HALF], { ownership: { default: OBSERVER } }));
  const sheet = await openSheet(player, spell.uuid);
  await tab(sheet, "build");
  await comesTo(sheet, 50);
  await expect(rowOf(sheet, HURT)).toHaveCount(1);
  for (const press of ["buildWrite", "buildLevel", "buildBonus", "buildType", "buildEdit", "socketClear", "socketList", "socketMake"]) await expect(sheet.locator(`[data-action="${press}"]:enabled`), press).toHaveCount(0);
  await tab(sheet, "mechanics");
  await expect(sheet.locator('[data-action="effectAdd"], [data-action="effectEdit"], [data-action="effectDelete"]')).toHaveCount(0);
});

test("a spell holds its price when its library piece changes or goes, and names pieces of another type", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: B9, B11, X3, X4" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const piece = await ledger.create("Item", { name: `Scald ${tag}`, type: PIECE, system: { types: ["blast"], part: "effect", figure: 8, piece: "damageLevel", numbers: "1d4", kind: "fire" } });
  const spell = await ledger.create("Item", built(`Library ${tag}`, SHAPE));
  const sheet = await openSheet(judge, spell.uuid);
  await tab(sheet, "build");
  await fillSocket(bucket(sheet, "effect"), piece.uuid);
  await comesTo(sheet, 8);
  const held = rowOf(sheet, { ...HURT, label: piece.name });
  const pencil = () => opens(held.locator('[data-action="buildEdit"]'));

  const type = (/** @type {string} */ key) => sheet.locator(`[data-action="buildType"][data-key="${key}"]`);
  const elsewhere = sheet.getByText(says("offType", { rows: piece.name }), { exact: true });
  await type("wall").click();
  await expect(elsewhere).toBeVisible();
  await comesTo(sheet, 8);
  await type("blast").click();
  await expect(elsewhere).toHaveCount(0);
  await comesTo(sheet, 8);

  await put(judge, piece.uuid, { "system.figure": 9 });
  await comesTo(sheet, 8);
  const first = await pencil();
  await first.locator("[data-build-reset]").click();
  await expect(first.locator('input[name="figure"]')).toHaveValue("9");
  await once(first);
  await comesTo(sheet, 9);

  await removeDoc(judge, piece.uuid);
  await comesTo(sheet, 9);
  const second = await pencil();
  await expect(second.locator("[data-build-reset]"), "there is no library piece to go back to").toHaveCount(0);
  await second.locator('input[name="figure"]').fill("");
  await once(second);
  await expect(sheet.getByText(says("blank", { rows: piece.name }), { exact: true })).toBeVisible();
});
