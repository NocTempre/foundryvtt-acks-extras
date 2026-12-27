// @ts-check
/**
 * What a fallen creature leaves, taken from the scene search the way a Judge does it: a venomous creature falls in
 * a fight with the party, its body is worked out for parts, its worth and its special components are told to the
 * table by one who knows animals, its venom is drawn once and once only, a pelt is taken by one with no trade, and
 * the body is carried off. The creature and the proficiencies are copies of the world's own import, so no figure is here.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(page: Page, type: string) => Promise<Row[]>} indexRows
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(why: string) => never} blocked
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, card, rig, sidebarTab, stored, playerIds, wholeOf, viewScene, actorRows, indexRows, dialog, blocked, coreLabel } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OWNER = 3;
const SEARCH_PREFIX = "ACKS-LOCATION.sceneSearch";
const SCREEN = '[id^="acks-extras-scene-search-"]:not([id*="-body"])';
const SESSION = "flags.acks-extras.sceneSearch";
/** Common words for creatures that carry a venom. */
const VENOMOUS = /snake|spider|viper|scorpion/iu;
const [TRADE, LORE] = ["Animal Husbandry", "Naturalism"];

/** @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>} A document as plain data, free of its id. */
async function plain(page, uuid) {
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, uuid));
  const { _id, folder, ownership, ...data } = /** @type {Record<string, unknown>} */ (parsed);
  return data;
}

/** @type {(page: Page, name: string) => Promise<Record<string, unknown>>} An imported proficiency, as an Item to be held. */
async function proficiency(page, name) {
  const found = (await indexRows(page, "ability")).find((row) => row.name === name);
  if (!found) blocked("needs import: the Revised Rulebook's proficiencies");
  return plain(page, found?.uuid ?? "");
}

/** @type {(item: { type?: string, flags?: Record<string, { poison?: object, strike?: { save?: string, type?: string, when?: string } } | undefined> }) => boolean} Whether an attack carries a venom: a poison, or a blow that deals poisonous damage or asks a Death save. */
function isVenomous({ type, flags }) {
  const { poison, strike } = flags?.["acks-extras"] ?? {};
  return Boolean(poison) || (type === "weapon" && !strike?.when && (strike?.type === "poisonous" || strike?.save === "death"));
}

/** @type {(page: Page) => Promise<Record<string, unknown>>} An imported creature with a venomous attack. */
async function venomous(page) {
  for (const row of (await actorRows(page, "monster", [])).filter(({ name }) => VENOMOUS.test(name))) {
    const data = await plain(page, row.uuid);
    if (/** @type {Parameters<typeof isVenomous>[0][]} */ (data["items"] ?? []).some(isVenomous)) return data;
  }
  blocked("needs import: the Monstrous Manual's venomous creatures");
  return {};
}

/** @type {(page: Page, key: string) => Promise<void>} Press a control of the combat tracker by its core label. */
async function press(page, key) {
  await page.locator("#combat").getByRole("button", { name: await coreLabel(page, key), exact: true }).click();
}

test("a fallen venomous creature is worked out, told, drained once, skinned and carried off @corpus", { annotation: { type: "replaces", description: "hand: monster henchmen, steps 4 and 5" } }, async ({ judge, player, ledger }) => {
  test.setTimeout(420_000);
  const tag = tagOf();
  const [KEEPER, HAND, BEAST, PARTY, PLACE] = /** @type {const} */ ([`Remains keeper ${tag}`, `Remains hand ${tag}`, `Remains beast ${tag}`, `Remains party ${tag}`, `Remains place ${tag}`]);
  const ids = await playerIds(judge);
  const [trade, lore, creature] = [await proficiency(judge, TRADE), await proficiency(judge, LORE), await venomous(judge)];
  const scene = await ledger.create("Scene", { name: `Remains scene ${tag}`, width: 2000, height: 2000, ownership: { default: 2 } });
  const keeper = await ledger.create("Actor", { name: KEEPER, type: "character", ownership: { default: 0, [ids.player]: OWNER } });
  const hand = await ledger.create("Actor", { name: HAND, type: "character" });
  await ledger.create("Item", trade, { parent: keeper.uuid });
  await ledger.create("Item", lore, { parent: keeper.uuid });
  const beast = await ledger.create("Actor", { ...creature, name: BEAST });
  const party = await ledger.create("Actor", { name: PARTY, type: "acks-extras.party", ownership: { default: 2 } });
  const place = await ledger.create("Actor", { name: PLACE, type: "acks-extras.location", ownership: { default: 2 } });
  const crew = await ledger.create("Token", { name: PARTY, actorId: party.id, x: 600, y: 600 }, { parent: scene.uuid });
  await ledger.create("Token", { name: PLACE, actorId: place.id, x: 600, y: 600 }, { parent: scene.uuid });
  const foe = await ledger.create("Token", { name: BEAST, actorId: beast.id, actorLink: true, x: 700, y: 600 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);

  const sheet = await openSheet(judge, party.uuid);
  const actors = await sidebarTab(judge, "actors");
  for (const [member, name] of /** @type {const} */ ([[keeper, KEEPER], [hand, HAND]])) {
    await actors.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await expect(sheet.getByText(name).first()).toBeVisible();
  }

  // The fight: begun, the creature marked defeated from the tracker, and ended.
  const combat = await ledger.create("Combat", { scene: scene.id, active: true });
  const fallen = await ledger.create("Combatant", { tokenId: foe.id, sceneId: scene.id, actorId: beast.id }, { parent: combat.uuid });
  await ledger.create("Combatant", { tokenId: crew.id, sceneId: scene.id, actorId: party.id }, { parent: combat.uuid });
  await sidebarTab(judge, "combat");
  await press(judge, "COMBAT.Begin");
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(1);
  await judge.locator(`#combat [data-combatant-id="${fallen.id}"] [data-action="toggleDefeated"]`).click();
  await stored(judge, fallen.uuid, "defeated").toBe(true);
  await press(judge, "COMBAT.End");
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(null);

  // The search of the place the party stands in lists the body.
  await sidebarTab(judge, "chat");
  const offered = judge.locator('#chat [data-action="searchScene"]').last();
  if ((await offered.count()) > 0) {
    await offered.click();
  } else {
    await tab(sheet, "plan");
    await sheet.locator('[data-action="searchHere"]').click();
  }
  const win = judge.locator(SCREEN);
  const choose = dialog(judge, label(`${SEARCH_PREFIX}.choose.title`));
  await expect(win.or(choose).first()).toBeVisible();
  if ((await choose.count()) > 0) {
    await pickFrom(choose.locator("select"), place.uuid);
    await choose.locator('button[data-action="ok"]').click();
  }
  await stored(judge, party.uuid, `${SESSION}.placeUuid`).toBe(place.uuid);
  const body = win.locator('[data-action="select"][data-key^="body:"]').first();
  await body.click();

  // Its venom asks who is looking, refuses one without the trade, and says so each time.
  const draw = win.locator('[data-action="drawVenom"]');
  const notices = judge.locator("#notifications");
  await draw.click();
  await expect(notices.getByText(label(`${SEARCH_PREFIX}.venom.noLooker`)).last()).toBeVisible();
  const looks = (/** @type {{ id: string }} */ who) => win.locator(`[data-action="look"][data-actor-id="${who.id}"]`);
  await looks(hand).click();
  await draw.click();
  await expect(notices.getByText(label(`${SEARCH_PREFIX}.venom.noTrade`, { name: HAND, trade: TRADE })).last()).toBeVisible();

  // One who holds the trade draws it: the dose is with the loot under their name, and the body has none left.
  await rig(judge, 0);
  await looks(hand).click();
  await looks(keeper).click();
  await expect(looks(keeper)).toHaveAttribute("aria-current", "true");
  await draw.click();
  await expect(draw, "a body is drained once").toHaveCount(0);
  await tab(win, "found");
  await expect(win.getByRole("listitem").filter({ hasText: label(`${SEARCH_PREFIX}.venom.dose`, { name: BEAST }) })).toHaveCount(1);
  const pot = await opens(win.locator('[data-action="openPot"]'));
  await ledger.track(`Cards.${(await pot.getAttribute("id"))?.split("-").at(-1) ?? ""}`, "Cards");
  await expect(pot).toContainText(KEEPER);
  await shut(pot);
  await tab(win, "search");

  // Its parts are worked out onto the creature, and each is listed to be taken.
  await win.locator('[data-action="workBody"]').click();
  await expect(await card(judge, label("ACKS-MONSTERS.body.card.title"))).toBeVisible();
  await tab(win, "parts");
  const last = win.locator("[data-part]").last();
  await expect(last).toBeVisible();
  // A Judge may say what a part is: the last is made a special component by hand.
  const kind = last.locator('[data-part-field="kind"]');
  await kind.selectOption({ index: 1 });
  await expect(kind).not.toHaveValue("");

  // The table is told of them only once a success says so.
  await expect(win.locator('[data-part-field="known"]')).not.toBeChecked();
  for (const asked of ["worth", "components"]) {
    const tells = win.locator(`[data-action="tellParts"][data-asked="${asked}"]`);
    await tells.click();
    await expect(await card(judge, label(`${SEARCH_PREFIX}.known.card.${asked}`))).toBeVisible();
  }
  await expect(win.locator('[data-part-field="known"]')).toBeChecked();
  await win.locator('[data-action="show"]').click();
  const seen = player.locator(SCREEN);
  await expect(seen).toBeVisible();
  await expect(seen.getByText(label(`${SEARCH_PREFIX}.screen.part.title`)).first()).toBeVisible();

  // One with no trade takes the pelt.
  await looks(hand).click();
  await expect(looks(hand)).toHaveAttribute("aria-current", "true");
  const pelt = win.locator('[data-action="assign"][data-layer="harvest"]').first();
  await expect(pelt, "an unskilled member may take the pelt").toBeVisible();
  const first = win.locator("[data-part]").first();
  await first.locator('[data-part-field="turns"]').fill("1");
  await first.locator('[data-part-field="turns"]').blur();
  await pelt.click();
  await win.locator('[data-action="sceneTurn"]').click();
  await expect(first.locator('[data-part-field="done"]'), "the pelt is taken once the turn is spent").toBeChecked();

  // Carried off: each special component still in it is thrown for.
  await tab(win, "body");
  await win.locator("[data-move-feet]").fill("100");
  await win.locator("[data-move-feet]").blur();
  await rig(judge, 0.999);
  const posts = judge.locator("#chat [data-message-id]");
  const before = await posts.count();
  await win.locator('[data-action="moveBody"]').click();
  await expect.poll(() => posts.count(), { message: "carrying it off is told in chat" }).toBeGreaterThan(before);
  await win.screenshot({ path: test.info().outputPath("remains.png") });
});
