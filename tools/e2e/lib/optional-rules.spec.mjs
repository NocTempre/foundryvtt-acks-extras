// @ts-check
/**
 * The optional rules a campaign turns on, each against the same deed with it
 * off: what a player may do to rolled scores, gold in a template's place, the
 * first hit points, who rolls again with a kept initiative, a large attacker,
 * cleaving in formation, a critical hit's save, a Fate Point spent on a card and
 * healing at the character's own rate.
 */
import { test, expect, live, play, stage } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, LEFT, PART, PRESS, added, beast, blocked, chat, editing, faces, field, label, menuEntry, openSheet, opens, pagedText, person, pickFrom, posts, postsNothing, put, putSetting,
  rollRow, shut, sidebarTab, stored, systemKey, tab, tagOf, target, throwIt, totalOf, trade, turn, weapon, withSettings, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: optional rules" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const C = (key, data) => label(`ACKS-CLASSES.chargen.${key}`, data);
const SCORES = ["str", "int", "wis", "dex", "con", "cha"];
const SCORE_SWITCHES = { chargenBonusDice: false, chargenArrangeScores: false, chargenTradePoints: false, chargenWithoutPackage: false };

/** @type {(ledger: Ledger, name: string) => Promise<Made>} A class of the test's own, Strength its key attribute, on one six-sided Hit Die. */
const classOf = (ledger, name) => ledger.create("Item", { name, type: "acks-extras.class", system: { key: name.toLowerCase().replaceAll(" ", ""), hitDie: "1d6", keyAttributes: ["str"], levels: [{ level: 1, xp: 0, title: "", hd: "1d6" }] } });

/** @type {(page: Page, ledger: Ledger, name: string, cls: Made | null) => Promise<{ actor: Made, win: Locator }>} The Scores Generator of a new character, each score 3d6 of threes, a class picked. */
async function generator(page, ledger, name, cls) {
  const actor = await ledger.create("Actor", { name, type: "character", ownership: { default: 3 } });
  const sheet = await openSheet(page, actor.uuid);
  await tab(sheet, "stats");
  const win = await opens(sheet.locator('[data-action="generateScores"]:visible').first());
  for (const key of SCORES) {
    await faces(page, [[3, 6], [3, 6], [3, 6], [3, 6], [3, 6], [3, 6], [3, 6], [3, 6]]);
    await win.locator(`[data-action="rollScore"][data-score="${key}"]:enabled`).first().click();
    await expect(win.locator(`input[name="scores.${key}"]`)).not.toHaveValue("");
  }
  if (cls) await pickFrom(win.locator('select[name="acks-class"]'), cls.uuid);
  return { actor, win };
}
/** @type {(win: Locator) => Promise<number[]>} */
const scoresOf = async (win) => Promise.all(SCORES.map(async (key) => Number(await win.locator(`input[name="scores.${key}"]`).inputValue())));

/** @type {(page: Page, key: string, value: unknown, run: () => Promise<unknown>) => Promise<void>} */
async function withSystem(page, key, value, run) {
  const was = await putSetting(page, "acks", key, value);
  try {
    await run();
  } finally {
    await putSetting(page, "acks", key, was);
  }
}

test("with the switches off the scores have no controls; each one on offers its own, takes its change back, and the character gets the scores shown @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await classOf(ledger, `Reed class ${tag}`);
  await withSettings(judge, SCORE_SWITCHES, async () => {
    const { win } = await generator(judge, ledger, `Reed plain ${tag}`, cls);
    await expect(win.locator("[data-adjust]")).toHaveCount(0);
    await expect(win.locator('[name^="acks-adjust"]')).toHaveCount(0);
    await shut(win);
  });
  await withSettings(judge, { ...SCORE_SWITCHES, chargenBonusDice: true, chargenArrangeScores: true, chargenTradePoints: true }, async () => {
    const { actor, win } = await generator(judge, ledger, `Reed bent ${tag}`, cls);
    if (await win.getByText(C("adjust.import")).count()) blocked("needs import: the Judges Journal's score changes (chargen)");
    const undo = win.locator('[data-adjust="undo"]');
    const start = await scoresOf(win);
    const change = async (/** @type {() => Promise<unknown>} */ act, /** @type {(now: number[]) => void} */ sees) => {
      await act();
      await expect.poll(() => scoresOf(win)).not.toEqual(start);
      sees(await scoresOf(win));
      await undo.click();
      await expect.poll(() => scoresOf(win)).toEqual(start);
      await act();
      await expect.poll(() => scoresOf(win)).not.toEqual(start);
      await undo.click();
      await expect.poll(() => scoresOf(win)).toEqual(start);
    };
    // Make two scores differ first, so a swap shows.
    await win.locator('[data-adjust="roll"]').click();
    const die = win.locator('[name^="acks-adjust-die:"]').first();
    await change(() => die.selectOption("dex"), (now) => {
      expect(now[3]).toBeGreaterThan(start[3] ?? 0);
      expect(now.toSpliced(3, 1)).toEqual(start.toSpliced(3, 1));
    });
    await change(() => trade(win, 1, "str"), (now) => {
      expect(now[0]).toBeGreaterThan(start[0] ?? 0);
    });
    await die.selectOption("dex");
    await expect.poll(() => scoresOf(win)).not.toEqual(start);
    const [str, , , dex] = await scoresOf(win);
    await win.locator('[name="acks-adjust-a"]').selectOption("str");
    await win.locator('[name="acks-adjust-b"]').selectOption("dex");
    await win.locator('[data-adjust="swap"]').click();
    await expect.poll(async () => (await scoresOf(win)).slice(0, 4)).toEqual([dex, start[1], start[2], str]);
    const shown = await scoresOf(win);
    await win.locator('button[type="submit"]').click();
    await expect(win).toHaveCount(0);
    for (const [at, key] of SCORES.entries()) await stored(judge, actor.uuid, `system.scores.${key}.value`).toBe(shown[at]);
  });
});

test("a player builds without a template and rolls gold for it only where the campaign allows it", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const cls = await classOf(ledger, `Reed trade ${tag}`);
  await withSettings(judge, SCORE_SWITCHES, async () => {
    const { win } = await generator(player, ledger, `Reed kept ${tag}`, cls);
    await expect(win.locator('[name="acks-manual"]')).toHaveCount(0);
    await expect(win.locator('[data-action="rollGold"]')).toBeDisabled();
    await shut(win);
  });
  await withSettings(judge, { ...SCORE_SWITCHES, chargenWithoutPackage: true }, async () => {
    const { win } = await generator(player, ledger, `Reed free ${tag}`, cls);
    await win.locator('[name="acks-manual"]').check();
    await expect(win.locator('[data-action="rollGold"]')).toBeEnabled();
    await win.locator('[data-action="rollGold"]').click();
    await expect(win.locator('input[name="scores.gold"]')).not.toHaveValue("");
    await shut(win);
  });
});

test("the first hit points follow the campaign's rule, and the character gets the total shown", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await classOf(ledger, `Reed points ${tag}`);
  /** @type {Record<string, number>} */
  const made = {};
  for (const rule of ["standard", "full", "plain", "zeroth"]) {
    await stage(rule, () => withSettings(judge, { ...SCORE_SWITCHES, chargenWithoutPackage: true, firstLevelHitPoints: rule }, async () => {
      const { actor, win } = await generator(judge, ledger, `Reed ${rule} ${tag}`, cls);
      await win.locator('[name="acks-manual"]').check();
      await faces(judge, Array.from({ length: 12 }, () => /** @type {[number, number]} */ ([1, 6])));
      await win.locator('button[type="submit"]').click();
      await expect(win).toHaveCount(0);
      await expect.poll(() => worked(judge, actor.uuid, "flags.acks-extras.classes.hpRolls.0.max")).toEqual(expect.any(Number));
      const shown = Number(await worked(judge, actor.uuid, "flags.acks-extras.classes.hpRolls.0.max"));
      await stored(judge, actor.uuid, "system.hp.max").toBe(shown);
      const sheet = await openSheet(judge, actor.uuid);
      await tab(sheet, "stats");
      await editing(sheet);
      const formula = sheet.locator('input[name="system.hp.hd"]');
      await expect(formula).toBeEditable();
      await formula.fill("2d6");
      await formula.press("Tab");
      await stored(judge, actor.uuid, "system.hp.hd").toBe("2d6");
      made[rule] = shown;
    }));
  }
  // Every die shows a 1: the whole die is six, a plain roll is the 1, and the printed floor and an ordinary life never leave less than it.
  expect(made["full"]).toBe(6);
  expect(made["plain"]).toBe(1);
  expect(made["standard"]).toBeGreaterThanOrEqual(1);
  expect(made["zeroth"]).toBeGreaterThanOrEqual(1);
});

test("with initiative kept, the ones a rule names roll again as the next round opens and the rest keep their number", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [await person(ledger, `Reed first ${tag}`), await person(ledger, `Reed middle ${tag}`), await beast(ledger, `Moss last ${tag}`)];
  const ground = await field(judge, ledger, `Reed count ${tag}`, people.map((actor, at) => ({ actor, column: 3 + 4 * at, side: at < 2 ? FRIENDLY : -1 })));
  /** @type {(rule: string, between: (combat: Made, rows: string[]) => Promise<unknown>, again: boolean[]) => Promise<boolean>} */
  const runs = (rule, between, again) => stage(rule, () => withSettings(judge, { staticInitiative: rule }, async () => {
    const combat = await ledger.create("Combat", { scene: ground.scene.id, active: true });
    /** @type {string[]} */
    const rows = [];
    for (const [at, actor] of people.entries()) rows.push((await ledger.create("Combatant", { tokenId: ground.tokens[at]?.id, sceneId: ground.scene.id, actorId: actor.id, initiative: 9 - at }, { parent: combat.uuid })).uuid);
    await turn(judge, combat, 1, 0);
    await between(combat, rows);
    await turn(judge, combat, 2, 0);
    await expect.poll(() => Promise.all(rows.map(async (uuid) => (await worked(judge, uuid, "initiative")) === null))).toEqual(again);
    await ledger.sweepTracked({ only: [combat.uuid] });
  }));
  const idle = () => Promise.resolve();
  await withSystem(judge, "initiativePersistence", "keep", async () => {
    await runs("none", idle, [false, false, false]);
    await runs("ends", idle, [true, false, true]);
    await runs("downed", idle, [false, false, false]);
    await runs("downed", () => put(judge, people[1]?.uuid ?? "", { "system.hp.value": -1 }), [true, true, true]);
    await put(judge, people[1]?.uuid ?? "", { "system.hp.value": 20 });
    await runs("casters", (_combat, [, second = ""]) => put(judge, second, { "flags.acks.prepareSpell": true }), [false, true, false]);
  });
});

test("a large attacker's size and what it pierces are rows of the window with the rule on, and a monster's armor is never pierced @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const giant = await beast(ledger, `Moss giant ${tag}`, {}, { size: "huge" });
  const [knight, brute] = [await person(ledger, `Reed knight ${tag}`), await beast(ledger, `Moss brute ${tag}`, { ac: { value: 6 } })];
  await ledger.create("Item", { name: `Reed plate ${tag}`, type: "armor", system: { type: "heavy", equipped: true, weight6: 36, ac: { value: 6 } } }, { parent: knight.uuid });
  const club = await weapon(ledger, giant, `Moss club ${tag}`, "2d6");
  const { tokens } = await field(judge, ledger, `Reed size ${tag}`, [{ actor: giant, column: 5 }, { actor: knight, column: 6, side: FRIENDLY, faces: LEFT }, { actor: brute, column: 5, row: 6, side: FRIENDLY }]);
  /** @type {(text: string, key: string) => boolean} */
  const shows = (text, key) => new RegExp(pagedText(label(`ACKS-EQUIPMENT.largeAttacker.${key}`)), "iu").test(text);
  /** @type {Record<string, number>} */
  const sums = {};
  for (const on of [false, true]) {
    await withSettings(judge, { largeAttackers: on }, async () => {
      for (const [who, at] of /** @type {[string, number][]} */ ([["knight", 1], ["brute", 2]])) {
        await target(judge, tokens[at]?.id ?? "");
        const open = await opens(await rollRow(judge, giant.uuid, `atk:${club.id}`, "statblock"));
        const text = await open.innerText();
        if (on && !shows(text, "size")) blocked("needs import: the Judges Journal's large attackers (optionalRules)");
        expect.soft(shows(text, "size"), `${who}: the size row`).toBe(on);
        expect.soft(shows(text, "pierces"), `${who}: the pierced armor's row`).toBe(on && who === "knight");
        sums[`${who} ${on}`] = await added(open);
        if (on) {
          const box = open.locator('[name="situational"]');
          await box.fill("2");
          await box.press("Tab");
          await expect.poll(() => added(open)).toBe((sums[`${who} ${on}`] ?? 0) + 2);
        }
        await shut(open);
      }
    });
  }
  expect(sums["brute true"]).toBeLessThan(sums["brute false"] ?? 0);
  expect(sums["knight true"]).toBeGreaterThan(sums["brute true"] ?? 0);
});

test("cleaving in formation lowers the count on the card and says why, and a typed count wins @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed ranker ${tag}`, { fight: { healingrate: "1d6", cleaves: 5 } });
  const sword = await weapon(ledger, hero, `Reed sword ${tag}`, "6d1");
  const foe = await beast(ledger, `Moss rank ${tag}`, { hp: { value: 3, max: 3, bhr: "1d3" } });
  const { tokens } = await field(judge, ledger, `Reed ranks ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: foe, column: 6, faces: LEFT }]);
  await target(judge, tokens[1]?.id ?? "");
  const Q = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data = {}) => label(`ACKS-EQUIPMENT.cleave.${key}`, data);
  const fells = async () => {
    await put(judge, foe.uuid, { "system.hp.value": 3 });
    await throwIt(judge, await opens(await rollRow(judge, hero.uuid, `wpn:${sword.id}:atk:melee`)), [[19, 20]]);
    // The card before this one makes the same offer, so this one's is waited for.
    const offers = chat(judge, Q("felled", { name: foe.name }));
    const before = await offers.count();
    await chat(judge, foe.name).filter({ has: judge.locator(PRESS.apply) }).last().locator(PRESS.apply).first().click();
    await expect(offers).toHaveCount(before + 1);
    const strip = offers.last().locator(PART.cleave);
    await expect(strip).toBeVisible();
    return strip;
  };
  await withSettings(judge, { unitCleaves: false }, async () => {
    await expect(await fells()).toContainText(Q("count", { left: 5, allowed: 5 }));
  });
  await withSettings(judge, { unitCleaves: true }, async () => {
    const strip = await fells();
    if ((await strip.innerText()).includes(Q("count", { left: 5, allowed: 5 }))) blocked("needs import: the Revised Rulebook's cleaving in formation (fightTables)");
    const open = await opens(strip.getByRole("button", { name: /\d/u }).first());
    await expect(open).toContainText(Q("part.unit.label"));
    await open.locator('[name="allowed"]').fill("9");
    await open.getByRole("button", { name: Q("save"), exact: true }).click();
    await expect(strip).toContainText(Q("count", { left: 9, allowed: 9 }));
  });
});

test("a critical hit posts one Paralysis save whose failure throws for the effect, and a plain hit, a miss or the setting off posts none @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, foe] = [await person(ledger, `Reed striker ${tag}`, { attack: { throw: 1 } }), await beast(ledger, `Moss struck ${tag}`, { hp: { value: 90, max: 90 } }, { size: "man" })];
  const { tokens } = await field(judge, ledger, `Reed strikes ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: foe, column: 6, faces: LEFT }]);
  await target(judge, tokens[1]?.id ?? "");
  const key = await systemKey(judge, /critical/u);
  expect(key, "the ACKS system's Critical Hits setting").not.toBe("");
  const title = label("ACKS-EQUIPMENT.critical.title", { attacker: hero.name, target: foe.name });
  const strike = async (/** @type {number} */ face) => throwIt(judge, await opens(await rollRow(judge, hero.uuid, "atk:melee")), [[face, 20]]);
  await withSystem(judge, key, false, () => postsNothing(judge, () => strike(20), title));
  await withSystem(judge, key, true, async () => {
    for (const face of [1, 2]) await postsNothing(judge, () => strike(face), title);
    const owed = await posts(judge, title, () => strike(20));
    await faces(judge, [[2, 20], [1, 20]]);
    const effect = await posts(judge, label("ACKS-EQUIPMENT.critical.effectTitle", { target: foe.name }), () => owed.locator(PRESS.roll).first().click());
    if ((await effect.innerText()).includes(label("ACKS-EQUIPMENT.critical.import"))) blocked("needs import: the Judges Journal's critical effects (optionalRules)");
    await expect(effect).toContainText(label("ACKS-EQUIPMENT.critical.byHand"));
    await expect(effect).toContainText(label("ACKS-EQUIPMENT.critical.others", { list: "" }).replace(/\.$/u, "").trim());
  });
});

test("a Fate Point throws a card's dice again from the chat's menu, on a card the Judge posted too, and never a natural 1 or with none left", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [hero, foe] = [await person(ledger, `Reed fated ${tag}`, { details: { level: 1, fatepoints: 3 } }), await beast(ledger, `Moss fated ${tag}`)];
  const sword = await weapon(ledger, hero, `Reed blade ${tag}`, "1d6");
  const ground = await field(judge, ledger, `Reed fate ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: foe, column: 6, faces: LEFT }]);
  await target(judge, ground.tokens[1]?.id ?? "");
  await sidebarTab(player, "chat");
  const F = (/** @type {string} */ key) => label(`ACKS-CHARACTER.fate.${key}`);
  const points = stored(judge, hero.uuid, "system.details.fatepoints");
  const save = async (/** @type {number} */ face) => {
    const row = await rollRow(judge, hero.uuid, "save:paralysis");
    await faces(judge, [[face, 20]]);
    await posts(judge, hero.name, () => row.click());
  };
  const offers = async (/** @type {Page} */ page, /** @type {number} */ count) => {
    const entry = await menuEntry(page, chat(page, hero.name).last(), F("menu.throw"));
    await expect(entry).toHaveCount(count);
    return entry;
  };
  const dismiss = (/** @type {Page} */ page) => page.keyboard.press("Escape");
  await withSystem(judge, "heroicFate", false, async () => {
    await save(4);
    await offers(judge, 0);
    await dismiss(judge);
  });
  await withSystem(judge, "heroicFate", true, async () => {
    await save(4);
    const entry = await offers(judge, 1);
    await faces(judge, [[17, 20]]);
    const again = await posts(judge, hero.name, () => entry.click());
    await expect(totalOf(again)).toContainText("17");
    await points.toBe(2);
    // The Judge posts, the character's player spends.
    await save(5);
    const theirs = await offers(player, 1);
    await posts(judge, hero.name, () => theirs.click());
    await points.toBe(1);
    await save(1);
    await offers(judge, 0);
    await dismiss(judge);

    await throwIt(judge, await opens(await rollRow(judge, hero.uuid, `wpn:${sword.id}:atk:melee`)), [[19, 20], [1, 6]]);
    const hit = chat(judge).filter({ has: judge.locator(PRESS.apply) }).last();
    const dealt = chat(judge).filter({ has: judge.locator(PART.total) });
    const damage = await menuEntry(judge, dealt.last(), F("menu.damage"));
    await faces(judge, [[6, 6]]);
    await expect(await posts(judge, hero.name, () => damage.click())).toContainText(F("applies"));
    await points.toBe(0);
    await hit.locator(PRESS.apply).first().click();
    await stored(judge, foe.uuid, "system.hp.value").toBe(24);

    await save(4);
    await offers(judge, 0);
    await dismiss(judge);
  });
});

test("with the system's Base Healing Rate on a character heals at the rate of its own hit points", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [await person(ledger, `Reed hale ${tag}`), await person(ledger, `Reed frail ${tag}`, { hp: { value: 9, max: 9, bhr: "1d3" }, fight: { healingrate: "1d3" } })];
  const rates = () => Promise.all(people.map(async ({ uuid }) => /\dd\d+/u.exec(await (await rollRow(judge, uuid, "bhr")).innerText())?.[0] ?? ""));
  await withSystem(judge, "bhr", true, async () => {
    await expect.poll(rates).toEqual(["1d6", "1d3"]);
    const [hale] = people;
    if (!hale) throw new Error("nobody to heal");
    const row = await rollRow(judge, hale.uuid, "bhr");
    await faces(judge, [[5, 6]]);
    await expect(totalOf(await posts(judge, hale.name, () => row.click()))).toContainText("5");
  });
  await withSystem(judge, "bhr", false, async () => {
    await expect.poll(async () => {
      const [hale, frail] = await rates();
      return hale === frail || (hale === "1d6" && frail === "1d3");
    }).toBe(true);
  });
});
