// @ts-check
/**
 * A foe that gives up: the Combat Tracker's menu marks it surrendered or
 * captured, its attack is refused, the round's end counts it for its side's
 * morale, and the party's Rewards count it as overcome, once.
 */
import { test, expect, live, play, pressMenu } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, LEFT, OWNER, beast, chat, combatants, field, fight, label, openSheet, opens, pagedText, party, person, posts, postsNothing, put, rollRow, shut, sidebarTab,
  statuses, tagOf, target, throwIt, turn, weapon, withSettings,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: surrendered and captured" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Made} Made */
const C = (/** @type {string} */ id) => label(`ACKS-LIB.condition.${id}`);

/** @type {(judge: Page, combat: Made, actor: Made, status: string) => Promise<void>} Mark a fighter from the tracker's own menu. */
async function yields(judge, combat, actor, status) {
  await sidebarTab(judge, "combat");
  const id = (await combatants(judge, combat.uuid)).find(({ actorId }) => actorId === actor.id)?._id ?? "";
  await pressMenu(judge, judge.locator(`#combat [data-combatant-id="${id}"]`), C(status));
  await expect.poll(async () => (await statuses(judge, actor.uuid)).includes(status)).toBe(true);
}

test("surrendered, then captured, a foe's attack is refused, its side checks morale, and Rewards count it once @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const hero = await person(ledger, `Reed captor ${tag}`);
  const [first, second] = [await beast(ledger, `Moss yielder ${tag}`, { details: { morale: 0, xp: 40 } }), await beast(ledger, `Moss holder ${tag}`, { details: { morale: 0, xp: 40 } })];
  const claw = await weapon(ledger, first, `Moss claw ${tag}`, "1d4");
  const group = await party(judge, ledger, `Reed captors ${tag}`, [hero]);
  const ground = await field(judge, ledger, `Reed yard ${tag}`, [{ actor: hero, column: 5, side: FRIENDLY }, { actor: first, column: 6, faces: LEFT }, { actor: second, column: 8, faces: LEFT }]);
  const actors = [hero, first, second];
  await put(judge, first.uuid, { "ownership.default": 0 });
  /** @type {(run: (combat: Made) => Promise<unknown>) => Promise<void>} */
  const fought = async (run) => {
    const combat = await fight(judge, ledger, ground, actors);
    // The two foes check morale as one group, which the tracker's group control makes of them.
    await put(judge, combat.uuid, { "flags.acks.groups": [{ initiative: -1, initiativeBonus: 0, tokens: ground.tokens.slice(1).map(({ id }) => id) }] });
    await run(combat);
    await ledger.sweepTracked({ only: [combat.uuid] });
  };

  await withSettings(judge, { moraleReminder: true }, () => fought(async (combat) => {
    await yields(judge, combat, first, "surrendered");
    await yields(judge, combat, first, "captured");
    expect(await statuses(judge, first.uuid), "one mark takes the other's place").not.toContain("surrendered");

    // The Judge's own attack for it is made and says it is ruled out; a player's is not made at all.
    await target(judge, ground.tokens[0]?.id ?? "");
    const ruled = await posts(judge, first.name, async () => throwIt(judge, await opens(await rollRow(judge, first.uuid, `atk:${claw.id}`, "statblock"))));
    await expect(ruled).toContainText(pagedText(label("ACKS-LIB.conditionRoll.attackBar.forbidden", { conditions: C("captured") })));
    await put(judge, first.uuid, { "ownership.default": OWNER });
    const row = await rollRow(player, first.uuid, `atk:${claw.id}`, "statblock");
    await postsNothing(player, () => row.click(), first.name);
    await put(judge, first.uuid, { "ownership.default": 0 });

    await posts(judge, label("ACKS-INFLUENCE.moraleDue.title"), () => turn(judge, combat, 2, 0));
    await expect(chat(judge, label("ACKS-INFLUENCE.moraleDue.title")).last()).toContainText(second.name);
  }));

  const counted = async () => {
    const sheet = await openSheet(judge, group.uuid);
    const win = await opens(sheet.locator('[data-action="dealXp"]'));
    const rows = win.locator('[data-tab="experience"] tbody tr').filter({ hasText: first.name });
    await expect(rows).toHaveCount(1);
    await expect(rows.locator('[data-field="foeCount"]')).toHaveValue("1");
    // A foe met and still standing is listed too, for the Judge to count by hand, and is worth nothing till then.
    const stands = win.locator('[data-tab="experience"] tbody tr').filter({ hasText: second.name });
    await expect(stands.locator('[data-field="foeCount"]')).toHaveValue("0");
    await expect(stands.locator("td.num strong")).toHaveText("0");
    await shut(win);
  };
  await counted();
  await fought((combat) => turn(judge, combat, 2, 0));
  await counted();
});
