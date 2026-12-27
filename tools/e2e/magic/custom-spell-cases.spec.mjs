// @ts-check
/**
 * An outside round's cases against the spell builder that its first walks left:
 * two seats on one spell, a held spell lost, a copy and a scroll beside their
 * original, the rows a build writes, the preview's figures, and casts of built
 * spells by level, throw, will, reach, size and wall. Every piece and figure is
 * the test's own, so no book is needed.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {Parameters<typeof import("../play.mjs").person>[0]} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/** @typedef {{ key: string, part: string, label: string, figure: number | null, times: boolean, to: string, piece: string, numbers: string, kind: string, from?: string }} BuildRow */
/** @typedef {{ build: { rows: BuildRow[] }, effects?: { type: string, roll?: string, damage?: string[] }[] }} Spell */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, face: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<{ player: string }>} playerIds
 * @property {() => string} tagOf
 */
const { expect, reach } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, wholeOf, openSheet, opens, fillSocket, tab, shut, stored, rig, playerIds, tagOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
const { PART, recorded } = fixtures.casts;
const { beast, chat, field, person, put, statuses, target, targets, worked, OBSERVER, OWNER } = fixtures.play;

live(import.meta.url);

const PIECE = "acks-extras.spellPiece";
const FLAG = "flags.acks-extras.spell";
const preview = (/** @type {string} */ key) => label(`ACKS-MAGIC.preview.${key}`);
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

/** A spell's data of a type of spell whose build holds these rows. */
const built = (/** @type {string} */ name, /** @type {BuildRow[]} */ rows, more = {}, type = "blast") => recorded({ name, type: "spell", system: { lvl: 1 }, ...more }, { spell: { type, build: { school: type, bonus: null, rows } } });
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
/** The preview's level box, and the first figure of its table. */
const level = (/** @type {Locator} */ sheet) => sheet.locator("[data-preview-level]");
const figure = (/** @type {Locator} */ sheet) => sheet.locator('table[aria-live="polite"] tbody td').first();
const at = async (/** @type {Locator} */ sheet, /** @type {string} */ typed) => {
  await level(sheet).fill(typed);
  await level(sheet).press("Tab");
};

/** An effect row of a held spell, as far as these walks read one. */
const effectsOf = async (/** @type {Page} */ page, /** @type {Doc} */ spell) => (await spellOf(page, spell)).effects ?? [];
/** One line of the preview's facts, and one row of its table. */
const fact = (/** @type {Locator} */ sheet, /** @type {string} */ key) => sheet.locator("dl > div").filter({ has: sheet.page().locator("dt").getByText(preview(key), { exact: true }) }).locator("dd");
const line = (/** @type {Locator} */ sheet, /** @type {string} */ text) => sheet.locator('table[aria-live="polite"] tbody tr').filter({ hasText: text });
const columns = (/** @type {Locator} */ sheet) => sheet.locator('table[aria-live="polite"] thead th');
const mechanics = (/** @type {Page} */ page, /** @type {Doc} */ spell) => openSheet(page, spell.uuid).then(async (sheet) => {
  await tab(sheet, "mechanics");
  return sheet;
});
/** A spell written from its build, its sheet left open on Mechanics. */
async function wrote(/** @type {Page} */ page, /** @type {Doc} */ spell) {
  const sheet = await openSheet(page, spell.uuid);
  await tab(sheet, "build");
  await written(page, sheet, spell);
  await tab(sheet, "mechanics");
  return sheet;
}
/** Give a Mechanics row other dice with its pencil. */
async function rolls(/** @type {Locator} */ sheet, /** @type {string} */ dice) {
  const editor = await opens(sheet.locator('[data-action="effectEdit"][data-index="0"]'));
  await (await reach(editor, 'input[name="roll"]')).fill(dice);
  await editor.locator('input[name="roll"]').blur();
  return editor;
}

/** The cast cards of a spell: the system's own card is not the module's. */
const casts = (/** @type {Page} */ page, /** @type {Doc} */ spell) => chat(page, spell.name).filter({ has: page.locator(PART.card) });
/** Cast a held spell through its window at what the seat targets, and answer its card. */
async function cast(/** @type {Page} */ page, /** @type {Doc} */ hero, /** @type {Doc} */ spell, /** @type {{ level?: number, pick?: string }} */ { level: typed, pick } = {}) {
  const cards = casts(page, spell);
  const had = await cards.count();
  const sheet = await openSheet(page, hero.uuid);
  await tab(sheet, "magic");
  const dialog = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).first(), "right");
  if (typed) {
    await dialog.locator('input[name="casterLevel"]').fill(String(typed));
    await dialog.locator('input[name="casterLevel"]').press("Tab");
  }
  if (pick) await dialog.locator(`input[data-pick="will"][value="${pick}"]`).check({ force: true });
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await shut(sheet);
  await expect.poll(() => cards.count(), { message: `the card of ${spell.name}` }).toBeGreaterThan(had);
  return cards.last();
}
/** @type {(text: string) => { effects: { flags?: { "acks-extras"?: { spellEffect?: { spellUuid?: string, role?: string } } } }[] }} */
const parseActor = JSON.parse;
/** Whether a record a spell leaves on whom it lands on stands on an actor; the one its caster keeps is another. */
const bears = (/** @type {Page} */ page, /** @type {Doc} */ actor, /** @type {Doc} */ spell) => expect.poll(async () => parseActor(await wholeOf(page, actor.uuid)).effects
  .some(({ flags }) => flags?.["acks-extras"]?.spellEffect?.spellUuid === spell.uuid && flags["acks-extras"].spellEffect.role !== "caster"), { message: `${spell.name} on ${actor.name}` });
/** Whether a spell on its caster alone stands on the caster: the record a cast keeps on its caster is the spell's own there. */
const standsOnCaster = (/** @type {Page} */ page, /** @type {Doc} */ hero, /** @type {Doc} */ spell) => expect.poll(async () => parseActor(await wholeOf(page, hero.uuid)).effects
  .filter(({ flags }) => flags?.["acks-extras"]?.spellEffect?.spellUuid === spell.uuid).map(({ flags }) => flags?.["acks-extras"]?.spellEffect?.role), { message: `${spell.name} on its caster ${hero.name}` });
/** The token of an actor on a field. */
const tokenOf = (/** @type {Doc[]} */ tokens, /** @type {Doc} */ actor) => tokens.find(({ name }) => name === actor.name)?.id ?? "";
const HP = "system.hp.value";
const LOWEST = 0.999;

test("a row changed in one window shows at once in another seat's preview, whose level stays as typed", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: M4" } }, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const spell = await ledger.create("Item", built(`Two windows ${tagOf()}`, [HURT, ...SHAPE, HALF], { ownership: { default: 0, [ids.player]: OWNER } }));
  const mine = await wrote(judge, spell);
  const theirs = await mechanics(player, spell);
  await at(mine, "4");
  await at(theirs, "3");
  await expect(figure(theirs)).toContainText("3d6");
  const editor = await rolls(mine, "1d8");
  await expect(figure(theirs), "the player's window, untouched").toContainText("3d8");
  await expect(level(theirs)).toHaveValue("3");
  await expect(figure(mine), "the window the pencil was pressed in").toContainText("4d8");
  await expect(level(mine)).toHaveValue("4");
  await shut(editor);
  await shut(await rolls(theirs, "1d10"));
  await expect(figure(mine), "and the other way").toContainText("4d10");
  await expect(level(mine)).toHaveValue("4");
});

test("harm to a caster who concentrates takes the spell's effect off its target and says so", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C9" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Holder ${tag}`, { spells: { enabled: true } });
  const foe = await beast(ledger, `Held ${tag}`);
  const spell = await ledger.create("Item", built(`Holding ${tag}`, [BLIND, row("one", "target", "creatures", { numbers: "1" }), row("held", "duration", "concentration"), row("far", "range", "feet", { numbers: "60" }), NONE]), { parent: hero.uuid });
  await shut(await wrote(judge, spell));
  const { tokens } = await field(judge, ledger, `Holding field ${tag}`, [{ actor: hero, column: 4 }, { actor: foe, column: 6 }]);
  await target(judge, tokenOf(tokens, foe));
  await cast(judge, hero, spell);
  await expect.poll(() => statuses(judge, foe.uuid)).toContain("blinded");
  await expect.poll(() => statuses(judge, hero.uuid)).toContain("concentrating");
  await put(judge, hero.uuid, { [HP]: 15 });
  await expect.poll(() => statuses(judge, foe.uuid), { message: "the effect goes with the concentration" }).not.toContain("blinded");
  await expect.poll(() => statuses(judge, hero.uuid)).not.toContain("concentrating");
  const ended = chat(judge, spell.name).filter({ hasText: label("ACKS-MAGIC.castHeld.title") });
  await expect(ended).toHaveCount(1);
  await expect(ended).toContainText(label("ACKS-MAGIC.castHeld.cause.damage"));
});

test("two seats fill one build and neither loses the other's piece, nor does a pencil bring back a row the other took off", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: X8" } }, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const piece = (/** @type {string} */ name, /** @type {object} */ system) => ledger.create("Item", { name: `${name} ${tag}`, type: PIECE, ownership: { default: OBSERVER }, system: { types: ["blast"], ...system } });
  const far = await piece("Ninety feet", { part: "range", figure: 1, times: true, piece: "feet", numbers: "90" });
  const span = await piece("Three rounds", { part: "duration", figure: 1, times: true, piece: "rounds", numbers: "3" });
  const scald = await piece("Scald", { part: "effect", figure: 8, piece: "damageLevel", numbers: "1d4", kind: "fire" });
  const spell = await ledger.create("Item", built(`Two hands ${tag}`, [HURT, BLIND], { ownership: { default: 0, [ids.player]: OWNER } }));
  const mine = await openSheet(judge, spell.uuid);
  const theirs = await openSheet(player, spell.uuid);
  await tab(mine, "build");
  await tab(theirs, "build");
  await fillSocket(bucket(mine, "range"), far.uuid);
  await fillSocket(bucket(theirs, "duration"), span.uuid);
  for (const sheet of [mine, theirs]) for (const [part, { name }] of /** @type {[string, Doc][]} */ ([["range", far], ["duration", span]])) await expect(rowOf(sheet, { ...HURT, part, label: name })).toHaveCount(1);

  const board = await opens(rowOf(theirs, BLIND).locator('[data-action="buildEdit"]'));
  await board.locator('input[name="label"]').fill(`Renamed ${tag}`);
  await takeOff(mine, BLIND);
  await fillSocket(bucket(mine, "effect"), scald.uuid);
  await once(board);
  await expect(rowOf(mine, { ...HURT, label: scald.name })).toHaveCount(1);
  // One more change from the player's seat, so what its pencil sent has long been written.
  await takeOff(theirs, HURT);
  await expect(rowOf(mine, HURT)).toHaveCount(0);
  expect((await spellOf(judge, spell)).build.rows.map(({ label: text }) => text).toSorted((a, b) => a.localeCompare(b))).toEqual([far.name, scald.name, span.name].toSorted((a, b) => a.localeCompare(b)));
});

test("a character's copy casts as it was taken, and a scroll casts the library's spell as it now stands, at the scroll's own level", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: X5, X12" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reader ${tag}`, { details: { level: 7 }, spells: { enabled: true } });
  const foe = await beast(ledger, `Read at ${tag}`, { hp: { value: 90, max: 90 } });
  const rows = [HURT, MOST, ...SHAPE, NONE];
  const spell = await ledger.create("Item", built(`Original ${tag}`, rows));
  const sheet = await wrote(judge, spell);
  const taken = parse(await wholeOf(judge, spell.uuid));
  const copy = await ledger.create("Item", { ...taken, _id: null, name: `Copy ${tag}` }, { parent: hero.uuid });
  const scroll = await ledger.create("Item", recorded({ name: `Scroll ${tag}`, type: "item", system: { quantity: 1 } }, { magicItem: { powers: [{ key: "s", spell: spell.uuid, casterLevel: 2 }] } }), { parent: hero.uuid });

  await put(judge, spell.uuid, { [`${FLAG}.build.rows`]: rows.map((one) => (one === HURT ? { ...HURT, numbers: "1d8" } : one)) });
  await tab(sheet, "build");
  await written(judge, sheet, spell);
  await tab(sheet, "mechanics");
  await at(sheet, "2");
  await expect(figure(sheet)).toContainText("2d8");
  await shut(sheet);
  const own = await mechanics(judge, copy);
  await at(own, "2");
  await expect(figure(own), "the copy is the character's own").toContainText("2d6");
  await shut(own);

  const { tokens } = await field(judge, ledger, `Reading field ${tag}`, [{ actor: hero, column: 4 }, { actor: foe, column: 6 }]);
  await target(judge, tokenOf(tokens, foe));
  // Every die shows its highest face.
  await rig(judge, 0);
  await cast(judge, hero, copy, { level: 2 });
  await stored(judge, foe.uuid, HP).toBe(90 - 12);
  const page = await openSheet(judge, scroll.uuid);
  const dialog = await opens(page.locator('[data-item-power="use"]'), "right");
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
  await stored(judge, foe.uuid, HP).toBe(90 - 12 - 16);
});

test("the foot rounds once at the end, a piece set twice is told apart by its row, and a second range swaps or stands marked", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: B3, B6, B8" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const near = await ledger.create("Item", { name: `Ninety feet ${tag}`, type: PIECE, system: { types: ["blast"], part: "range", figure: 2, times: true, piece: "feet", numbers: "90" } });
  const open = async (/** @type {string} */ name, /** @type {BuildRow[]} */ rows) => {
    const sheet = await openSheet(judge, (await ledger.create("Item", built(`${name} ${tag}`, [...rows, ...SHAPE, HALF]))).uuid);
    await tab(sheet, "build");
    return sheet;
  };
  await comesTo(await open("Halves", [{ ...HURT, figure: 10.4 }, { ...BLIND, figure: 10.4 }]), 21);

  const twin = { ...HURT, figure: 12, from: near.uuid, label: "Twin" };
  const twins = await open("Twins", [twin, { ...twin, key: "second" }, row("twice", "effect", "", { times: true, figure: 2, to: "second" })]);
  await comesTo(twins, 36);
  await rowOf(twins, twin).first().locator('[data-action="socketClear"]').click();
  await expect(rowOf(twins, twin)).toHaveCount(1);
  await comesTo(twins, 24);

  const ranges = await open("Ranges", [HURT]);
  const old = SHAPE.find(({ part }) => part === "range");
  const holds = bucket(ranges, "range").locator('[data-action="socketClear"]');
  await fixtures.casts.dropItem(rowOf(ranges, old ?? HURT), near.uuid);
  await comesTo(ranges, 60);
  await expect(holds, "dropped on the row it takes its place").toHaveCount(1);
  await fillSocket(bucket(ranges, "range"), near.uuid);
  await expect(holds, "taken from the list it stands beside it").toHaveCount(2);
  await expect(ranges.getByText(says("twice"), { exact: true }), "the foot says so").toBeVisible();
  await expect(bucket(ranges, "range").locator(PART.bucketRow).filter({ has: judge.locator(PART.warned) }), "and both are marked").toHaveCount(2);
  await comesTo(ranges, 120);
  await expect(ranges.locator('[data-action="buildLevel"]'), "and nothing is refused").toBeEnabled();
});

test("Write brings back a row taken off by hand, keeps one changed by hand after its piece has gone, and names what is left to the table", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: W4, W5, W8, W9, X11" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const make = (/** @type {string} */ name, /** @type {BuildRow[]} */ rows, type = "blast") => ledger.create("Item", built(`${name} ${tag}`, rows, {}, type));
  const card = (/** @type {Doc} */ spell) => chat(judge, spell.name).filter({ hasText: says("writtenTitle") }).last();
  const spell = await make("By hand", [HURT, BLIND, ...SHAPE, NONE]);
  const sheet = await wrote(judge, spell);
  await shut(await rolls(sheet, "1d10"));
  const sure = await opens(sheet.locator('[data-action="effectDelete"][data-index="1"]'));
  await sure.locator('[data-action="yes"]').click();
  await expect(sheet.locator('[data-action="effectEdit"]')).toHaveCount(1);
  await tab(sheet, "build");
  await written(judge, sheet, spell);
  const both = async () => (await effectsOf(judge, spell)).map(({ type, roll = "" }) => `${type} ${roll}`.trim()).toSorted((a, b) => a.localeCompare(b));
  expect(await both(), "W5: the row comes back, once").toEqual(["conditionGrant", "damage 1d10"]);
  await takeOff(sheet, HURT);
  await written(judge, sheet, spell, async () => once(await opens(write(sheet))));
  expect(await both(), "W4: the row changed by hand stays").toEqual(["conditionGrant", "damage 1d10"]);
  await expect(card(spell), "W4: the card names it as kept").toContainText(says("writtenKept"));
  await expect(card(spell)).toContainText("1d10");

  const four = row("four", "target", "", { figure: 4, label: `Four of them ${tag}` });
  const more = await make("Four times", [HURT, ...SHAPE, four, NONE]);
  const times = await openSheet(judge, more.uuid);
  await tab(times, "build");
  await comesTo(times, 120);
  await written(judge, times, more);
  await expect(card(more), "W8: named on the card").toContainText(says("writtenByHand", { rows: four.label }));
  await tab(times, "mechanics");
  await expect(line(times, four.label), "W8: and in the preview").toHaveCount(1);

  const wall = await make("Wall", [row("fire", "effect", "wallDamages", { figure: 20, numbers: "2d6", kind: "fire" }), row("wide", "target", "wallArea", { numbers: "100" }), row("clear", "target", "wallClear"), row("span", "duration", "turns", { numbers: "2" }), row("far", "range", "feet", { numbers: "60" }), NONE], "wall");
  await shut(await wrote(judge, wall));
  expect((await effectsOf(judge, wall)).filter(({ type }) => type !== "limitation").map(({ type }) => type), "W9: the harm stands on one row").toEqual(["wall"]);

  const open = { ...HURT, kind: "" };
  const plain = await make("No type", [open, ...SHAPE, NONE]);
  await shut(await wrote(judge, plain));
  await expect(card(plain), "X11: the open choice is named").toContainText(says("writtenBlank", { rows: open.label }));
  expect([...((await effectsOf(judge, plain))[0]?.damage ?? [])], "X11: no type is made up").toEqual([]);
});

test("the preview counts dice with a bonus, an open maximum, a spell with no save, two saves, and lengths and numbers that grow", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: W10, M3, M6, M7, M8" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const shown = async (/** @type {string} */ name, /** @type {BuildRow[]} */ rows, /** @type {string} */ typed, type = "blast") => {
    const sheet = await wrote(judge, await ledger.create("Item", built(`${name} ${tag}`, rows, {}, type)));
    await at(sheet, typed);
    return sheet;
  };
  const bonus = await shown("Bonus", [{ ...HURT, numbers: "1d6+1" }, row("most", "effect", "damageMost", { times: true, numbers: "2" }), ...SHAPE, HALF], "11");
  await expect(figure(bonus), "W10: two dice, each with its bonus").toContainText("1d6+1 + 1d6+1");
  await shut(bonus);

  const endless = await shown("Endless", [HURT, row("open", "effect", "damageOpen", { times: true }), ...SHAPE, NONE], "99");
  await expect(figure(endless), "M3").toContainText("99d6");
  await expect(fact(endless, "save"), "M6: no saving throw").toHaveText(label("ACKS-LIB.enum.saveCategory.none"));
  await expect(columns(endless), "M6: one column of results").toHaveCount(2);
  await shut(endless);

  const apart = await shown("Two saves", [HURT, BLIND, ...SHAPE, { ...HALF, to: HURT.key }, row("own", "save", "saveNegates", { to: BLIND.key })], "7");
  await expect(columns(apart)).toHaveCount(3);
  for (const [fails, makes] of /** @type {const} */ ([["7d6", "half"], [BLIND.kind, "nothing"]])) {
    await expect(line(apart, fails).locator("td"), `M7: ${fails}, the save failed and made`).toHaveCount(2);
    await expect(line(apart, fails).locator("td").last(), `M7: ${fails}, the save made`).toContainText(preview(makes));
  }
  await shut(apart);

  const grows = await shown("Growing", [row("form", "effect", "takesForm", { figure: 35 }), row("each", "target", "willingLevel", { numbers: "1" }), row("span", "duration", "turnsPlusLevel", { numbers: "6, 1" }), row("touch", "range", "touch", { numbers: "0" }), row("off", "save", "saveResists")], "7", "transmogrification");
  await expect(fact(grows, "lasts"), "M8: six and one a level").toContainText("13");
  await expect(fact(grows, "target"), "M8: one a level").toContainText("7");
});

test("a class that casts below its own level casts a built spell, and previews it, at the level it casts at", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C3" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const key = `cs${tag}`;
  const cls = await ledger.create("Item", { name: `Slow class ${tag}`, type: "acks-extras.class", system: {
    key, levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }], ladders: [{ key: "slow", label: "Slow", values: [{ atLevel: 1, value: 1 }, { atLevel: 9, value: 6 }] }],
    casting: [{ key: "arcane", label: "Arcane", kind: "vancian", repertoire: "", spellList: [], spellLevels: [], pool: [], casterLevel: "slow", levelCap: "", slots: [{ atLevel: 1, s1: 4, s2: null, s3: null, s4: null, s5: null, s6: null }] }],
  } });
  const hero = await person(ledger, `Slow caster ${tag}`, { details: { level: 9 }, spells: { enabled: true } }, recorded({}, { classes: { uuid: cls.uuid, key, appliedLevel: 9 } }));
  const foe = await beast(ledger, `Slow foe ${tag}`, { hp: { value: 90, max: 90 } });
  const spell = await ledger.create("Item", built(`Slow burn ${tag}`, [HURT, ...SHAPE, NONE], { system: { lvl: 1, class: "Arcane" } }), { parent: hero.uuid });
  const sheet = await wrote(judge, spell);
  await expect(level(sheet), "the preview opens at the level the cast uses").toHaveValue("6");
  await expect(figure(sheet)).toContainText("6d6");
  await shut(sheet);
  const { tokens } = await field(judge, ledger, `Slow field ${tag}`, [{ actor: hero, column: 4 }, { actor: foe, column: 6 }]);
  await target(judge, tokenOf(tokens, foe));
  await rig(judge, 0);
  await cast(judge, hero, spell);
  await stored(judge, foe.uuid, HP).toBe(90 - 36);
});

test("a built spell that needs a hit throws once at each target, harms those it hits alone and asks no save", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C4" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Thrower ${tag}`, { spells: { enabled: true } }, recorded({}, { extras: { spellcasting: { level: 3 } } }));
  const foes = await Promise.all(["First", "Second", "Third"].map((name) => beast(ledger, `${name} foe ${tag}`, { hp: { value: 90, max: 90 } })));
  const spell = await ledger.create("Item", built(`Thrown ${tag}`, [HURT, row("each", "target", "creaturesLevel", { numbers: "1" }), row("hit", "target", "attack"), row("now", "duration", "instant"), row("far", "range", "feet", { numbers: "60" }), NONE]), { parent: hero.uuid });
  await shut(await wrote(judge, spell));
  const { tokens } = await field(judge, ledger, `Throwing field ${tag}`, [{ actor: hero, column: 3 }, ...foes.map((actor, i) => ({ actor, column: 6, row: 3 + 2 * i }))]);
  await targets(judge, foes.map((foe) => tokenOf(tokens, foe)));
  const sheet = await openSheet(judge, hero.uuid);
  await tab(sheet, "magic");
  const press = sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).first();
  const cards = casts(judge, spell);
  const health = () => Promise.all(foes.map(async ({ uuid }) => Number(await worked(judge, uuid, HP))));
  for (const [face, state, hit] of /** @type {const} */ ([[LOWEST, "missed", false], [0, "applied", true]])) {
    await rig(judge, face);
    const had = await cards.filter({ hasText: label(`ACKS-MAGIC.cast.state.${state}`) }).count();
    await press.click();
    const card = cards.filter({ hasText: label(`ACKS-MAGIC.cast.state.${state}`) });
    await expect(card).toHaveCount(had + 1);
    for (const foe of foes) await expect(card.last().locator("tr").filter({ hasText: foe.name }), `${foe.name}: ${state}`).toContainText(label(`ACKS-MAGIC.cast.state.${state}`));
    await expect(card.last().locator('[data-action="magicCastSave"]')).toHaveCount(0);
    await expect.poll(async () => (await health()).map((hp) => hp < 90), { message: `every throw ${state}` }).toEqual([hit, hit, hit]);
  }
});

test("a change for the willing asks who is willing, one on the caster alone leaves a targeted foe be, and a size too large is let in by its piece", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C5, C6, C7" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Changer ${tag}`, { spells: { enabled: true } });
  const friend = await person(ledger, `Friend ${tag}`);
  const weak = await beast(ledger, `Weak foe ${tag}`);
  const strong = await beast(ledger, `Strong foe ${tag}`);
  const giant = await beast(ledger, `Large one ${tag}`, {}, { size: "large" });
  const CHANGE = "transmogrification";
  const FORM = row("form", "effect", "changesBody", { figure: 35 });
  const ONE = row("one", "target", "willing", { numbers: "1" });
  const SPAN = row("span", "duration", "turns", { numbers: "6" });
  const TOUCH = row("touch", "range", "touch", { numbers: "0" });
  const make = async (/** @type {string} */ name, /** @type {BuildRow[]} */ rows) => {
    const spell = await ledger.create("Item", built(`${name} ${tag}`, [FORM, ONE, SPAN, ...rows], {}, CHANGE), { parent: hero.uuid });
    await shut(await wrote(judge, spell));
    return spell;
  };
  const throws = row("throws", "target", "attackUnwilling", { label: `Throw for the unwilling ${tag}` });
  const other = await make("Change other", [TOUCH, throws, row("off", "save", "saveResists")]);
  const own = await make("Change self", [row("me", "range", "self"), row("good", "save", "saveBoon")]);
  const big = await make("Change big", [TOUCH, row("good", "save", "saveBoon")]);
  const { tokens } = await field(judge, ledger, `Changing field ${tag}`, [{ actor: hero, column: 5 }, { actor: friend, column: 6 }, { actor: weak, column: 5, row: 6 }, { actor: strong, column: 5, row: 4 }, { actor: giant, column: 4 }]);
  const aim = (/** @type {Doc} */ actor) => target(judge, tokenOf(tokens, actor));

  // The lowest face fails every save, so what lands on the friend was never saved against.
  await rig(judge, LOWEST);
  await aim(friend);
  await cast(judge, hero, other, { pick: "willing" });
  await bears(judge, friend, other).toBe(true);
  await aim(weak);
  const card = await cast(judge, hero, other, { pick: "unwilling" });
  await bears(judge, weak, other).toBe(true);
  await expect(card, "C5: the throw is left to the table, in the row's words").toContainText(throws.label);
  await rig(judge, 0);
  await aim(strong);
  await cast(judge, hero, other, { pick: "unwilling" });
  await bears(judge, strong, other).toBe(false);

  await aim(weak);
  const alone = await cast(judge, hero, own);
  await standsOnCaster(judge, hero, own).toEqual(["caster"]);
  await expect(alone, "C6: the targeted foe has no part in it").not.toContainText(weak.name);
  await bears(judge, weak, own).toBe(false);

  await aim(giant);
  const kept = await cast(judge, hero, big);
  await expect(kept.locator("tr").filter({ hasText: giant.name }).first(), "C7: too large").toContainText(label("ACKS-MAGIC.cast.state.exempt"));
  await bears(judge, giant, big).toBe(false);
  await put(judge, big.uuid, { [`${FLAG}.build.rows`]: [FORM, ONE, SPAN, TOUCH, row("good", "save", "saveBoon"), row("size", "target", "sizeLarge")] });
  await shut(await wrote(judge, big));
  await cast(judge, hero, big);
  await bears(judge, giant, big).toBe(true);
});

test("a wall that may not stand on creatures deals nothing at the cast and tells its harm on the card", { annotation: { type: "replaces", description: "hand check: spell builder, outside round: C8" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Waller ${tag}`, { spells: { enabled: true } });
  const foe = await beast(ledger, `Beyond ${tag}`);
  const fire = row("fire", "effect", "wallDamages", { figure: 20, numbers: "2d6", kind: "fire", label: `Harms who passes ${tag}` });
  const spell = await ledger.create("Item", built(`Wall ${tag}`, [fire, row("wide", "target", "wallArea", { numbers: "100" }), row("clear", "target", "wallClear"), row("span", "duration", "turns", { numbers: "2" }), row("far", "range", "feet", { numbers: "60" }), NONE], {}, "wall"), { parent: hero.uuid });
  await shut(await wrote(judge, spell));
  const { tokens } = await field(judge, ledger, `Wall field ${tag}`, [{ actor: hero, column: 4 }, { actor: foe, column: 6 }]);
  await target(judge, tokenOf(tokens, foe));
  const card = await cast(judge, hero, spell);
  await expect(card).toContainText(fire.label);
  await expect(card.locator('[data-action="magicCastApply"]'), "no harm waits to be applied").toHaveCount(0);
  await stored(judge, foe.uuid, HP).toBe(30);
});
