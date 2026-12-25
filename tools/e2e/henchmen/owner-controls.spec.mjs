/**
 * What a seat may press on a hireling follows who owns it. A player who owns
 * the employer and the hireling is offered the Roster row's Calamity, Penalty,
 * Transfer and Dismiss and the ledger's compensated toggle on the Service tab
 * and in the Roster, and each press writes the stored record; the loyalty and
 * obedience dice are the Judge's alone. A hireling the seat does not own is
 * offered none of them, and an employer it does not own offers no Roster. A
 * calamity recorded from a player's seat posts a card whose throw and waive
 * buttons do nothing there. A Roster transfer moves the hireling's owners with
 * it. Every document here is the test's own and is swept at its end: a
 * character is enrolled by the Judge's drop on the Roster, a monster is made a
 * hireling by its own retainer fields.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, sidebarTab, dialog, card, stored, playerIds, tagOf, blocked, OWNER, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "henchmen-owner-controls" } };
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const H = (key, data) => label(`ACKS-HENCHMEN.${key}`, data);
const RECORD = "flags.acks-extras.record";
const FOUR = ["calamity", "penalty", "transfer", "dismiss"];
const DICE = ["loyaltyRoll", "obedienceRoll"];
const control = (row, action) => row.locator(`[data-action="${action}"]`);

/** An employer and a character hireling a player owns, and the player's id and a tag for the test's names. */
async function staff(judge, ledger) {
  const ids = await playerIds(judge);
  const tag = tagOf();
  const mine = { default: 0, [ids.player]: OWNER };
  const employer = await ledger.create("Actor", { name: `Owner employer ${tag}`, type: "character", ownership: mine });
  const hand = await ledger.create("Actor", { name: `Owner hand ${tag}`, type: "character", ownership: mine });
  return { ids, tag, mine, employer, hand };
}

/** A monster that serves `employer`, owned by the player where `ownership` says so. */
const hireMonster = (ledger, { tag, employer }, name, ownership, category = "henchman") => ledger.create("Actor", {
  name: `${name} ${tag}`,
  type: "monster",
  system: { retainer: { enabled: true, managerid: employer.id, category } },
  ownership,
});

/**
 * The employer's Roster, opened from its sheet's Followers tab on a seat.
 * @param {import("@playwright/test").Page} page
 * @param {unknown} employer
 */
async function rosterOf(page, employer) {
  const { uuid } = /** @type {{uuid: string}} */ (employer);
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "followers");
  return { sheet, roster: await opens(sheet.locator('[data-action="roster"]')) };
}

/** Enrol the character by dragging it from the Actors directory onto the open Roster. */
async function enrol(page, roster, hand) {
  const directory = await sidebarTab(page, "actors");
  await directory.locator(`[data-entry-id="${hand.id}"]`).dragTo(roster.locator("[data-roster-drop]"));
  await expect(roster.locator(`[data-actor-id="${hand.id}"]`)).toBeVisible();
}

/** @type {(judge: Page, ctx: {employer: Doc, hand: Doc}) => Promise<void>} The Judge enrols the character on the employer's Roster, and closes it. */
async function enrolled(judge, ctx) {
  const { roster } = await rosterOf(judge, ctx.employer);
  await enrol(judge, roster, ctx.hand);
  await shut(roster);
}

/** @type {(page: Page, title: string, pick?: {field?: string, choice?: string}) => Promise<void>} Answer the open dialog titled `title`: pick `choice` in its select when given, and press its confirm. */
async function answer(page, title, { field, choice } = {}) {
  const prompt = dialog(page, title);
  if (choice) await pickFrom(prompt.locator(`select[name="${field}"]`), choice);
  await prompt.locator('[data-action="ok"]').click();
}

/** Record a penalty of a kind the import sizes, from the row's Penalty; blocks where none is sized. */
async function penalise(page, row, who) {
  await control(row, "penalty").click();
  const prompt = dialog(page, H("roster.penaltyTitle", { name: who.name }));
  const sized = prompt.locator('select[name="key"] option:not([disabled]):not([value^="tampering"])');
  await expect(prompt).toBeVisible();
  if (!(await sized.count())) {
    await shut(prompt);
    blocked("needs import: the wound penalties");
  }
  await prompt.locator('select[name="key"]').selectOption(await sized.first().getAttribute("value"));
  await prompt.locator('[data-action="ok"]').click();
  await stored(page, who.uuid, `${RECORD}.loyalty.permanents`).toHaveLength(1);
}

/** The ledger toggles and the compensated ticks a row's open record shows. */
async function ledgerOf(roster, who) {
  const row = roster.locator(`[data-actor-id="${who.id}"]`);
  if ((await row.locator('[data-action="toggleRow"]').getAttribute("aria-expanded")) !== "true") await control(row, "toggleRow").click();
  return { toggle: control(row, "toggleCompensated"), tick: row.locator(`[data-tooltip="${H("ledger.compensatedTag")}"]`), row };
}

test("a Roster row offers its owner the controls its kind has, and the Judge the dice", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  const merc = await hireMonster(ledger, ctx, "Owner merc", ctx.mine, "mercenary");
  await enrolled(judge, ctx);
  const asPlayer = await rosterOf(player, ctx.employer);

  // A henchman: its four controls and no dice. A mercenary keeps a loyalty too: the same four, and morale.
  const hand = asPlayer.roster.locator(`[data-actor-id="${ctx.hand.id}"]`);
  for (const action of FOUR) await expect(control(hand, action)).toBeVisible();
  for (const action of DICE) await expect(control(hand, action)).toHaveCount(0);
  const row = asPlayer.roster.locator(`[data-actor-id="${merc.id}"]`);
  for (const action of ["moraleRoll", ...FOUR]) await expect(control(row, action)).toBeVisible();
  for (const action of DICE) await expect(control(row, action)).toHaveCount(0);
  await expect(control(asPlayer.roster, "payWages")).toBeVisible();

  // The Judge's row for the same henchman adds the dice.
  const asJudge = await rosterOf(judge, ctx.employer);
  const judged = asJudge.roster.locator(`[data-actor-id="${ctx.hand.id}"]`);
  for (const action of [...DICE, ...FOUR]) await expect(control(judged, action)).toBeVisible();
  await shut(asJudge.roster);
  await shut(asPlayer.roster);
});

test("a hireling the seat does not own is offered no control, and an employer it does not own no Roster", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  const foreign = await hireMonster(ledger, ctx, "Foreign hand", { default: OBSERVER });
  const stranger = await ledger.create("Actor", { name: `Foreign employer ${ctx.tag}`, type: "character", ownership: { default: OBSERVER } });

  // The employer's Roster lists the foreign hireling and draws its controls for no seat that does not own it.
  const { roster } = await rosterOf(player, ctx.employer);
  const row = roster.locator(`[data-actor-id="${foreign.id}"]`);
  await expect(control(row, "openActor")).toBeVisible();
  for (const action of [...FOUR, ...DICE, "moraleRoll"]) await expect(control(row, action)).toHaveCount(0);
  await shut(roster);

  // An employer the seat only observes has a Followers tab and no Roster to open.
  const sheet = await openSheet(player, stranger.uuid);
  await tab(sheet, "followers");
  await expect(sheet.locator('section[data-tab="followers"]')).toBeVisible();
  await expect(sheet.locator('[data-action="roster"]')).toHaveCount(0);
  await shut(sheet);
});

test("an owner's Calamity counts on the record, and the card's throw and waive buttons do nothing on that seat", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  await enrolled(judge, ctx);
  const { roster } = await rosterOf(player, ctx.employer);

  await control(roster.locator(`[data-actor-id="${ctx.hand.id}"]`), "calamity").click();
  await dialog(player, H("roster.calamityPrompt")).locator('input[name="note"]').fill(`note ${ctx.tag}`);
  await answer(player, H("roster.calamityPrompt"));
  await stored(judge, ctx.hand.uuid, `${RECORD}.counters.calamities`).toBe(1);
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).toEqual(expect.arrayContaining([expect.objectContaining({ type: "calamity" })]));
  await shut(roster);

  // The player authored the card and sees it; its secret throw is the Judge's, so no throw window opens and nothing is logged.
  const title = H("card.calamityTitle", { name: ctx.hand.name });
  const mine = await card(player, title);
  await mine.getByRole("button", { name: H("card.rollLoyalty") }).click();
  await mine.getByRole("button", { name: H("card.waive") }).click();
  await expect(player.locator("[data-throw-total]")).toHaveCount(0);
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).not.toEqual(expect.arrayContaining([expect.objectContaining({ type: "adjustment" })]));

  // The same waive on the Judge's seat is logged, so the player's press had something to write.
  await (await card(judge, title)).getByRole("button", { name: H("card.waive") }).click();
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).toEqual(expect.arrayContaining([expect.objectContaining({ type: "adjustment" })]));
});

test("an owner compensates a ledger entry from the Service tab and restores it in the Roster @corpus", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  await enrolled(judge, ctx);
  const { roster } = await rosterOf(player, ctx.employer);
  await penalise(player, roster.locator(`[data-actor-id="${ctx.hand.id}"]`), ctx.hand);
  await shut(roster);
  const entry = `${RECORD}.loyalty.permanents.0.compensated`;
  await stored(judge, ctx.hand.uuid, entry).not.toBe(true);

  // The Service tab draws the one toggle; pressing it suspends the entry, which stays in the ledger, and logs an adjustment.
  const sheet = await openSheet(player, String(ctx.hand.uuid));
  await tab(sheet, "service");
  await expect(control(sheet, "toggleCompensated")).toHaveCount(1);
  await control(sheet, "toggleCompensated").click();
  await stored(judge, ctx.hand.uuid, entry).toBe(true);
  await stored(judge, ctx.hand.uuid, `${RECORD}.loyalty.permanents`).toHaveLength(1);
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).toEqual(expect.arrayContaining([expect.objectContaining({ type: "adjustment" })]));
  await shut(sheet);

  // The Roster's open record draws the toggle too, and pressing it restores the entry.
  const again = await rosterOf(player, ctx.employer);
  const { toggle } = await ledgerOf(again.roster, ctx.hand);
  await toggle.click();
  await stored(judge, ctx.hand.uuid, entry).toBe(false);
  await shut(again.roster);
});

test("a hireling the seat does not own shows its ledger with no toggle, and a compensated entry as a tick @corpus", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  const foreign = await hireMonster(ledger, ctx, "Foreign hand", { default: OBSERVER });
  const entry = `${RECORD}.loyalty.permanents.0.compensated`;

  // The Judge records the entry and, later, compensates it: the Judge's seat owns every document.
  const asJudge = await rosterOf(judge, ctx.employer);
  await penalise(judge, asJudge.roster.locator(`[data-actor-id="${foreign.id}"]`), foreign);

  const open = async () => {
    const seen = await rosterOf(player, ctx.employer);
    return { ...seen, ...(await ledgerOf(seen.roster, foreign)) };
  };
  let seen = await open();
  await expect(seen.row).toBeVisible();
  await expect(seen.toggle).toHaveCount(0);
  await expect(seen.tick).toHaveCount(0);
  await shut(seen.roster);

  await (await ledgerOf(asJudge.roster, foreign)).toggle.click();
  await stored(judge, foreign.uuid, entry).toBe(true);
  seen = await open();
  await expect(seen.tick).toBeVisible();
  await expect(seen.toggle).toHaveCount(0);
  await shut(seen.roster);
  await shut(asJudge.roster);
});

test("an owner's Transfer lists the characters the seat owns and moves the hireling", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  const second = await ledger.create("Actor", { name: `Owner employer two ${ctx.tag}`, type: "character", ownership: ctx.mine });
  const foreign = await ledger.create("Actor", { name: `Foreign employer ${ctx.tag}`, type: "character", ownership: { default: OBSERVER } });
  await enrolled(judge, ctx);
  const { roster } = await rosterOf(player, ctx.employer);

  await control(roster.locator(`[data-actor-id="${ctx.hand.id}"]`), "transfer").click();
  const choices = dialog(player, H("roster.transferTitle", { name: ctx.hand.name })).locator('select[name="employerId"]');
  await expect(choices.locator(`option[value="${second.id}"]`)).toHaveCount(1);
  await expect(choices.locator(`option[value="${foreign.id}"]`)).toHaveCount(0);
  await expect(choices.locator(`option[value="${ctx.employer.id}"]`)).toHaveCount(0);
  await answer(player, H("roster.transferTitle", { name: ctx.hand.name }), { field: "employerId", choice: second.id });

  await stored(judge, ctx.hand.uuid, "system.retainer.managerid").toBe(second.id);
  await stored(judge, second.uuid, "system.henchmenList").toEqual([ctx.hand.id]);
  await stored(judge, ctx.employer.uuid, "system.henchmenList").toEqual([]);
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).toEqual(expect.arrayContaining([expect.objectContaining({ type: "transfer" })]));
  await shut(roster);
});

test("an owner's Dismiss takes the hireling off the employer's list", replaces, async ({ judge, player, ledger }) => {
  const ctx = await staff(judge, ledger);
  await enrolled(judge, ctx);
  const { roster } = await rosterOf(player, ctx.employer);
  await stored(judge, ctx.employer.uuid, "system.henchmenList").toEqual([ctx.hand.id]);

  const row = roster.locator(`[data-actor-id="${ctx.hand.id}"]`);
  await control(row, "dismiss").click();
  await dialog(player, H("roster.dismissBody", { name: ctx.hand.name })).locator('[data-action="yes"]').click();
  await expect(row).toHaveCount(0);
  await stored(judge, ctx.employer.uuid, "system.henchmenList").toEqual([]);
  await stored(judge, ctx.hand.uuid, "system.retainer.managerid").toBe("");
  await stored(judge, ctx.hand.uuid, `${RECORD}.events`).toEqual(expect.arrayContaining([expect.objectContaining({ type: "dismissed" })]));
  await shut(roster);
});

test("a Judge's Transfer moves the hireling's owners with it", { annotation: { type: "replaces", description: "close-owners" } }, async ({ judge, ledger }) => {
  const ctx = await staff(judge, ledger);
  const second = await ledger.create("Actor", { name: `Trusted employer ${ctx.tag}`, type: "character", ownership: { default: 0, [ctx.ids.trusted]: OWNER } });
  const { roster } = await rosterOf(judge, ctx.employer);
  await enrol(judge, roster, ctx.hand);
  await stored(judge, ctx.hand.uuid, `ownership.${ctx.ids.player}`).toBe(OWNER);

  await control(roster.locator(`[data-actor-id="${ctx.hand.id}"]`), "transfer").click();
  await answer(judge, H("roster.transferTitle", { name: ctx.hand.name }), { field: "employerId", choice: second.id });

  // The new employer's owner holds the hireling, the old employer's owner no longer does, and the default level is as it was.
  await stored(judge, ctx.hand.uuid, "system.retainer.managerid").toBe(second.id);
  await stored(judge, ctx.hand.uuid, `ownership.${ctx.ids.trusted}`).toBe(OWNER);
  await stored(judge, ctx.hand.uuid, `ownership.${ctx.ids.player}`).toBeNull();
  await stored(judge, ctx.hand.uuid, "ownership.default").toBe(0);
  await shut(roster);
});
