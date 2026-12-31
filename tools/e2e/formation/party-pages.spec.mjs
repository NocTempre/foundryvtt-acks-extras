// @ts-check
/**
 * The party's Skills, Order and Standing pages, and what others think of a
 * member: secret and open throws from both seats, a throw asked of each player,
 * members sent ahead, left, sat out and brought back, a faction's rows about the
 * party and about one of it, and a stored attitude with its favors wherever the
 * module draws it.
 */
import { test, expect, live, play, stage, travelMode } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, OBSERVER, OWNER, PART, beast, blocked, chat, drag, enchanted, faces, field, influence, label, openSheet, opens, party, person, picture,
  playerIds, posts, put, shut, sidebarTab, stored, tab, tagOf, throughBoard, tokensOn, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: the party's Skills, Order and Standing, attitudes and Influence" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const I = (key, data) => label(`ACKS-INFLUENCE.${key}`, data);
const ATTITUDE = "acks-extras.attitude";
const [WARY, NEUTRAL, FRIENDLIEST] = [1, 2, 4];

/** @type {(ledger: Ledger, holder: Made, about: Made, attitude: number, more?: object) => Promise<Made>} What `about` thinks of `holder`, kept on `holder` as the Influence window keeps it. */
const thinks = (ledger, holder, about, attitude, more = {}) => ledger.create("Item", { name: `Reed view ${about.name}`, type: ATTITUDE, system: { targetUuid: about.uuid, targetName: about.name, attitude, ...more } }, { parent: holder.uuid });
/** @type {(judge: Page, ledger: Ledger, tag: string) => Promise<{ mine: Made, theirs: Made, third: Made }>} Three characters: two the player owns nothing or something of, one the Judge's. */
async function company(judge, ledger, tag) {
  const { player, trusted } = await playerIds(judge);
  const owned = (/** @type {string} */ id) => ({ ownership: { default: OBSERVER, [id]: OWNER } });
  const throws = { adventuring: { listening: 12, climb: 9, searching: 13 } };
  return { mine: await person(ledger, `Reed mine ${tag}`, throws, owned(player)), theirs: await person(ledger, `Reed theirs ${tag}`, throws, owned(trusted)), third: await person(ledger, `Reed third ${tag}`, throws, { ownership: { default: OBSERVER } }) };
}

test("Skills shows a target for every member, throws on a click and opens its board on a right click; a secret throw has no button for a player", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { mine, theirs, third } = await company(judge, ledger, tag);
  await ledger.create("Item", { name: "Mapping", type: "ability", system: { roll: "1d20", rollType: "above", rollTarget: 11 } }, { parent: mine.uuid });
  const made = await party(judge, ledger, `Reed skills ${tag}`, [mine, theirs, third]);
  await tab(made.sheet, "skills");
  const row = made.sheet.locator('tr[data-check="listen"]');
  for (const { id } of [mine, theirs, third]) await expect(row.locator(`[data-action="skillOne"][data-actor-id="${id}"]`)).toContainText(/\d/u);
  await throughBoard(judge, () => row.locator(`[data-action="skillOne"][data-actor-id="${third.id}"]`), { text: third.name });
  const secret = chat(judge, third.name).last();
  await expect(secret).toHaveClass(/whisper/u);
  await expect(chat(player, third.name)).toHaveCount(0);
  const seen = await openSheet(player, made.uuid);
  await tab(seen, "skills");
  const cells = seen.locator('tr[data-check="listen"]');
  await expect(cells).toContainText(/\d/u);
  await expect(cells.locator('[data-action="skillAsk"]')).toHaveCount(0);
  await expect(cells.locator(`[data-action="skillOne"][data-actor-id="${third.id}"]`)).toHaveCount(0);
  // Listening is asked of the Judge, who throws it in secret; whether a map is wrong is the Judge's to throw at all.
  const presses = '[data-action="skillAll"], [data-action="skillOne"], [data-action="skillAsk"]';
  await expect(made.sheet.locator('tr[data-check="mapping"]').locator(presses).first()).toBeVisible();
  await expect(seen.locator('tr[data-check="mapping"]')).toContainText("11");
  await expect(seen.locator('tr[data-check="mapping"]').locator(presses)).toHaveCount(0);
});

test("Ask posts one card: each player rolls its own row, the Judge the rest, and every seat reads the results", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const { mine, theirs, third } = await company(judge, ledger, tag);
  const people = [mine, theirs, third];
  for (const one of people) await ledger.create("Item", { name: "Riding", type: "ability", system: { roll: "1d20", rollType: "above", rollTarget: 11 } }, { parent: one.uuid });
  const made = await party(judge, ledger, `Reed asked ${tag}`, people);
  await tab(made.sheet, "skills");
  const row = made.sheet.locator('tr[data-ability-name="Riding"]');
  const asked = await posts(judge, made.name, () => row.locator('[data-action="skillAsk"]').click());
  const rolls = (/** @type {Locator} */ post, /** @type {Made} */ { id }) => post.locator(`button[data-actor-id="${id}"]`);
  const theirsSeen = chat(player, made.name).last();
  await expect(rolls(theirsSeen, mine)).toBeEnabled();
  for (const other of [theirs, third]) await expect(rolls(theirsSeen, other).and(player.locator(":enabled"))).toHaveCount(0);
  await expect(theirsSeen.getByRole("button", { name: label("ACKS-FORMATION.askCard.rest") })).toHaveCount(0);
  await faces(player, [[17, 20]]);
  await faces(judge, [[17, 20]]);
  await sidebarTab(player, "chat");
  await sidebarTab(judge, "chat");
  await rolls(theirsSeen, mine).click();
  await expect(asked).toContainText("17");
  await expect(rolls(asked, mine)).toHaveCount(0);
  await asked.getByRole("button", { name: label("ACKS-FORMATION.askCard.rest") }).click();
  for (const one of people) {
    await expect(rolls(asked, one)).toHaveCount(0);
    await expect(rolls(theirsSeen, one)).toHaveCount(0);
  }
});

test("on the Order page a member is sent ahead and recalled, a fallen one left and gone back for, one of a group sat out and brought back", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [scout, fallen, idler] = [await person(ledger, `Reed scout ${tag}`), await person(ledger, `Reed fallen ${tag}`), await person(ledger, `Reed idler ${tag}`)];
  const made = await party(judge, ledger, `Reed order ${tag}`, [scout, fallen, idler]);
  const { scene } = await field(judge, ledger, `Reed halls ${tag}`, [{ actor: made, column: 6, side: FRIENDLY }]);
  const F = (/** @type {string} */ key) => label(`ACKS-FORMATION.${key}`);
  const sheet = await openSheet(judge, made.uuid);
  await tab(sheet, "order");
  const at = (/** @type {Made} */ { id }) => sheet.locator(`li[data-actor-id="${id}"]`).first();
  const tokens = async (/** @type {Made} */ { id }) => (await tokensOn(judge, scene.uuid)).filter(({ actorId }) => actorId === id).length;

  const ahead = at(scout).locator('[data-action="toggleDetach"]');
  await expect(ahead).toHaveAccessibleName(F("app.detachHint"));
  await ahead.click();
  await expect.poll(() => tokens(scout)).toBe(1);
  await expect(ahead).toHaveAccessibleName(F("app.recallHint"));
  await ahead.click();
  await expect.poll(() => tokens(scout)).toBe(0);

  await put(judge, fallen.uuid, { "system.hp.value": 0 });
  const left = at(fallen).locator('[data-action="toggleLeftBehind"]');
  await expect(left).toHaveText(F("app.leaveBehind"));
  await left.click();
  await expect(at(fallen)).toHaveClass(/left-behind/u);
  await expect(left).toHaveText(F("app.goBackFor"));
  await left.click();
  await expect(at(fallen)).not.toHaveClass(/left-behind/u);

  await sheet.locator('[data-pick="group-new"]').first().fill(`Reed idlers ${tag}`);
  await sheet.locator('[data-action="groupCreate"]').first().click();
  await at(idler).locator(`[data-pick="group-${idler.id}"]`).selectOption({ label: `Reed idlers ${tag}` });
  await at(idler).locator('[data-action="groupLeaveOut"]').click();
  const back = sheet.getByRole("button", { name: label("ACKS-FORMATION.subgroup.bringInOf", { name: idler.name }), exact: true });
  await expect(back).toBeVisible();
  await back.click();
  await expect(at(idler).locator('[data-action="groupLeaveOut"]')).toBeVisible();
});

test("Standing lists factions, people, animals and troops, opens each from its picture, and counts a row about one member for that member alone", NEW, async ({ judge, player, ledger }, info) => {
  const tag = tagOf();
  const { mine, theirs } = await company(judge, ledger, tag);
  const row = (/** @type {string} */ scope, /** @type {Made} */ about, /** @type {number} */ value, more = {}) => ({ subject: { scope, uuid: about.uuid, name: about.name }, value, reason: `Reed reason ${value} ${tag}`, ...more });
  const made = await party(judge, ledger, `Reed standing ${tag}`, [mine, theirs]);
  const club = await ledger.create("Actor", { name: `Reed club ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { members: [{ uuid: theirs.uuid, name: theirs.name, kind: "actor", quantity: 1 }] } });
  const faction = await ledger.create("Actor", {
    name: `Reed wardens ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER },
    system: { standing: [row("party", made, 1), row("character", theirs, -3), row("faction", club, -2), row("party", made, -1, { hidden: true })] },
  });
  const smith = await person(ledger, `Reed smith ${tag}`, {}, { ownership: { default: OBSERVER } });
  await thinks(ledger, mine, smith, WARY);
  const hound = await beast(ledger, `Moss hound ${tag}`, { retainer: { enabled: true, managerid: mine.id, category: "henchman" } }, {});
  await thinks(ledger, mine, hound, FRIENDLIEST);

  await tab(made.sheet, "standing");
  for (const { name, uuid } of [faction, smith, hound]) {
    const held = made.sheet.locator('div[data-tab="standing"] tr').filter({ hasText: name }).first();
    await expect(held).toBeVisible();
    const face = held.locator(`[data-action="regardOpen"][data-uuid="${uuid}"]`).first();
    const opened = await opens(face);
    await expect(opened).toContainText(name);
    await shut(opened);
  }
  await picture(info, "party-standing", made.sheet);
  const hidden = I("regard.hiddenTotal", { value: "" }).trim();
  await expect(made.sheet.locator('div[data-tab="standing"]')).toContainText(hidden);
  const seen = await openSheet(player, made.uuid);
  await tab(seen, "standing");
  await expect(seen.locator('div[data-tab="standing"]')).toContainText(faction.name);
  await expect(seen.locator('div[data-tab="standing"]')).not.toContainText(hidden);

  const H = (/** @type {string} */ key, data = {}) => label(`ACKS-FACTIONS.hiddenRoll.${key}`, data);
  /** @type {(page: Page, who: Made) => { open: Locator, whispered: Locator }} A member's throw as everybody reads it, and the Judges' card beside it. */
  const cards = (page, who) => ({ open: chat(page, who.name).filter({ hasNotText: H("title") }), whispered: chat(page, who.name).filter({ hasText: H("title") }) });
  // +1 for the first; +1, -3 for the member itself and -2 for its club for the second.
  for (const [who, sum] of /** @type {[Made, RegExp][]} */ ([[mine, /\+1\b/u], [theirs, /[-\u{2212}]4\b/u]])) {
    const win = await influence(judge, who, faction);
    const line = win.locator("label, li, .form-group, tr").filter({ hasText: faction.name }).last();
    await expect(line).toContainText(sum);
    await faces(judge, [[3, 6], [4, 6]]);
    const { open, whispered } = cards(judge, who);
    await expect(open.or(whispered)).toHaveCount(0);
    await win.locator('[data-action="roll"]').click();
    await expect(whispered, "the hidden row reaches the Judge, once").toHaveCount(1);
    await expect(open).toHaveCount(1);
    await expect(open).toContainText(faction.name);
    await expect(whispered).toHaveClass(/whisper/u);
    const told = (/** @type {string} */ name) => whispered.locator("tr").filter({ hasText: name });
    await expect(told(H("row", { name: faction.name }))).toContainText(/[-\u{2212}]1\b/u);
    const figure = async (/** @type {string} */ name) => Number(/-?\d+/u.exec((await told(name).innerText()).replaceAll("\u{2212}", "-"))?.[0]);
    expect(await figure(H("total"))).toBe(await figure(H("saw")) - 1);
    const theirSeat = cards(player, who);
    await expect(theirSeat.open).toHaveCount(1);
    await expect(theirSeat.whispered, "a player is shown nothing of it").toHaveCount(0);
    await expect(chat(player, `Reed reason -1 ${tag}`)).toHaveCount(0);
    await shut(win);
  }
});

test("a Wanted row about one member marks the party hunted in the streets", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [plain, wanted] = [await person(ledger, `Reed plain ${tag}`), await person(ledger, `Reed wanted ${tag}`)];
  const made = await party(judge, ledger, `Reed hunted ${tag}`, [plain, wanted]);
  const { scene, tokens: [token] } = await field(judge, ledger, `Reed streets ${tag}`, [{ actor: made, column: 3, row: 5, side: FRIENDLY }]);
  const quarter = await ledger.create("Region", { name: `Reed quarter ${tag}`, shapes: [{ type: "rectangle", x: 800, y: 300, width: 400, height: 400, rotation: 0, hole: false }] }, { parent: scene.uuid });
  await ledger.create("RegionBehavior", { name: `Reed district ${tag}`, type: "acks-extras.district" }, { parent: quarter.uuid });
  const watch = await ledger.create("Actor", { name: `Reed watch ${tag}`, type: "acks-extras.faction", system: { controls: [quarter.uuid], standing: [{ subject: { scope: "character", uuid: wanted.uuid, name: wanted.name }, value: -5, reason: "", source: "wanted" }] } });
  const sheet = await openSheet(judge, made.uuid);
  await travelMode(sheet, "settlement");
  await drag(judge, token?.uuid ?? "", { x: 900, y: 500 });
  // The hunt is asked at the end of a turn in the quarter.
  await tab(sheet, "mode");
  await sheet.locator('[data-action="advanceTurn"]:visible').first().click();
  await tab(sheet, "streets");
  await expect(sheet.getByText(label("ACKS-FORMATION.settlement.huntedBy", { name: watch.name }))).toBeVisible();
});

test("a stored attitude moves on its scale and holds favors that reach the Influence window until repaid, and reads the same wherever it is drawn @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, smith] = [await person(ledger, `Reed asker ${tag}`), await person(ledger, `Reed asked ${tag}`)];
  const view = await thinks(ledger, hero, smith, NEUTRAL);
  const item = await openSheet(judge, view.uuid);
  const steps = item.locator('input[name="system.attitude"]');
  await expect(steps).toHaveCount(5);
  await item.locator("label").filter({ has: judge.locator(`input[name="system.attitude"][value="${WARY}"]`) }).click();
  await stored(judge, view.uuid, "system.attitude").toBe(WARY);
  await shut(item);

  const notes = await openSheet(judge, hero.uuid);
  await tab(notes, "notes");
  const row = notes.locator(PART.regard).filter({ hasText: smith.name });
  await expect(row.locator(PART.step)).toHaveCount(1);
  await row.locator('[data-action="regardToggle"]').click();
  const add = await opens(row.locator('[data-action="favorAdd"]'));
  await add.locator('select[name="owes"]').selectOption("target");
  await add.locator('input[name="count"]').fill("2");
  await add.locator('button[type="submit"], [data-action="ok"], [data-action="once"]').first().click();
  await expect.poll(() => worked(judge, view.uuid, "system.favors.0.count")).toBe(2);
  const favors = async () => {
    const win = await influence(judge, hero, smith);
    const figure = await win.locator('[name="mod.favors"], [name^="mod."][name*="avor"]').first().inputValue();
    await expect(win.locator(PART.step)).toHaveCount(1);
    await shut(win);
    return Number(figure);
  };
  await expect.poll(favors).toBe(2);
  await row.locator('[data-action="favorSettle"]').click();
  await stored(judge, view.uuid, "system.favors.0.repaid").toBe(true);
  await expect(row.locator(PART.repaid).first()).toBeVisible();
  await expect.poll(favors).toBe(0);
});

test("an influence that bewitches keeps the lasting attitude and marks the other as held while the character is near @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [hero, smith] = [await person(ledger, `Reed charmer ${tag}`), await person(ledger, `Reed charmed ${tag}`)];
  const view = await thinks(ledger, hero, smith, WARY);
  const win = await influence(judge, hero, smith);
  const aura = win.locator('[name="mod.mysticAura"]');
  await expect(aura).toBeAttached();
  await aura.check();
  const total = win.locator('[name="finalTotal"]');
  await expect(total).not.toHaveValue("");
  await faces(judge, [[6, 6], [6, 6]]);
  const thrown = await posts(judge, hero.name, () => win.locator('[data-action="roll"]').click());
  if (!(await thrown.innerText()).includes(I("chat.bewitchedLabel"))) blocked("needs import: the Revised Rulebook's Mystic Aura (RR 115)");
  await expect(thrown).toContainText(I("chat.bewitchedLabel"));
  await stored(judge, view.uuid, "system.attitude").toBe(WARY);
  await stored(judge, view.uuid, "system.near").toBe(FRIENDLIEST);
});

test("the attitude's line is drawn the same in the item's Appearance, a hireling's Service and a faction's Relations", NEW, async ({ judge, ledger }, info) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed keeper ${tag}`);
  const hand = await person(ledger, `Reed hand ${tag}`, { retainer: { enabled: true, managerid: hero.id, category: "henchman", loyalty: 1 } });
  const ring = await ledger.create("Item", enchanted(`Reed ring ${tag}`), { parent: hero.uuid });
  const other = await ledger.create("Actor", { name: `Reed other ${tag}`, type: "acks-extras.faction" });
  const faction = await ledger.create("Actor", { name: `Reed guild ${tag}`, type: "acks-extras.faction", system: { relations: [{ uuid: other.uuid, name: other.name, stance: "neutral" }] } });
  for (const [what, { uuid }, page] of /** @type {[string, Made, string][]} */ ([["appearance", ring, "appearance"], ["service", hand, "service"], ["relations", faction, "relations"]])) {
    await stage(what, async () => {
      const sheet = await openSheet(judge, uuid);
      await tab(sheet, page);
      const scale = sheet.locator(PART.scale).first();
      await expect(scale).toBeVisible();
      await expect(scale.locator(PART.step)).toHaveCount(1);
      await picture(info, `line-${what}`, sheet);
      await shut(sheet);
    });
  }
});
