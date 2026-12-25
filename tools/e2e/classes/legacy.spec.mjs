/**
 * A player's legacy window: money and ownership on the heir. The Player who
 * owns a character records its reserve fund from the window (the coin leaves
 * the purse, the ledger on the Player's User gains the entry, the card reaches
 * the Judge and the Player), starts a successor from it, and strikes the entry.
 * A funeral and the settling of a will are the Judge's presses: the Player's
 * window draws neither, the Judge's window draws both and records the funeral.
 * A character the Player only observes feeds the Player's ledger, and its sheet
 * offers the Player no way into the window. The Player's seat has no way to call
 * a write the window does not offer, so a refusal is shown as the control's
 * absence. Every character and coin row is the test's own and is swept
 * at its end; the entries a test records on the Player's ledger are struck by
 * the test, and the start rows a start leaves cannot be struck from any window.
 */
import { test, expect, live, blocked, label, openSheet, opens, tab, shut, card, coin, stored, playerIds, tagOf, OWNER, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

const replaces = { annotation: { type: "replaces", description: "classes-legacy" } };
const OBSERVER = 2;
/** @type {(key: string, data?: Record<string, string | number>) => string} */
const L = (key, data) => label(`ACKS-CLASSES.legacy.${key}`, data);
/** An invented amount for a record, an invented purse, an invented estate, and an experience far above any grant. */
const GP = 1000;
const PURSE = 5000;
const ESTATE = 400;
const PRIOR_XP = 10_000_000;
const ENTRIES = "flags.acks-extras.legacy.entries";
const STARTS = "flags.acks-extras.legacy.starts";
const SEP = "\u{1}";
/** @type {(key: string, data?: Record<string, string | number>) => string} The start of a card's text before the first figure or name it fills in. */
const lead = (key, data) => L(key, { xp: SEP, player: SEP, ...data }).split(SEP, 1)[0] ?? "";

/**
 * A character with `xp`, owned by the user `owner` (or observed, where `observer`), holding `gp` of gold in one row where it is not null.
 * @returns {Promise<Doc>}
 */
async function hero(ledger, name, { owner = null, observer = null, base = 0, xp = 0, gp = null } = {}) {
  const ownership = { default: base, ...(owner ? { [owner]: OWNER } : {}), ...(observer ? { [observer]: OBSERVER } : {}) };
  const actor = /** @type {Doc} */ (await ledger.create("Actor", { name, type: "character", system: { details: { xp: { value: xp } } }, ownership }));
  if (gp !== null) await ledger.create("Item", { name: "Gold", type: "money", system: { coppervalue: 100, quantity: gp } }, { parent: actor.uuid });
  return actor;
}

/** @type {(page: Page, actor: Doc) => Promise<Locator>} A character's Legacy window on a seat, opened from the Class tab's chip with the sheet put away. */
async function legacyWindow(page, actor) {
  const sheet = await openSheet(page, actor.uuid);
  await tab(sheet, "class");
  const win = await opens(sheet.locator('[data-action="legacy"]'));
  await shut(sheet);
  return win;
}

/** The ledger rows a window shows for a character. */
const rowsOf = (win, actor) => win.locator("tbody tr").filter({ hasText: actor.name });
/** @type {(win: unknown, action: string, kind?: string | null) => import("@playwright/test").Locator} */
const control = (win, action, kind = null) => win.locator(`[data-action="${action}"]${kind ? `[data-kind="${kind}"]` : ""}`);

/**
 * Press a record button with `gp` typed in, `pay` as the test says, and see the entry's row. The will's estate hint
 * draws only once the experience tables' rates are imported, the reserve and funeral rates among them: without it the
 * test is blocked before the press, which then must write.
 */
async function record(win, actor, kind, { gp = GP, pay = false } = {}) {
  if (!(await win.getByText(lead("estateHint", { fee: SEP, net: SEP })).count())) blocked("needs import: the experience tables' reserve and funeral rates");
  await win.locator('input[name="gp"]').fill(String(gp));
  if (pay) await win.locator('input[name="pay"]').check();
  else await win.locator('input[name="pay"]').uncheck();
  await control(win, "record", kind).click();
  await expect(rowsOf(win, actor)).toHaveCount(1, { timeout: 15_000 });
}

/** Strike a character's entry from a window and wait for the Player's ledger to lose it. */
async function strike(win, judge, ids, actor) {
  await rowsOf(win, actor).locator('[data-action="deleteEntry"]').click();
  await stored(judge, `User.${ids.player}`, ENTRIES).not.toEqual(expect.arrayContaining([expect.objectContaining({ actorUuid: actor.uuid })]));
}

test("a player records the reserve fund from a character they own: the coin leaves, the ledger gains the entry and the card reaches both seats @corpus", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const dead = await hero(ledger, `Legacy dead ${tagOf()}`, { owner: ids.player, xp: PRIOR_XP, gp: PURSE });
  const win = await legacyWindow(player, dead);

  // The Player's window offers the record and the start, and the select names the Player alone.
  await expect(control(win, "record", "reserve")).toBeVisible();
  await expect(control(win, "setPlayer")).toBeVisible();
  await expect(win.locator('select[name="player"] option')).toHaveCount(1);
  await expect(win.locator('select[name="player"] option').first()).toHaveAttribute("value", ids.player);

  // The owner names the player from the window with a sum already typed: the character's own flag holds the player, and the sum stands.
  await win.locator('input[name="gp"]').fill(String(GP));
  const drawn = await control(win, "setPlayer").elementHandle();
  await control(win, "setPlayer").click();
  await stored(judge, dead.uuid, "flags.acks-extras.legacyPlayer").toBe(ids.player);
  await drawn?.waitForElementState("hidden"); // its section draws again
  await expect(win.locator('input[name="gp"]')).toHaveValue(String(GP));

  await record(win, dead, "reserve", { pay: true });
  await stored(judge, `User.${ids.player}`, ENTRIES).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "reserve", gp: GP, actorUuid: dead.uuid, actorName: dead.name })]));
  await expect.poll(() => coin(judge, dead.uuid)).toBe((PURSE - GP) * 100);

  const text = lead("card.reserve", { name: dead.name, gp: GP });
  await expect(await card(player, text)).toBeVisible();
  await expect(await card(judge, text)).toBeVisible();

  await strike(win, judge, ids, dead);
});

test("a player starts a successor from the legacy, the grant the window offers is what it holds, and the entry is struck by the player @corpus", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const tag = tagOf();
  const dead = await hero(ledger, `Legacy prior ${tag}`, { owner: ids.player, xp: PRIOR_XP });
  const next = await hero(ledger, `Legacy next ${tag}`, { owner: ids.player });
  const asDead = await legacyWindow(player, dead);
  await record(asDead, dead, "reserve");
  await shut(asDead);

  const asNext = await legacyWindow(player, next);
  const option = asNext.locator(`select[name="prior"] option[value="${dead.uuid}"]`);
  await expect(option).toHaveCount(1);
  // The option's face states the grant: the successor ends holding exactly that.
  const [head = "", tail = ""] = L("priorOption", { name: dead.name, xp: PRIOR_XP, grant: SEP }).split(SEP);
  const shown = ((await option.textContent()) ?? "").trim();
  expect(shown.startsWith(head) && shown.endsWith(tail)).toBe(true);
  const grant = Number(shown.slice(head.length, shown.length - tail.length));
  expect(grant).toBeGreaterThan(0);

  await pickFrom(asNext.locator('select[name="prior"]'), dead.uuid);
  await control(asNext, "start").click();
  await stored(judge, next.uuid, "system.details.xp.value").toBe(grant);
  await stored(judge, `User.${ids.player}`, STARTS).toEqual(expect.arrayContaining([expect.objectContaining({ actorUuid: next.uuid, priorName: dead.name, xp: grant })]));
  await expect(await card(player, lead("card.start", { name: next.name, prior: dead.name }))).toBeVisible();
  await expect(await card(judge, lead("card.start", { name: next.name, prior: dead.name }))).toBeVisible();
  await shut(asNext);

  const again = await legacyWindow(player, dead);
  await strike(again, judge, ids, dead);
});

test("a funeral and the settling of a will are the Judge's presses: the Player's window draws neither, the Judge's draws both and records the funeral @corpus", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const tag = tagOf();
  const dead = await hero(ledger, `Legacy dead ${tag}`, { owner: ids.player });
  const heir = await hero(ledger, `Legacy heir ${tag}`, { base: OBSERVER });

  // The owner writes the will from the Player's window; the window then draws no funeral and no Settle, over a will that names an heir.
  const asPlayer = await legacyWindow(player, dead);
  await pickFrom(asPlayer.locator('select[name="heir"]'), heir.uuid);
  await asPlayer.locator('input[name="estate"]').fill(String(ESTATE));
  await control(asPlayer, "saveWill").click();
  await stored(judge, dead.uuid, "flags.acks-extras.will").toMatchObject({ heirUuid: heir.uuid, heirName: heir.name, estateGp: ESTATE });
  await expect(control(asPlayer, "record", "reserve")).toBeVisible();
  await expect(control(asPlayer, "record", "funeral")).toHaveCount(0);
  await expect(control(asPlayer, "settleWill")).toHaveCount(0);

  const asJudge = await legacyWindow(judge, dead);
  await expect(control(asJudge, "record", "funeral")).toBeVisible();
  await expect(control(asJudge, "settleWill")).toBeEnabled();
  await expect(asJudge.locator(`select[name="player"] option[value="${ids.player}"]`)).toHaveCount(1);

  // The Judge's funeral lands on the Player's ledger, and the Judge strikes it again.
  await record(asJudge, dead, "funeral", { gp: 300 });
  await stored(judge, `User.${ids.player}`, ENTRIES).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "funeral", gp: 300, actorUuid: dead.uuid })]));
  await expect(await card(player, lead("card.funeral", { name: dead.name, gp: 300 }))).toBeVisible();
  await strike(asJudge, judge, ids, dead);
});

test("a character the Player only observes feeds the Player's ledger, and its Legacy window opens for the Player read-only @corpus", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const foreign = await hero(ledger, `Legacy foreign ${tagOf()}`, { observer: ids.player });
  const asJudge = await legacyWindow(judge, foreign);

  // The Judge names the Player for it and records a reserve entry on it.
  await pickFrom(asJudge.locator('select[name="player"]'), String(ids.player));
  await control(asJudge, "setPlayer").click();
  await stored(judge, foreign.uuid, "flags.acks-extras.legacyPlayer").toBe(ids.player);
  await expect(control(asJudge, "record", "reserve")).toBeEnabled();
  await record(asJudge, foreign, "reserve");

  // The Player's sheet shows the Class tab and its Legacy chip, which opens the window with no press that writes.
  const asPlayer = await legacyWindow(player, foreign);
  for (const action of ["record", "setPlayer", "deleteEntry", "saveWill", "start"]) await expect(control(asPlayer, action)).toHaveCount(0);
  await shut(asPlayer);

  await strike(asJudge, judge, ids, foreign);
});
