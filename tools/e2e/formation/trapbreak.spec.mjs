/**
 * The Trapbreaking window, opened from the party sheet's Dungeon tab, on both
 * seats. A party of two stands in a Trap Zone: one member is owned by the
 * player and carries no tools, the other has tools and nobody owns it. The
 * zone is rebuilt, marked spotted and worked on from the window; the Judge's
 * seat sees and works what the player's seat is not shown or let through, and
 * a player's modifier and press reach the Judge's throw. The window's figures
 * (what the die must show, the throw line, the reach, the character's own state)
 * hover where they came from, and the ones the world's import supplies are read
 * off the surface. Every figure but those is the test's own, and every
 * document here is the test's and is swept at its end.
 */
import { test, expect, live, blocked, label, openSheet, opens, tab, dialog, sidebarTab, rig, card, stored, shut, tagOf, tipPages, tipWords, pickFrom, drawnWords } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {{ id: string, uuid: string, name: string }} Doc a document as the ledger answers it */
/** @typedef {{ create: (kind: string, data: object, options?: { parent?: string }) => Promise<Doc>, track: (uuid: string, kind: string) => void }} Ledger */
const OWNER = 3;
const OBSERVER = 2;
const NONE = 0;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const T = (key, data) => label(`ACKS-FORMATION.traps.${key}`, data);
/**
 * A whole number from `low` up to but not including `high`, from the platform's crypto.
 * @param {number} low
 * @param {number} high
 * @returns {number}
 */
const randomInt = (low, high) => low + ((crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % (high - low));

/**
 * A party of two standing in a Trap Zone, built the way a Judge builds one: the
 * zone's state and the members' figures are `system` fields, the members are
 * dragged onto the party's sheet. The zone starts disarmed and unfound, so
 * nothing springs when the party is placed; the window's Rebuild arms it.
 * @param {import("@playwright/test").Page} judge
 * @param {Ledger} ledger
 */
async function ground(judge, ledger) {
  const tag = tagOf();
  // The thrower's own target, which the window shows as the figure the die must reach.
  const figure = randomInt(12, 18);
  // The character's level, which the window names in what it says of a hasty try.
  const level = randomInt(2, 7);
  const scene = await ledger.create("Scene", { name: `Trapbreak scene ${tag}`, width: 2000, height: 2000, tokenVision: false, ownership: { default: OBSERVER } });
  const trap = await ledger.create("Item", { name: `Trapbreak trap ${tag}`, type: "acks-extras.trap" });
  const fighter = await ledger.create("Actor", { name: `Trapbreak fighter ${tag}`, type: "character", system: { details: { level }, adventuring: { trapbreaking: figure } }, ownership: { default: OWNER } });
  const hand = await ledger.create("Actor", { name: `Trapbreak hand ${tag}`, type: "character", system: { adventuring: { trapbreaking: figure + 1 } }, ownership: { default: NONE } });
  const party = await ledger.create("Actor", { name: `Trapbreak party ${tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
  const region = await ledger.create("Region", { name: `Trapbreak region ${tag}`, shapes: [{ type: "rectangle", x: 500, y: 500, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const zone = await ledger.create("RegionBehavior", { name: `Trapbreak zone ${tag}`, type: "acks-extras.trapZone", system: { trapUuid: trap.uuid, state: "disarmed", known: false } }, { parent: region.uuid });
  await stored(judge, zone.uuid, "system.state").toBe("disarmed");

  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const member of [fighter, hand]) {
    await directory.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await expect(sheet.getByText(member.name).filter({ visible: true }).first()).toBeVisible();
  }
  await tab(sheet, "mode");
  return { tag, figure, level, fighter, hand, party, zone, sheet };
}

/** @type {(sheet: import("@playwright/test").Locator) => Promise<import("@playwright/test").Locator>} The window the Dungeon tab's Trapbreaking button opens on a seat. */
const openWindow = (sheet) => opens(sheet.locator('[data-action="openTrapbreak"]'));

/** The throw cards of the fighter on a seat's chat log, which the chat tab this opens lists. */
async function throwCards(page, fighter) {
  await card(page, T("disarmMethodicalTitle"));
  return page.locator("#chat [data-message-id]").filter({ hasText: T("disarmMethodicalTitle") }).filter({ hasText: fighter.name });
}

/** The fighter's row of the throw card holds the total the die and the modifier made. */
async function totalOn(page, fighter, total) {
  const thrown = await throwCards(page, fighter);
  await expect(thrown.locator("tr").filter({ hasText: fighter.name }).getByRole("cell", { name: String(total), exact: true })).toBeVisible();
}

/** Close every Trapbreaking window a page holds, before the party they belong to is swept: a window open on a deleted party draws once more and throws. */
async function shutWindows(page) {
  const windows = page.locator('[id^="acks-extras-trapbreak-"]');
  while (await windows.count()) await shut(page.locator(`[id="${await windows.first().getAttribute("id")}"]`));
}

/** @type {(text: string) => RegExp} A pattern that matches `text` itself, its punctuation read as text. */
const literal = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u");

/**
 * A pattern for the lang string at `key` with each of its `{field}` holes
 * matching any run of characters; the hole named `capture` takes digits and is
 * the pattern's first group. For a tooltip whose field is a figure the world's
 * import supplies; the page it names is no part of a drawn tooltip.
 */
function shaped(key, capture) {
  const parts = tipWords(label(key, { page: "RR p. 1" })).split(/(\{\w+\})/u).map((part) => {
    if (!/^\{\w+\}$/u.test(part)) return literal(part).source;
    return part === `{${capture}}` ? "(\\d+)" : ".+?";
  });
  return new RegExp(parts.join(""), "u");
}

/** Type a figure into the window's Judge's modifier field, which any seat has. */
async function typeModifier(win, value) {
  const field = win.locator('input[name="extra"]');
  await field.fill(String(value));
  await field.blur();
}

test("the Judge's window rebuilds, marks, warns and works on the trap", { annotation: [{ type: "replaces", description: "formation-trapbreak" }, { type: "replaces", description: "test-trapbreak-app" }] }, async ({ judge, ledger }) => {
  const { figure, fighter, hand, party, zone, sheet } = await ground(judge, ledger);
  const win = await openWindow(sheet);
  const attempt = win.locator('[data-action="attempt"]');

  // The window is for the first member, and names the party and the character on its title bar.
  await expect(judge.getByText(T("breakWindowTitle", { title: T("breakTitle"), party: party.name, name: fighter.name }))).toBeVisible();
  // An unfound trap is listed to the Judge and cannot be worked on.
  await expect(win.locator('input[name="targetUuid"]')).toHaveCount(1);
  await expect(win.getByText(T("refuse.notFound"))).toBeVisible();
  await expect(attempt).toBeDisabled();
  // Re-arm is drawn for the Judge, and enabled only on a disarmed trap.
  await expect(win.locator('[data-action="rearm"]')).toBeEnabled();

  // Rebuild arms it and leaves it unfound; Mark spotted shows it to the party.
  await win.locator('[data-action="resetTrap"]').click();
  await stored(judge, zone.uuid, "system.state").toBe("armed");
  await expect(win.locator('[data-action="rearm"]')).toBeDisabled();
  await expect(win.getByText(`${label("ACKS-FORMATION.traps.state.armed")} · ${T("breakUnfound")}`, { exact: true })).toBeVisible();
  await win.locator('[data-action="markFound"]').click();
  await stored(judge, zone.uuid, "system.known").toBe(true);
  await expect(win.locator('[data-action="markFound"]')).toHaveCount(0);

  // No tools: the Judge is warned and told they may go on, and Work on it stays enabled.
  await expect(win.getByText(T("refuse.noTools", { name: fighter.name }))).toBeVisible();
  await expect(win.getByText(T("breakWarning"))).toBeVisible();
  await expect(attempt).toBeEnabled();

  // The hasty column takes no stored figure: a hard stop for the Judge too.
  await win.locator('select[name="mode"]').selectOption("hasty");
  await expect(win.getByText(drawnWords(T("refuse.hastyNeedsSkill", { name: fighter.name })))).toBeVisible();
  await expect(attempt).toBeDisabled();
  await win.locator('select[name="mode"]').selectOption("methodical");
  await expect(attempt).toBeEnabled();

  // A typed modifier lowers what the die must show.
  const extra = randomInt(1, 4);
  await typeModifier(win, extra);
  await expect(win.getByText(`${figure - extra}+`, { exact: true })).toBeVisible();

  // Work on it, on the highest face: the throw is made, the trap is disarmed, and the Judge is asked whether to leave it so.
  await rig(judge, 0);
  await attempt.click();
  await stored(judge, zone.uuid, "system.state").toBe("disarmed");
  await totalOn(judge, fighter, 20 + extra);
  await dialog(judge, T("chooseHint", { name: fighter.name })).getByRole("button", { name: T("chooseDisarm") }).click();
  await expect(win.locator('[data-action="rearm"]')).toBeEnabled();
  await stored(judge, zone.uuid, "system.state").toBe("disarmed");
  // A spent trap leaves nothing to roll, and stops the Judge too.
  await expect(win.getByText(T("refuse.alreadyDisarmed", { name: fighter.name }))).toBeVisible();
  await expect(attempt).toBeDisabled();

  // Another character in the form hands the window over: the first closes and the second's opens.
  await pickFrom(win.locator('select[name="actorId"]'), hand.id);
  await expect(judge.getByText(T("breakWindowTitle", { title: T("breakTitle"), party: party.name, name: hand.name }))).toBeVisible();
  await expect(judge.getByText(T("breakWindowTitle", { title: T("breakTitle"), party: party.name, name: fighter.name }))).toHaveCount(0);
  await shutWindows(judge);
});

test("a player's window lists what the party found and carries the player's modifier to the Judge's throw", { annotation: [{ type: "replaces", description: "formation-trapbreak" }, { type: "replaces", description: "test-trapbreak-app" }] }, async ({ judge, player, ledger }) => {
  const { figure, fighter, party, zone, sheet } = await ground(judge, ledger);
  const jwin = await openWindow(sheet);

  // The player opens the same window from the party's sheet. Nothing is found yet, so nothing is listed, and the Judge's own controls are not drawn.
  const seat = await openSheet(player, party.uuid);
  await tab(seat, "mode");
  const pwin = await openWindow(seat);
  const attempt = pwin.locator('[data-action="attempt"]');
  await expect(pwin.getByText(T("breakNothing"))).toBeVisible();
  await expect(pwin.locator('input[name="targetUuid"]')).toHaveCount(0);
  await expect(pwin.locator('[data-action="markFound"]')).toHaveCount(0);
  await expect(pwin.locator('[data-action="resetTrap"]')).toHaveCount(0);
  // Only the character the seat owns is offered.
  await expect(pwin.locator('select[name="actorId"] option')).toHaveCount(1);

  // The Judge rebuilds the trap and marks it spotted: the player's window draws it with nothing pressed.
  await jwin.locator('[data-action="resetTrap"]').click();
  await stored(judge, zone.uuid, "system.state").toBe("armed");
  await jwin.locator('[data-action="markFound"]').click();
  await stored(judge, zone.uuid, "system.known").toBe(true);
  await expect(pwin.locator('input[name="targetUuid"]')).toHaveCount(1);
  await expect(pwin.getByText(T("targetZone"), { exact: true })).toBeVisible();

  // Without tools the player is stopped, with the reason on the window, and the Judge's go-ahead is not offered.
  await expect(pwin.getByText(T("refuse.noTools", { name: fighter.name }))).toBeVisible();
  await expect(pwin.getByText(T("breakWarning"))).toHaveCount(0);
  await expect(attempt).toBeDisabled();
  await expect(pwin.locator('[data-action="rearm"]')).toHaveCount(0);

  // Tools given to the character while the window is open: it draws again and Work on it enables.
  await ledger.create("Item", { name: "Lockpicks", type: "item" }, { parent: fighter.uuid });
  await expect(attempt).toBeEnabled();
  await expect(pwin.getByText(T("refuse.noTools", { name: fighter.name }))).toHaveCount(0);

  // The modifier typed on this seat lowers the die's figure.
  const extra = randomInt(1, 4);
  await typeModifier(pwin, extra);
  await expect(pwin.getByText(`${figure - extra}+`, { exact: true })).toBeVisible();

  // The press is relayed: the Judge's page rolls it, on the highest face, with the typed modifier, and the question comes to the player's seat alone.
  await rig(judge, 0);
  await attempt.click();
  await totalOn(judge, fighter, 20 + extra);
  await expect(await card(player, label("ACKS-FORMATION.request.trapbreak", { name: fighter.name }))).toBeVisible();
  await expect(await throwCards(player, fighter)).toHaveCount(0);
  await stored(player, zone.uuid, "system.state").toBe("disarmed");
  await expect(attempt).toBeDisabled();
  // A disarmed trap offers Re-arm to the player and enables it.
  await expect(pwin.locator('[data-action="rearm"]')).toBeEnabled();
  await dialog(player, T("chooseHint", { name: fighter.name })).getByRole("button", { name: T("chooseDischarge") }).click();
  await stored(judge, zone.uuid, "system.state").toBe("discharged");
  await shutWindows(player);
  await shutWindows(judge);
});

test("the window's figures hover the source they were read off @corpus", { annotation: { type: "replaces", description: "test-trapbreak-app" } }, async ({ judge, ledger }) => {
  const { figure, level, fighter, sheet } = await ground(judge, ledger);
  const win = await openWindow(sheet);
  const needs = win.locator("p strong[data-tooltip-text]");
  const parts = win.locator("li[data-tooltip-text]");
  // A stored target names the sheet's Adventuring line as its source.
  const throwTip = T("tipNeeds", { name: fighter.name, source: label("ACKS-FORMATION.rolls.viaAdventuring"), target: figure, page: T("pageThrow") });
  const throwWords = tipWords(throwTip);

  // The zone is listed by its kind, unfound and disarmed; the character's own state at it is stated, at their level, and hovers its page.
  await expect(win.getByText(T("targetZone"), { exact: true })).toBeVisible();
  await expect(win.getByText(`${label("ACKS-FORMATION.traps.state.disarmed")} · ${T("breakUnfound")}`, { exact: true })).toBeVisible();
  const note = win.getByText(T("stateNoFailedHasty", { name: fighter.name, level }), { exact: true });
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute("data-pages", tipPages(T("pageTrapbreak")));
  await expect(win.locator('select[name="mode"]')).toHaveAttribute("data-pages", tipPages(T("pageTrapbreak")));

  // The throw: the stored target is the figure, and the throw line and the needs figure each say where it came from.
  await expect(needs).toHaveText(`${figure}+`);
  await expect(needs).toHaveAttribute("data-tooltip-text", literal(throwWords));
  await expect(parts).toHaveCount(1);
  await expect(parts).toHaveAttribute("data-tooltip-text", throwWords);

  // The Judge's modifier is a part of its own and rides the needs figure's hover.
  const extra = randomInt(1, 4);
  await typeModifier(win, extra);
  const judgeTip = T("tipJudge", { value: `+${extra}` });
  await expect(parts.filter({ hasText: label("ACKS-FORMATION.doors.judgeMod") })).toHaveAttribute("data-tooltip-text", judgeTip);
  await expect(needs).toHaveAttribute("data-tooltip-text", literal(judgeTip));

  // What the world's import gives the figures. Each is read off the surface and compared with the figure it explains.
  const gaps = [];
  const reach = win.locator("p span[data-tooltip-text]");
  const feet = shaped("ACKS-FORMATION.traps.feet", "feet");
  if (feet.exec(await reach.textContent())) {
    await expect(reach).toHaveAttribute("data-tooltip-text", tipWords(T("tipReach", { page: "RR p. 1" })));
    await expect(win.getByText(T("breakTouching"), { exact: true })).toHaveCount(0);
    await expect(win.getByText(T("breakTouchingOnly"))).toHaveCount(0);
  } else {
    gaps.push("trapbreak reach");
  }
  // A large modifier leaves the die's own floor as what it must show.
  await typeModifier(win, 40);
  await expect(needs).toHaveAttribute("data-tooltip-text", literal(T("tipJudge", { value: "+40" })));
  const floor = shaped("ACKS-FORMATION.traps.tipFloor", "floor").exec(await needs.getAttribute("data-tooltip-text"));
  if (floor) await expect(needs).toHaveText(`${floor[1]}+`);
  else gaps.push("throws");
  await shutWindows(judge);
  if (gaps.length) blocked(`needs import: ${gaps.join(", ")}`);
});
