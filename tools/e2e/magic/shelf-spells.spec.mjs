// @ts-check
/**
 * Imported spells of the third level and up, cast from a character's Magic tab
 * and, for a ritual, from its finished project. The spells are the world's own
 * imported documents; casters, targets and the lesser spells beside them are
 * the test's. No figure of the book stands here: a step compares two casts, or
 * reads the figure off the imported document.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc>, track: (uuid: string, kind: string) => void }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/** @typedef {{uuid: string, name: string, at: Record<string, unknown>}} IndexRow */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<IndexRow[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, tab, shut, stored, cardsHolding, sidebarTab, viewScene, rig, advanceDay, tagOf, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART, recorded, valuesOf, controlled, castCards } = fixtures.casts;
const { put, target: aim, worked } = fixtures.play;

/** @typedef {{type: string, key?: string, roll?: string, reversed?: boolean, healKind?: string, lasts?: string, recur?: string, pick?: string, pickOption?: string, note?: string, unread?: string[]}} Row an effect row */
/** @typedef {{lists?: unknown[], ritual?: boolean, effects?: Row[]}} SpellFlag */
/** @typedef {{name: string, _id?: string, system: {lvl?: number}, flags: {"acks-extras": {spell?: SpellFlag}}}} SpellData an imported spell's data */
/** @typedef {{statuses?: string[], flags?: {"acks-extras"?: {spellEffect?: {spellUuid?: string}, conditionStacks?: number}}}} Effect */
/** @typedef {{system: {hp: {value: number}}, effects: Effect[]}} ActorData */

/** @type {(text: string) => SpellData} */
const parseSpell = JSON.parse;
/** @type {(text: string) => ActorData} */
const parseActor = JSON.parse;
/** @type {(text: string) => {tokens: {_id: string, actorId: string}[]}} */
const parseScene = JSON.parse;

const COOKBOOK = "flags.acks-extras.cookbook.id";
const TEMPORARY = "acks-extras.temporary";
const M = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data = {}) => label(`ACKS-MAGIC.cast.${key}`, data);
/** Every die at its top face, where a saving throw always passes; and at its lowest, where it always fails. */
const [TOP, LOW] = [0, 0.9999];
/** Hit points no single spell here takes away whole. */
const PLENTY = 5000;
/** The healing rate the system works out for that many: with any other it writes its own while the character is made, and Foundry refuses that write. */
const RATE = "166d10";

/** The effect rows of a spell's data. */
const rowsOf = (/** @type {SpellData} */ data) => data.flags["acks-extras"].spell?.effects ?? [];

/**
 * The imported spell of a cookbook id, as data to make again; the test is blocked where the world has none.
 * @param {Page} judge
 * @param {string} id
 * @returns {Promise<SpellData>}
 */
async function imported(judge, id) {
  const ref = `def.spell.${id}`;
  const found = (await indexRows(judge, "spell", [COOKBOOK])).find((row) => row.at[COOKBOOK] === ref);
  if (!found) return blocked(`needs import: ${ref}`);
  const data = parseSpell(await wholeOf(judge, found.uuid));
  delete data._id;
  return data;
}

/** An imported spell as one its holder casts from the first level's row: no class list to answer and, for a ritual, no project to open. */
const castable = (/** @type {SpellData} */ data) => {
  const copy = structuredClone(data);
  copy.system.lvl = 1;
  Object.assign(copy.flags["acks-extras"].spell ?? {}, { lists: [], ritual: false });
  return copy;
};

/** A spell of the test's own with these effect rows. */
const plain = (/** @type {string} */ name, /** @type {object[]} */ effects = []) => recorded({ name, type: "spell", system: { lvl: 1 } }, { spell: { lists: [], effects } });
const hurting = (/** @type {string} */ name, /** @type {number} */ by) => plain(name, [{ key: "hit", type: "damage", appliesTo: "target", saveEffect: "none", delivery: "none", lasts: "instant", roll: String(by) }]);

/**
 * People standing beside each other on a viewed scene.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {string} tag
 * @param {Record<string, number>} people  each one's name and hit points
 */
async function party(judge, ledger, tag, people) {
  const scene = await ledger.create("Scene", { name: `Shelf scene ${tag}`, width: 2000, height: 2000, grid: { size: 100, distance: 5, units: "ft" } });
  /** @type {{actor: Doc, token: Doc}[]} */
  const made = [];
  for (const [i, [name, hp]] of Object.entries(people).entries()) {
    const actor = await ledger.create("Actor", { name: `${name} ${tag}`, type: "character", system: {
      details: { level: 1 }, hp: { value: hp, max: PLENTY, bhr: RATE }, fight: { healingrate: RATE }, spells: { enabled: true },
    } });
    const token = await ledger.create("Token", { name: actor.name, actorId: actor.id, actorLink: true, x: 500 + 200 * i, y: 500, sight: { enabled: true } }, { parent: scene.uuid });
    made.push({ actor, token });
  }
  await viewScene(judge, scene.id);
  return { scene, made };
}

/** One member of a party made by `party`. */
const member = (/** @type {{actor: Doc, token: Doc}[]} */ made, /** @type {number} */ at) => made[at] ?? blocked("no such person in the test's party");

/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const give = (ledger, actor, data) => ledger.create("Item", data, { parent: actor.uuid });

/** @typedef {{level?: number, at?: Doc[], pick?: [string, string], reversed?: boolean, look?: (dialog: Locator) => Promise<void>, press?: "cast" | "cancel", throws?: Doc[]}} How `throws` names each target the cast opens an attack window for, in turn */

/** Answer an open cast window: its form, its level where it asks one, its choice and its targets. */
async function answer(/** @type {Page} */ judge, /** @type {Locator} */ dialog, /** @type {How} */ { level = 9, at = [], pick, reversed = false, look, press = "cast" }) {
  if (reversed) await dialog.locator('input[name="mode"][value="reversed"]').check({ force: true });
  if (pick) await dialog.locator(`input[data-pick="${pick[0]}"][value="${pick[1]}"]`).check({ force: true });
  const typed = dialog.locator('input[name="casterLevel"]');
  if (await typed.count()) {
    await typed.fill(String(level));
    await typed.press("Tab");
  }
  if (at.length) {
    // What the test aimed at before stands as a target of this cast too, until it is taken off.
    const aimed = dialog.locator('[data-action="untarget"]');
    for (let left = await aimed.count(); left > 0; left--) {
      await aimed.first().click();
      await expect(aimed).toHaveCount(left - 1);
    }
    const actors = await sidebarTab(judge, "actors");
    for (const target of at) await actors.locator(`[data-entry-id="${target.id}"]`).dragTo(dialog.getByText(M("dialog.drop")));
    await expect(dialog.locator('[data-action="untarget"]')).toHaveCount(at.length);
  }
  if (look) await look(dialog);
  await dialog.locator(`[data-action="${press}"]`).click();
  await expect(dialog).toHaveCount(0);
}

/** The card a cast has posted since these, held by its own id: what is posted after it never takes its place. */
async function cardSince(/** @type {Page} */ judge, /** @type {string} */ spell, /** @type {string[]} */ before) {
  await expect.poll(async () => (await castCards(judge)).length, { message: `the card of ${spell}` }).toBeGreaterThan(before.length);
  const id = (await castCards(judge)).find((one) => !before.includes(one)) ?? "";
  const card = (await sidebarTab(judge, "chat")).locator(`[data-message-id="${id}"]`);
  await expect(card).toContainText(spell);
  return card;
}

/** Cast a held spell through its window, opened by a right click on Cast, and answer the last card it posted. */
async function cast(/** @type {Page} */ judge, /** @type {Doc} */ caster, /** @type {Doc} */ spell, /** @type {How} */ how = {}) {
  const before = await castCards(judge);
  const sheet = await openSheet(judge, caster.uuid);
  await tab(sheet, "magic");
  const dialog = await opens(sheet.locator(`[data-item-id="${spell.id}"] [data-action="spellCast"]`).first(), "right");
  await answer(judge, dialog, how);
  for (const target of how.throws ?? []) {
    const asked = judge.locator(PART.attackWindow).filter({ hasText: target.name });
    await asked.locator('button[type="submit"]').click();
    await expect(asked).toHaveCount(0);
  }
  await shut(sheet);
  return how.press === "cancel" ? dialog : cardSince(judge, spell.name, before);
}

const actorOf = async (/** @type {Page} */ judge, /** @type {Doc} */ actor) => parseActor(await wholeOf(judge, actor.uuid));
const hpOf = async (/** @type {Page} */ judge, /** @type {Doc} */ actor) => (await actorOf(judge, actor)).system.hp.value;
/** Whether a record of the spell stands on the actor. */
const holds = async (/** @type {Page} */ judge, /** @type {Doc} */ actor, /** @type {Doc} */ spell) => (await actorOf(judge, actor)).effects.some((e) => e.flags?.["acks-extras"]?.spellEffect?.spellUuid === spell.uuid);
const bears = (/** @type {Page} */ judge, /** @type {Doc} */ actor, /** @type {Doc} */ spell) => expect.poll(() => holds(judge, actor, spell), { message: `${spell.name} on ${actor.name}` });
/** The temporary hit points an actor carries. */
const spare = async (/** @type {Page} */ judge, /** @type {Doc} */ actor) => (await actorOf(judge, actor)).effects.filter((e) => e.statuses?.includes(TEMPORARY)).reduce((sum, e) => sum + (e.flags?.["acks-extras"]?.conditionStacks ?? 0), 0);
const spareIs = (/** @type {Page} */ judge, /** @type {Doc} */ actor) => expect.poll(() => spare(judge, actor), { message: `temporary hit points of ${actor.name}` });
const hpIs = (/** @type {Page} */ judge, /** @type {Doc} */ actor) => expect.poll(() => hpOf(judge, actor), { message: `hit points of ${actor.name}` });

const setHp = (/** @type {Page} */ judge, /** @type {Doc} */ actor, /** @type {number} */ value) => put(judge, actor.uuid, { "system.hp.value": value });
const move = (/** @type {Page} */ judge, /** @type {Doc} */ token, /** @type {number} */ y) => put(judge, token.uuid, { y });

/** Attack a token with a weapon's row on the Rolls tab and answer the attack's card. */
async function strike(/** @type {Page} */ judge, /** @type {Doc} */ actor, /** @type {Doc} */ arm, /** @type {Doc} */ foe) {
  await aim(judge, foe.id);
  const sheet = await openSheet(judge, actor.uuid);
  await tab(sheet, "rolls");
  const before = await cardsHolding(judge);
  await rig(judge, TOP);
  const window = await opens(sheet.locator(`[data-action="roll"][data-roll^="wpn:${arm.id}:"]`).first());
  await window.locator('button[type="submit"]').first().click();
  await expect.poll(() => cardsHolding(judge), { message: "the attack's card" }).toBeGreaterThan(before);
  await shut(sheet);
  const chat = await sidebarTab(judge, "chat");
  return chat.locator("[data-message-id]").filter({ hasText: actor.name }).last();
}
const blade = (/** @type {string} */ name) => ({ name, type: "weapon", system: { melee: true, missile: false, equipped: true, damage: { base: { formula: "1d4" } } } });

/** The row a card gives a target. */
const rowFor = (/** @type {Locator} */ card, /** @type {Doc} */ target) => card.locator("tr").filter({ hasText: target.name });

test("every imported spell has its figures read, and a row of each kind opens in the editor and is stored as it was @corpus",
  { annotation: { type: "replaces", description: "hand check: levels 2 to 9: the spells import with no blank figure, and their rows open and save in the row editor" } }, async ({ judge, ledger }) => {
    test.slow();
    const rows = await indexRows(judge, "spell", [COOKBOOK]);
    const spells = rows.filter((row) => (/** @type {string} */ (row.at[COOKBOOK] ?? "")).startsWith("def.spell."));
    if (!spells.length) blocked("needs import: the spells");
    /** @type {string[]} */
    const blank = [];
    /** @type {Map<string, {data: SpellData, at: number}>} The first row met of each kind. */
    const kinds = new Map();
    for (const { uuid } of spells) {
      const data = parseSpell(await wholeOf(judge, uuid));
      for (const [at, row] of rowsOf(data).entries()) {
        if (row.unread?.length) blank.push(`${data.name}, row ${at + 1}: ${row.unread.join(", ")}`);
        const kind = `${row.type} ${row.healKind ?? ""} ${row.reversed ? "reversed" : ""} ${row.recur ?? ""}`;
        if (!kinds.has(kind)) kinds.set(kind, { data, at });
      }
    }
    expect.soft(blank, "figures the import left blank").toEqual([]);
    expect(kinds.size).toBeGreaterThan(10);
    for (const [kind, { data, at }] of kinds) {
      const copy = structuredClone(data);
      delete copy._id;
      const spell = await ledger.create("Item", copy);
      const before = rowsOf(parseSpell(await wholeOf(judge, spell.uuid)));
      const sheet = await openSheet(judge, spell.uuid);
      await tab(sheet, "mechanics");
      const editor = await opens(sheet.locator(`[data-action="effectEdit"][data-index="${at}"]`));
      // The editor stores its whole form on any change, so its kind is chosen again as it stands.
      const type = editor.locator('select[name="type"]');
      await expect(type).toHaveValue(before[at]?.type ?? "");
      await type.dispatchEvent("change");
      await shut(editor);
      await shut(sheet);
      expect.soft(rowsOf(parseSpell(await wholeOf(judge, spell.uuid))), `${data.name}, a row of the kind ${kind.trim()}`).toEqual(before);
    }
  });

test("Remove Curse ends a curse and leaves the other spells on its target @corpus", { annotation: { type: "replaces", description: "hand check: level 3: Remove Curse ends the curse and leaves other spells" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const remove = await imported(judge, "removeCurse");
  const { made } = await party(judge, ledger, tag, { Lifter: 20, Cursed: 20 });
  const [lifter, cursed] = [member(made, 0).actor, member(made, 1).actor];
  const lasting = { appliesTo: "target", saveEffect: "none", lasts: "duration" };
  const curse = await give(ledger, lifter, plain(`Test curse ${tag}`, [{ key: "ill", type: "curse", note: "Ill luck", ...lasting }]));
  const other = await give(ledger, lifter, plain(`Test shape ${tag}`, [{ key: "shape", type: "transform", note: "A new shape", ...lasting }]));
  const held = await give(ledger, lifter, castable(remove));
  for (const spell of [curse, other]) {
    await cast(judge, lifter, spell, { at: [cursed] });
    await bears(judge, cursed, spell).toBe(true);
  }
  await rig(judge, TOP);
  await cast(judge, lifter, held, { at: [cursed] });
  await bears(judge, cursed, curse).toBe(false);
  await bears(judge, cursed, other).toBe(true);
});

test("Invisibility ends on an attack or a cast and not on a move in a fight, Inaudibility on harm, a failed save or a cast @corpus",
  { annotation: { type: "replaces", description: "hand check: level 3: Invisibility ends when the bearer attacks or casts, not by moving in a fight; Inaudibility ends on damage, a failed save or a cast" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [unseen, unheard] = [await imported(judge, "invisibility"), await imported(judge, "inaudibility")];
    const { scene, made } = await party(judge, ledger, tag, { Hider: 200, Veiled: 200, Watcher: 200 });
    const [{ actor: hider }, { actor: veiled, token }, { token: watcher }] = [member(made, 0), member(made, 1), member(made, 2)];
    const arm = await give(ledger, veiled, blade(`Test blade ${tag}`));
    const word = await give(ledger, veiled, plain(`Test word ${tag}`, [{ key: "word", type: "transform", note: "A word", appliesTo: "self", saveEffect: "none", lasts: "instant" }]));
    const [hide, hush] = [await give(ledger, hider, castable(unseen)), await give(ledger, hider, castable(unheard))];

    const combat = await ledger.create("Combat", { scene: scene.id, active: true });
    for (const { actor, token: stands } of made) await ledger.create("Combatant", { tokenId: stands.id, sceneId: scene.id, actorId: actor.id, initiative: 1 }, { parent: combat.uuid });

    /** @type {Record<string, () => Promise<unknown>>} */
    const causes = {
      attack: () => strike(judge, veiled, arm, watcher),
      cast: () => cast(judge, veiled, word),
      damage: async () => setHp(judge, veiled, (await hpOf(judge, veiled)) - 1),
      save: async () => {
        const sheet = await openSheet(judge, veiled.uuid);
        await tab(sheet, "rolls");
        await rig(judge, LOW);
        const board = await opens(sheet.locator(`${PART.row}[data-roll^="save:"]`).first(), "right");
        await board.locator('button[type="submit"], button[data-action="once"]').first().click();
        await shut(sheet);
      },
    };
    for (const [spell, ends] of /** @type {[Doc, string[]][]} */ ([[hide, ["attack", "cast"]], [hush, ["damage", "save", "cast"]]])) {
      for (const cause of ends) {
        await test.step(`${spell.name}: ${cause}`, async () => {
          await cast(judge, hider, spell, { at: [veiled] });
          await bears(judge, veiled, spell).toBe(true);
          await move(judge, token, cause === "cast" ? 700 : 600);
          await stored(judge, token.uuid, "y").toBe(cause === "cast" ? 700 : 600);
          expect(await holds(judge, veiled, spell), "a move leaves it").toBe(true);
          await causes[cause]?.();
          await bears(judge, veiled, spell).toBe(false);
          await move(judge, token, 500);
        });
      }
    }
  });

test("Lightless Vision changes the sight of its target's token alone, and it goes with the spell @corpus", { annotation: { type: "replaces", description: "hand check: level 3: Lightless Vision gives the target token its sight, not the casters; it goes at the end" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spell = await imported(judge, "lightlessVision");
  const { made } = await party(judge, ledger, tag, { Giver: 20, Seer: 20 });
  const [giver, seer] = [member(made, 0), member(made, 1)];
  const sightOf = async (/** @type {Doc} */ token) => {
    const { visionMode, range } = /** @type {{visionMode: string, range: number | null}} */ (await worked(judge, token.uuid, "sight"));
    return `${visionMode} ${range}`;
  };
  const [hers, theirs] = [await sightOf(giver.token), await sightOf(seer.token)];
  const held = await give(ledger, giver.actor, castable(spell));
  await cast(judge, giver.actor, held, { at: [seer.actor] });
  await expect.poll(() => sightOf(seer.token)).not.toBe(theirs);
  expect(await sightOf(giver.token)).toBe(hers);
  await expect(async () => {
    await advanceDay(judge);
    expect(await holds(judge, seer.actor, held)).toBe(false);
  }).toPass();
  await expect.poll(() => sightOf(seer.token)).toBe(theirs);
});

test("Growth and its reverse stand on the Dungeonbashing throw @corpus", { annotation: { type: "replaces", description: "hand check: level 3: Growth and its reverse change the Dungeonbashing throw" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spell = await imported(judge, "growth");
  const { made } = await party(judge, ledger, tag, { Shaper: 20, Grown: 20, Shrunk: 20 });
  const [shaper, grown, shrunk] = [member(made, 0).actor, member(made, 1).actor, member(made, 2).actor];
  const held = await give(ledger, shaper, castable(spell));
  /** The words of the card the row posts. */
  const thrown = async (/** @type {Doc} */ who) => {
    const sheet = await openSheet(judge, who.uuid);
    await tab(sheet, "rolls");
    const before = await cardsHolding(judge);
    await rig(judge, TOP);
    await sheet.locator(`${PART.row}[data-roll="adv:dungeonbashing"]`).first().click();
    await expect.poll(() => cardsHolding(judge)).toBeGreaterThan(before);
    await shut(sheet);
    const chat = await sidebarTab(judge, "chat");
    return chat.locator("[data-message-id]").last();
  };
  for (const [who, reversed] of /** @type {[Doc, boolean][]} */ ([[grown, false], [shrunk, true]])) {
    await expect(await thrown(who)).not.toContainText(spell.name);
    await cast(judge, shaper, held, { at: [who], reversed });
    await bears(judge, who, held).toBe(true);
    await expect(await thrown(who)).toContainText(spell.name);
  }
});

test("a caster's level raises Lightning Strike's dice to their most, Animate Undead's count and Cure Serious Injury's healing @corpus",
  { annotation: { type: "replaces", description: "hand check: levels 3 and 4: Lightning Strike dice stop at the most; Animate Undead most follows the level; Cure Serious Injury adds by level; Hellhounds by level" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [strikes, undead, cure, hounds] = [await imported(judge, "lightningStrike"), await imported(judge, "animateUndead"), await imported(judge, "cureSeriousInjury"), await imported(judge, "summonHellhounds")];
    const { made } = await party(judge, ledger, tag, { Adept: 20, Subject: PLENTY });
    const [adept, subject] = [member(made, 0).actor, member(made, 1).actor];

    await test.step("Lightning Strike", async () => {
      const held = await give(ledger, adept, castable(strikes));
      /** @type {number[]} */
      const lost = [];
      for (const level of [2, 40, 60]) {
        await setHp(judge, subject, PLENTY);
        await rig(judge, LOW);
        await cast(judge, adept, held, { level, at: [subject] });
        await hpIs(judge, subject).toBeLessThan(PLENTY);
        lost.push(PLENTY - (await hpOf(judge, subject)));
      }
      const [low = 0, high = 0, higher = 0] = lost;
      // Each die comes up one, so the damage is the number of dice.
      expect(low).toBeGreaterThan(0);
      expect(high, "more levels, more dice").toBeGreaterThan(low);
      expect(high, "the most stops the dice short of the levels").toBeLessThan(low * 20);
      expect(higher, "the most holds at any level above it").toBe(high);
    });

    await test.step("Cure Serious Injury", async () => {
      const held = await give(ledger, adept, castable(cure));
      /** @type {number[]} */
      const healed = [];
      for (const level of [7, 8, 12]) {
        await setHp(judge, subject, 10);
        await rig(judge, LOW);
        await cast(judge, adept, held, { level, at: [subject], pick: ["cure", "heal"] });
        await hpIs(judge, subject).toBeGreaterThan(10);
        healed.push(await hpOf(judge, subject));
      }
      const [first = 0, second = 0, third = 0] = healed;
      const step = second - first;
      expect(step, "a level more heals more").toBeGreaterThan(0);
      expect(third - first, "five levels, five times as much").toBe(5 * step);
    });

    for (const [data, levels] of /** @type {[SpellData, number[]][]} */ ([[undead, [3, 6]], [hounds, [7, 20]]])) {
      await test.step(data.name, async () => {
        const held = await give(ledger, adept, castable(data));
        /** @type {string[]} */
        const most = [];
        for (const level of levels) {
          await cast(judge, adept, held, { level, press: "cancel", look: async (dialog) => {
            const count = dialog.locator('input[name="summonCount"]');
            const line = dialog.locator(PART.summonCap);
            most.push(await line.count() ? await line.innerText() : await count.inputValue());
          } });
        }
        const [few = 0, many = 0] = most.map((text) => Number(/\d+/u.exec(text)?.[0]));
        expect(few).toBeGreaterThan(0);
        if (data === undead) expect(many, "twice the level, twice the most").toBe(2 * few);
        else expect(many).toBeGreaterThan(few);
      });
    }
  });

test("a summoning spell of the shelf puts its creatures on the map @corpus", { annotation: { type: "replaces", description: "hand check: summoning: cast one ordinary summoning spell" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const spell = await imported(judge, "animateUndead");
  const { scene, made } = await party(judge, ledger, tag, { Raiser: 20 });
  const raiser = member(made, 0).actor;
  const held = await give(ledger, raiser, castable(spell));
  const known = new Set((await indexRows(judge, "monster")).map((row) => row.uuid));
  const tokens = async () => parseScene(await wholeOf(judge, scene.uuid)).tokens.length;
  const sheet = await openSheet(judge, raiser.uuid);
  await tab(sheet, "magic");
  const dialog = await opens(sheet.locator(`[data-item-id="${held.id}"] [data-action="spellCast"]`).first(), "right");
  if (!(await dialog.locator('select[name="summonRef"] option').count())) blocked("needs import: the skeleton of the Monstrous Manual");
  await answer(judge, dialog, { level: 3, look: (open) => open.locator('input[name="summonCount"]').fill("2") });
  await shut(sheet);
  // A spell with no place of its own for them asks for a click on the map.
  const board = judge.locator("#board");
  await expect(async () => {
    if ((await tokens()) < 3) await board.click({ position: { x: 640, y: 420 }, force: true });
    await expect.poll(tokens, { timeout: 4000 }).toBe(3);
  }).toPass({ timeout: 40_000 });
  for (const row of await indexRows(judge, "monster")) if (!known.has(row.uuid)) ledger.track(row.uuid, "Actor");
});

test("Death Ward turns a death spell aside and no other @corpus", { annotation: { type: "replaces", description: "hand check: level 4: Death Ward on a target, then a death spell: immune; another spell still lands" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [ward, dismember, bolt] = [await imported(judge, "deathWard"), await imported(judge, "dismember"), await imported(judge, "thunderbolt")];
  const { made } = await party(judge, ledger, tag, { Killer: 20, Warded: 500, Bare: 500 });
  const [killer, warded, bare] = [member(made, 0).actor, member(made, 1).actor, member(made, 2).actor];
  await cast(judge, killer, await give(ledger, killer, castable(ward)), { at: [warded] });
  await rig(judge, LOW);
  const card = await cast(judge, killer, await give(ledger, killer, castable(dismember)), { at: [warded, bare] });
  await hpIs(judge, bare).toBeLessThan(500);
  expect(await hpOf(judge, warded)).toBe(500);
  for (const words of ["gate.immune", "state.exempt"]) await expect(rowFor(card, warded)).toContainText(M(words));
  await cast(judge, killer, await give(ledger, killer, castable(bolt)), { at: [warded] });
  await hpIs(judge, warded).toBeLessThan(500);
});

test("Spirit of Healing heals again on each of the caster's turns, and Trollblood at the start of each of its bearer's @corpus",
  { annotation: { type: "replaces", description: "hand check: level 4: Spirit of Healing heals again on each of its turns; level 6: Trollblood healing is offered at the start of each of the caster turns" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [spirit, troll] = [await imported(judge, "spiritOfHealing"), await imported(judge, "trollblood")];
    const { made } = await party(judge, ledger, tag, { Healer: 50, Hurt: 50 });
    const [{ actor: healer }, hurt] = [member(made, 0), member(made, 1)];
    await aim(judge, hurt.token.id);
    for (const [data, who, moment] of /** @type {[SpellData, Doc, string][]} */ ([[spirit, hurt.actor, "casterTurn"], [troll, healer, "bearerStart"]])) {
      await test.step(data.name, async () => {
        const held = await give(ledger, healer, castable(data));
        const card = await cast(judge, healer, held, data === spirit ? { at: [hurt.actor] } : {});
        const prompts = judge.locator("#chat [data-message-id]").filter({ hasText: label("ACKS-MAGIC.cast.recur.title", { name: held.name }) });
        for (const round of [1, 2]) {
          const before = await hpOf(judge, who);
          await card.locator('[data-action="magicCastNextRound"]').click();
          await expect(prompts).toHaveCount(round);
          await expect(prompts.last()).toContainText(M(`recur.moment.${moment}`));
          await prompts.last().locator('[data-action="magicCastRoll"]').first().click();
          await hpIs(judge, who).toBeGreaterThan(before);
        }
      });
    }
  });

test("the hit point window gives and sets temporary hit points, plain damage and an attack take them first, and Undo gives them back",
  { annotation: { type: "replaces", description: "hand check: level 5: the hit point window Temporary with Heal and Set to; an attack Apply and Undo on temporary hit points" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const { made } = await party(judge, ledger, tag, { Striker: 50, Braced: 50 });
    const [{ actor: striker }, { actor: braced, token }] = [member(made, 0), member(made, 1)];
    await sidebarTab(judge, "actors");
    await controlled(judge, token.id);
    const window = await opens(judge.locator('button[data-tool="acksHitPoints"]'));
    const change = async (/** @type {string} */ mode, /** @type {number} */ amount, /** @type {boolean} */ temporary) => {
      await window.locator(`input[name="mode"][value="${mode}"]`).check({ force: true });
      await window.locator('input[name="amount"]').fill(String(amount));
      await window.locator('input[name="amount"]').press("Tab");
      await window.locator('input[name="temporary"]').setChecked(temporary, { force: true });
      await window.locator('[data-action="apply"]').click();
    };
    await change("heal", 6, true);
    await spareIs(judge, braced).toBe(6);
    await change("set", 9, true);
    await spareIs(judge, braced).toBe(9);
    expect(await hpOf(judge, braced), "the real ones stand").toBe(50);
    await change("damage", 7, false);
    await spareIs(judge, braced).toBe(2);
    expect(await hpOf(judge, braced)).toBe(50);
    await shut(window);

    // The die comes up four: two from what is left of the temporary ones, two from the real ones.
    const card = await strike(judge, striker, await give(ledger, striker, blade(`Test blade ${tag}`)), token);
    const press = card.locator(PART.attackApply);
    await press.first().click();
    await spareIs(judge, braced).toBe(0);
    await hpIs(judge, braced).toBe(48);
    await press.filter({ hasText: label("ACKS-LIB.attackApply.undo") }).click();
    await hpIs(judge, braced).toBe(50);
    await spareIs(judge, braced).toBe(2);
  });

test("Vigor's temporary hit points go with the spell, and Soul Eating slays past them and gives its caster some @corpus",
  { annotation: { type: "replaces", description: "hand check: level 5: Vigor end takes what is left of its temporary hit points; a slaying takes a target with temporary hit points to 0; level 6: Soul Eating" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [vigor, eating] = [await imported(judge, "vigor"), await imported(judge, "soulEating")];
    const { made } = await party(judge, ledger, tag, { Eater: 50, Prey: 50 });
    const [eater, prey] = [member(made, 0).actor, member(made, 1).actor];
    const strength = await give(ledger, eater, castable(vigor));
    const hit = await give(ledger, eater, hurting(`Test sting ${tag}`, 1));
    await rig(judge, TOP);
    await cast(judge, eater, strength, { at: [prey] });
    await spareIs(judge, prey).toBeGreaterThan(1);
    const full = await spare(judge, prey);
    await cast(judge, eater, hit, { at: [prey] });
    await spareIs(judge, prey).toBe(full - 1);
    await advanceDay(judge);
    await bears(judge, prey, strength).toBe(false);
    await spareIs(judge, prey).toBe(0);
    expect(await hpOf(judge, prey)).toBe(50);

    await cast(judge, eater, strength, { at: [prey] });
    await spareIs(judge, prey).toBeGreaterThan(1);
    await rig(judge, LOW);
    const card = await cast(judge, eater, await give(ledger, eater, castable(eating)), { at: [prey] });
    await hpIs(judge, prey).toBe(0);
    await expect(rowFor(card, prey).filter({ hasText: M("detail.slain") })).toHaveCount(1);
    await spareIs(judge, eater).toBeGreaterThan(0);
  });

test("AX2's sleep holds through harm and time until a dispelling, and its sickness takes the form picked and goes with Cure Disease @corpus",
  { annotation: { type: "replaces", description: "hand check: AX2 pp. 155 and 157: the sleep nothing natural wakes, and the disease that changes its bearer" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [sleep, sickness, dispelling, curing] = [await imported(judge, "ax2Spell15"), await imported(judge, "ax2Spell25"), await imported(judge, "dispelMagic"), await imported(judge, "cureDisease")];
    const { made } = await party(judge, ledger, tag, { Weaver: 50, Sleeper: 50 });
    const [weaver, sleeper] = [member(made, 0).actor, member(made, 1).actor];
    const [lull, infect, lift, cure] = [await give(ledger, weaver, castable(sleep)), await give(ledger, weaver, castable(sickness)), await give(ledger, weaver, castable(dispelling)), await give(ledger, weaver, castable(curing))];
    const under = async (/** @type {string} */ status) => (await actorOf(judge, sleeper)).effects.some((e) => e.statuses?.includes(status));

    await rig(judge, TOP);
    await cast(judge, weaver, lull, { at: [sleeper] });
    expect(await holds(judge, sleeper, lull), "a save turns the sleep aside").toBe(false);
    await rig(judge, LOW);
    await cast(judge, weaver, lull, { at: [sleeper] });
    await expect.poll(() => under("unconscious")).toBe(true);
    await setHp(judge, sleeper, 40);
    await advanceDay(judge);
    expect(await holds(judge, sleeper, lull), "harm and a day leave it").toBe(true);

    const forms = rowsOf(sickness).filter((row) => row.pick);
    const [first, last] = [forms[0], forms.at(-1)];
    if (!first?.note || !last?.note) blocked("the forms the page lists");
    const card = await cast(judge, weaver, infect, { at: [sleeper], pick: ["form", last?.pickOption ?? ""] });
    await expect.poll(() => under("diseased")).toBe(true);
    await expect(card).toContainText(last?.note ?? "");
    await expect(card).not.toContainText(first?.note ?? "");

    await rig(judge, TOP);
    await cast(judge, weaver, lift, { at: [sleeper] });
    await bears(judge, sleeper, lull).toBe(false);
    expect(await under("diseased"), "no dispelling ends a disease").toBe(true);
    await cast(judge, weaver, cure, { at: [sleeper] });
    await expect.poll(() => under("diseased")).toBe(false);
  });

test("AX2's stone fangs throw at each target up to the caster's level, new flesh calls the creature dropped, and shaped stone says its limits @corpus",
  { annotation: { type: "replaces", description: "hand check: AX2 pp. 155, 158 and 160: an attack throw a target, a creature of the Judge's own, and the stone's volume on the card" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const [fangs, flesh, stone] = [await imported(judge, "ax2Spell16"), await imported(judge, "ax2Spell32"), await imported(judge, "ax2Spell42")];
    const { scene, made } = await party(judge, ledger, tag, { Shaper: 50, Near: PLENTY, Far: PLENTY });
    const [shaper, near, far] = [member(made, 0).actor, member(made, 1).actor, member(made, 2).actor];
    await rig(judge, TOP);
    await cast(judge, shaper, await give(ledger, shaper, castable(fangs)), { level: 2, at: [near, far], throws: [near, far] });
    for (const who of [near, far]) await hpIs(judge, who).toBeLessThan(PLENTY);

    const beast = await ledger.create("Actor", { name: `Test beast ${tag}`, type: "monster" });
    const held = await give(ledger, shaper, castable(flesh));
    const tokens = async () => parseScene(await wholeOf(judge, scene.uuid)).tokens.length;
    const sheet = await openSheet(judge, shaper.uuid);
    await tab(sheet, "magic");
    const dialog = await opens(sheet.locator(`[data-item-id="${held.id}"] [data-action="spellCast"]`).first(), "right");
    await dialog.getByText(M("dialog.summonDrop")).waitFor();
    await answer(judge, dialog, { look: async (open) => {
      await expect(open.locator('[data-action="cast"]')).toBeDisabled();
      const actors = await sidebarTab(judge, "actors");
      await actors.locator(`[data-entry-id="${beast.id}"]`).dragTo(open.getByText(M("dialog.summonDrop")));
      await expect(open.getByText(beast.name).first()).toBeVisible();
    } });
    await shut(sheet);
    const board = judge.locator("#board");
    await expect(async () => {
      if ((await tokens()) < 4) await board.click({ position: { x: 640, y: 420 }, force: true });
      await expect.poll(tokens, { timeout: 4000 }).toBe(4);
    }).toPass({ timeout: 40_000 });

    const shape = await give(ledger, shaper, castable(stone));
    const again = await openSheet(judge, shaper.uuid);
    await tab(again, "magic");
    await answer(judge, await opens(again.locator(`[data-item-id="${shape.id}"] [data-action="spellCast"]`).first(), "right"), {});
    await shut(again);
    // Nobody is aimed at, so its card holds no table of targets.
    await sidebarTab(judge, "chat");
    const card = judge.locator("#chat [data-message-id]").filter({ hasText: shape.name }).last();
    for (const { note } of rowsOf(stone)) if (note) await expect(card).toContainText(note);
  });

test("Earth's Mire harms only in a ceiling, and Phoenix Aura is an aura or one burst @corpus", { annotation: { type: "replaces", description: "hand check: level 6: Earth Mire ground or ceiling; Phoenix Aura aura and explosion are a choice" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [mire, phoenix] = [await imported(judge, "earthsMire"), await imported(judge, "phoenixAura")];
  const { made } = await party(judge, ledger, tag, { Shaker: 50, Below: PLENTY });
  const [shaker, below] = [member(made, 0).actor, member(made, 1).actor];
  // The card of the first of each pair deals nothing at the cast, and the second's deals its damage.
  for (const [data, calm, harsh] of /** @type {[SpellData, string, string][]} */ ([[mire, "ground", "ceiling"], [phoenix, "aura", "burst"]])) {
    const held = await give(ledger, shaker, castable(data));
    await setHp(judge, below, PLENTY);
    await rig(judge, LOW);
    const first = await cast(judge, shaker, held, { at: [below], pick: ["use", calm] });
    await expect(first.locator('[data-action="magicCastNextRound"]')).toHaveCount(data === phoenix ? 1 : 0);
    expect(await hpOf(judge, below), `${data.name}: ${calm}`).toBe(PLENTY);
    const second = await cast(judge, shaker, held, { at: [below], pick: ["use", harsh] });
    await hpIs(judge, below).toBeLessThan(PLENTY);
    await expect(second.locator('[data-action="magicCastNextRound"]')).toHaveCount(0);
  }
});

test("Arcane Shift, Telekinesis and Teleportation throw the save of each target, the caster's own among them @corpus",
  { annotation: { type: "replaces", description: "hand check: movement: Arcane Shift, Telekinesis and Teleportation open an entry per target and throw its save, on another creature and on the caster own token" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const spells = [await imported(judge, "arcaneShift"), await imported(judge, "telekinesis"), await imported(judge, "teleportation")];
    const { made } = await party(judge, ledger, tag, { Mover: 50, Moved: 50 });
    const [mover, moved] = [member(made, 0).actor, member(made, 1).actor];
    const saved = M("detail.save", { total: "" }).trim();
    for (const data of spells) {
      const held = await give(ledger, mover, castable(data));
      for (const die of [LOW, TOP]) {
        await rig(judge, die);
        const card = await cast(judge, mover, held, { at: [moved, mover], pick: ["will", "unwilling"] });
        for (const who of [moved, mover]) await expect(card.locator("tr").filter({ hasText: who.name }).filter({ hasText: saved }), `${data.name} on ${who.name}`).toHaveCount(1);
      }
    }
  });

test("a spell the page lets a willing creature take without a save asks which its target is, and only the unwilling throws @corpus",
  { annotation: { type: "replaces", description: "hand check: transmogrification: a willing creature takes Gaseous Form, Transform Other and the like with no save, an unwilling one throws" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const { made } = await party(judge, ledger, tag, { Changer: 50, Changed: 50 });
    const [changer, changed] = [member(made, 0).actor, member(made, 1).actor];
    const saved = M("detail.save", { total: "" }).trim();
    for (const id of ["gaseousForm", "transformOther", "teleportation", "telepathy", "quest"]) {
      const data = await imported(judge, id);
      const held = await give(ledger, changer, castable(data));
      for (const [will, throws] of /** @type {[string, number][]} */ ([["unwilling", 1], ["willing", 0]])) {
        const row = (await cast(judge, changer, held, { at: [changed], pick: ["will", will] })).locator("tr").filter({ hasText: changed.name });
        await expect(row, `${data.name}: its target is on the card`).not.toHaveCount(0);
        await expect(row.filter({ hasText: saved }), `${data.name}, ${will}`).toHaveCount(throws);
      }
    }
  });

/** A place whose record holds projects of a ritual, and its Research tab. */
async function rites(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ tag, /** @type {Doc} */ caster, /** @type {{id: string, spell: Doc, done: boolean}[]} */ wanted) {
  const place = await ledger.create("Actor", recorded({ name: `Rite tower ${tag}`, type: "acks-extras.location" }, { magic: { facilities: {}, projects: wanted.map(({ id, spell, done }) => ({
    id, kind: "ritual", subject: { uuid: spell.uuid, name: spell.name, img: "" }, level: 7, researcher: caster.uuid, throw: { target: 2 }, opened: 0,
    costs: { material: 0, component: 0, research: 1 }, credited: [{ day: 0, amount: 1, by: caster.uuid }],
    ...(done ? { status: "closed", closed: 0, outcome: { result: "success", die: 20, total: 20, target: 2, day: 0, pending: "placement" } } : { status: "open" }),
  })) } }));
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "research");
  return { place, sheet };
}

/** Take the waiting ritual's effect now, from a right click on Choose on the Research tab, through the whole cast window it opens. */
async function takeNow(/** @type {Page} */ judge, /** @type {Locator} */ sheet, /** @type {string} */ id, /** @type {Doc} */ spell, /** @type {How} */ how) {
  const before = await castCards(judge);
  const waiting = sheet.locator(`${PART.waiting}[data-project-id="${id}"]`);
  const prompt = await opens(waiting.locator('[data-action="chooseResearchPlacement"]'), "right");
  await prompt.locator('input[name="placement"][value="now"]').check();
  const dialog = await opens(prompt.locator('button[data-action="ok"]'));
  await answer(judge, dialog, how);
  if (how.press === "cancel") {
    await expect(waiting).toHaveCount(1);
    return dialog;
  }
  await expect(waiting).toHaveCount(0);
  return cardSince(judge, spell.name, before);
}

/** A ritual as its caster holds it: its own level and mark kept. */
const heldRite = (/** @type {SpellData} */ data) => ({ ...structuredClone(data), system: { ...data.system, lvl: 7 } });

test("a finished ritual project is cast with nothing spent, brings back the dead and, reversed, slays without a save @corpus",
  { annotation: { type: "replaces", description: "hand check: rituals: finish a project and take its effect now with nothing spent; Resurrection row to bring back, its reverse slays with no saving throw" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const data = await imported(judge, "resurrection");
    const { made } = await party(judge, ledger, tag, { Hierophant: 50, Fallen: 0, Standing: 50 });
    const [caster, fallen, standing] = [member(made, 0).actor, member(made, 1).actor, member(made, 2).actor];
    const spell = await give(ledger, caster, heldRite(data));
    const { sheet } = await rites(judge, ledger, tag, caster, [{ id: "riteOpen", spell, done: false }, { id: "riteDone", spell, done: true }]);
    const slots = async () => JSON.stringify((await actorOf(judge, caster)).system);
    const before = await slots();

    await rig(judge, TOP);
    await sheet.locator('[data-pick-project="riteOpen"]').click();
    const finish = sheet.locator('article[data-project-id="riteOpen"] [data-action="finishResearchProject"]');
    await finish.click();
    const raised = await takeNow(judge, sheet, "riteOpen", spell, { at: [fallen] });
    await expect(rowFor(raised, fallen)).toHaveCount(1);

    // A passed save would show here: every die is at its top face.
    const slain = await takeNow(judge, sheet, "riteDone", spell, { at: [standing], reversed: true });
    await hpIs(judge, standing).toBe(0);
    await expect(rowFor(slain, standing)).toContainText(M("detail.slain"));
    expect(await slots(), "nothing of the caster's is spent").toBe(before);
    await shut(sheet);
  });

test("a plain press takes a finished ritual's effect at once, on the one targeted alone", { annotation: { type: "replaces", description: "none: a plain press on Choose was pressed by no walk" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const { made } = await party(judge, ledger, tag, { Hierophant: 50, Aimed: 50, Bystander: 50 });
  const [caster, aimed, bystander] = [member(made, 0), member(made, 1), member(made, 2)];
  const spell = await give(ledger, caster.actor, heldRite(/** @type {SpellData} */ (/** @type {unknown} */ (hurting(`Reed rite ${tag}`, 5)))));
  const { sheet } = await rites(judge, ledger, tag, caster.actor, [{ id: "ritePlain", spell, done: true }]);
  await aim(judge, aimed.token.id);
  const before = await castCards(judge);
  const waiting = sheet.locator(`${PART.waiting}[data-project-id="ritePlain"]`);
  const prompt = await opens(waiting.locator('[data-action="chooseResearchPlacement"]'));
  await prompt.locator('input[name="placement"][value="now"]').check();
  await prompt.locator('button[data-action="ok"]').click();
  const card = await cardSince(judge, spell.name, before);
  await expect(rowFor(card, aimed.actor)).toHaveCount(1);
  await expect(rowFor(card, bystander.actor)).toHaveCount(0);
  await expect(waiting, "the effect is taken").toHaveCount(0);
});

test("Wish and Miracle ask for one use and do that one alone @corpus", { annotation: { type: "replaces", description: "hand check: rituals: Wish and Miracle ask for one use and do only that one" } }, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const uses = ["harm", "heal", "life", "slay", "curse", "spell", "other"];
  const { made } = await party(judge, ledger, tag, { Wisher: 50, Object: 50 });
  const [wisher, subject] = [member(made, 0).actor, member(made, 1).actor];
  for (const id of ["wish", "miracle"]) {
    const spell = await give(ledger, wisher, heldRite(await imported(judge, id)));
    const { sheet } = await rites(judge, ledger, `${id} ${tag}`, wisher, ["harm", "heal", "slay", "other"].map((use) => ({ id: `rite${use}`, spell, done: true })));
    await rig(judge, LOW);
    for (const use of ["harm", "heal", "slay", "other"]) {
      const start = use === "heal" ? 10 : 1000;
      await setHp(judge, subject, start);
      await takeNow(judge, sheet, `rite${use}`, spell, { at: use === "other" ? [] : [subject], pick: ["use", use], look: async (dialog) => {
        expect(await valuesOf(dialog.locator('input[data-pick="use"]'))).toEqual(uses);
      } });
      const left = await hpOf(judge, subject);
      if (use === "harm") {
        expect(left, `${id}: harm`).toBeLessThan(start);
        expect(left, `${id}: harm alone, no slaying`).toBeGreaterThan(0);
      } else if (use === "heal") expect(left, `${id}: heal`).toBeGreaterThan(start);
      else expect(left, `${id}: ${use}`).toBe(use === "slay" ? 0 : start);
    }
    await shut(sheet);
  }
});

test("Flying Fortress flies without harm, and its crash deals the fall with half on a save @corpus", { annotation: { type: "replaces", description: "hand check: rituals: Flying Fortress fly deals no damage, crash rolls the fall with half on a save" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const data = await imported(judge, "flyingFortress");
  const dice = /^(?<count>\d+)d(?<sides>\d+)$/u.exec((rowsOf(data).find((row) => row.type === "damage")?.roll ?? "").replaceAll(" ", ""));
  if (!dice) blocked("needs import: the dice of the Flying Fortress's fall");
  const [count, sides] = [Number(dice?.groups?.["count"]), Number(dice?.groups?.["sides"])];
  const { made } = await party(judge, ledger, tag, { Architect: 50, Aboard: PLENTY });
  const [caster, aboard] = [member(made, 0).actor, member(made, 1).actor];
  const spell = await give(ledger, caster, heldRite(data));
  const { sheet } = await rites(judge, ledger, tag, caster, ["fly", "failed", "saved"].map((id) => ({ id: `rite${id}`, spell, done: true })));
  for (const [id, use, die, lost] of /** @type {[string, string, number, number][]} */ ([["fly", "fly", LOW, 0], ["failed", "crash", LOW, count], ["saved", "crash", TOP, Math.floor((count * sides) / 2)]])) {
    await setHp(judge, aboard, PLENTY);
    await rig(judge, die);
    await takeNow(judge, sheet, `rite${id}`, spell, { at: [aboard], pick: ["use", use] });
    await hpIs(judge, aboard).toBe(PLENTY - lost);
  }
  await shut(sheet);
});

test("a finished ritual that summons offers its creatures or asks for one @corpus",
  { annotation: { type: "replaces", description: "hand check: rituals: the palace ritual and Undead Legion offer their creatures from the Monstrous Manual; Emissary and Spawn of the Deep ask which creature" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const RITUAL = "flags.acks-extras.spell.ritual";
    const rows = (await indexRows(judge, "spell", [RITUAL])).filter((row) => row.at[RITUAL] === true);
    /** @type {{data: SpellData, named: boolean}[]} */
    const summons = [];
    for (const { uuid } of rows) {
      const data = parseSpell(await wholeOf(judge, uuid));
      const calls = /** @type {{type: string, ref?: string}[]} */ (rowsOf(data)).filter((row) => row.type === "summon");
      if (calls.length) summons.push({ data, named: calls.some((row) => row.ref) });
    }
    if (!summons.length) blocked("needs import: the rituals");
    const { made } = await party(judge, ledger, tag, { Caller: 50 });
    const caller = member(made, 0).actor;
    for (const [at, { data, named }] of summons.entries()) {
      delete data._id;
      const spell = await give(ledger, caller, heldRite(data));
      const { sheet } = await rites(judge, ledger, `${at} ${tag}`, caller, [{ id: "riteCall", spell, done: true }]);
      await takeNow(judge, sheet, "riteCall", spell, { press: "cancel", look: async (dialog) => {
        if (named) await expect.soft(dialog.locator('select[name="summonRef"] option').first(), `${data.name} offers its creatures`).toBeAttached();
        else await expect.soft(dialog.getByText(M("dialog.summonDrop")), `${data.name} asks for its creature`).toBeVisible();
      } });
      await shut(sheet);
    }
  });
