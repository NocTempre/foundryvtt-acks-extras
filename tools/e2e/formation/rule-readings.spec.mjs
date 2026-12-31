// @ts-check
/**
 * Three readings of the rules: a natural 20 succeeds for whoever has the
 * proficiency and for nobody else (from the sheet, a door, a trap, a climb and
 * a rope); a journey begrudged is over once its experience is dealt; and how
 * far a failed climb falls is unknown while its figure is blank.
 */
import { test, expect, live, play, stage } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, begrudging, blocked, chat, coreLabel, crossing, dialog, faces, field, label, openSheet, opens, party, person, posts, postsNothing, printed, put, rollRow, select, setRulesTable, shut, sidebarTab, stored, tab,
  tagOf,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: rule readings" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** A throw no modifier reaches: only the natural die can make it. */
const BEYOND = 60;
const THROWS = { dungeonbashing: BEYOND, climb: BEYOND, trapbreaking: BEYOND };
const TWENTY = /** @type {[number, number][]} */ ([[20, 20]]);

/** @type {(judge: Page, ledger: Ledger, tag: string, who: { name: string, level: number }) => Promise<{ actor: Made, made: Made & { sheet: Locator }, wall: Made, zone: Made }>} One character beside a stuck door, in a trap's zone. */
async function atWork(judge, ledger, tag, { name, level }) {
  const actor = await person(ledger, `Reed ${name} ${tag}`, { details: { level }, adventuring: THROWS });
  const made = await party(judge, ledger, `Reed ${name} party ${tag}`, [actor]);
  const { scene, tokens } = await field(judge, ledger, `Reed ${name} hall ${tag}`, [{ actor, column: 7, row: 3, side: FRIENDLY }, { actor: made, column: 7, row: 6, side: FRIENDLY }]);
  const wall = await ledger.create("Wall", { c: [900, 300, 900, 500], door: 1, ds: 0 }, { parent: scene.uuid });
  const trap = await ledger.create("Item", { name: `Reed snare ${name} ${tag}`, type: "acks-extras.trap" });
  const region = await ledger.create("Region", { name: `Reed snare ground ${name} ${tag}`, shapes: [{ type: "rectangle", x: 600, y: 500, width: 400, height: 400, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const zone = await ledger.create("RegionBehavior", { name: `Reed snare zone ${name} ${tag}`, type: "acks-extras.trapZone", system: { trapUuid: trap.uuid, state: "disarmed", known: true } }, { parent: region.uuid });
  await put(judge, zone.uuid, { "system.state": "armed" });
  await select(judge, "walls", wall.id);
  const win = await opens(judge.locator('button[data-tool="acksDoor"]'));
  await select(judge, "tokens", tokens[0]?.id ?? "");
  // Until the window has read the token, nobody is at the door and the press is off.
  await expect(win).toContainText(actor.name);
  const bash = win.locator('[data-action="bash"]');
  await expect(bash).toBeVisible();
  // One whose throw is past hope may be offered no press at all.
  if (await bash.isEnabled()) {
    await faces(judge, TWENTY);
    await posts(judge, actor.name, () => bash.click());
  }
  await shut(win);
  return { actor, made, wall, zone };
}

test("a natural 20 forces a door, breaks a trap and climbs for a 1st level fighter, and not for a 0th level character without Adventuring @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  if (!(await printed(judge, "throws", "throwProse"))) blocked("needs import: the Revised Rulebook's natural 1 and natural 20");
  for (const { name, level, makes } of [{ name: "fighter", level: 1, makes: true }, { name: "peasant", level: 0, makes: false }]) {
    await stage(name, async () => {
      const { actor, made, wall, zone } = await atWork(judge, ledger, tag, { name, level });
      await stored(judge, wall.uuid, "ds").toBe(makes ? 1 : 0);

      const row = await rollRow(judge, actor.uuid, "adv:dungeonbashing");
      await faces(judge, TWENTY);
      const said = await posts(judge, actor.name, () => row.click());
      await expect(said).toContainText(await coreLabel(judge, makes ? "ACKS.Success" : "ACKS.Failure"));
      // It stands over the party's tabs.
      await shut(await openSheet(judge, actor.uuid));

      for (const rope of [false, true]) {
        // A sheer face with a rope fixed to it is the easy climb.
        const rowOf = await crossing(judge, made, rope ? "sheerClimb" : "easyClimb");
        if (rope) await made.sheet.locator('input[name="crossing.ropeFixed"]').check();
        const press = rowOf(actor).locator('[data-action="crossingThrow"]');
        if (!(await press.count())) blocked("needs import: the Revised Rulebook's climbs (RR 268-269)");
        await faces(judge, TWENTY);
        await posts(judge, actor.name, () => press.click());
        await expect(rowOf(actor), `${name}, ${rope ? "on a rope" : "climbing"}`).toHaveAttribute("data-state", makes ? "across" : /climbing|fell|stalled/u);
      }

      await tab(made.sheet, "mode");
      const work = await opens(made.sheet.locator('[data-action="openTrapbreak"]'));
      const attempt = work.locator('[data-action="attempt"]');
      if (await attempt.isEnabled()) {
        await faces(judge, TWENTY);
        await posts(judge, actor.name, () => attempt.click());
      }
      if (makes) {
        await stored(judge, zone.uuid, "system.state").toBe("disarmed");
        await dialog(judge, label("ACKS-FORMATION.traps.chooseHint", { name: actor.name })).getByRole("button", { name: label("ACKS-FORMATION.traps.chooseDisarm") }).click();
      } else await stored(judge, zone.uuid, "system.state").not.toBe("disarmed");
      await shut(work);
    });
  }
});

test("a hireling who begrudges a journey does so until its experience is dealt from Rewards @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const employer = await person(ledger, `Reed captain ${tag}`);
  const hand = await person(ledger, `Reed hand ${tag}`, { retainer: { enabled: true, managerid: employer.id, category: "henchman", loyalty: 0 } }, await begrudging(judge));
  await put(judge, employer.uuid, { "system.henchmenList": [hand.id] });
  const made = await party(judge, ledger, `Reed venture ${tag}`, [employer, hand]);
  /** @type {(want: boolean) => Promise<void>} */
  const box = async (want) => {
    const sheet = await openSheet(judge, employer.uuid);
    await tab(sheet, "followers");
    const roster = await opens(sheet.locator('[data-action="roster"]'));
    const row = roster.locator(`[data-actor-id="${hand.id}"]`).first();
    if (!want) {
      const more = row.locator('[data-action="toggleRow"]');
      if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
      await expect(roster.getByText(label("ACKS-HENCHMEN.event.adventureOver")).first()).toBeVisible();
    }
    const loyalty = await opens(row.locator('[data-action="loyaltyRoll"]'));
    const tick = loyalty.locator('input[name="mod.begrudging"]');
    // The window opens before its boxes are drawn.
    await expect(tick).toBeAttached().catch(() => blocked("needs import: the Revised Rulebook's hireling obedience (RR 167)"));
    await expect(tick).toBeChecked({ checked: want });
    await shut(loyalty);
    await shut(roster);
  };
  await box(true);
  const rewards = await opens((await openSheet(judge, made.uuid)).locator('[data-action="dealXp"]'));
  const total = rewards.locator('[data-field="total"]');
  await total.fill("100");
  await total.press("Tab");
  // The party was filled from the Actors tab, where the card would not be seen.
  await sidebarTab(judge, "chat");
  await rewards.locator('[data-action="dealExperience"]').click();
  const asks = judge.locator('dialog[open] button[data-action="yes"]');
  await expect(asks.or(chat(judge, hand.name)).first()).toBeVisible();
  if (await asks.count()) await asks.click();
  await expect(chat(judge, hand.name).last()).toBeVisible();
  await shut(rewards);
  await box(false);
});

test("before the import a failed climb's fall is said to be unknown and costs nothing @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const actor = await person(ledger, `Reed slipper ${tag}`, { adventuring: THROWS });
  const made = await party(judge, ledger, `Reed slip ${tag}`, [actor]);
  const rowOf = await crossing(judge, made, "easyClimb");
  const press = rowOf(actor).locator('[data-action="crossingThrow"]');
  if (!(await press.count())) blocked("needs import: the Revised Rulebook's climbs");
  // The climbs come from the book, so the fall's figure alone is taken out, and put back after.
  /** @type {unknown} */
  const book = await setRulesTable(judge, "formation", "climbFallProse", null);
  try {
    await faces(judge, [[1, 20]]);
    await expect(await posts(judge, actor.name, () => press.click())).toContainText(label("ACKS-FORMATION.crossing.card.fallUnknown"));
  } finally {
    if (book) await setRulesTable(judge, "formation", "climbFallProse", book);
  }
  await stored(judge, actor.uuid, "system.hp.value").toBe(20);
});

test("a Judge alone deals experience to characters no player owns with a right click, and a plain click deals none", { annotation: { type: "replaces", description: "hand check: a Judge playing a party alone" } }, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [];
  for (const name of ["Ash", "Birch"]) people.push(await person(ledger, `Reed ${name} ${tag}`, {}, { ownership: { default: 0 } }));
  const made = await party(judge, ledger, `Reed alone ${tag}`, people);
  const rewards = await opens((await openSheet(judge, made.uuid)).locator('[data-action="dealXp"]'));
  const total = rewards.locator('[data-field="total"]');
  const deal = rewards.locator('[data-action="dealExperience"]');
  await total.fill("100");
  await total.press("Tab");
  await expect(deal).toHaveAttribute("aria-disabled", "true");
  await expect(rewards.getByText(label("ACKS-FORMATION.rewards.why.unowned"))).toBeVisible();
  // Who gets what stands there before the right click, and can be typed over.
  const gains = rewards.locator('[data-field="gain"]');
  await expect(gains).toHaveCount(2);
  await expect(gains.first()).toHaveAttribute("placeholder", "50");
  await rewards.locator(`[data-field="gain"][data-key="${people[1]?.uuid}"]`).fill("30");
  await rewards.locator(`[data-field="gain"][data-key="${people[1]?.uuid}"]`).press("Tab");
  const first = people[0]?.name ?? "";
  await postsNothing(judge, () => deal.click({ force: true }), first);
  const said = await posts(judge, first, () => deal.click({ button: "right", force: true }));
  await expect(said).toContainText(label("ACKS-LIB.marketActs.byHandChip"));
  for (const [at, gained] of [50, 30].entries()) await stored(judge, people[at]?.uuid ?? "", "system.details.xp.value").toBe(gained);
  await shut(rewards);
});
