// @ts-check
/**
 * Artillery and what fifth-batch blows do, by the hands that change them: every
 * kind of engine shows the imported figures grey and a typed one stands; an
 * engine on a ship is cargo whose crew are not hers; a player's shot is refused
 * with its reason where a Judge's is warned and made; a crew with no artillerist
 * throws worse and loads slower; a vehicle's cover, an imported special attack
 * and a force back's card are all changed by hand. Every engine a walk shoots
 * holds figures of its own.
 */
import { test, expect, live, play } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, OWNER, PRESS, aboard, actorRows, beast, blocked, chat, drag, editing, faces, field, fight, forcingAttack, label, offered, openSheet, opens, person, posts,
  postsNothing, put, rollRow, shut, sidebarTab, statuses, stored, tab, tagOf, target, throwIt, told, turn, visit, weapon, withSettings, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: fight batch 5 and artillery" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const S = (key, data) => label(`ACKS-EQUIPMENT.engineShot.${key}`, data);
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const E = (key, data) => label(`ACKS-VEHICLES.engine.${key}`, data);
const VEHICLE = "acks-extras.vehicle";
const KINDS = ["lightBallista", "repeatingBallista", "mediumBallista", "heavyBallista", "harpoonBallista", "lightCatapult", "mediumCatapult", "heavyCatapult", "fireSiphon", "lightTrebuchet", "mediumTrebuchet", "heavyTrebuchet"];
const SHOOT = '[data-action="shootEngine"]';

/** @type {(ledger: Ledger, name: string, more?: object) => Promise<Made>} An engine with every figure typed. */
const engine = (ledger, name, more = {}) => ledger.create("Actor", {
  name, type: VEHICLE, ownership: { default: OWNER },
  system: { kind: "engine", ac: 1, shp: { value: 5, max: 5 }, engine: { type: "lightCatapult", weightStone: 40, damage: "3d1", damageType: "bludgeoning", areaFt: 5, areaShape: "diameter", rangeMinFt: 20, rangeMaxFt: 60, wood: 1, stone: 0.5, hands: 1, artillerist: true, steps: [{ crew: 2, shots: 1, rounds: 3 }], ...more } },
});
/** @type {(page: Page, actor: Made, vehicle: Made) => Promise<void>} Set someone among a vehicle's crew: these walks are not of the boarding. */
const serve = (page, actor, vehicle) => aboard(page, actor, vehicle, "crew");

test("each kind of engine fills its figures grey, and a typed one stands over them @corpus", NEW, async ({ judge, ledger }) => {
  const made = await ledger.create("Actor", { name: `Reed engine ${tagOf()}`, type: VEHICLE });
  const sheet = await openSheet(judge, made.uuid);
  await tab(sheet, "details");
  await sheet.locator('select[name="system.kind"]').selectOption("engine");
  await stored(judge, made.uuid, "system.kind").toBe("engine");
  await tab(sheet, "figures");
  const grey = (/** @type {string} */ name) => sheet.locator(`input[name="${name}"]`).getAttribute("placeholder");
  // The siphon's range is one figure in the table, its least; how far its stream goes is printed as its area (RR p. 137).
  const reachOf = (/** @type {string} */ kind) => (kind === "fireSiphon" ? "system.engine.areaFt" : "system.engine.rangeMaxFt");
  /** @type {string[]} */
  const seen = [];
  for (const kind of KINDS) {
    await sheet.locator('select[name="system.engine.type"]').selectOption(kind);
    await stored(judge, made.uuid, "system.engine.type").toBe(kind);
    await expect(sheet.locator('select[name="system.engine.type"]')).toHaveValue(kind);
    const figures = await Promise.all(["system.ac", "system.shp.max", "system.engine.weightStone", reachOf(kind), "system.engine.steps.0.crew", "system.engine.steps.0.rounds"].map(grey));
    if (figures.every((figure) => !figure)) blocked("needs import: the Revised Rulebook's war machines (artilleryRatings)");
    expect.soft(figures.filter((figure) => !figure), `${kind}: figures the import left blank`).toEqual([]);
    if (kind === "fireSiphon") expect.soft(await grey("system.engine.rangeMaxFt"), "a greatest range the table does not print").toBeFalsy();
    seen.push(figures.join("|"));
  }
  expect(new Set(seen).size, "the kinds that differ from one another").toBeGreaterThan(KINDS.length / 2);
  const range = sheet.locator('input[name="system.engine.rangeMaxFt"]');
  await range.fill("77");
  await range.blur();
  await stored(judge, made.uuid, "system.engine.rangeMaxFt").toBe(77);
  await expect(range).toHaveValue("77");
});

test("an engine dropped on a ship is cargo at its own weight, and its crew change nothing of hers", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [onager, gunner] = [await engine(ledger, `Reed onager ${tag}`), await person(ledger, `Reed gunner ${tag}`)];
  const ship = await ledger.create("Actor", { name: `Reed cog ${tag}`, type: VEHICLE, system: { kind: "sea", ac: 1, shp: { value: 30, max: 30 } } });
  const sheet = await openSheet(judge, ship.uuid);
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${onager.id}"]`).dragTo(sheet);
  await stored(judge, onager.uuid, "flags.acks-extras.attachedTo").toMatchObject({ uuid: ship.uuid, role: "cargo" });
  await tab(sheet, "aboard");
  const row = sheet.locator("li, tr").filter({ hasText: onager.name }).last();
  await expect(row).toContainText("40");
  const pages = ["aboard", "travel"];
  /** @returns {Promise<string[]>} */
  const said = async () => {
    /** @type {string[]} */
    const texts = [];
    for (const page of pages) {
      await tab(sheet, page);
      texts.push(await sheet.locator(`:is(section, div)[data-tab="${page}"]`).innerText());
    }
    return texts;
  };
  const before = await said();
  await serve(judge, gunner, onager);
  await stored(judge, gunner.uuid, "flags.acks-extras.attachedTo.uuid").toBe(onager.uuid);
  await expect.poll(said).toEqual(before);
});

test("a player's shot too near, too far, past a wall or while it reloads is refused with the reason, and a Judge's is warned and made", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const [onager, gunner, foe] = [await engine(ledger, `Reed catapult ${tag}`), await person(ledger, `Reed loader ${tag}`), await beast(ledger, `Moss hulk ${tag}`, { hp: { value: 60, max: 60 } })];
  await serve(judge, gunner, onager);
  const ground = await field(judge, ledger, `Reed siege ${tag}`, [{ actor: onager, column: 2, side: FRIENDLY }, { actor: foe, column: 4 }]);
  const [, mark] = ground.tokens;
  if (!mark) throw new Error("the scene holds no target");
  await visit(player, ground.scene.id);
  await sidebarTab(player, "chat");
  const seat = await openSheet(player, onager.uuid);
  await tab(seat, "engine");
  await target(player, mark.id);
  const refused = async (/** @type {string} */ reason) => {
    await postsNothing(judge, () => seat.locator(SHOOT).click());
    await expect(told(player, reason).last()).toBeVisible();
  };
  // The engine's own least and most: 20 ft and 60 ft, on squares of 5 ft.
  await refused(S("bar.near", { feet: 10, least: 20 }));
  await drag(judge, mark.uuid, { x: 1800, y: 500 });
  await refused(S("bar.far", { feet: 80, most: 60 }));
  await drag(judge, mark.uuid, { x: 1000, y: 500 });
  const wall = await ledger.create("Wall", { c: [650, 300, 650, 800] }, { parent: ground.scene.uuid });
  await refused(S("bar.sight"));

  // The Judge is told the same, and the shot is made.
  const mine = await openSheet(judge, onager.uuid);
  await tab(mine, "engine");
  await target(judge, mark.id);
  await faces(judge, [[19, 20]]);
  await posts(judge, gunner.name, () => mine.locator(SHOOT).click());
  await expect(told(judge, S("bar.sight")).last()).toBeVisible();
  await ledger.sweepTracked({ only: [wall.uuid] });

  const combat = await fight(judge, ledger, ground, [onager, foe]);
  await put(judge, onager.uuid, { "system.engine.readyRound": 4, "system.engine.readyCombat": combat.id });
  await refused(E("ready", { round: 4 }));
  await turn(judge, combat, 4, 0);
  await faces(player, [[19, 20]]);
  await posts(player, gunner.name, () => seat.locator(SHOOT).click());
});

test("with no artillerist the throw is worse and the engine is longer loading @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [onager, gunner, foe] = [await engine(ledger, `Reed mangonel ${tag}`), await person(ledger, `Reed recruit ${tag}`), await beast(ledger, `Moss mound ${tag}`, { hp: { value: 60, max: 60 } })];
  await serve(judge, gunner, onager);
  const ground = await field(judge, ledger, `Reed range ${tag}`, [{ actor: onager, column: 2, side: FRIENDLY }, { actor: foe, column: 9 }]);
  const combat = await fight(judge, ledger, ground, [onager, foe]);
  await target(judge, ground.tokens[1]?.id ?? "");
  const sheet = await openSheet(judge, onager.uuid);
  await tab(sheet, "engine");
  const shoot = async (/** @type {boolean} */ trained) => {
    const open = await opens(sheet.locator(SHOOT), "right");
    if (trained) await expect(open).not.toContainText(S("row.untrained"));
    else if (!(await open.textContent())?.includes(S("row.untrained"))) blocked("needs import: the Revised Rulebook's war machines (artilleryAim)");
    await throwIt(judge, open, [[19, 20]]);
    await expect.poll(() => worked(judge, onager.uuid, "system.engine.readyRound")).not.toBeNull();
    return Number(await worked(judge, onager.uuid, "system.engine.readyRound"));
  };
  // Three rounds a shot by its own box: shot in round 1, it is ready in round 4.
  await expect(shoot(true)).resolves.toBe(4);
  await put(judge, onager.uuid, { "system.engine.readyRound": null, "system.engine.readyCombat": "", "system.engine.artillerist": false });
  await turn(judge, combat, 1, 0);
  await expect(shoot(false)).resolves.toBeGreaterThan(4);
});

test("a vehicle's cover fills grey by what it is built as, and an imported special attack's fields can be changed @corpus", NEW, async ({ judge, ledger }) => {
  const cart = await ledger.create("Actor", { name: `Reed cart ${tagOf()}`, type: VEHICLE, system: { kind: "land" } });
  const sheet = await openSheet(judge, cart.uuid);
  await tab(sheet, "figures");
  const kinds = sheet.locator('select[name="system.cover.kind"]');
  const values = (await offered(kinds)).filter(Boolean);
  expect(values.length).toBeGreaterThan(0);
  const box = sheet.locator('input[name="system.cover.ac"]');
  for (const value of values) {
    await kinds.selectOption(value);
    await stored(judge, cart.uuid, "system.cover.kind").toBe(value);
    await expect(kinds).toHaveValue(value);
    if (!(await box.getAttribute("placeholder"))) blocked("needs import: the Revised Rulebook's equipment tables (a vehicle's cover)");
  }
  await box.fill("7");
  await box.blur();
  await stored(judge, cart.uuid, "system.cover.ac").toBe(7);
  await expect(box).toHaveValue("7");
  await shut(sheet);

  /** @type {import("../play.mjs").Item | null} */
  let copied = null;
  for (const { uuid } of await actorRows(judge, "monster")) {
    copied = await forcingAttack(judge, uuid);
    if (copied) break;
  }
  if (!copied) {
    blocked("needs import: a creature of the Monstrous Manual with a special attack");
    return;
  }
  const own = await beast(ledger, `Moss copy ${tagOf()}`);
  const item = await ledger.create("Item", copied, { parent: own.uuid });
  const attack = await openSheet(judge, item.uuid);
  // An item's own sheet is locked until its pencil is pressed; an ability's is not.
  if (copied.type !== "ability") await editing(attack);
  await tab(attack, copied.type === "ability" ? "rolls" : "strike");
  const fields = attack.locator('[name*=".strike."]:visible');
  await expect(fields.first()).toBeVisible();
  await expect(attack.locator('[name*=".strike."]:visible:disabled')).toHaveCount(0);
  const change = attack.locator('input[name$=".strike.saveMod"]');
  await change.fill("-3");
  await change.blur();
  await stored(judge, item.uuid, "flags.acks-extras.strike.saveMod").toBe(-3);
});

test("a force back's card names the distance once the save fails, and its figures are the Judge's to change", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  await withSettings(judge, { overlayManeuvers: true }, async () => {
    const [pusher, mark] = [await person(ledger, `Reed pusher ${tag}`), await person(ledger, `Moss mark ${tag}`, { ac: { value: 0 } })];
    const maul = await weapon(ledger, pusher, `Reed maul ${tag}`, "6d1");
    const { tokens } = await field(judge, ledger, `Reed push ${tag}`, [{ actor: pusher, column: 4, side: FRIENDLY }, { actor: mark, column: 5 }]);
    await target(judge, tokens[1]?.id ?? "");
    const open = await opens(await rollRow(judge, maul.uuid, "man:forceBack"));
    await throwIt(judge, open, [[19, 20]]);
    const owed = chat(judge, mark.name).filter({ has: judge.locator(PRESS.roll) }).last();
    await faces(judge, [[2, 20]]);
    await owed.locator(PRESS.roll).click();
    const thrown = chat(judge, label("ACKS-EQUIPMENT.thrown.title", { name: mark.name })).last();
    // As many feet as the blow would have dealt (RR p. 306).
    await expect(thrown).toContainText(label("ACKS-EQUIPMENT.thrown.feet", { feet: 6 }));
    const pencil = await opens(thrown.locator('[data-action="itemRun.kind"][data-press="figures"]'));
    for (const [name, value] of [["feet", "20"], ["dice", "3"], ["per", "10"]]) await pencil.locator(`[name="${name}"]`).fill(value ?? "");
    await pencil.getByRole("button", { name: label("ACKS-EQUIPMENT.thrown.use") }).click();
    await expect(thrown).toContainText(label("ACKS-EQUIPMENT.thrown.feet", { feet: 20 }));
    await stored(judge, mark.uuid, "system.hp.value").toBe(20);
    await thrown.locator(PRESS.failed).click();
    await stored(judge, mark.uuid, "system.hp.value").toBe(14);
    await expect.poll(() => statuses(judge, mark.uuid)).toContain("prone");
  });
});
