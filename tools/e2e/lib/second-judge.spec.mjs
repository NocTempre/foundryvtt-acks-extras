/**
 * The Judge's call on a card that names no save, read by a second Judge. A hit
 * with a maneuver whose save the attack cannot read posts a save card with a
 * blank save name, which offers every GM seat Passed and Failed on the struck
 * token's row. The Judge makes the hit from the
 * weapon's Rolls tab, on a token the Player owns. The Assistant's window is
 * drawn the same two presses the Judge's is, a Failed from it writes the entry
 * as the Judge's call pressed by that user, and the row then reads Failed with
 * the call. The Player's window is drawn neither press. Every figure is the
 * test's own and every document is swept at its end.
 */
import { test, expect, live, label, openSheet, tab, card, viewScene, tokenPoint, rig, stored, coreLabel, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const REPLACES = { annotation: { type: "replaces", description: "lib-aura-swig" } };
const CARD = "flags.acks-extras.itemRunCard";
const W = (key) => label(`ACKS-LIB.itemRun.card.${key}`);
const PASSED = '[data-action="itemRun.declare"][data-declared="true"]';
const FAILED = '[data-action="itemRun.declare"][data-declared="false"]';
/** The role number of an Assistant Gamemaster, as a stored user holds it. */
const ASSISTANT = 3;

/**
 * A scene the Judge views, with a character and its weapon, and a character the
 * Player owns, each a linked token; the Judge's target is the Player's token,
 * set from its token HUD.
 */
async function arena(judge, ledger) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const scene = await ledger.create("Scene", { name: `Maneuver scene ${tag}`, width: 2000, height: 2000, grid: { size: 100 } });
  const attacker = await ledger.create("Actor", { name: `Maneuver attacker ${tag}`, type: "character", system: {} });
  const target = await ledger.create("Actor", { name: `Maneuver target ${tag}`, type: "character", system: {}, ownership: { default: 0, [ids.player]: OWNER } });
  const weapon = await ledger.create("Item", { name: `Maneuver blade ${tag}`, type: "weapon", system: { melee: true, missile: false } }, { parent: attacker.uuid });
  await ledger.create("Token", { name: attacker.name, actorId: attacker.id, actorLink: true, x: 600, y: 600 }, { parent: scene.uuid });
  const token = await ledger.create("Token", { name: target.name, actorId: target.id, actorLink: true, x: 700, y: 600 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  return { attacker, target, weapon, token };
}

/** The Judge's target set from the token's HUD, the way a user sets one. */
async function aims(judge, token) {
  const hud = judge.locator("#token-hud");
  await expect(async () => {
    const at = await tokenPoint(judge, token.id);
    await judge.mouse.click(at.x, at.y + 300);
    await judge.mouse.click(at.x, at.y);
    await judge.mouse.click(at.x, at.y, { button: "right" });
    await expect(hud).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 60_000 });
  await hud.locator('[data-action="target"]').click();
}

/** A hit with a maneuver, pressed from the weapon's Rolls tab with the dialog skipped. */
async function strikes(judge, who) {
  await aims(judge, who.token);
  await rig(judge, 0.025);
  const sheet = await openSheet(judge, who.weapon.uuid);
  await tab(sheet, "rolls");
  await sheet.locator('[data-action="roll"][data-roll="man:sunder"]').click({ modifiers: ["Shift"] });
}

/** The maneuver card on a seat: the newest message that names the attacker and offers the declare presses. */
async function posted(page, who) {
  await card(page, who.attacker.name);
  return page.locator("#chat li[data-message-id]").filter({ hasText: who.attacker.name }).filter({ has: page.locator(PASSED) }).last();
}

test("a second Judge is drawn Passed and Failed on the struck row, and its Failed is the Judge's call written by that user", REPLACES, async ({ judge, judge2, ledger }) => {
  const who = await arena(judge, ledger);
  await strikes(judge, who);
  await expect(await posted(judge, who)).toBeVisible({ timeout: 30_000 });
  const id = await (await posted(judge, who)).getAttribute("data-message-id");
  const first = judge.locator(`#chat li[data-message-id="${id}"]`);
  const second = judge2.locator(`#chat li[data-message-id="${id}"]`);
  await card(judge2, who.attacker.name);

  // The Judge's window and the second Judge's are drawn the same two presses.
  for (const seat of [first, second]) {
    await expect(seat.locator(PASSED)).toHaveCount(1);
    await expect(seat.locator(FAILED)).toHaveCount(1);
  }

  // Failed from the second window writes the entry as the Judge's call, pressed by its user.
  await second.locator(FAILED).click();
  const at = `${CARD}.entries.${who.token.uuid.replaceAll(".", "~")}`;
  const message = `ChatMessage.${id}`;
  await stored(judge, message, `${at}.state`).toBe("applied");
  await stored(judge, message, `${at}.saved`).toBe(false);
  await stored(judge, message, `${at}.declared`).toBe(true);
  await stored(judge, message, `${at}.total`).toBeNull();
  await stored(judge, message, `${at}.target`).toBeNull();
  const assistant = await coreLabel(judge, "USER.RoleAssistant");
  const presser = await judge.locator(`#players [data-user-id][data-tooltip-text="${assistant}"]`).getAttribute("data-user-id");
  await stored(judge, message, `${at}.presser`).toBe(presser);
  await stored(judge, `User.${presser}`, "role").toBe(ASSISTANT);

  // The row reads Failed with the call after it on both Judges' windows, and neither is offered the presses again.
  for (const seat of [first, second]) {
    await expect(seat).toContainText(W("failed"));
    await expect(seat).toContainText(`(${W("declared")})`);
    await expect(seat.locator(PASSED)).toHaveCount(0);
    await expect(seat.locator(FAILED)).toHaveCount(0);
  }
});

test("the Player who owns the struck token is offered neither Passed nor Failed on the same card", REPLACES, async ({ judge, player, ledger }) => {
  const who = await arena(judge, ledger);
  await strikes(judge, who);
  const first = await posted(judge, who);
  await expect(first).toBeVisible({ timeout: 30_000 });
  const id = await first.getAttribute("data-message-id");
  await card(player, who.attacker.name);
  const mine = player.locator(`#chat li[data-message-id="${id}"]`);
  await expect(mine).toBeVisible();
  await expect(mine.locator('[data-action^="itemRun."]')).toHaveCount(0);
});
