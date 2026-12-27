// @ts-check
/**
 * A voyage from both seats: a player reads the sea's pages without the Judge's
 * controls and fishes for their own character; an item's Fresh food choice
 * outlasts a reload; a calamity recorded with a hireling aboard posts
 * the hireling's own card, whose button opens the loyalty roll.
 */
import { test, expect, live, play } from "../fixtures.mjs";

live(import.meta.url);

const {
  OBSERVER, OWNER, PART, aboard, blocked, chat, editing, faces, label, offered, openSheet, opens, party, person, playerIds, posts, provision, put, rejoin, shut,
  sidebarTab, tab, tagOf, travels, worked,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: sea travel by hand" } };

/** @typedef {import("../play.mjs").Page} Page */
/** @typedef {import("../play.mjs").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const S = (key, data) => label(`ACKS-FORMATION.sea.${key}`, data);
const FRESH = "flags.acks-extras.provision.fresh";

/** @type {(judge: Page, ledger: Ledger, tag: string) => Promise<{ ship: Made, people: [Made, Made], made: Made & { sheet: Locator } }>} A ship at anchor with two of the party aboard; the player owns the first. */
async function voyage(judge, ledger, tag) {
  const ids = await playerIds(judge);
  const ship = await ledger.create("Actor", {
    name: `Reed petrel ${tag}`, type: "acks-extras.vehicle",
    system: { kind: "sea", shp: { value: 50, max: 50 }, speeds: { voyageSail: 60, voyageOar: 20 }, crew: { roles: [{ key: "sailors", required: 6, aboard: 6, motive: true }] } },
  });
  /** @type {[Made, Made]} */
  const people = [
    await person(ledger, `Reed mate ${tag}`, {}, { ownership: { default: OBSERVER, [ids.player]: OWNER } }), await person(ledger, `Reed cook ${tag}`, {}, { ownership: { default: OBSERVER } }),
  ];
  for (const one of people) await aboard(judge, one, ship);
  const made = await party(judge, ledger, `Reed voyage ${tag}`, people);
  await travels(judge, people[0], { mode: "journey", weather: { wind: "moderate" }, sea: { usual: "w", heading: "ne", from: "w", way: "anchor" } });
  await tab(made.sheet, "mode");
  await expect(made.sheet.locator('[data-action="seaFish"]').first()).toBeVisible();
  return { ship, people, made };
}

test("a player reads the voyage with none of the Judge's controls and fishes for the member they own @corpus", NEW, async ({ judge, player, ledger }) => {
  const { made, people: [mate, cook] } = await voyage(judge, ledger, tagOf());
  const sheet = await openSheet(player, made.uuid);
  await tab(sheet, "mode");
  await expect(sheet.getByRole("heading", { name: await made.sheet.locator(PART.heading).first().innerText() }).first()).toBeVisible();
  await expect(sheet.locator('[name^="travel.sea."]:enabled:not([type="hidden"])'), "the voyage's controls are the Judge's").toHaveCount(0);
  const fish = sheet.locator('[data-action="seaFish"]').first();
  if (await fish.isDisabled()) blocked("needs import: the Revised Rulebook's fishing at sea (RR 321)");
  await faces(judge, [[20, 20]]);
  await faces(player, [[20, 20]]);
  const said = await posts(judge, S("fishing.title"), () => fish.click());
  await expect(said).toContainText(mate.name);
  await expect(said).not.toContainText(cook.name);
});

test("an item's Fresh food choice is still there after a reload", NEW, async ({ judge, ledger }) => {
  const bread = await ledger.create("Item", provision(`Reed bread ${tagOf()}`, "food", 3));
  const details = async () => {
    const sheet = await openSheet(judge, bread.uuid);
    await editing(sheet);
    await tab(sheet, "supply");
    return { sheet, fresh: sheet.locator(`select[name="${FRESH}"]`) };
  };
  const { fresh } = await details();
  const was = await fresh.inputValue();
  const values = await offered(fresh);
  const other = values.find((value) => value && value !== was) ?? "";
  await fresh.selectOption(other);
  await expect.poll(async () => String(await worked(judge, bread.uuid, FRESH))).not.toBe("undefined");
  await judge.reload();
  await rejoin(judge);
  const again = await details();
  await expect(again.fresh).toHaveValue(other);
  await shut(again.sheet);
});

test("recording a calamity at sea opens the loyalty roll of the hireling it befell @corpus", NEW, async ({ judge, ledger }) => {
  const { made, people: [mate, cook] } = await voyage(judge, ledger, tagOf());
  await put(judge, cook.uuid, { "system.retainer": { enabled: true, managerid: mate.id, category: "henchman", loyalty: 0 } });
  await tab(made.sheet, "stores");
  const stale = made.sheet.locator("input[data-sea-stale]");
  // Long past any count of days the rule may name.
  await stale.fill("400");
  await stale.press("Tab");
  await tab(made.sheet, "mode");
  const said = await posts(judge, S("day.title"), () => made.sheet.locator('[data-action="travelEndDay"]:visible').first().click());
  const record = said.locator('[data-action="acks-extras-sea-calamity"]');
  if (!(await record.count())) blocked("needs import: the Revised Rulebook's voyage tables (RR 317-321)");
  await sidebarTab(judge, "chat");
  const calamity = await posts(judge, label("ACKS-HENCHMEN.card.calamityTitle", { name: cook.name }), () => record.click());
  const loyalty = await opens(calamity.getByRole("button", { name: label("ACKS-HENCHMEN.card.rollLoyalty") }));
  await expect(loyalty).toContainText(cook.name);
  await shut(loyalty);
  await expect(chat(judge, S("day.title")).last()).toBeVisible();
});
