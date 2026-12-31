// @ts-check
/**
 * Each fight automation switched off and on again: off, its thing does not
 * happen and the hand route its hint names still works; on, the same deed brings
 * it back. Then what a switch thrown in the middle of something leaves behind,
 * the switches that reach every seat, and the form that holds them all.
 */
import { test, expect, joinFight, live, play, sidebarTab, stage, wilds } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, LEFT, OWNER, PART, PRESS, RIGHT, aboard, added, beast, blocked, chat, combatants, countOf, days, drag, faces, field, fight, grogOf, harmsDue, holder, knack,
  label, marked, menuEntry, openSheet, opens, packed, party, person, posts, postsNothing, printed, put, putSetting, rollRow, scrolled, setRulesTable, settingsMenus, shut, snapped, statuses,
  stored, storedSetting, striking, switched, tab, tagOf, target, throwIt, turn, typesModifier, visit, weapon, withSettings, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: the fight switches" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ flags: Record<string, { delayedDamage?: object } | undefined> }} Effect */
/** @typedef {{ effects: { contents: Effect[] } }} Bearer */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const Q = (key, data) => label(`ACKS-EQUIPMENT.${key}`, data);
const CLEAVE = PART.cleave;
const HOLDS = { effects: [{ kind: "faltering", amount: "", unit: "" }] };

/** @type {(ledger: Ledger, actor: Made, name: string, strike: object, damage?: string) => Promise<Made>} A creature's attack and what it forces. */
const natural = (ledger, actor, name, strike, damage = "1d6") => ledger.create("Item", striking(name, damage, strike), { parent: actor.uuid });
/** @type {(ledger: Ledger, actor: Made) => Promise<Made>} */
const flask = (ledger, actor) => weapon(ledger, actor, "Military oil", "1d8", { melee: false, missile: true, quantity: 9, range: { short: 10, medium: 20, long: 30 } });
/** @type {(judge: Page, doc: string, table: string) => Promise<void>} Stop as blocked where the Revised Rulebook's `table` was never imported. */
const needs = async (judge, doc, table) => {
  if (await printed(judge, doc, table) === null) blocked(`needs import: the Revised Rulebook's ${table}`);
};
/** @type {(open: Locator) => Promise<unknown>} */
const closes = (open) => open.locator('[data-action="close"]').first().click();
/** @type {(page: Page, name: string) => Promise<void>} Press Apply on the newest card that hit `name`. */
const applies = (page, name) => chat(page, name).filter({ has: page.locator(PRESS.apply) }).last().locator(PRESS.apply).first().click();
/** @type {(page: Page, uuid: string) => Promise<number>} */
const hitPoints = async (page, uuid) => Number(await worked(page, uuid, "system.hp.value"));

test("each row the attack window fills by itself goes with its switch, and a typed modifier stands in for it", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, friend, giant] = [await person(ledger, `Reed hero ${tag}`), await person(ledger, `Reed friend ${tag}`), await beast(ledger, `Moss giant ${tag}`, {}, { size: "large", scores: { str: 18 } })];
  const [spear, bow, fist] = [
    await weapon(ledger, hero, `Reed spear ${tag}`, "1d6", { special: { long: true } }), await weapon(ledger, hero, `Reed bow ${tag}`, "1d6", { melee: false, missile: true, range: { short: 50, medium: 100, long: 150 } }),
    await ledger.create("Item", striking(`Moss club ${tag}`, "2d6"), { parent: giant.uuid }),
  ];
  await ledger.create("Item", knack(`Reed knack ${tag}`, [{ type: "modifier", target: "attackThrow", value: 3, gate: { kind: "targetCondition", condition: "prone" } }]), { parent: hero.uuid });
  const vehicle = { shp: { value: 10, max: 10 } };
  const cart = await ledger.create("Actor", { name: `Reed cart ${tag}`, type: "acks-extras.vehicle", ownership: { default: OWNER }, system: { kind: "land", ac: 4, ...vehicle, cover: { ac: 3, blast: 2, sides: "front" } } });
  const rider = await person(ledger, `Reed rider ${tag}`);
  await aboard(judge, rider, cart);
  const ground = await field(judge, ledger, `Reed yard ${tag}`, [
    { actor: hero, column: 4, side: FRIENDLY }, { actor: friend, column: 5, side: FRIENDLY }, { actor: giant, column: 6, faces: LEFT }, { actor: cart, column: 4, row: 9 }, { actor: rider, column: 5, row: 9, faces: LEFT },
  ]);
  const token = (/** @type {Made} */ { name }) => ground.tokens.find((one) => one.name === name)?.id ?? "";
  await marked(judge, giant.uuid, "prone");

  /** @type {{ key: string, by: Made, on?: string, roll: string, at: Made, row?: string, adds?: number }[]} A row of the window by its class, or by what it adds to the die. */
  const rows = [
    { key: "automateCharges", by: hero, roll: "atk:melee", at: giant, row: PART.charge },
    { key: "automateShotsNearMelee", by: hero, roll: `wpn:${bow.id}:atk:missile`, at: giant, row: PART.shotNearMelee },
    { key: "automateLongWeapons", by: hero, roll: `wpn:${spear.id}:atk:melee`, at: giant, row: PART.longWeapon },
    { key: "automateVehicleFights", by: hero, roll: "atk:melee", at: rider, adds: -3 },
    { key: "automateStructureHits", by: hero, roll: "atk:melee", at: cart, adds: -4 },
    { key: "automateMonsterStrength", by: giant, on: "statblock", roll: `atk:${fist.id}`, at: hero, adds: 3 },
    { key: "automateConditionalAbilities", by: hero, roll: "atk:melee", at: giant, adds: 3 },
  ];
  for (const { key, by, on, roll, at, row, adds } of rows) {
    await stage(key, async () => {
      await target(judge, token(at));
      /** @type {number[]} */
      const sums = [];
      await switched(judge, key, async (isOn) => {
        const open = await opens(await rollRow(judge, by.uuid, roll, on));
        if (row) await expect(open.locator(row)).toHaveCount(isOn ? 1 : 0);
        sums.push(await added(open));
        if (!isOn) await typesModifier(open, adds ?? -2);
        await closes(open);
      });
      const [off = 0, back = 0] = sums;
      if (adds !== undefined) expect(back - off, `${key}: what the row adds`).toBe(adds);
    });
  }

  await stage("automateListedDamage", async () => {
    // The system fills a two-handed damage nobody entered with a die of its own.
    const plain = await weapon(ledger, hero, `Reed plain ${tag}`, "1d5");
    const unstated = await worked(judge, plain.uuid, "system.damage.alternate.formula");
    await switched(judge, "automateListedDamage", async (isOn) => {
      const listed = await weapon(ledger, hero, `Reed listed ${tag} ${isOn}`, "1d5/1d9");
      await stored(judge, listed.uuid, "system.damage.base.formula").toBe(isOn ? "1d5" : "1d5/1d9");
      await stored(judge, listed.uuid, "system.damage.alternate.formula").toBe(isOn ? "1d9" : unstated);
    });
  });

  await stage("automateDamagePrompt", async () => {
    const blank = await weapon(ledger, hero, `Reed blank ${tag}`, "");
    await target(judge, token(giant));
    await switched(judge, "automateDamagePrompt", async (isOn) => {
      const open = await opens(await rollRow(judge, hero.uuid, `wpn:${blank.id}:atk:melee`));
      const field_ = open.locator('[name="formula"]');
      if (isOn) await expect(field_).toBeVisible();
      else await expect(open.locator('[name="situational"]')).toBeVisible();
      await closes(open);
    });
    await stored(judge, blank.uuid, "system.damage.base.formula").toBe("");
  });
});

test("the figures an attack brings about go with their switches: a cleave, a clamber, nonlethal hits", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed cleaver ${tag}`, { fight: { healingrate: "1d6", cleaves: 2 } });
  const [foe, beside] = [await beast(ledger, `Moss first ${tag}`, { hp: { value: 3, max: 3, bhr: "1d3" } }, { size: "large" }), await beast(ledger, `Moss second ${tag}`)];
  const sword = await weapon(ledger, hero, `Reed sword ${tag}`, "6d1");
  // Only a holder of Climbing throws to lose the clamber's penalty (RR 305).
  await ledger.create("Item", { name: "Climbing", type: "ability", system: { roll: "1d20", rollType: "above", rollTarget: 11 } }, { parent: hero.uuid });
  const { tokens } = await field(judge, ledger, `Reed lane ${tag}`, [{ actor: hero, column: 4, side: FRIENDLY }, { actor: foe, column: 5, faces: LEFT }, { actor: beside, column: 6, faces: LEFT }]);
  const [, first, second] = tokens.map(({ id }) => id);

  await stage("a cleave, and one made by hand with the switch off", () => switched(judge, "automateCleaves", async (isOn) => {
    await put(judge, foe.uuid, { "system.hp.value": 3 });
    await target(judge, first ?? "");
    await throwIt(judge, await opens(await rollRow(judge, hero.uuid, `wpn:${sword.id}:atk:melee`)), [[19, 20]]);
    await applies(judge, foe.name);
    await expect.poll(() => hitPoints(judge, foe.uuid)).toBeLessThanOrEqual(0);
    const felling = chat(judge, foe.name).filter({ has: judge.locator(PRESS.takeBack) }).last();
    await expect(felling.locator(CLEAVE)).toHaveCount(isOn ? 1 : 0);
    if (isOn) return;
    await target(judge, second ?? "");
    const open = await opens(await menuEntry(judge, felling, Q("cleave.menu")));
    await throwIt(judge, open, [[19, 20]]);
    await expect(chat(judge).last()).toContainText(Q("cleave.nth", { n: 1 }));
  }));

  await stage("a clamber asks for its climb first", () => switched(judge, "automateClambering", async (isOn) => {
    await withSettings(judge, { overlayManeuvers: true }, async () => {
      const open = await opens(await rollRow(judge, sword.uuid, "man:clamber"));
      await expect(open.locator(PART.clamber)).toHaveCount(isOn ? 1 : 0);
      if (!isOn) await typesModifier(open, -2);
      await closes(open);
      // A right click opens the attack's board, and with the switch on the climb's own as well; closing either makes no attack.
      let board = await opens(await rollRow(judge, sword.uuid, "man:clamber"), "right");
      let said = await board.innerText();
      if (isOn) {
        board = await opens(board.locator('[data-action="once"]'));
        said += await board.innerText();
      }
      expect(said.includes(Q("clamber.climb")), "the climb's own board is offered").toBe(isOn);
      await closes(board);
    });
  }));

  await stage("nonlethal hits in the Mortal Wounds window", async () => {
    // Nobody rolls on Mortal Wounds above 0 hit points, so the sheet offers it at 0 (RR 301).
    await put(judge, hero.uuid, { "system.hp.value": 0 });
    await marked(judge, hero.uuid, "acks-extras.nonlethal");
    /** @type {string[]} */
    const most = [];
    await switched(judge, "automateNonlethal", async (isOn) => {
      const sheet = await openSheet(judge, hero.uuid);
      const win = await opens(sheet.locator('[data-action="mortalWounds"]').first());
      // The system's window only says a character's maximum; the module's switch adds the field that holds it.
      const field_ = win.locator('[name="maxHitPoints"]');
      await expect(field_).toHaveCount(isOn ? 1 : 0);
      most.push(isOn ? await field_.inputValue() : (/\/ (?<max>\d+)\)/u.exec(await win.innerText())?.groups?.["max"] ?? ""));
      await shut(win);
    });
    expect(Number(most[1]) - Number(most[0]), "the one point carried counts only with the switch on").toBe(1);
  });
});

test("what a turn, a fall and a fight's two ends bring about goes with their switches", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const walker = await person(ledger, `Reed walker ${tag}`, { hp: { value: 20, max: 20, bhr: "1d6" } });
  const dread = await beast(ledger, `Moss dread ${tag}`);
  const eyes = await natural(ledger, dread, `Moss gaze ${tag}`, { save: "paralysis", when: "near", within: 10, ...HOLDS });
  const bones = await beast(ledger, `Moss bones ${tag}`, { hp: { value: 5, max: 5, bhr: "1d3" } }, { types: ["undead", "beastman"] });
  await ledger.create("Item", { name: `Reed attitude ${tag}`, type: "acks-extras.attitude", system: { targetUuid: dread.uuid, targetName: dread.name, attitude: 3, cowed: true } }, { parent: walker.uuid });
  const ground = await field(judge, ledger, `Reed turns ${tag}`, [{ actor: dread, column: 5 }, { actor: walker, column: 6, side: FRIENDLY, faces: LEFT }, { actor: bones, column: 14 }]);
  await ledger.create("Wall", { c: [1050, 400, 1050, 700], door: 1, ds: 1 }, { parent: ground.scene.uuid });
  const [, mover] = ground.tokens;

  await stage("fear carried into a fight, which a status on the token stands in for", () => switched(judge, "automateFearInFight", async (isOn) => {
    const title = label("ACKS-INFLUENCE.fearStart.title");
    const had = await chat(judge, title).count();
    const combat = await fight(judge, ledger, ground, [dread, walker]);
    if (isOn) await expect(chat(judge, title)).toHaveCount(had + 1);
    else {
      await postsNothing(judge, () => turn(judge, combat, 1, 1), title);
      await marked(judge, dread.uuid, "faltering");
      await expect.poll(() => statuses(judge, dread.uuid)).toContain("faltering");
      await marked(judge, dread.uuid, "faltering", false);
    }
    await ledger.sweepTracked({ only: [combat.uuid] });
  }));

  const combat = await fight(judge, ledger, ground, [dread, walker]);
  await stage("an attack a turn's start sets off, made from the sheet by hand", () => switched(judge, "automateTurnStartAttacks", async (isOn) => {
    await turn(judge, combat, isOn ? 3 : 2, 0);
    const starts = () => turn(judge, combat, isOn ? 3 : 2, 1);
    const gaze = `Moss gaze ${tag}`;
    if (isOn) await posts(judge, gaze, starts);
    else {
      await postsNothing(judge, starts, gaze);
      await expect(await rollRow(judge, dread.uuid, `atk:${eyes.id}`, "statblock")).toBeVisible();
    }
  }));

  await stage("a frightened runner's saves, called for from the sheet by hand", () => switched(judge, "automateRunning", async (isOn) => {
    const round = isOn ? 5 : 4;
    await turn(judge, combat, round, 1);
    await marked(judge, walker.uuid, "frightened");
    // Off, the walker starts beside the dread, which engages it, so it retreats; on, nobody engages it at the start, so it runs (RR 293).
    await drag(judge, mover?.uuid ?? "", { x: isOn ? 600 : 1600, y: 500 });
    const mark = !isOn ? "retreating" : "acks-extras.running";
    await expect.poll(() => statuses(judge, walker.uuid)).toContain(mark);
    const owed = label("ACKS-FORMATION.running.fear.save");
    const ends = () => turn(judge, combat, round + 1, 0);
    if (isOn) await posts(judge, owed, ends);
    else {
      await postsNothing(judge, ends, owed);
      const save = await rollRow(judge, walker.uuid, "save:paralysis");
      await posts(judge, walker.name, () => save.click());
    }
    await marked(judge, walker.uuid, "frightened", false);
  }));

  await stage("a frightened creature's retreat at running speed owes the same save (RR 293, 308)", async () => {
    await turn(judge, combat, 6, 1);
    await marked(judge, walker.uuid, "frightened");
    await drag(judge, mover?.uuid ?? "", { x: 1600, y: 500 });
    await expect.poll(() => statuses(judge, walker.uuid)).toContain("retreating");
    await posts(judge, label("ACKS-FORMATION.running.fear.save"), () => turn(judge, combat, 7, 0));
    await marked(judge, walker.uuid, "frightened", false);
  });

  await stage("the undead at 0 hit points, and a beastman's grog", async () => {
    const grog = `Moss grog ${tag}`;
    await switched(judge, "automateZeroHp", async (isOn) => {
      const said = label("ACKS-LIB.zeroHp.destroyed", { name: bones.name });
      const falls = () => put(judge, bones.uuid, { "system.hp.value": 0 });
      if (isOn) {
        await posts(judge, said, falls);
        await expect.poll(() => statuses(judge, bones.uuid)).toContain("dead");
      } else {
        await postsNothing(judge, falls, said);
        expect(await statuses(judge, bones.uuid)).not.toContain("dead");
        await marked(judge, bones.uuid, "dead");
        await expect.poll(() => statuses(judge, bones.uuid)).toContain("dead");
        await marked(judge, bones.uuid, "dead", false);
      }
      await put(judge, bones.uuid, { "system.hp.value": 5 });
      await expect.poll(() => statuses(judge, bones.uuid)).not.toContain("dead");
    });
    await switched(judge, "automateGrog", async (isOn) => {
      if (!isOn) await ledger.create("Item", grogOf(grog), { parent: bones.uuid });
      await marked(judge, bones.uuid, "dead");
      if (isOn) await expect.poll(() => countOf(judge, bones.uuid, grog)).toBe(0);
      else expect(await countOf(judge, bones.uuid, grog)).toBe(1);
      await marked(judge, bones.uuid, "dead", false);
    });
  });
  await ledger.sweepTracked({ only: [combat.uuid] });

  await stage("searching the fallen, which the party sheet opens by hand", () => switched(judge, "automateSearchFallen", async (isOn) => {
    // A fight whose fallen carry nothing has nothing to search, and posts no card.
    if (!isOn) await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 5, coppervalue: 100 } }, { parent: bones.uuid });
    const ended = await fight(judge, ledger, ground, [walker, bones]);
    await marked(judge, bones.uuid, "dead");
    const title = label("ACKS-TREASURE.search.title");
    const ends = () => ledger.sweepTracked({ only: [ended.uuid] });
    if (isOn) await posts(judge, title, ends);
    else await postsNothing(judge, ends, title);
    await marked(judge, bones.uuid, "dead", false);
  }));
});

test("bait, delayed damage and a group's bodies go with their switches", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [runner, prey] = [await person(ledger, `Reed bearer ${tag}`), await person(ledger, `Reed prey ${tag}`)];
  const hound = await beast(ledger, `Moss hound ${tag}`, { details: { xp: 5 } });
  const spit = await natural(ledger, hound, `Moss spit ${tag}`, { save: "none", type: "acidic", effects: [{ kind: "damage", amount: "2d1", unit: "", after: { time: "1", unit: "round" } }] }, "1d1");
  const ground = await field(judge, ledger, `Reed flight ${tag}`, [{ actor: runner, column: 3, side: FRIENDLY }, { actor: hound, column: 5, faces: LEFT }, { actor: prey, column: 6, side: FRIENDLY }]);
  const combat = await fight(judge, ledger, ground, [runner, hound, prey]);

  await stage("goods dropped in flight", () => switched(judge, "automateBait", async (isOn) => {
    const round = isOn ? 2 : 1;
    await turn(judge, combat, round, 0);
    const sack = await ledger.create("Item", holder(`Reed sack ${tag}`), { parent: runner.uuid });
    await ledger.create("Item", packed({ name: "Gold", type: "money", system: { quantity: 50, coppervalue: 100 } }, sack.id), { parent: runner.uuid });
    await marked(judge, runner.uuid, "retreating");
    const sheet = await openSheet(judge, runner.uuid);
    await tab(sheet, "equipment");
    await sheet.locator('[data-action="containerSetDown"]').first().click();
    await expect.poll(() => countOf(judge, runner.uuid, sack.name)).toBe(0);
    const passes = () => turn(judge, combat, round, 1);
    if (isOn) await posts(judge, Q("bait.title"), passes);
    else await postsNothing(judge, passes, Q("bait.title"));
  }));

  await stage("damage put off to the next round, which waits on the creature while the switch is off", async () => {
    await put(judge, combat.uuid, { round: 3, turn: 1 });
    await target(judge, ground.tokens[2]?.id ?? "");
    await throwIt(judge, await opens(await rollRow(judge, hound.uuid, `atk:${spit.id}`, "statblock")), [[19, 20]]);
    await chat(judge, spit.name).filter({ has: judge.locator(PRESS.failed) }).last().locator(PRESS.failed).first().click();
    const waiting = () => harmsDue(judge, prey.uuid);
    await expect.poll(waiting).toBe(1);
    const whole = await hitPoints(judge, prey.uuid);
    await withSettings(judge, { automateDelayedDamage: false }, async () => {
      for (const [round, at] of [[3, 2], [4, 0], [4, 1], [5, 0]]) await turn(judge, combat, round ?? 0, at ?? 0);
      await expect.poll(waiting).toBe(1);
      expect(await hitPoints(judge, prey.uuid)).toBe(whole);
    });
    // On again, what was left waiting lands as the round the creature next acts in ends (JJ 92), and not before.
    await turn(judge, combat, 5, 1);
    await turn(judge, combat, 5, 2);
    expect(await hitPoints(judge, prey.uuid), "the round is not over").toBe(whole);
    await turn(judge, combat, 6, 0);
    await expect.poll(() => hitPoints(judge, prey.uuid)).toBe(whole - 2);
    await expect.poll(waiting).toBe(0);
  });

  await stage("an onset of one round on a creature struck in its own turn lands as the round of its next turn ends (JJ 92)", async () => {
    // The prey acts first from here on, so that its turn's end and the round's end are two moments.
    const own = (await combatants(judge, combat.uuid)).find(({ actorId }) => actorId === prey.id)?._id ?? "";
    await put(judge, `${combat.uuid}.Combatant.${own}`, { initiative: 10 });
    await turn(judge, combat, 7, 0);
    await target(judge, ground.tokens[2]?.id ?? "");
    await throwIt(judge, await opens(await rollRow(judge, hound.uuid, `atk:${spit.id}`, "statblock")), [[19, 20]]);
    await chat(judge, spit.name).filter({ has: judge.locator(PRESS.failed) }).last().locator(PRESS.failed).first().click();
    const waiting = () => harmsDue(judge, prey.uuid);
    await expect.poll(waiting).toBe(1);
    const whole = await hitPoints(judge, prey.uuid);
    for (const [round, at] of [[7, 1], [7, 2], [8, 0], [8, 1], [8, 2]]) await turn(judge, combat, round ?? 0, at ?? 0);
    expect(await hitPoints(judge, prey.uuid), "it has acted, and the round is not over").toBe(whole);
    await turn(judge, combat, 9, 0);
    await expect.poll(() => hitPoints(judge, prey.uuid)).toBe(whole - 2);
    await expect.poll(waiting).toBe(0);
  });

  await stage("a group's token joining a fight, its bodies placed from its sheet by hand", async () => {
    const pack = await ledger.create("Actor", wilds.troop(`Moss pack ${tag}`, 2, { system: { hp: { hd: "1d8", value: 4, max: 4 } } }));
    const token = await ledger.create("Token", { name: pack.name, actorId: pack.id, actorLink: true, x: 1500, y: 900 }, { parent: ground.scene.uuid });
    // The first body placed makes the creature the bodies stand on, which goes with the test.
    await wilds.tracksActors(judge, ledger, () => switched(judge, "automateGroupsInFights", async (isOn) => {
      const joined = await ledger.create("Combat", { scene: ground.scene.id });
      await ledger.create("Combatant", { tokenId: token.id, sceneId: ground.scene.id, actorId: pack.id }, { parent: joined.uuid });
      const listed = async () => (await combatants(judge, joined.uuid)).length;
      if (isOn) await expect.poll(listed).toBe(2);
      else {
        const sheet = await openSheet(judge, pack.uuid);
        await expect(sheet.locator('[data-action="deploy"]').first()).toBeEnabled();
        expect(await listed()).toBe(1);
      }
      await ledger.sweepTracked({ only: [joined.uuid] });
    }));
  });
});

test("a switch thrown in the middle: an open attack ends, a break is mended, nothing is caught up", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const thrower = await person(ledger, `Reed thrower ${tag}`);
  const [mark, beside] = [await beast(ledger, `Moss mark ${tag}`), await beast(ledger, `Moss beside ${tag}`)];
  const spear = await weapon(ledger, thrower, `Reed pike ${tag}`, "1d6", { special: { long: true } });
  const ground = await field(judge, ledger, `Reed middle ${tag}`, [{ actor: thrower, column: 4, side: FRIENDLY }, { actor: mark, column: 6, faces: LEFT }, { actor: beside, column: 7, faces: LEFT }]);
  const combat = await fight(judge, ledger, ground, [thrower, mark, beside]);
  await target(judge, ground.tokens[1]?.id ?? "");

  await stage("an attack open while its row's switch goes off", async () => {
    const open = await opens(await rollRow(judge, thrower.uuid, "atk:melee"));
    await expect(open.locator(PART.charge)).toBeVisible();
    await withSettings(judge, { automateCharges: false }, () => throwIt(judge, open, [[12, 20]]));
  });

  await stage("a broken shaft seen and mended with long weapons off", async () => {
    await snapped(judge, spear.uuid);
    await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 50, coppervalue: 100 } }, { parent: thrower.uuid });
    await withSettings(judge, { automateLongWeapons: false }, async () => {
      const sheet = await openSheet(judge, spear.uuid);
      await tab(sheet, "durability");
      await sheet.locator('[data-action="mendShaft"]').click();
      await stored(judge, spear.uuid, "flags.acks-extras.brokenShaft").not.toBe(true);
    });
  });

  await stage("running switched off and on in mid-turn owes nothing for the time between", async () => {
    await turn(judge, combat, 4, 0);
    await marked(judge, thrower.uuid, "frightened");
    const owed = label("ACKS-FORMATION.running.fear.save");
    await withSettings(judge, { automateRunning: false, automateCaltrops: false, automateCrossingTurns: false }, async () => {
      await drag(judge, ground.tokens[0]?.uuid ?? "", { x: 400, y: 1300 });
      await turn(judge, combat, 4, 1);
    });
    await postsNothing(judge, async () => {
      await turn(judge, combat, 4, 2);
      await turn(judge, combat, 5, 0);
    }, owed);
  });
});

test("a flask of oil splashes with its switch on and not with it off @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  await needs(judge, "equipment", "splashThrow");
  const hero = await person(ledger, `Reed oiler ${tag}`);
  const [foe, beside] = [await beast(ledger, `Moss first ${tag}`, {}, { size: "large" }), await beast(ledger, `Moss second ${tag}`)];
  const oil = await flask(ledger, hero);
  const { tokens } = await field(judge, ledger, `Reed lane ${tag}`, [{ actor: hero, column: 4, side: FRIENDLY }, { actor: foe, column: 5, faces: LEFT }, { actor: beside, column: 6, faces: LEFT }]);
  const first = tokens[1]?.id;
  await switched(judge, "automateSplash", async (isOn) => {
    await target(judge, first ?? "");
    await put(judge, foe.uuid, { "system.hp.value": 3 });
    const title = Q("splash.title", { source: oil.name });
    const had = await chat(judge, title).count();
    await throwIt(judge, await opens(await rollRow(judge, hero.uuid, `wpn:${oil.id}:atk:missile`)), [[19, 20], [1, 8]]);
    await expect(chat(judge, title)).toHaveCount(had + (isOn ? 1 : 0));
  });
});

test("a flask that hits says so where its splash is not imported", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed oiler ${tag}`);
  const [foe, beside] = [await beast(ledger, `Moss first ${tag}`, {}, { size: "large" }), await beast(ledger, `Moss second ${tag}`)];
  const oil = await flask(ledger, hero);
  const { tokens } = await field(judge, ledger, `Reed lane ${tag}`, [{ actor: hero, column: 4, side: FRIENDLY }, { actor: foe, column: 5, faces: LEFT }, { actor: beside, column: 6, faces: LEFT }]);
  const was = await setRulesTable(judge, "equipment", "splashThrow", null);
  try {
    await target(judge, tokens[1]?.id ?? "");
    const had = await chat(judge, Q("splash.blank")).count();
    await throwIt(judge, await opens(await rollRow(judge, hero.uuid, `wpn:${oil.id}:atk:missile`)), [[19, 20], [1, 8]]);
    await expect(chat(judge, Q("splash.blank"))).toHaveCount(had + 1);
  } finally {
    if (was !== null) await setRulesTable(judge, "equipment", "splashThrow", was);
  }
});

test("a squeezer's turn asks for the throw with its switch on, and is thrown for on the party's sheet with it off @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  await needs(judge, "formation", "chokepointFeet");
  const [runner, prey] = [await person(ledger, `Reed leader ${tag}`), await person(ledger, `Reed squeezer ${tag}`)];
  const hound = await beast(ledger, `Moss hound ${tag}`);
  const ground = await field(judge, ledger, `Reed narrows ${tag}`, [{ actor: runner, column: 3, side: FRIENDLY }, { actor: hound, column: 5, faces: LEFT }]);
  const combat = await fight(judge, ledger, ground, [runner, hound]);
  const made = await party(judge, ledger, `Reed band ${tag}`, [prey]);
  await tab(made.sheet, "crossing");
  await made.sheet.locator('select[data-pick="crossing-kind"]').selectOption("squeeze");
  await made.sheet.locator('[data-action="crossingBegin"]').click();
  // Ten feet is a squeeze: a chokepoint is shorter than five (RR 271).
  await made.sheet.locator('input[name="crossing.shape"][value="squeeze"]').check();
  const length = made.sheet.locator('input[name="crossing.length"]');
  await length.fill("10");
  await length.press("Tab");
  const press = made.sheet.locator(`[data-action="crossingThrow"][data-actor-id="${prey.id}"]`);
  await expect(press).toBeEnabled();
  // The party joins by the button on its own token, which brings its members out to fight.
  await shut(made.sheet);
  const band = await ledger.create("Token", { name: made.name, actorId: made.id, x: 900, y: 500 }, { parent: ground.scene.uuid });
  expect(await joinFight(judge, band.id)).toBe(true);
  const member = async () => (await combatants(judge, combat.uuid)).find(({ actorId }) => actorId === prey.id)?._id ?? "";
  await expect.poll(member).not.toBe("");
  await put(judge, `${combat.uuid}.Combatant.${await member()}`, { initiative: 7 });
  await openSheet(judge, made.uuid);
  await tab(made.sheet, "crossing");
  await expect(press).toBeEnabled();
  await sidebarTab(judge, "chat");
  const card = judge.locator('#chat [data-action="crossingPromptThrow"]');
  await switched(judge, "automateCrossingTurns", async (isOn) => {
    const round = isOn ? 9 : 8;
    await turn(judge, combat, round, 1);
    const had = await card.count();
    const starts = () => turn(judge, combat, round, 2);
    if (isOn) {
      await starts();
      await expect(card).toHaveCount(had + 1);
    } else {
      await postsNothing(judge, starts, prey.name);
      await expect(press).toBeEnabled();
    }
  });
});

test("a splash's posted buttons work after the switch goes off, and days it was off give no nonlethal damage back @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  await needs(judge, "equipment", "splashThrow");
  await needs(judge, "equipment", "nonlethalRecovery");
  const thrower = await person(ledger, `Reed thrower ${tag}`);
  const [mark, beside] = [await beast(ledger, `Moss mark ${tag}`), await beast(ledger, `Moss beside ${tag}`)];
  const oil = await flask(ledger, thrower);
  const ground = await field(judge, ledger, `Reed posted ${tag}`, [{ actor: thrower, column: 4, side: FRIENDLY }, { actor: mark, column: 6, faces: LEFT }, { actor: beside, column: 7, faces: LEFT }]);
  const combat = await fight(judge, ledger, ground, [thrower, mark, beside]);
  await target(judge, ground.tokens[1]?.id ?? "");

  await stage("the splash's buttons after the switch goes off", async () => {
    await throwIt(judge, await opens(await rollRow(judge, thrower.uuid, `wpn:${oil.id}:atk:missile`)), [[19, 20], [2, 8]]);
    const splash = chat(judge, Q("splash.title", { source: oil.name })).last();
    await expect(splash).toContainText(beside.name);
    await withSettings(judge, { automateSplash: false }, async () => {
      await turn(judge, combat, 2, 0);
      const whole = await hitPoints(judge, beside.uuid);
      await faces(judge, [[2, 20], [3, 3]]);
      await splash.locator(PRESS.roll).first().click();
      await expect.poll(() => hitPoints(judge, beside.uuid)).toBeLessThan(whole);
    });
  });

  await stage("the days a switch was off give nothing back later", async () => {
    await put(judge, beside.uuid, { "system.hp.value": 10 });
    await marked(judge, beside.uuid, "acks-extras.nonlethal");
    await withSettings(judge, { automateNonlethal: false }, () => days(judge, 2));
    expect(await hitPoints(judge, beside.uuid)).toBe(10);
    await expect.poll(() => statuses(judge, beside.uuid)).toContain("acks-extras.nonlethal");
  });
});

test("the form keeps its search and its place when a switch changes, and vision, fog and light follow on every seat", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const scout = await person(ledger, `Reed scout ${tag}`);
  const ground = await field(judge, ledger, `Reed dark ${tag}`, [{ actor: scout, column: 5, side: FRIENDLY, faces: RIGHT }]);
  await visit(player, ground.scene.id);
  /** @type {[string, unknown][]} */
  const was = [];
  try {
    for (const key of ["manageVision", "manageFog", "syncTokenLight", "automateGrog"]) was.push([key, await putSetting(judge, "acks-extras", key, true)]);
    const menus = await settingsMenus(judge);
    const win = await opens(menus.and(judge.locator('[data-key="acks-extras.automations"]')));
    for (const key of ["manageVision", "manageFog", "syncTokenLight"]) {
      await win.locator(`[data-automation="${key}"]`).uncheck();
      for (const seat of [judge, player]) await storedSetting(seat, "acks-extras", key).toBe(false);
      await win.locator(`[data-automation="${key}"]`).check();
      for (const seat of [judge, player]) await storedSetting(seat, "acks-extras", key).toBe(true);
    }
    const list = win.locator("[data-automations]");
    const box = win.locator('[data-automation="automateGrog"]');
    await box.scrollIntoViewIfNeeded();
    const at = () => scrolled(list);
    const place = await at();
    expect(place).toBeGreaterThan(0);
    await box.uncheck();
    await storedSetting(judge, "acks-extras", "automateGrog").toBe(false);
    await expect.poll(at).toBe(place);
    const find = win.locator("[data-find]");
    await find.fill(label("ACKS-LIB.automation.automateGrog.name"));
    await expect(win.locator('[data-automation="automateCharges"]')).toBeHidden();
    await box.check();
    await storedSetting(judge, "acks-extras", "automateGrog").toBe(true);
    await expect(find).toHaveValue(label("ACKS-LIB.automation.automateGrog.name"));
    await expect(win.locator('[data-automation="automateCharges"]')).toBeHidden();
  } finally {
    for (const [key, value] of was) await putSetting(judge, "acks-extras", key, value);
  }
});
