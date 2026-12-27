// @ts-check
/**
 * What a domain's vagaries and its town's games reach outside its own window: a
 * bidding war raises the fee of a search for mercenaries, profiteers raise the
 * price in the shop, a foray's vagaries stand on the morale page, and games
 * somebody sponsored count in the month's liturgies with nothing taken from the
 * treasury. Every figure is the test's own. owner-asked: "Why are there any of
 * these left?" (the checks by hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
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
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(within: Locator) => Promise<void>} pressTitle
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(why: string) => never} blocked
 * @property {(page: Page, slug: string, anchor: string) => Promise<void>} walkGuide
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, pressTitle, stored, wholeOf, viewScene, card, cardsHolding, blocked, walkGuide } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "vagaries and crowd-and-sponsoring, their checks by hand" } };
/** What the two vagaries add, in percent; what the wares cost and the search asks, in gp. */
const [HIRING, PRICES, COST, FEE] = [50, 20, 100, 10];
const FLAG = "flags.acks-extras";
/** A day later than any clock a world shows, so the games fall in the month that is open. */
const LATE = 9e12;

/** @type {(page: Page) => Locator} The board a press opened. */
const board = (page) => page.locator("dialog").filter({ has: page.locator('[data-action="once"]') }).last();

test("a bidding war and profiteers written by hand reach the search fee and the shop's price, and end with their row @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ruler = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { coppervalue: 100, quantity: 1000 } }, { parent: ruler.uuid });
  const ware = `Reed kettle ${tag}`;
  await ledger.create("Item", { name: ware, type: "item", system: { cost: COST } });
  const town = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 3 } } });
  const { uuid } = await ledger.create("Actor", { name: `Barony of Reed ${tag}`, type: "acks-extras.domain", system: { rulerUuid: ruler.uuid, territory: [{ families: 400 }], holdings: [{ id: "reedholding00001", uuid: town.uuid, role: "other" }] } });

  const place = await openSheet(judge, town.uuid);
  /** The price the shop's window opens on. */
  const asked = async () => {
    // Several windows stand open, so each is brought to the front before it is used.
    await pressTitle(place);
    await tab(place, "trade");
    await place.locator("[data-shop-search]").fill(ware);
    const line = place.locator("[data-shop-row]").filter({ hasText: ware });
    if (!(await line.isVisible())) await place.locator("[data-shop-out]").check();
    const buy = await opens(line.locator('[data-action="openPurchase"]'));
    const price = Number(await buy.locator('input[name="unitGp"]').inputValue());
    await shut(buy);
    return price;
  };
  await tab(place, "recruitment");
  await place.locator('[data-action="addBoard"]').click();
  await board(judge).locator('input[name="name"]').fill(`Harbor watch ${tag}`);
  const hire = await opens(board(judge).locator('[data-action="once"]'));
  /** Search a week for one kind of mercenary at a typed fee, and answer what was charged. */
  const charged = async (/** @type {number} */ at) => {
    await pressTitle(hire);
    await tab(hire, "mercenaries");
    const press = hire.locator('[data-tab="mercenaries"] [data-action="pressSearch"][aria-pressed="false"]').first();
    if (await press.count() === 0) blocked("needs import: the mercenaries' availability of the Revised Rulebook");
    await press.click({ button: "right" });
    await board(judge).locator('input[name="fee"]').fill(String(FEE));
    await board(judge).locator('[data-action="once"]').click();
    await stored(judge, town.uuid, "system.market.postings.length").toBe(at);
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, town.uuid));
    return /** @type {{ system: { market: { postings: { feesPaid: { gp: number }[] }[] } } }} */ (whole).system.market.postings[at - 1]?.feesPaid[0]?.gp;
  };
  const plain = await asked();
  expect(await charged(1)).toBe(FEE);

  // The Judge writes one row with both figures in the domain's own window.
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "events");
  const win = await opens(sheet.locator('[data-action="realmForces"]').first());
  await win.locator('[data-action="vagaryAdd"]').click();
  const row = win.locator("[data-vagary]");
  await expect(row).toHaveCount(1);
  for (const [key, value] of /** @type {[string, number][]} */ ([["hiringPct", HIRING], ["pricePct", PRICES]])) {
    await row.locator('[data-field="more"]').selectOption(key);
    const box = row.locator(`[data-field="effect"][data-key="${key}"]`);
    await box.fill(String(value));
    await box.press("Tab");
    await stored(judge, uuid, `${FLAG}.vagaries.rows.0.effects.${key}`).toBe(value);
  }
  expect(await charged(2)).toBe(FEE * (100 + HIRING) / 100);
  await expect.poll(asked).toBe(plain * (100 + PRICES) / 100);

  // The town's window lies over the whole of the one behind it.
  await shut(place);
  await shut(hire);
  await pressTitle(row);
  await row.locator('[data-action="vagaryEnd"]').click();
  await expect(row).toHaveCount(0);
  await openSheet(judge, town.uuid);
  await expect.poll(asked).toBe(plain);
});

test("what a foray's vagaries do to morale stands on the morale page @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const unit = (/** @type {string} */ id, /** @type {"a" | "b"} */ side) => ({ id, side, name: `${side} foot`, kind: "infantry", troops: 60, br: 2, zone: "center" });
  const field = await ledger.create("Actor", { name: `Reedmoor ${tag}`, type: "acks-extras.location", system: { battles: [{ id: "reedmoorfight002", name: "Reedmoor", stage: "fight", units: [unit("reedmoorunit0003", "a"), unit("reedmoorunit0004", "b")] }] } });
  const runner = await ledger.create("Actor", { name: `Bog runner ${tag}`, type: "monster", system: { hp: { value: 90, max: 90 } } });
  const scene = await ledger.create("Scene", { name: `Reedmoor field ${tag}`, width: 1000, height: 1000 });
  const combat = await ledger.create("Combat", { scene: scene.id, active: true });
  const token = await ledger.create("Token", { name: "Bog runner", actorId: runner.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  await ledger.create("Combatant", { tokenId: token.id, sceneId: scene.id, actorId: runner.id }, { parent: combat.uuid });
  await viewScene(judge, scene.id);
  const place = await openSheet(judge, field.uuid);
  await tab(place, "battles");
  const heroic = place.locator('[data-action="battleForay"]');
  if (await heroic.count() === 0) blocked("needs import: the battle tables");
  /** What each vagary the fight follows adds to everybody's morale. */
  const followed = async () => {
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, combat.uuid));
    const rows = /** @type {{ flags?: Record<string, { forayVagaries?: { morale: number }[] } | undefined> }} */ (whole).flags?.["acks-extras"]?.forayVagaries ?? [];
    return rows.map(({ morale }) => morale);
  };
  const moved = async () => (await followed()).reduce((sum, morale) => sum + morale, 0);
  const first = await opens(heroic);
  const ids = (await Promise.all((await first.locator('select[name="vagary"] option').all()).map((one) => one.getAttribute("value")))).filter(Boolean);
  await shut(first);
  if (ids.length === 0) blocked("needs import: the vagaries of the Judges Journal");
  for (const id of ids) {
    const form = await opens(heroic);
    await form.locator('[name="vagary"]').selectOption(id);
    await form.locator('[name="vagaries"]').fill("1");
    const cards = await cardsHolding(judge);
    await form.locator('[data-action="once"]').click();
    // The vagary's card and the foray's own.
    await expect.poll(() => cardsHolding(judge), { message: `the cards of vagary ${id}` }).toBeGreaterThanOrEqual(cards + 2);
    const follow = (await card(judge, label("ACKS-DOMAINS.vagary.title.battle"))).getByRole("button", { name: label("ACKS-DOMAINS.vagary.press.follow") });
    if (await follow.count() === 0) continue;
    const { length } = await followed();
    await follow.click();
    await expect.poll(async () => (await followed()).length).toBeGreaterThan(length);
    if (await moved() !== 0) break;
  }
  const sum = await moved();
  expect(sum, "one of the book's vagaries of battle moves morale").not.toBe(0);
  const small = await openSheet(judge, runner.uuid);
  await small.locator('[data-action="fcOpenFull"]').filter({ visible: true }).first().click();
  await walkGuide(judge, "influence", "combat-morale");
  await expect(judge.locator('input[name="mod.vagary"]')).toHaveValue(String(sum));
});

test("games sponsored in its town are named in the month's liturgies and cost the treasury nothing", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const ring = (/** @type {string} */ name, /** @type {object} */ games) => ledger.create("Actor", { name: `${name} ${tag}`, type: "acks-extras.location", system: { market: { urbanFamilies: 50 }, games: { heading: "The ring", ...games } } });
  const domain = (/** @type {string} */ name, /** @type {Made} */ town) => ledger.create("Actor", {
    name: `${name} ${tag}`, type: "acks-extras.domain",
    system: { treasuryGp: 1000, territory: [{ families: 400 }], holdings: [{ id: "reedholding00002", uuid: town.uuid, role: "other" }] },
  });
  const sponsored = await domain("Barony of Reed", await ring("Reed ring", { held: [{ time: LATE, gp: 300 }] }));
  const quiet = await domain("Barony of Sedge", await ring("Sedge ring", {}));
  /** @type {Record<string, string>} */
  const liturgy = {};
  for (const { uuid } of [sponsored, quiet]) {
    const sheet = await openSheet(judge, uuid);
    await tab(sheet, "month");
    const figures = await opens(sheet.locator('[data-action="runMonth"]').first(), "right");
    const said = figures.locator('[data-source="liturgy"]');
    const games = label("ACKS-DOMAINS.month.source.games", { gp: "300" });
    await (uuid === sponsored.uuid ? expect(said).toContainText(games) : expect(said).not.toContainText(games));
    liturgy[uuid] = await figures.locator('input[name="liturgy"]').inputValue();
    await shut(figures);
  }
  expect(liturgy[sponsored.uuid], "what the treasury pays for liturgies").toBe(liturgy[quiet.uuid]);
  await stored(judge, sponsored.uuid, "system.treasuryGp").toBe(1000);
});
