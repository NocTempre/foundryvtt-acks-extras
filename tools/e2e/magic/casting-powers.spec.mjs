// @ts-check
/**
 * Powers and proficiencies that work on casting, each on the surface it shows
 * on: the casting strip's slot-back control, the Magic tab's repertoire, the
 * Rolls tab's initiative and rebuke throws, the Stats tab's Armor Class, the
 * cast card, the notice of a lost declaration and the creatures of an ended
 * concentration. The abilities are the imported documents, and a figure is the
 * one the imported document holds; the casters, classes and spells are the
 * test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc>, sweepTracked: (options: { only: string[] }) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator) => Locator} shownPage
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 */
const { expect, stage } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, tab, shut, shownPage, drawnOut, stored, cardsHolding, sidebarTab, advanceDay, tagOf, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART, recorded, recordedToken, setRecord } = fixtures.casts;
const { marked, worked } = fixtures.play;

/** @typedef {{type?: string, target?: string, ifHas?: string[], value?: {flat?: number | null} | null, gate?: {armourMax?: string, loadMax?: number | null}}} Row an effect row */
/** @typedef {{name: string, _id?: string, flags: {"acks-extras": {extras?: {effects?: Row[], rolls?: {key: string}[]}}}}} Held an imported document's data */
/** @typedef {{s1: number, s2?: number, s3?: number, s4?: number, s5?: number, s6?: number}} Slots */

/** @type {(text: string) => Held} */
const parseHeld = JSON.parse;

/** A text as a pattern that matches it literally. */
const literal = (/** @type {string} */ text) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

/**
 * The imported document of a cookbook id, as data to make again; the test is blocked where the world has none.
 * @param {Page} judge
 * @param {string} id
 * @param {string} [type]
 * @returns {Promise<Held>}
 */
async function imported(judge, id, type = "ability") {
  const at = "flags.acks-extras.cookbook.id";
  const rows = await indexRows(judge, type, [at]);
  const found = rows.find((row) => row.at[at] === id);
  if (!found) return blocked(`needs import: ${id}`);
  const data = parseHeld(await wholeOf(judge, found.uuid));
  delete data._id;
  return data;
}

/** The effect rows of imported data. */
const rowsOf = (/** @type {Held} */ data) => data.flags["acks-extras"].extras?.effects ?? [];

/**
 * The figure of the imported data's row on `target`; the test is blocked where the import read none.
 * @param {Held} data
 * @param {string} target
 * @param {(row: Row) => boolean} [which]
 * @returns {number}
 */
function figureOf(data, target, which = () => true) {
  const flat = rowsOf(data).find((row) => row.target === target && which(row))?.value?.flat;
  if (typeof flat !== "number") return blocked(`needs import: the figure of ${data.name} on ${target}`);
  return flat;
}

/** @type {(ledger: Ledger, name: string, system?: object, extra?: object) => Promise<Doc>} */
const character = (ledger, name, system = {}, extra = {}) => ledger.create("Actor", { name, type: "character", system: { details: { level: 1 }, ...system }, ...extra });
/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const give = (ledger, actor, data) => ledger.create("Item", data, { parent: actor.uuid });
/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const afflict = (ledger, actor, data) => ledger.create("ActiveEffect", data, { parent: actor.uuid });

/**
 * A caster of the test's own class, one arcane list with these slots from the first level.
 * @param {Ledger} ledger
 * @param {string} tag
 * @param {{slots: Slots, level?: number, repertoire?: string, pools?: object}} of
 * @returns {Promise<Doc>}
 */
async function caster(ledger, tag, { slots, level = 1, repertoire = "", pools }) {
  const key = `cp${tagOf()}`;
  const cls = await ledger.create("Item", { name: `Casting class ${tag}`, type: "acks-extras.class", system: {
    key,
    levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }],
    casting: [{ key: "arcane", label: "Arcane", kind: "vancian", repertoire, spellList: [], spellLevels: [], pool: [], casterLevel: "", levelCap: "",
      slots: [{ atLevel: 1, s2: null, s3: null, s4: null, s5: null, s6: null, ...slots }] }],
  } });
  return character(ledger, `Caster ${tag}`, { details: { level }, spells: { enabled: true }, scores: { int: { value: 10 } } },
    recorded({}, { classes: { uuid: cls.uuid, key, appliedLevel: level, ...(pools ? { pools: { arcane: pools } } : {}) } }));
}

/** Press Cast on a spell's row of the open sheet's Magic tab: a click casts at once, a right click through the dialog. */
async function cast(/** @type {Locator} */ sheet, /** @type {Doc} */ spell, /** @type {"left" | "right"} */ button) {
  await tab(sheet, "magic");
  const press = sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).first();
  if (button === "left") {
    await press.click();
    return;
  }
  const dialog = await opens(press, "right");
  await dialog.locator('[data-action="cast"]').click();
  await expect(dialog).toHaveCount(0);
}

/** The chat messages of a seat that show `text`. */
async function inChat(/** @type {Page} */ page, /** @type {string} */ text) {
  await sidebarTab(page, "chat");
  return page.locator("#chat [data-message-id]").filter({ hasText: text });
}

test("Contemplation and Spiritual Ritual give the highest spent slot back once a day a level, and a right click lists the levels @corpus",
  { annotation: { type: "replaces", description: "hand check: Contemplation or Spiritual Ritual: highest spent level back once a day, right click lists, next day again" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    for (const id of ["def.prof.contemplation", "def.power.spiritualRitual"]) {
      const data = await imported(judge, id);
      const hero = await caster(ledger, `${tag} ${data.name}`, { slots: { s1: 2, s2: 1 }, pools: { s1: 2, s2: 1 } });
      const item = await give(ledger, hero, data);
      const spent = (/** @type {number} */ s1, /** @type {number} */ s2) => stored(judge, hero.uuid, "flags.acks-extras.classes.pools.arcane").toMatchObject({ s1, s2 });
      const sheet = await openSheet(judge, hero.uuid);
      await tab(sheet, "casting");
      const press = sheet.locator(`${PART.regain}[data-item="${item.id}"]`);

      const board = await opens(press, "right");
      await expect(board.locator('select[name="slot"] option')).toHaveCount(2);
      await shut(board);
      await spent(2, 1);

      // Each gift posts its card once it is recorded, so the card is waited for before the next press.
      const gifts = await inChat(judge, hero.name);
      await press.click();
      await spent(2, 0);
      await expect(gifts).toHaveCount(1);
      await expect(gifts).toContainText(data.name);
      await press.click();
      await spent(1, 0);
      await expect(gifts).toHaveCount(2);

      // The second level spent again the same day is not given back twice.
      await setRecord(judge, hero.uuid, "classes.pools.arcane.s2", 1);
      await spent(1, 1);
      await press.click();
      await expect(judge.locator("#notifications li").filter({ hasText: label("ACKS-CLASSES.casting.regain.already", { name: hero.name, ability: data.name }) })).toBeVisible();
      await spent(1, 1);

      await advanceDay(judge);
      await press.click();
      await spent(1, 0);
      await expect(gifts).toHaveCount(3);
      await shut(sheet);
    }
  });

test("Expanded Repertoire adds its places at each level of the repertoire, and the level's figure names it @corpus",
  { annotation: { type: "replaces", description: "hand check: Expanded Repertoire: one more place at each level, tooltip names the ability" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const data = await imported(judge, "def.prof.expandedRepertoire");
    const more = figureOf(data, "repertoirePlaces");
    const hero = await caster(ledger, tag, { slots: { s1: 2, s2: 1 }, repertoire: "studious" });
    const sheet = await openSheet(judge, hero.uuid);
    await tab(sheet, "magic");
    const total = shownPage(sheet).locator(`[data-bucket="spells"] ${PART.bucketTotal}`);
    const places = (/** @type {number} */ max) => label("ACKS-CHARACTER.magic.repertoire", { used: 0, max });
    await expect(total).toHaveText(places(3));

    await give(ledger, hero, data);
    await expect(total).toHaveText(places(3 + 2 * more));
    for (const [level, slots] of /** @type {[number, number][]} */ ([[1, 2], [2, 1]])) {
      await shownPage(sheet).locator(`[data-action="spellLevel"][data-index="${level}"]`).click();
      await expect(total).toHaveText(places(slots + more));
      await expect(total).toHaveAttribute("data-tooltip-text", new RegExp(literal(data.name), "u"));
    }
  });

test("Battle Magic raises initiative only while the caster is marked casting, and the power and the proficiency count once @corpus",
  { annotation: { type: "replaces", description: "hand check: Battle Magic: initiative bonus only while casting; power and proficiency count once" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const prof = await imported(judge, "def.prof.battleMagic");
    const power = await imported(judge, "def.power.battleMagic");
    const [taken, born] = [figureOf(prof, "initiative"), figureOf(power, "initiative")];
    const hero = await character(ledger, `Battle mage ${tag}`);
    const sheet = await openSheet(judge, hero.uuid);
    await tab(sheet, "rolls");
    const figure = sheet.locator(`${PART.row}[data-roll="init"] ${PART.rowValue}`);
    const shows = (/** @type {number} */ want) => expect.poll(async () => Number(await figure.innerText()), { message: "initiative" }).toBe(want);
    const bare = Number(await figure.innerText());

    await give(ledger, hero, prof);
    await drawnOut(sheet);
    await shows(bare);
    await marked(judge, hero.uuid, "casting", true);
    await shows(bare + taken);
    await give(ledger, hero, power);
    await drawnOut(sheet);
    await shows(bare + Math.max(taken, born));
    await marked(judge, hero.uuid, "casting", false);
    await shows(bare);
  });

test("Counterspelling casts Dispel Magic at a higher caster level, and with Bright Lore of Aura takes the larger figure, not both @corpus",
  { annotation: { type: "replaces", description: "hand check: Counterspelling: Dispel Magic at higher caster level; with Bright Lore of Aura the larger, not both" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const spellData = await imported(judge, "def.spell.dispelMagic", "spell");
    const counter = await imported(judge, "def.prof.counterspelling");
    const lore = await imported(judge, "def.prof.brightLoreOfAura");
    const alone = figureOf(counter, "casterLevel", (row) => !row.ifHas?.length);
    const together = figureOf(counter, "casterLevel", (row) => Boolean(row.ifHas?.length));
    const loreFigure = figureOf(lore, "casterLevel");
    const level = 3;
    for (const [which, held, raised] of /** @type {[string, Held[], number][]} */ ([
      ["plain", [], 0],
      ["counter", [counter], alone],
      ["both", [counter, lore], Math.max(alone, together, loreFigure)],
    ])) {
      const hero = await caster(ledger, `${tag} ${which}`, { level, slots: { s1: 2, s2: 2, s3: 2, s4: 2, s5: 2, s6: 2 } });
      for (const data of held) await give(ledger, hero, data);
      const spell = await give(ledger, hero, spellData);
      const sheet = await openSheet(judge, hero.uuid);
      await cast(sheet, spell, "right");
      const posted = (await inChat(judge, hero.name)).filter({ hasText: new RegExp(`${literal(label("ACKS-MAGIC.cast.note.level", { value: level + raised }))}(?!\\d)`, "u") });
      await expect(posted, `${which}: caster level ${level + raised}`).toHaveCount(1);
      await shut(sheet);
    }
  });

test("a caster with Unflappable Casting who loses a declared spell is told the round's action is kept, and another caster only that it is lost @corpus",
  { annotation: { type: "replaces", description: "hand check: Unflappable Casting: lost declared spell tells the caster the action is kept" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const unflappable = await imported(judge, "def.prof.unflappableCasting");
    for (const [which, data] of /** @type {[string, Held | null][]} */ ([["steady", unflappable], ["shaken", null]])) {
      const hero = await character(ledger, `Declarer ${tag} ${which}`, { spells: { enabled: true } });
      if (data) await give(ledger, hero, data);
      const spell = await give(ledger, hero, { name: `Declared ${tag} ${which}`, type: "spell", system: { lvl: 1 } });
      // A declaration as the cast dialog leaves it: the casting marker and the pending record of one cast.
      const record = { role: "caster", castId: `${tag}${which}`, casterUuid: hero.uuid, spellUuid: spell.uuid };
      const marker = await afflict(ledger, hero, recorded({ name: `Casting ${tag} ${which}`, statuses: ["casting"] }, { spellEffect: record }));
      const pending = await afflict(ledger, hero, recorded({ name: `Declared ${tag} ${which}` },
        { spellEffect: { ...record, pending: { spellUuid: spell.uuid, combatId: "none", round: 1, declaredRound: 1, at: 0 } } }));
      await ledger.sweepTracked({ only: [marker.uuid] });
      await stored(judge, pending.uuid, "flags.acks-extras.spellEffect.pending.lost.cause").toBe("removed");
      const words = { name: hero.name, spell: spell.name, ability: data?.name ?? "" };
      const said = label(data ? "ACKS-MAGIC.cast.notice.declarationLostActs" : "ACKS-MAGIC.cast.notice.declarationLost", words);
      await expect(judge.locator("#notifications li").filter({ hasText: said })).toBeVisible();
    }
  });

test("Righteous Rebuke adds the Will bonus to the rebuking throw and more Hit Dice to what is rebuked @corpus",
  { annotation: { type: "replaces", description: "hand check: Righteous Rebuke: Will bonus on the rebuking throw, more Hit Dice rebuked" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const rebuke = await imported(judge, "def.power.rebukeUndead");
    const righteous = await imported(judge, "def.prof.righteousRebuke");
    const keys = (rebuke.flags["acks-extras"].extras?.rolls ?? []).map((roll) => roll.key);
    // The throw against the first rung of the ladder is one the dice decide at the first level.
    const against = keys.find((key) => key !== "effect");
    if (!against || !keys.includes("effect")) blocked(`needs import: the rebuking throws of ${rebuke.name}`);
    for (const [which, held] of /** @type {[string, boolean][]} */ ([["plain", false], ["righteous", true]])) {
      const hero = await character(ledger, `Rebuker ${tag} ${which}`, { details: { level: 1 }, scores: { wis: { value: 16 } } });
      const power = await give(ledger, hero, rebuke);
      if (held) await give(ledger, hero, righteous);
      const will = Number(await worked(judge, hero.uuid, "system.scores.wis.mod"));
      expect(will, "a Will bonus to add").toBeGreaterThan(0);
      const sheet = await openSheet(judge, hero.uuid);
      await tab(sheet, "rolls");
      const row = (/** @type {string} */ key) => sheet.locator(`${PART.row}[data-roll="abl:${power.id}:${key}"]`);
      const mine = await inChat(judge, hero.name);

      await row(String(against)).click();
      await expect(mine).toHaveCount(1);
      await expect(mine.last()).toContainText(rebuke.name);
      await row("effect").click();
      await expect(mine).toHaveCount(2);
      await expect(mine.last()).toContainText(rebuke.name);
      if (held) {
        const cited = `${literal(righteous.name)}(?: \\([^)]*\\))?`;
        await expect.soft(mine.first(), "the Will bonus on the throw").toContainText(new RegExp(`${cited} \\+${will}(?!\\d)`, "u"));
        await expect(mine.last()).toContainText(new RegExp(`${cited} \\+[1-9]`, "u"));
      } else {
        for (const one of [mine.first(), mine.last()]) await expect(one).not.toContainText(righteous.name);
      }
      await shut(sheet);
    }
  });

/** The Armor Class without the shield, as the Stats tab of an open sheet shows it. */
async function armour(/** @type {Locator} */ sheet) {
  await tab(sheet, "stats");
  await drawnOut(sheet);
  const fact = shownPage(sheet).locator(PART.fact).filter({ hasText: label("ACKS-CHARACTER.vitals.acArmour") });
  return Number(await fact.locator(PART.factValue).innerText());
}

test("Skirmishing keeps the Armor Class through a charge, a run and a retreat while lightly equipped, and not in heavier armour @corpus",
  { annotation: { type: "replaces", description: "hand check: Skirmishing: charge, run, retreat cost no AC lightly equipped; heavier armour brings the penalty back" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const data = await imported(judge, "def.prof.skirmishing");
    const gate = rowsOf(data).find((row) => row.target === "acWaiver")?.gate;
    if (!gate?.armourMax || gate.loadMax == null) blocked(`needs import: what ${data.name} counts as lightly equipped`);
    const plain = await character(ledger, `Charger ${tag}`);
    const skirmisher = await character(ledger, `Skirmisher ${tag}`);
    await give(ledger, skirmisher, data);
    for (const [hero, waived] of /** @type {[Doc, boolean][]} */ ([[plain, false], [skirmisher, true]])) {
      const sheet = await openSheet(judge, hero.uuid);
      const bare = await armour(sheet);
      for (const move of ["charging", "acks-extras.running", "retreating"]) {
        await stage(`${hero.name}: ${move}`, async () => {
          await marked(judge, hero.uuid, move, true);
          if (waived) expect(await armour(sheet), "Armor Class kept").toBe(bare);
          else await expect.poll(() => armour(sheet), { message: "Armor Class lost" }).toBeLessThan(bare);
          await marked(judge, hero.uuid, move, false);
          await expect.poll(() => armour(sheet)).toBe(bare);
        });
      }
      await shut(sheet);
    }

    await give(ledger, skirmisher, { name: `Heavy coat ${tag}`, type: "armor", system: { type: "heavy", equipped: true, ac: { value: 5 } } });
    const sheet = await openSheet(judge, skirmisher.uuid);
    const armoured = await armour(sheet);
    await marked(judge, skirmisher.uuid, "charging", true);
    await expect.poll(() => armour(sheet), { message: "Armor Class lost in heavy armour" }).toBeLessThan(armoured);
  });

test("the cast card of a caster with Quiet Magic carries its line, and another caster's does not @corpus",
  { annotation: { type: "replaces", description: "hand check: Quiet Magic: its holder cast card has the line" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const quiet = await imported(judge, "def.prof.quietMagic");
    const line = label("ACKS-MAGIC.cast.line.quiet", { ability: quiet.name });
    const before = await cardsHolding(judge, line);
    for (const [which, held] of /** @type {[string, boolean][]} */ ([["loud", false], ["hushed", true]])) {
      const hero = await character(ledger, `Speaker ${tag} ${which}`, { spells: { enabled: true } });
      if (held) await give(ledger, hero, quiet);
      const spell = await give(ledger, hero, recorded({ name: `Murmur ${tag} ${which}`, type: "spell", system: { lvl: 1 } },
        { spell: { effects: [{ type: "damage", roll: "1d6", appliesTo: "target", saveEffect: "none" }] } }));
      const sheet = await openSheet(judge, hero.uuid);
      await cast(sheet, spell, "left");
      const posted = await inChat(judge, spell.name);
      await expect(posted.first()).toBeVisible();
      await stored(judge, spell.uuid, "system.cast").toBe(1);
      if (held) await expect(posted.filter({ hasText: line })).toHaveCount(1);
      await expect.poll(() => cardsHolding(judge, line)).toBe(before + (held ? 1 : 0));
      await shut(sheet);
    }
  });

test("a conjured creature that would turn hostile leaves instead when a caster with Words of Command and Obedience loses concentration @corpus",
  { annotation: { type: "replaces", description: "hand check: Words of Command and Obedience: break concentration on a creature whose spell turns it hostile: it leaves" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const words = await imported(judge, "def.power.wordsOfCommandAndObedience");
    const conjured = await ledger.create("Actor", { name: `Conjured ${tag}`, type: "monster" });
    const scene = await ledger.create("Scene", { name: `Conjuring scene ${tag}`, width: 2000, height: 2000 });
    for (const [which, held] of /** @type {[string, boolean][]} */ ([["unaided", false], ["commanding", true]])) {
      const hero = await character(ledger, `Conjurer ${tag} ${which}`, { spells: { enabled: true } });
      if (held) await give(ledger, hero, words);
      const spell = await give(ledger, hero, recorded({ name: `Conjuring ${tag} ${which}`, type: "spell", system: { lvl: 1 } },
        { spell: { effects: [{ type: "summon", ref: conjured.uuid, amount: 1, summonFormat: "conjuration", control: "obedient", controlEnd: "hostile" }] } }));
      const castId = `${tag}${which}`;
      // The creature and the concentration as a cast leaves them.
      const token = await ledger.create("Token", recordedToken({ name: conjured.name, actorId: conjured.id, actorLink: false, disposition: 1, x: held ? 600 : 300, y: 300 },
        { summonedBy: hero.uuid, summon: { castId, sourceUuid: conjured.uuid, name: conjured.name, spellId: spell.id, at: 0 } }), { parent: scene.uuid });
      const holding = await afflict(ledger, hero, recorded({ name: `Holding ${tag} ${which}`, statuses: ["concentrating"] },
        { spellEffect: { role: "caster", held: "mobile", castId, casterUuid: hero.uuid, spellUuid: spell.uuid } }));
      await stored(judge, token.uuid, "disposition").toBe(1);

      await ledger.sweepTracked({ only: [holding.uuid] });
      if (held) await stored(judge, token.uuid, "disposition").toBe(null);
      else {
        await stored(judge, token.uuid, "disposition").toBe(-1);
        await stored(judge, token.uuid, "delta.flags.acks-extras.summon.lost").toBe("hostile");
      }
    }
  });
