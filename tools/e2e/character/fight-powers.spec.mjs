// @ts-check
/**
 * Powers that work on an attack: Ambushing and a troop's bonus on the attack's
 * own card, and the spell slot spent from that card (Arcane Striking, Death
 * Healing). Each attack is pressed on the character sheet's Rolls tab at a
 * targeted token. Weapons, classes and hit points are the test's own; the
 * powers named by a cookbook id are the imported ones.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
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
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, name: string) => Promise<unknown>} sidebarTab
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, tab, shut, stored, rig, sidebarTab, viewScene, tagOf, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART, recorded, setRecord, newestMessage } = fixtures.casts;
const { put, marked, target: aim, knack } = fixtures.play;

/** @type {(text: string) => {name: string, _id?: string}} */
const parseHeld = JSON.parse;
/** @type {(text: string) => {flags?: {"acks-extras"?: {attackApply?: {rolled?: number}}}}} */
const parseCard = JSON.parse;

/** The die's highest face, on every die until the test ends. */
const BEST = 0;

/**
 * The imported ability of a cookbook id, as data to make again; the test is blocked where the world has none.
 * @param {Page} judge
 * @param {string} id
 * @returns {Promise<{name: string}>}
 */
async function imported(judge, id) {
  const at = "flags.acks-extras.cookbook.id";
  const rows = await indexRows(judge, "ability", [at]);
  const found = rows.find((row) => row.at[at] === id);
  if (!found) return blocked(`needs import: ${id}`);
  const data = parseHeld(await wholeOf(judge, found.uuid));
  delete data._id;
  return data;
}

/** @type {(ledger: Ledger, name: string, extra?: object) => Promise<Doc>} */
const character = (ledger, name, extra = {}) => ledger.create("Actor", { name, type: "character", system: { details: { level: 1 }, hp: { value: 40, max: 40 } }, ...extra });

/** @type {(ledger: Ledger, actor: Doc, data: object) => Promise<Doc>} */
const give = (ledger, actor, data) => ledger.create("Item", data, { parent: actor.uuid });

/** A weapon of one four-sided die: held in the hand, or a bow of these ranges in feet. */
const weapon = (/** @type {string} */ name, /** @type {{short: number, medium: number, long: number} | null} */ range = null) => ({
  name,
  type: "weapon",
  system: { melee: !range, missile: Boolean(range), equipped: true, damage: { base: { formula: "1d4" } }, ...(range ? { range } : {}) },
});

/** A viewed scene of five-foot squares and a maker of linked tokens on it. */
async function field(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ tag) {
  const scene = await ledger.create("Scene", { name: `Fight powers scene ${tag}`, width: 2000, height: 2000, grid: { size: 100, distance: 5, units: "ft" } });
  await viewScene(judge, scene.id);
  return (/** @type {Doc} */ actor, /** @type {number} */ x, /** @type {number} */ y, /** @type {object} */ more = {}) =>
    ledger.create("Token", { name: actor.name, actorId: actor.id, x, y, actorLink: true, ...more }, { parent: scene.uuid });
}

/**
 * Attack the foe's token with a weapon's row on the Rolls tab.
 * @param {Page} judge
 * @param {Doc} actor
 * @param {Doc} arm
 * @param {Doc} foe  the foe's token
 * @param {(window: Locator) => Promise<void>} [choose]  what is picked in the attack window first
 * @returns {Promise<{id: string, text: string, rolled: number}>} the card: its id, its stored words and its damage
 */
async function strike(judge, actor, arm, foe, choose) {
  await aim(judge, foe.id);
  const last = () => newestMessage(judge);
  const sheet = await openSheet(judge, actor.uuid);
  await tab(sheet, "rolls");
  const before = await last();
  await rig(judge, BEST);
  const window = await opens(sheet.locator(`[data-action="roll"][data-roll^="wpn:${arm.id}:"]`).first());
  if (choose) await choose(window);
  await window.locator('button[type="submit"]').first().click();
  await expect.poll(last, { message: "the attack's card" }).not.toBe(before);
  await shut(sheet);
  await sidebarTab(judge, "chat");
  const id = await last();
  const text = await wholeOf(judge, `ChatMessage.${id}`);
  return { id, text, rolled: parseCard(text).flags?.["acks-extras"]?.attackApply?.rolled ?? NaN };
}

/** A card in the chat log, by its message id. */
const inLog = (/** @type {Page} */ judge, /** @type {string} */ id) => judge.locator(`#chat [data-message-id="${id}"]`);

/** Press Apply on a card. */
const apply = (/** @type {Page} */ judge, /** @type {string} */ id) => inLog(judge, id).locator(PART.attackApply).first().click();

test("Ambushing stands in the ordinary bonus's place on a prone or flanked target, by range with a bow, and not beside a backstab @corpus",
  { annotation: { type: "replaces", description: "hand check: Ambushing: melee, bow by range, Sniping, Backstab" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const ambushing = await imported(judge, "def.power.ambushing");
    const backstab = await imported(judge, "def.skill.backstabbing");
    const sniping = await imported(judge, "def.prof.sniping");
    const row = `${ambushing.name} · ${label("ACKS-LIB.gate.ambush")}`;
    const takenBack = label("ACKS-LIB.gate.standing", { name: ambushing.name });
    const hero = await character(ledger, `Ambusher ${tag}`);
    const foe = await character(ledger, `Ambushed ${tag}`);
    const friend = await character(ledger, `Ambush friend ${tag}`);
    await give(ledger, hero, ambushing);
    await give(ledger, hero, backstab);
    const blade = await give(ledger, hero, weapon(`Ambush blade ${tag}`));
    const token = await field(judge, ledger, tag);
    await token(hero, 400, 300, { disposition: 1 });
    // Rotation zero faces south, so the attacker to the north is behind.
    const target = await token(foe, 400, 400, { disposition: -1, rotation: 0 });
    const prone = (/** @type {boolean} */ active) => marked(judge, foe.uuid, "prone", active);

    await test.step("prone, in melee", async () => {
      await prone(true);
      const hit = await strike(judge, hero, blade, target);
      expect(hit.text).toContain(row);
      expect(hit.text).toContain(takenBack);
      expect(hit.rolled, "the weapon's die and one more").toBe(8);
    });

    await test.step("Backstab picked", async () => {
      const hit = await strike(judge, hero, blade, target, (window) => window.locator("label").filter({ has: judge.locator('input[name="direction"][value="backstab"]') }).click());
      expect(hit.text).not.toContain(row);
    });

    await test.step("with a bow, by range, without and with Sniping", async () => {
      const bows = [];
      // The foe stands twenty feet off, so each bow puts it in a band of its own.
      for (const [band, range] of /** @type {const} */ ([["short", { short: 30, medium: 60, long: 90 }], ["medium", { short: 10, medium: 30, long: 60 }], ["long", { short: 5, medium: 10, long: 30 }]])) {
        bows.push({ band, arm: await give(ledger, hero, weapon(`Ambush bow ${band} ${tag}`, range)) });
      }
      await put(judge, target.uuid, { y: 700 });
      for (const sniper of [false, true]) {
        if (sniper) await give(ledger, hero, sniping);
        for (const { band, arm } of bows) {
          const shot = await strike(judge, hero, arm, target);
          const want = expect(shot.text, `${band} range${sniper ? " with Sniping" : ""}`);
          if (sniper || band === "short") want.toContain(row);
          else want.not.toContain(row);
        }
      }
      await put(judge, target.uuid, { y: 400 });
    });

    await test.step("behind an engaged target, Flank / Rear picked for the attacker", async () => {
      await prone(false);
      // The friend stands before the foe and faces it, which engages it.
      await token(friend, 400, 500, { disposition: 1, rotation: 180 });
      const hit = await strike(judge, hero, blade, target, (window) => expect(window.locator('input[name="direction"][value="flank"]')).toBeChecked());
      expect(hit.text).toContain(row);
      expect(hit.text).toContain(takenBack);
    });
  });

test("a troop's bonus against the vulnerable is not added to the ordinary one", { annotation: { type: "replaces", description: "hand check: beastman troop: bonus does not add to the ordinary one" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await character(ledger, `Trooper ${tag}`);
  const foe = await character(ledger, `Trooper's foe ${tag}`);
  // The row an imported troop holds, with a figure of the test's own above the ordinary bonus.
  const troop = await give(ledger, hero, knack(`Troop bonus ${tag}`, [{
    type: "modifier", target: "attackThrow", value: { kind: "flat", flat: 9 },
    gate: { kind: "allOf", of: [{ kind: "targetCondition", condition: "vulnerable" }, { kind: "rangeBand", band: ["melee"] }] },
  }]));
  const blade = await give(ledger, hero, weapon(`Trooper blade ${tag}`));
  const token = await field(judge, ledger, tag);
  await token(hero, 400, 300);
  const target = await token(foe, 400, 400, { disposition: -1 });
  await marked(judge, foe.uuid, "prone");
  const hit = await strike(judge, hero, blade, target);
  expect(hit.text).toContain(troop.name);
  expect(hit.text).toContain(label("ACKS-LIB.gate.standing", { name: troop.name }));
});

/**
 * A level 1 caster of the test's own class with two first-level slots, holding one imported power and a blade.
 * @returns {Promise<{hero: Doc, power: Doc, blade: Doc, spent: (n: number) => Promise<void>}>}
 */
async function slotted(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {string} */ tag, /** @type {string} */ id, /** @type {number} */ hp) {
  const data = await imported(judge, id);
  const cls = await ledger.create("Item", { name: `Slot class ${tag}`, type: "acks-extras.class", system: {
    key: `slot${tag}`,
    levels: [{ level: 1, xp: 0, title: "", hd: "1d4" }],
    casting: [{ key: "arcane", label: "Arcane", kind: "vancian", repertoire: "", spellList: [], spellLevels: [], pool: [], casterLevel: "", levelCap: "",
      slots: [{ atLevel: 1, s1: 2, s2: null, s3: null, s4: null, s5: null, s6: null }] }],
  } });
  const hero = await character(ledger, `Slot caster ${tag}`, recorded(
    { system: { details: { level: 1 }, hp: { value: hp, max: 40 }, spells: { enabled: true } } },
    { classes: { uuid: cls.uuid, key: `slot${tag}`, appliedLevel: 1 } },
  ));
  const power = await give(ledger, hero, data);
  const blade = await give(ledger, hero, weapon(`Slot blade ${tag}`));
  const spent = (/** @type {number} */ n) => stored(judge, hero.uuid, "flags.acks-extras.classes.pools.arcane.s1").toBe(n);
  return { hero, power, blade, spent };
}

/** The press a card offers for a power. */
const press = (/** @type {Page} */ judge, /** @type {string} */ id, /** @type {string} */ name) => inLog(judge, id).locator(PART.slotUse).filter({ hasText: name });

/** The last card in the log once it is not `before`. */
async function nextCard(/** @type {Page} */ judge, /** @type {string} */ before) {
  const last = () => judge.locator("#chat [data-message-id]").last().getAttribute("data-message-id");
  await expect.poll(last, { message: "the power's card" }).not.toBe(before);
  return String(await last());
}

test("Arcane Striking spends a slot from a melee hit's card onto its own card, whose Apply offers the cleave once @corpus",
  { annotation: { type: "replaces", description: "hand check: Arcane Striking: button, board, own Apply, no button without a slot or at range; one cleave offer" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const { hero, power, blade, spent } = await slotted(judge, ledger, tag, "def.power.arcaneStriking", 40);
    const foe = await character(ledger, `Struck ${tag}`, { system: { details: { level: 1 }, hp: { value: 5, max: 5 } } });
    const token = await field(judge, ledger, tag);
    await token(hero, 400, 300);
    const target = await token(foe, 400, 400, { disposition: -1 });

    const hit = await strike(judge, hero, blade, target);
    await press(judge, hit.id, power.name).click();
    const extra = await nextCard(judge, hit.id);
    await spent(1);
    // A second press has nothing to press.
    await expect(press(judge, hit.id, power.name)).toHaveCount(0);
    await expect(inLog(judge, extra).locator(PART.attackApply).first()).toBeVisible();
    await apply(judge, hit.id);
    await stored(judge, foe.uuid, "system.hp.value").toBe(5 - hit.rolled);
    await apply(judge, extra);
    // Four from the blade and at least one from the slot fells the foe.
    await expect(judge.locator(PART.cleave)).toHaveCount(1);

    await put(judge, foe.uuid, { "system.hp.value": 40, "system.hp.max": 40 });

    await test.step("the right click's board saves the dice, or rolls them once", async () => {
      const second = await strike(judge, hero, blade, target);
      const saving = await opens(press(judge, second.id, power.name), "right");
      await expect(saving.locator('select[name="slot"]')).toBeVisible();
      await saving.locator('input[name="dice"]').fill("1d8");
      await saving.locator('[data-action="save"]').click();
      await stored(judge, power.uuid, "flags.acks-extras.extras.effects").toMatchObject([{ roll: "1d8" }]);
      await spent(1);
      const once = await opens(press(judge, second.id, power.name), "right");
      await expect(once.locator('input[name="dice"]')).toHaveValue("1d8");
      await once.locator('[data-action="once"]').click();
      const card = await nextCard(judge, second.id);
      await spent(2);
      await stored(judge, `ChatMessage.${card}`, "flags.acks-extras.attackApply.rolled").toBe(8);
    });

    await test.step("a ranged hit offers nothing", async () => {
      await setRecord(judge, hero.uuid, "classes.pools", { arcane: { s1: 0 } });
      const bow = await give(ledger, hero, weapon(`Slot bow ${tag}`, { short: 30, medium: 60, long: 90 }));
      const shot = await strike(judge, hero, bow, target);
      await expect(inLog(judge, shot.id)).toBeVisible();
      await expect(press(judge, shot.id, power.name)).toHaveCount(0);
    });

    await test.step("with no slot left a melee hit offers nothing", async () => {
      await setRecord(judge, hero.uuid, "classes.pools", { arcane: { s1: 2 } });
      const dry = await strike(judge, hero, blade, target);
      await expect(inLog(judge, dry.id)).toBeVisible();
      await expect(press(judge, dry.id, power.name)).toHaveCount(0);
    });
  });

test("Death Healing is offered once Apply has felled the target and heals no more than the victim's full hit points @corpus",
  { annotation: { type: "replaces", description: "hand check: Death Healing: button after felling Apply, capped healing" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const { hero, power, blade, spent } = await slotted(judge, ledger, tag, "def.power.deathHealing", 10);
    const foe = await character(ledger, `Felled ${tag}`, { system: { details: { level: 1 }, hp: { value: 1, max: 3 } } });
    const token = await field(judge, ledger, tag);
    await token(hero, 400, 300);
    const target = await token(foe, 400, 400, { disposition: -1 });

    const hit = await strike(judge, hero, blade, target);
    await expect(inLog(judge, hit.id)).toBeVisible();
    await expect(press(judge, hit.id, power.name)).toHaveCount(0);
    await apply(judge, hit.id);
    await press(judge, hit.id, power.name).click();
    await spent(1);
    // The highest face of the slot's die is above the victim's three, so the three is what heals.
    await stored(judge, hero.uuid, "system.hp.value").toBe(13);
    await expect(press(judge, hit.id, power.name)).toHaveCount(0);
  });
