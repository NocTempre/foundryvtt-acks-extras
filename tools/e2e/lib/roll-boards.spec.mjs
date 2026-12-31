// @ts-check
/**
 * A right click on a throw opens the board of its figures: Roll once uses them
 * for one card that names the change, Save changes keeps them for later throws,
 * and a throw with no figures opens nothing. Walked on the character and monster
 * sheets from both seats, between the sheet and the party window, and on the
 * throws of a crossing, the weather, a turn plan, an identification, a sacrifice
 * and a way through a city.
 */
import { test, expect, live, play, stage, travelMode } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, LEFT, PART, backToStart, beast, blocked, board, changedLine, chat, coreLabel, crossing, enchanted, faces, field, fight, label, moveModifier, noBoard, offered, openSheet,
  opens, party, person, pickFrom, posts, postsNothing, put, rollOnce, rollRow, sacrifice, saveChanges, shut, signed, stored, tab, tagOf, target, throughBoard, throwIt, told,
  totalOf, weapon, withSettings,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: sheet rolls and old throws" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const F = (key, data) => label(`ACKS-FORMATION.${key}`, data);
/** @type {(key: string) => string} */
const T = (key) => label(`ACKS-LIB.throwDialog.${key}`);
/** @type {(ledger: Ledger, who: Made, name: string, rollTarget: number) => Promise<Made>} A throw of the character's own, high against its target. */
const skill = (ledger, who, name, rollTarget) => ledger.create("Item", { name, type: "ability", system: { roll: "1d20", rollType: "above", rollTarget } }, { parent: who.uuid });
/** What the last card of a roller reads as its total. */

test("a right click on the sheet's rows opens their board, rolls once and saves, from the Judge's seat and the player's", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  for (const [seat, page] of /** @type {[string, Page][]} */ ([["judge", judge], ["player", player]])) {
    const hero = await person(ledger, `Reed ${seat} ${tag}`);
    await rollRow(page, hero.uuid, "save:paralysis");
    // A secret throw tells the table that it was made, then gives the Judges its card.
    for (const id of ["adv:listening", "adv:climb", "save:paralysis"]) {
      const row = page.locator(`[data-action="roll"][data-roll="${id}"]:visible`).first();
      await stage(`${seat}: ${id}`, async () => {
        await expect(row).toBeVisible();
        await throughBoard(page, () => row, { text: hero.name, names: id !== "adv:listening" || seat === "judge", cards: id === "adv:listening" ? 2 : 1 });
      });
    }
    await stage(`${seat}: healing rate`, async () => {
      // The die is the row's: the imported one, or the system's for so many hit points.
      const row = await rollRow(page, hero.uuid, "bhr");
      const sides = Number(/1d(?<sides>\d+)/u.exec(await row.innerText())?.groups?.["sides"]);
      const open = await board(row);
      await moveModifier(open, 2);
      await faces(page, [[3, sides]]);
      await expect(totalOf(await posts(page, hero.name, () => rollOnce(open)))).toContainText("5");
    });
    await stage(`${seat}: a target of 0 fails on a 1, and a 20 meets any target`, async () => {
      for (const [goal, face, word] of /** @type {[number, number, string][]} */ ([[0, 1, "ACKS.Failure"], [30, 20, "ACKS.Success"]])) {
        const open = await board(await rollRow(page, hero.uuid, "save:paralysis"));
        await open.locator('input[name="target.0"]').fill(String(goal));
        await faces(page, [[face, 20]]);
        await expect(await posts(page, hero.name, () => rollOnce(open))).toContainText(await coreLabel(page, word));
      }
    });
  }
});

test("surprise rows open their board, or say which book to import @corpus", NEW, async ({ judge, ledger }) => {
  const hero = await person(ledger, `Reed startled ${tagOf()}`);
  for (const id of ["surprise:others", "surprise:avoid"]) {
    const row = await rollRow(judge, hero.uuid, id);
    await row.click({ button: "right" });
    const notice = told(judge, T("surpriseMissing"));
    const open = judge.locator("dialog.application").filter({ has: judge.locator('input[name="modifier.0"]') });
    await expect(notice.or(open).first()).toBeVisible();
    if (await notice.count()) blocked("needs import: the Revised Rulebook's surprise table (RR 282)");
    const { from, to } = await moveModifier(open, 1);
    await expect(await posts(judge, hero.name, () => rollOnce(open))).toContainText(changedLine(from, to));
  }
});

test("initiative has its board out of a fight, and in one a right click points at the Combat Tracker", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, foe] = [await person(ledger, `Reed quick ${tag}`), await beast(ledger, `Moss quick ${tag}`)];
  const open = await board(await rollRow(judge, hero.uuid, "init"));
  await moveModifier(open, 2);
  await posts(judge, hero.name, () => rollOnce(open));
  const ground = await field(judge, ledger, `Reed ground ${tag}`, [{ actor: hero, column: 4, side: FRIENDLY }, { actor: foe, column: 9 }]);
  await fight(judge, ledger, ground, [hero, foe]);
  const row = await rollRow(judge, hero.uuid, "init");
  await postsNothing(judge, () => row.click({ button: "right" }));
  await expect(told(judge, T("trackerInitiative")).first()).toBeVisible();
});

test("an attack row's right click opens one board and throws with no second window; a monster's weapon uses one of its attacks, and closing uses none", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, foe] = [await person(ledger, `Reed swing ${tag}`), await beast(ledger, `Moss swing ${tag}`)];
  const sword = await weapon(ledger, hero, `Reed edge ${tag}`, "1d6");
  const claw = await weapon(ledger, foe, `Moss claw ${tag}`, "1d4", { counter: { value: 2, max: 2 } });
  const ground = await field(judge, ledger, `Reed yard ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: foe, column: 6, faces: LEFT }]);
  for (const [who, id, on, at] of /** @type {[Made, string, string, number][]} */ ([[hero, "atk:melee", "rolls", 1], [hero, `wpn:${sword.id}:atk:melee`, "rolls", 1], [foe, `atk:${claw.id}`, "statblock", 0]])) {
    await target(judge, ground.tokens[at]?.id ?? "");
    const closed = await board(await rollRow(judge, who.uuid, id, on));
    await shut(closed);
    if (who === foe) await stored(judge, claw.uuid, "system.counter.value").toBe(2);
    const open = await board(await rollRow(judge, who.uuid, id, on));
    const { from, to } = await moveModifier(open, 2);
    const windows = judge.locator("dialog.application");
    const thrown = await posts(judge, who.name, () => rollOnce(open));
    await expect(windows).toHaveCount(0);
    // The attack's card lists what is added to the die, and a board's change is its situational row.
    await expect(thrown.getByRole("listitem").filter({ hasText: label("ACKS-LIB.rollDialog.situational") })).toContainText(signed(to - from));
    if (who === foe) await stored(judge, claw.uuid, "system.counter.value").toBe(1);
  }
  // A plain click still opens the attack window.
  await target(judge, ground.tokens[1]?.id ?? "");
  const usual = await opens(await rollRow(judge, hero.uuid, "atk:melee"));
  await posts(judge, hero.name, () => throwIt(judge, usual));
});

test("a monster's Statblock rows open their boards; a hit point roll writes them and a Hit Dice roll does not", NEW, async ({ judge, ledger }) => {
  const foe = await beast(ledger, `Moss block ${tagOf()}`, { hp: { value: 20, max: 20, hd: "3d8", bhr: "1d6" }, details: { morale: 1 } });
  for (const id of ["save:paralysis", "init"]) {
    await stage(id, async () => {
      const open = await board(await rollRow(judge, foe.uuid, id, "statblock"));
      const { from, to } = await moveModifier(open, 1);
      const thrown = await posts(judge, foe.name, () => rollOnce(open));
      if (id !== "init") await expect(thrown).toContainText(changedLine(from, to));
    });
  }
  await stage("morale", async () => {
    // Morale has a window of its own, whose figures the throw takes.
    const open = await opens(await rollRow(judge, foe.uuid, "morale", "statblock"), "right");
    const total = open.locator('input[name="finalTotal"]');
    const before = Number(await total.inputValue());
    const own = open.locator('input[name="mod.judgeAdj"]');
    await own.fill("1");
    await own.press("Tab");
    await expect(total).toHaveValue(String(before + 1));
    const thrown = await posts(judge, foe.name, () => open.locator('[data-action="roll"]').click());
    await expect(thrown.getByRole("listitem").filter({ hasText: label("ACKS-INFLUENCE.mode.morale.judgeAdj") })).toContainText("+1");
    if (await open.count()) await shut(open);
  });
  const hd = await rollRow(judge, foe.uuid, "hd", "statblock");
  await faces(judge, [[2, 8], [2, 8], [2, 8]]);
  await posts(judge, foe.name, () => hd.click());
  await stored(judge, foe.uuid, "system.hp.max").toBe(20);
  const hp = await rollRow(judge, foe.uuid, "hp", "statblock");
  await faces(judge, [[2, 8], [2, 8], [2, 8]]);
  await hp.click();
  await stored(judge, foe.uuid, "system.hp.max").toBe(6);
});

test("a change saved on the sheet's Listen shows in the party window and back, and the player is not shown the result", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed ears ${tag}`);
  await skill(ledger, hero, "Listening", 14);
  const made = await party(judge, ledger, `Reed ears party ${tag}`, [hero], { ownership: { default: 2 } });
  const sheetRow = () => rollRow(judge, hero.uuid, "adv:listening");
  const partyRow = async () => {
    const sheet = await openSheet(judge, made.uuid);
    await tab(sheet, "skills");
    return sheet.locator(`tr[data-check="listen"] [data-action="skillOne"][data-actor-id="${hero.id}"]`);
  };
  /** @type {(from: () => Promise<Locator>, to: () => Promise<Locator>, by: number) => Promise<void>} */
  const carries = async (from, to, by) => {
    const open = await board(await from());
    const change = await moveModifier(open, by);
    await saveChanges(open);
    const other = await board(await to());
    await expect(other.locator('input[name="modifier.0"]')).toHaveValue(String(change.to));
    await shut(other);
  };
  await carries(sheetRow, partyRow, 3);
  await carries(partyRow, sheetRow, -5);

  const theirs = await rollRow(player, hero.uuid, "adv:listening");
  await faces(player, [[13, 20]]);
  await faces(judge, [[13, 20]]);
  const shown = chat(judge, hero.name);
  const before = await shown.count();
  await theirs.click();
  // The table is told that a secret throw was made, and the Judges have its card.
  await expect(shown).toHaveCount(before + 2);
  const secret = await totalOf(shown.last()).innerText();
  expect(secret).toMatch(/\d/u);
  const seen = totalOf(chat(player, hero.name).last());
  if (await seen.count()) await expect(seen.first()).not.toContainText(secret.trim());
});

test("each throw of a crossing has its board, for the Judge and for the member's own player; wiggling back has none @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [climber, second] = [await person(ledger, `Reed climber ${tag}`), await person(ledger, `Reed second ${tag}`)];
  for (const who of [climber, second]) await skill(ledger, who, "Climbing", 14);
  const made = await party(judge, ledger, `Reed crossing ${tag}`, [climber, second], { ownership: { default: 2 } });
  const again = async () => {
    await backToStart(judge, made, climber);
    await backToStart(judge, made, second);
  };
  for (const [kind, setup, action] of /** @type {[string, Record<string, number>, string][]} */ ([
    ["sheerClimb", { length: 20 }, "crossingThrow"], ["swim", {}, "crossingThrow"], ["squeeze", {}, "crossingThrow"], ["jump", { gap: 10 }, "crossingAttempt"],
  ])) {
    await stage(kind, async () => {
      const rowOf = await crossing(judge, made, kind, setup);
      const press = () => rowOf(climber).locator(`[data-action="${action}"]`);
      await expect(rowOf(climber)).toBeVisible();
      if (!(await press().count())) blocked(`needs import: the Revised Rulebook's figures for a ${kind} (RR 268-270)`);
      const worked = await throughBoard(judge, press, { text: climber.name, again });
      await again();
      const theirs = await openSheet(player, made.uuid);
      await tab(theirs, "crossing");
      const own = theirs.locator(`${PART.crossingRow}[data-press-home="${climber.id}"] [data-action="${action}"]`);
      const open = await board(own);
      const { from, to } = await moveModifier(open, 1);
      expect(from, "the player's board opens on the saved change").toBe(worked + 3);
      // A player's throw is said to the table first, then thrown. The card measures from the worked-out figure.
      await expect(await posts(judge, climber.name, () => rollOnce(open), 2)).toContainText(changedLine(worked, to));
      if (kind === "jump") return;
      await again();
      const all = await board(made.sheet.locator('[data-action="crossingThrowAll"]'));
      await expect(all.locator('input[name^="modifier."]')).toHaveCount(2);
      const twice = await moveModifier(all, 2, 1);
      await expect(await posts(judge, second.name, () => rollOnce(all))).toContainText(changedLine(twice.from, twice.to));
    });
  }
  await stage("stuck in a squeeze", async () => {
    const rowOf = await crossing(judge, made, "squeeze");
    const stuck = () => put(judge, made.uuid, { [`flags.acks-extras.crossing.members.${climber.id}`]: { state: "stuck" } });
    await stuck();
    const escape = (/** @type {string} */ step) => rowOf(climber).locator(`[data-action="crossingEscape"][data-step="${step}"]`);
    await expect(escape("wiggle")).toBeVisible();
    await noBoard(judge, escape("wiggle"));
    await throughBoard(judge, () => escape("push"), { text: climber.name, again: stuck });
  });
});

test("a balance save is owed on a narrow way after damage, and it is thrown with no board", NEW, async ({ judge, ledger }) => {
  const walker = await person(ledger, `Reed ledge ${tagOf()}`);
  const made = await party(judge, ledger, `Reed ledges ${walker.name}`, [walker]);
  const rowOf = await crossing(judge, made, "narrowLedge", { length: 40 });
  await put(judge, made.uuid, { [`flags.acks-extras.crossing.members.${walker.id}`]: { state: "climbing", throws: 1 } });
  await stored(judge, made.uuid, `flags.acks-extras.crossing.members.${walker.id}.throws`).toBe(1);
  await posts(judge, F("crossing.balance.card.title", { name: walker.name }), () => put(judge, walker.uuid, { "system.hp.value": 11 }));
  const save = rowOf(walker).locator('[data-action="crossingBalance"]');
  await expect(save).toBeVisible();
  await noBoard(judge, save);
  await faces(judge, [[20, 20]]);
  // Shift throws the save with no window of the system's own.
  await posts(judge, F("crossing.balance.card.resultTitle"), () => save.click({ modifiers: ["Shift"] }));
});

test("the day's weather save takes a change made on End day's board @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hiker = await person(ledger, `Reed hiker ${tag}`);
  await ledger.create("Item", { name: `Reed heavy ${tag}`, type: "armor", system: { type: "heavy", equipped: true, weight6: 36, ac: { value: 6 } } }, { parent: hiker.uuid });
  const made = await party(judge, ledger, `Reed heat ${tag}`, [hiker]);
  await travelMode(made.sheet, "journey");
  await tab(made.sheet, "sky");
  await pickFrom(made.sheet.locator('select[name="travel.weather.temperature"]').first(), "sweltering");
  await tab(made.sheet, "night");
  // Only hours in the open owe the save.
  const hours = made.sheet.locator(`input[data-pick="head-${hiker.id}-hours"]`);
  await hours.fill("8");
  await hours.press("Tab");
  await expect(hours, "the page is drawn again with the stored hours").toHaveAttribute("value", "8");
  await tab(made.sheet, "mode");
  const end = made.sheet.locator('[data-action="travelEndDay"]:visible').first();
  const open = await board(end);
  if (!(await open.locator('input[name^="target."]').count())) blocked("needs import: the Judges Journal's weather (JJ, heat and armor)");
  const { from, to } = await moveModifier(open, 2);
  await withSettings(judge, { automateTableTime: false }, async () => {
    await expect(await posts(judge, F("toll.heat.title"), () => rollOnce(open))).toContainText(changedLine(from, to));
  });
});

test("a planned search, an identification, a sacrifice and a way through a city each carry a saved change @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const sage = await person(ledger, `Reed sage ${tag}`);
  for (const name of ["Searching", "Loremastery", "Magical Engineering", "Magic Research"]) await skill(ledger, sage, name, 14);
  await skill(ledger, sage, "Navigation", 11);
  const made = await party(judge, ledger, `Reed plans ${tag}`, [sage]);

  await stage("turn plan", async () => {
    await tab(made.sheet, "plan");
    const row = made.sheet.locator(`[data-plan-actor="${sage.id}"]`);
    await row.getByRole("combobox").selectOption("searchMethodical|");
    await row.locator('[data-action="planLock"]').click();
    await expect(row.locator('[data-action="planUnlock"]')).toBeVisible();
    await tab(made.sheet, "skills");
    const search = made.sheet.locator(`tr[data-check="searchMethodical"] [data-action="skillOne"][data-actor-id="${sage.id}"]`);
    const open = await board(search);
    const { from, to } = await moveModifier(open, 4);
    await saveChanges(open);
    await tab(made.sheet, "mode");
    await expect(await posts(judge, sage.name, () => made.sheet.locator('[data-action="advanceTurn"]:visible').first().click())).toContainText(changedLine(from, to));
  });

  await stage("identification", async () => {
    const wand = await ledger.create("Item", enchanted(`Reed wand ${tag}`, `Reed stick ${tag}`), { parent: sage.uuid });
    const sheet = await openSheet(judge, wand.uuid);
    // The Judge's identification stands with the item's disguise.
    await tab(sheet, "appearance");
    const picker = sheet.locator('select:has(option[value="trialUse"])');
    await expect(picker).toBeVisible();
    await pickFrom(sheet.locator(`select:has(option[value="${sage.id}"])`), sage.id);
    const go = sheet.getByRole("button", { name: label("ACKS-MARKETS.identify.attempt") });
    for (const value of (await offered(picker)).filter(Boolean)) {
      await picker.selectOption(value);
      const boards = judge.locator("dialog.application").filter({ has: judge.locator('[data-action="once"]') });
      if (value === "trialUse") {
        await noBoard(judge, go);
        continue;
      }
      await go.click({ button: "right" });
      await expect(boards).toBeVisible();
      await expect(boards.locator('input[name^="target."], input[name^="modifier."]').first()).toBeVisible();
      await shut(boards);
    }
    await shut(sheet);
  });

  await stage("sacrifice", async () => {
    const [priest, victim] = [await person(ledger, `Reed priest ${tag}`, { spells: { enabled: true } }), await beast(ledger, `Moss lamb ${tag}`)];
    await skill(ledger, priest, "Magic Research", 10);
    const win = await sacrifice(judge, priest);
    await judge.locator(`#actors [data-entry-id="${victim.id}"]`).dragTo(win.locator('[data-bucket-drop="victims"]'));
    await expect(win.getByText(victim.name).first()).toBeVisible();
    const go = win.locator('[data-action="sacrifice"]');
    if ((await go.getAttribute("aria-disabled")) === "true") blocked("needs import: the Revised Rulebook's blood sacrifice, and a divine caster");
    const open = await board(go);
    const { from, to } = await moveModifier(open, 2);
    await expect(await posts(judge, priest.name, () => rollOnce(open))).toContainText(changedLine(from, to));
  });

  await stage("city", async () => {
    const sheet = await openSheet(judge, made.uuid);
    await travelMode(sheet, "journey");
    await tab(sheet, "navigation");
    const open = await board(sheet.locator('[data-action="navigationThrowNow"]:visible').first());
    const { from, to } = await moveModifier(open, 3);
    await saveChanges(open);
    await travelMode(sheet, "settlement");
    await tab(sheet, "streets");
    await sheet.locator('select[name="travel.settlement.pace"]').selectOption("commuting");
    await sheet.locator('select[name="travel.settlement.route"]').selectOption("unknown");
    await tab(sheet, "mode");
    await expect(await posts(judge, F("settlement.card.title"), () => sheet.locator('[data-action="advanceTurn"]:visible').first().click())).toContainText(changedLine(0, to - from));
  });
});
