/**
 * What a player seat must not see of a magic item it is not told is magic. The
 * Judge makes the item through the sheet's own controls: Magic on the Details
 * tab, the aura and the Detected box on the Appearance tab, a disguise typed
 * there. On the player's seat its sheet then shows no identification panel, no
 * hidden-effects note, no effect and no aura mark, and the Equipment tab's
 * place badge counts known magic only, each beside the same thing on the
 * Judge's seat. The Judge's Detected tick and Partly identified step lift
 * the panel and the note on the player's open sheet; an identification the
 * player makes lifts the disguised name and keeps the rest, or, a full one,
 * shows every field true. Every name is the test's own and swept at its end.
 */
import { test, expect, live, label, openSheet, shut, tab, stored, playerIds, person, tagOf, rig, card, blocked, OWNER, pickFrom } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{uuid: string, id: string, name: string}} Doc */

const REPLACES = { annotation: { type: "replaces", description: "markets-undetected" } };
const FLAGS = "flags.acks-extras";
const SHEET = "ACKS-EQUIPMENT.itemSheet.";
const MARKETS = "ACKS-MARKETS.";
/** An invented listed price and the disguise's invented apparent one. */
const TRUE_COST = 250;
const APPARENT_COST = 3;

const AURA = (win) => win.locator(`[data-tooltip="${label(`${SHEET}aura.hint`)}"]`);
const APPARENT_TIP = (win) => win.locator(`[data-tooltip="${label(`${SHEET}value.apparent`)}"]`);
const VALUE_TIP = (win) => win.locator(`[data-tooltip="${label(`${SHEET}value.value`)}"]`);
const heading = (win, key) => win.getByRole("heading", { name: label(key) });
const pane = (win, key) => win.locator(`section[data-tab="${key}"]`);
const detectedBox = (win) => win.locator('[data-action="toggleDetected"]');
const appearanceTab = (win) => win.locator('[data-action="tab"][data-tab="appearance"]');

/** A character the player seat owns. */
async function holderOf(judge, ledger) {
  const ids = await playerIds(judge);
  const name = `Holder ${tagOf()}`;
  const made = /** @type {{uuid: string}} */ (await person(ledger, name, { owners: { [ids.player]: OWNER } }));
  return { ...made, name, id: made.uuid.split(".").pop() ?? "" };
}

/** @type {(ledger: {create: (type: string, data: object, options: object) => Promise<Doc>}, holder: {uuid: string}, name: string) => Promise<Doc>} A weapon of the holder's, with an invented price and description. */
const bladeOf = (ledger, holder, name) => ledger.create("Item", {
  name, type: "weapon", system: { melee: true, missile: false, cost: TRUE_COST, description: `<p>${name}</p>` },
}, { parent: holder.uuid });

/** Press the pencil of a sheet unless it already reads pressed. */
async function arm(sheet) {
  const pencil = sheet.locator('[data-action="edit"]');
  if ((await pencil.getAttribute("aria-pressed")) !== "true") await pencil.click();
  await expect(pencil).toHaveAttribute("aria-pressed", "true");
}

/**
 * What a Judge presses to make an item magic: Magic on the Options tab, then
 * on the Appearance tab the aura and, for `hidden`, the Detected box unticked
 * (an absent mark reads as detected, so one click writes it false). `disguise`
 * is `{ name, cost }`: Can be disguised on the Options tab and both typed
 * fields on the Appearance tab. Each press is read back from the stored item.
 * @param {Page} judge
 * @param {Doc} item
 * @param {{aura?: boolean, hidden?: boolean, disguise?: {name: string, cost: number} | null}} [marks]
 */
async function declare(judge, item, { aura = false, hidden = false, disguise = null } = {}) {
  const sheet = await openSheet(judge, item.uuid);
  await arm(sheet);
  await tab(sheet, "options");
  await pane(sheet, "options").locator('[data-action="toggleMagic"]').click();
  await stored(judge, item.uuid, `${FLAGS}.markets.magic`).toBe(true);
  if (disguise) {
    await pane(sheet, "options").locator('[data-action="toggleDisguisable"]').click();
    await stored(judge, item.uuid, `${FLAGS}.disguisable`).toBe(true);
  }
  if (aura || hidden || disguise) await tab(sheet, "appearance");
  if (aura) {
    await pane(sheet, "appearance").locator(`select[name="${FLAGS}.markets.aura"]`).selectOption("arcane");
    await stored(judge, item.uuid, `${FLAGS}.markets.aura`).toBe("arcane");
  }
  if (hidden) {
    await detectedBox(pane(sheet, "appearance")).click();
    await stored(judge, item.uuid, `${FLAGS}.markets.detected`).toBe(false);
  }
  if (disguise) {
    const typed = (key) => pane(sheet, "appearance").locator(`[data-disguise-field="${key}"]`);
    await typed("name").fill(disguise.name);
    await typed("name").blur();
    await stored(judge, item.uuid, "name").toBe(disguise.name);
    await typed("cost").fill(String(disguise.cost));
    await typed("cost").blur();
    await stored(judge, item.uuid, "system.cost").toBe(disguise.cost);
  }
  await shut(sheet);
}

/** @type {(judge: Page, ledger: {create: (type: string, data: object, options: object) => Promise<Doc>}) => Promise<{holder: {uuid: string}, item: Doc, effect: Doc}>} A holder's weapon with one effect of its own, magic, auraed and hidden from the players. */
async function hiddenBlade(judge, ledger) {
  const tag = tagOf();
  const holder = await holderOf(judge, ledger);
  const item = await bladeOf(ledger, holder, `Blade ${tag}`);
  const effect = await ledger.create("ActiveEffect", { name: `Probe ${tag}`, transfer: true, changes: [{ key: "flags.world.probe", type: "override", value: "1" }] }, { parent: item.uuid });
  await declare(judge, item, { aura: true, hidden: true });
  return { holder, item, effect };
}

test("a magic item the players are not told of shows its player no panel, no hidden note, no effect and no aura, where the Judge's sheet shows each", REPLACES, async ({ judge, player, ledger }) => {
  const { item, effect } = await hiddenBlade(judge, ledger);
  const asJudge = await openSheet(judge, item.uuid);
  const asPlayer = await openSheet(player, item.uuid);

  // The Judge's seat: the aura, the effect listed with no note, the Appearance tab with the magic panel and an unticked Detected.
  await expect(AURA(asJudge)).toBeVisible();
  await tab(asJudge, "details");
  await expect(VALUE_TIP(asJudge).first()).toBeVisible();
  await tab(asJudge, "effects");
  await expect(pane(asJudge, "effects").getByText(effect.name)).toBeVisible();
  // Appearance is the Judge group's one page, so its group is what stands in view.
  await expect(asJudge.locator('[data-action="openTabGroup"][data-tabs~="appearance"]')).toBeVisible();
  await tab(asJudge, "appearance");
  await expect(heading(asJudge, `${MARKETS}magic.header`)).toBeVisible();
  await expect(detectedBox(asJudge)).not.toBeChecked();

  // The player's seat: none of it, and the ordinary value tooltip.
  await expect(AURA(asPlayer)).toHaveCount(0);
  await tab(asPlayer, "details");
  await expect(VALUE_TIP(asPlayer).first()).toBeVisible();
  await expect(APPARENT_TIP(asPlayer)).toHaveCount(0);
  await expect(appearanceTab(asPlayer)).toHaveCount(0);
  await expect(detectedBox(asPlayer)).toHaveCount(0);
  await tab(asPlayer, "effects");
  await expect(pane(asPlayer, "effects").getByText(effect.name)).toHaveCount(0);
  await expect(pane(asPlayer, "effects").getByText(label(`${SHEET}effects.unidentified`), { exact: true })).toHaveCount(0);
  await tab(asPlayer, "details");
  // The mounts fill after the tab draws: wait for the construction panel's, then the magic one is absent.
  await expect(pane(asPlayer, "kind").locator('[data-mount="construction"] > *').first()).toBeAttached();
  await expect(asPlayer.locator('[data-mount="magic"]')).toHaveCount(0);
  await expect(heading(asPlayer, `${MARKETS}magic.header`)).toHaveCount(0);
  await expect(heading(asPlayer, `${MARKETS}identify.header`)).toHaveCount(0);
});

test("the Judge's Detected tick shows the player's open sheet the panel and the hidden note, an untick takes them away, and a Partly identified step brings them back", REPLACES, async ({ judge, player, ledger }) => {
  const { item, effect } = await hiddenBlade(judge, ledger);
  const asPlayer = await openSheet(player, item.uuid);
  const asJudge = await openSheet(judge, item.uuid);
  await arm(asJudge);
  await tab(asJudge, "appearance");
  await tab(asPlayer, "details");
  await expect(pane(asPlayer, "kind").locator('[data-mount="construction"] > *').first()).toBeAttached();
  await expect(asPlayer.locator('[data-mount="magic"]')).toHaveCount(0);

  // Ticked: the panel, the apparent-worth tooltip and the hidden note appear; the effect, the aura and the Judge's controls stay away.
  await detectedBox(asJudge).click();
  await stored(judge, item.uuid, `${FLAGS}.markets.detected`).toBe(true);
  await expect(heading(asPlayer, `${MARKETS}magic.header`)).toBeVisible();
  await expect(APPARENT_TIP(asPlayer).first()).toBeVisible();
  await tab(asPlayer, "effects");
  await expect(pane(asPlayer, "effects").getByText(label(`${SHEET}effects.unidentified`), { exact: true })).toBeVisible();
  await expect(pane(asPlayer, "effects").getByText(effect.name)).toHaveCount(0);
  await expect(AURA(asPlayer)).toHaveCount(0);
  await expect(appearanceTab(asPlayer)).toHaveCount(0);
  await expect(detectedBox(asPlayer)).toHaveCount(0);

  // Unticked: all of it is gone again.
  await detectedBox(asJudge).click();
  await stored(judge, item.uuid, `${FLAGS}.markets.detected`).toBe(false);
  await expect(pane(asPlayer, "effects").getByText(label(`${SHEET}effects.unidentified`), { exact: true })).toHaveCount(0);
  await expect(APPARENT_TIP(asPlayer)).toHaveCount(0);
  await tab(asPlayer, "details");
  await expect(asPlayer.locator('[data-mount="magic"]')).toHaveCount(0);
  await expect(heading(asPlayer, `${MARKETS}magic.header`)).toHaveCount(0);

  // The Appearance tab's Partly identified step marks it detected too.
  await asJudge.locator('[data-action="knowStep"][data-step="2"]').click();
  await stored(judge, item.uuid, `${FLAGS}.markets.identified`).toBe("partial");
  await stored(judge, item.uuid, `${FLAGS}.markets.detected`).toBe(true);
  await expect(heading(asPlayer, `${MARKETS}magic.header`)).toBeVisible();
});

test("the Equipment tab's place badge counts the known magic at a place and not the undetected, on the player's seat beside the Judge's", REPLACES, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const holder = await holderOf(judge, ledger);
  const hidden = await bladeOf(ledger, holder, `Hidden ${tag}`);
  const known = await bladeOf(ledger, holder, `Known ${tag}`);
  await declare(judge, hidden, { hidden: true });
  await declare(judge, known);

  const asJudge = await openSheet(judge, holder.uuid);
  const asPlayer = await openSheet(player, holder.uuid);
  await tab(asJudge, "equipment");
  await tab(asPlayer, "equipment");
  const place = (/** @type {Locator} */ win) => win.locator('[data-drop="slot:neck"]');
  // The badge hover opens with the place's magic count; the rest of it is the place's capacity.
  const count = (/** @type {Locator} */ win, /** @type {number} */ n) => place(win).locator(`[data-tooltip-text^="${label("ACKS-CHARACTER.equipment.slotUse", { magic: n }).split("{cap}", 1)[0]}"]`);
  const wear = async (/** @type {Doc} */ piece) => {
    await asJudge.locator(`[data-item-id="${piece.id}"]`).dragTo(place(asJudge));
    await expect(place(asJudge).locator(`[data-item-id="${piece.id}"]`)).toBeVisible();
    await expect(place(asPlayer).locator(`[data-item-id="${piece.id}"]`)).toBeVisible();
  };

  // One undetected magic item at the place: the Judge's badge counts it, the player's does not.
  await wear(hidden);
  await expect(count(asJudge, 1)).toBeVisible();
  await expect(count(asPlayer, 0)).toBeVisible();
  await expect(count(asPlayer, 1)).toHaveCount(0);

  // A known one beside it: the Judge counts two, the player one.
  await wear(known);
  await expect(count(asJudge, 2)).toBeVisible();
  await expect(count(asPlayer, 1)).toBeVisible();
  await expect(count(asPlayer, 2)).toHaveCount(0);
});

test("an identification from the player's seat lifts a disguised name and keeps the rest, and a full one shows every field true, read on both seats @corpus", REPLACES, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const holder = await holderOf(judge, ledger);
  const item = await bladeOf(ledger, holder, `Blade ${tag}`);
  // The throws are the identifier's qualification, so each proficiency states an invented target of one.
  for (const name of ["Loremastery", "Magical Engineering", "Magic Research"]) {
    await ledger.create("Item", { name, type: "ability", system: { roll: "1d20", rollType: "above", rollTarget: 1 } }, { parent: holder.uuid });
  }
  const apparent = `Plain ${tag}`;
  await declare(judge, item, { disguise: { name: apparent, cost: APPARENT_COST } });
  await stored(player, item.uuid, "name").toBe(apparent);
  await rig(player, 0);

  const sheet = await openSheet(player, item.uuid);
  await tab(sheet, "details");
  const attempt = async (/** @type {string[]} */ methods) => {
    await expect(heading(sheet, `${MARKETS}identify.header`)).toBeVisible();
    await pickFrom(sheet.locator(`select:has(option[value="${holder.id}"])`), holder.id);
    const picker = sheet.locator('select:has(option[value="trialUse"])');
    /** @type {string | null} */
    let chosen = null;
    for (const key of methods) if (!chosen && await picker.locator(`option[value="${key}"]`).count()) chosen = key;
    if (!chosen) return null;
    await picker.selectOption(chosen);
    await sheet.getByRole("button", { name: label(`${MARKETS}identify.attempt`) }).click();
    return chosen;
  };
  const cards = new Set();
  const trackCard = async () => {
    const shown = await card(player, holder.name);
    await expect.poll(async () => { const id = await shown.getAttribute("data-message-id"); return id && !cards.has(id); }).toBe(true);
    const id = await shown.getAttribute("data-message-id");
    cards.add(id);
    await ledger.track(`ChatMessage.${id}`, "ChatMessage");
  };

  // Recognizing: the true name returns on both seats, the apparent cost and the disguise stay, and it reads Partly identified.
  const recognized = await attempt(["loremastery", "magicalEngineering"]);
  if (!recognized) blocked("needs import: the identification values a recognizing method reads");
  await stored(judge, item.uuid, `${FLAGS}.markets.identified`).toBe("partial");
  await trackCard();
  await stored(judge, item.uuid, "name").toBe(`Blade ${tag}`);
  await stored(player, item.uuid, "name").toBe(`Blade ${tag}`);
  await stored(judge, item.uuid, "system.cost").toBe(APPARENT_COST);
  await stored(player, item.uuid, "system.cost").toBe(APPARENT_COST);
  await stored(judge, item.uuid, `${FLAGS}.disguise.true.name`).toBe(`Blade ${tag}`);

  // A full one: the disguise is gone and the cost is true again, on both seats.
  const full = await attempt(["magicResearch"]);
  expect(full, "Magic Research is offered to an identifier holding its proficiency").toBe("magicResearch");
  await trackCard();
  await stored(judge, item.uuid, `${FLAGS}.markets.identified`).toBe("full");
  await stored(judge, item.uuid, `${FLAGS}.disguise`).toBe(null);
  await stored(judge, item.uuid, "system.cost").toBe(TRUE_COST);
  await stored(player, item.uuid, "system.cost").toBe(TRUE_COST);
  await stored(player, item.uuid, `${FLAGS}.disguise`).toBe(null);
});
