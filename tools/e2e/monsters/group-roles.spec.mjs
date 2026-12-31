// @ts-check
/**
 * A people rolled whole from the Group generator, for three peoples of the imported family: those who do not fight are
 * a share of every ordinary fighter as the recipe says, every guard beast is a creature with hit points and no blank
 * stack, and the chart opens on its first card. Then the family's roles: who has a number appearing, a lair and an
 * attack. The family is a world copy with its chances cleared, so the import is never written, and every
 * share is read from the world's own recipe.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(field: Locator, value: string) => Promise<unknown>} pickFrom
 * @property {(list: Locator, name: string) => Locator} choiceNamed
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, choiceNamed, pickFrom, sidebarTab, wholeOf, actorRows, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** @typedef {{ key: string, role?: string, chance?: number | null, count?: { ratioOf?: string, percent?: number | null } }} Part */
/** @typedef {{ key: string, label: string, flags?: Record<string, { extras?: { encounter?: { recipe?: Part[] } } }> }} Option */
/** @typedef {{ size: { current: number }, template: { label: string, snapshot?: { system?: { hp?: { max?: number } } } }, gen?: { part?: string } }} Stack */
/** @typedef {{ name: string, system: { axes: { key: string, options: Option[] }[], stacks?: Stack[] } }} Whole */
const FAMILY = "Beastman";
const PEOPLES = ["Orc", "Goblin", "Kobold"];
const [GUARD, IDLE] = ["Boar, Giant", ["drudge", "whelp"]];
const KINDS = ["acks-extras.group", "acks-extras.faction", "monster"];
const NEW = { annotation: { type: "replaces", description: "hand: beastman fixes and variant names" } };

/** @type {(page: Page, uuid: string) => Promise<Whole>} */
async function whole(page, uuid) {
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, uuid));
  return /** @type {Whole} */ (parsed);
}

/** @type {(page: Page) => Promise<Row[]>} Every world actor a roll may make. */
async function world(page) {
  const all = await Promise.all(KINDS.map((kind) => actorRows(page, kind)));
  return all.flat().filter(({ pack }) => pack === null);
}

/** @type {(page: Page, ledger: Ledger, name: string) => Promise<Made>} A world copy of an imported family template. */
async function copyOf(page, ledger, name) {
  const found = (await actorRows(page, "acks-extras.template")).find((row) => row.name === name);
  if (!found) blocked("needs import: the Monstrous Manual's monsters and templates");
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, found?.uuid ?? ""));
  const { _id, folder, ownership, ...data } = /** @type {Record<string, unknown>} */ (parsed);
  return ledger.create("Actor", { ...data, name: `${name} ${tagOf()}` });
}

/** @type {(family: Whole, people: string) => Option} */
function optionOf(family, people) {
  const option = family.system.axes.find(({ key }) => key === "variant")?.options.find((one) => one.label === people);
  if (!option) blocked("needs import: the Monstrous Manual's monsters and templates");
  return option ?? { key: "", label: "" };
}

for (const people of PEOPLES) {
  test(`${people} village: idlers are a share of all who fight, and its beasts are real @corpus`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(420_000);
    const copy = await copyOf(judge, ledger, FAMILY);
    const variant = optionOf(await whole(judge, copy.uuid), people).key;
    const directory = await sidebarTab(judge, "actors");
    const win = await opens(directory.getByRole("button", { name: label("ACKS-MONSTERS.generator.open") }));
    await pickFrom(win.locator('select[name="source"]'), copy.uuid);
    await pickFrom(win.locator('select[name="variant"]'), variant);
    await win.locator('select[name="context"]').selectOption("wilderness");
    await win.locator('select[name="state"]').selectOption("lair");

    // Every part that comes by a chance is made to come always; the guard beast's link names the creature.
    const recipe = await opens(win.locator('[data-action="recipe"]'));
    const lair = recipe.locator('[data-action="state"][data-state="lair"]');
    await lair.click();
    await expect(lair).toHaveAttribute("aria-selected", "true");
    const chanced = (optionOf(await whole(judge, copy.uuid), people).flags?.["acks-extras"]?.extras?.encounter?.recipe ?? []).filter((part) => typeof part.chance === "number");
    for (const { key } of chanced) {
      const row = recipe.locator(`li[data-key="${key}"]`);
      if ((await row.count()) === 0) continue;
      await row.locator('[data-action="editPart"]').click();
      await row.locator('[name="chance"]').fill("");
      await row.locator('[name="chance"]').blur();
      await expect(row.locator('[name="chance"]')).toHaveValue("");
      await row.locator('[data-action="donePart"]').click();
    }
    await shut(recipe);

    const before = new Set((await world(judge)).map(({ uuid }) => uuid));
    const made = async () => (await world(judge)).filter(({ uuid }) => !before.has(uuid));
    try {
      await win.locator('[data-action="generate"]').click();
      await expect(win, "a roll that worked closes the generator").toHaveCount(0, { timeout: 180_000 });
      const stacks = (await Promise.all((await made()).map(({ uuid }) => whole(judge, uuid)))).flatMap((one) => one.system.stacks ?? []);
      expect(stacks.length, "the village has companies").toBeGreaterThan(3);
      const parts = optionOf(await whole(judge, copy.uuid), people).flags?.["acks-extras"]?.extras?.encounter?.recipe ?? [];
      const others = new Set(parts.filter(({ role, key }) => role !== "body" && !key.startsWith("size-")).map(({ key }) => key));
      const size = (/** @type {Stack[]} */ some) => some.reduce((n, stack) => n + stack.size.current, 0);
      const fighters = size(stacks.filter(({ gen }) => gen?.part && !others.has(gen.part) && !gen.part.startsWith("trait-")));
      const shares = parts.filter(({ count, role }) => role !== "body" && count?.ratioOf && typeof count.percent === "number");
      expect(shares.length, "the recipe says what share does not fight").toBeGreaterThan(0);
      for (const { key, count } of shares) {
        const own = stacks.filter(({ gen }) => gen?.part === key);
        const want = (fighters * (count?.percent ?? 0)) / 100;
        expect.soft(Math.abs(size(own) - want), `${key}: ${String(size(own))} beside ${String(fighters)} who fight`).toBeLessThanOrEqual(Math.max(1, own.length));
      }
      for (const stack of stacks) expect.soft(stack.template.snapshot ?? stack.template.label, "no company is left blank").toBeTruthy();
      if (people === "Orc") expect(stacks.map(({ template }) => template.label), "its guard beasts are the creature itself").toContain(GUARD);

      // The village's own window is open on its chart, whose first card is in view with no scrolling sideways.
      const chart = judge.locator("[data-org-host][data-org-root]").last();
      await expect(chart.locator('[role="tree"] > li > div').first()).toBeInViewport({ ratio: 0.5 });
      await chart.screenshot({ path: test.info().outputPath(`village-${people.toLowerCase()}.png`) });
      const posted = (await sidebarTab(judge, "chat")).locator("[data-message-id]").filter({ hasText: label("ACKS-MONSTERS.organisation.card.title", { name: (await whole(judge, copy.uuid)).name }) }).last();
      await posted.screenshot({ path: test.info().outputPath(`village-told-${people.toLowerCase()}.png`) });
      await sidebarTab(judge, "actors");
    } finally {
      for (const row of await made()) await ledger.track(row.uuid, "Actor");
    }

    // Reset all puts the import's chances back.
    const again = await opens(directory.getByRole("button", { name: label("ACKS-MONSTERS.generator.open") }));
    await pickFrom(again.locator('select[name="source"]'), copy.uuid);
    await pickFrom(again.locator('select[name="variant"]'), variant);
    const back = await opens(again.locator('[data-action="recipe"]'));
    await back.locator('[data-action="resetAll"]').click();
    await expect.poll(async () => (optionOf(await whole(judge, copy.uuid), people).flags?.["acks-extras"]?.extras?.encounter?.recipe ?? []).filter((part) => typeof part.chance === "number").length).toBe(chanced.length);
    await shut(back);
    await shut(again);
  });
}

test("a leader and an idler are met with no number of their own, and an idler strikes only once it is armed @corpus", NEW, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const copy = await copyOf(judge, ledger, FAMILY);
  const family = await whole(judge, copy.uuid);
  const variant = optionOf(family, "Orc").key;
  const sheet = await openSheet(judge, copy.uuid);
  const before = new Set((await world(judge)).map(({ uuid }) => uuid));
  for (const role of ["standard", "subChieftain", "chieftain", "shaman", ...IDLE]) {
    await sheet.locator('select[data-axis="variant"]').selectOption(variant);
    await sheet.locator('select[data-axis="role"]').selectOption(role);
    await sheet.locator('[data-action="generate"]').click();
    await expect.poll(async () => (await world(judge)).filter(({ uuid }) => !before.has(uuid)).length).toBe(1);
    const one = (await world(judge)).find(({ uuid }) => !before.has(uuid));
    const uuid = one?.uuid ?? "";
    await ledger.track(uuid, "Actor");
    before.add(uuid);
    const id = uuid.split(".").at(-1) ?? "";
    const small = await openSheet(judge, uuid);
    const strikes = small.locator("[data-attack-key]");
    if (role === "subChieftain") await expect(small, "its Hit Dice keep their plus").toContainText(/\d\s*\+\s*\d/u);
    if (IDLE.includes(role)) await expect(strikes, `a ${role} of the orcs`).toHaveCount(role === "whelp" ? 0 : 1);
    await small.locator('[data-action="fcOpenFull"]').last().click();
    const win = judge.locator(`[id*="${id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="ecology"]') });
    await tab(win, "ecology");
    const [chance, met] = [win.locator('[name$=".encounter.lairChance"]'), win.locator('[name*=".encounter."][name$=".number"]')];
    await expect(chance).toBeVisible();
    let numbers = "";
    for (const field of await met.all()) numbers += await field.inputValue();
    if (role === "standard") {
      await expect(chance).not.toHaveValue("");
      expect(numbers, "an ordinary one is met in numbers").not.toBe("");
    } else if (role !== "subChieftain") {
      await expect(chance, `a ${role} has no lair chance`).toHaveValue("");
      expect(numbers, `a ${role} is met in no number of its own`).toBe("");
    }
    if (role === "whelp") {
      await ledger.create("Item", { name: "Cudgel", type: "weapon", system: { damage: { base: { formula: "1d4" } }, melee: true } }, { parent: uuid });
      await shut(win);
      const armed = await openSheet(judge, uuid);
      await expect(armed.locator("[data-attack-key]"), "a weapon gives it its throw").toHaveCount(1);
      await shut(armed);
    } else {
      await shut(win);
      // The new creature's card stands over the template's window.
      await shut(small);
    }
  }
  await shut(sheet);
});

test("a creature's Treasure row opens a pot for a Judge and reads plainly to a player @corpus", NEW, async ({ judge, player, ledger }) => {
  /** @type {unknown} */
  const listed = await actorRows(judge, "monster", ["system.details.treasure.type"]);
  const kept = /** @type {{ uuid: string, at: Record<string, string | null> }[]} */ (listed).find(({ at }) => /^[A-R]$/u.test(at["system.details.treasure.type"] ?? ""));
  if (!kept) blocked("needs import: a creature with a treasure type");
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(judge, kept?.uuid ?? ""));
  const { _id, folder, ...data } = /** @type {{ system: { details: { treasure: { type: string, table?: string } } } } & Record<string, unknown>} */ (parsed);
  const { type } = data.system.details.treasure;
  data.system.details.treasure = { ...data.system.details.treasure, table: "" };
  const beast = await ledger.create("Actor", { ...data, name: `Treasure keeper ${tagOf()}`, ownership: { default: 2 } });
  const line = { judge: label("ACKS-MONSTERS.statblock.row.treasureDeals", { type }), player: label("ACKS-MONSTERS.statblock.row.treasureType", { type }) };
  for (const [seat, says] of /** @type {const} */ ([[player, line.player], [judge, line.judge]])) {
    const small = await openSheet(seat, beast.uuid);
    await small.locator('[data-action="fcOpenFull"]').last().click();
    const win = seat.locator(`[id*="${beast.id}"]`).filter({ has: seat.locator('[data-action="tab"][data-tab="ecology"]') });
    await tab(win, "field");
    const row = win.locator('[data-roll="treasure"]').first();
    await expect(win.getByText(says)).toBeVisible();
    if (seat === judge) {
      await row.click();
      const pot = judge.locator('[id^="PotSheet-Cards-"]');
      await expect(pot).toBeVisible();
      await ledger.track(`Cards.${(await pot.getAttribute("id"))?.split("-").at(-1) ?? ""}`, "Cards");
      await shut(pot);
    }
    await shut(win);
  }
});

test("a creature found among a family's variants is itself in a room and in an incursion @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const place = await ledger.create("Actor", { name: `Variant den ${tag}`, type: "acks-extras.location" });
  const home = await openSheet(judge, place.uuid);
  await tab(home, "rooms");
  await home.locator('[data-action="roomAdd"]').click();
  const room = home.locator("[data-room-id]");
  await room.locator('[data-room-field="kind"]').selectOption("monster");
  const pick = async (/** @type {Locator} */ scope, /** @type {string} */ name) => {
    const list = await opens(scope.locator('[data-action="socketList"]'));
    const row = choiceNamed(list, name).first();
    if ((await list.getByRole("radio", { name }).count()) === 0) blocked("needs import: the Monstrous Manual's monsters and templates");
    await expect(row, `a row bears the whole name ${name}`).toBeAttached();
    await row.check();
    await list.locator('[data-action="ok"]').click();
    await expect(list).toHaveCount(0);
  };
  await pick(room, GUARD);
  await expect(room.getByText(GUARD).first()).toBeVisible();
  await expect(room.locator('[data-room-field="xp"]'), "its experience is known").not.toHaveValue("");
  await shut(home);

  const domain = await ledger.create("Actor", { name: `Variant march ${tag}`, type: "acks-extras.domain" });
  const march = await openSheet(judge, domain.uuid);
  await tab(march, "monsters");
  await march.locator('[data-action="rowAdd"][data-array="encounters"]').click();
  const group = march.locator('[name="system.encounters.0.id"]');
  await expect(group).toHaveCount(1);
  await pick(march.locator('[data-tab="monsters"]'), "Orc");
  await march.locator('[data-action="incursionRead"]').click();
  for (const field of ["alignment", "br", "count"]) await expect(march.locator(`[name="system.encounters.0.${field}"]`), `${field} is filled in`).not.toHaveValue("");
  await shut(march);
});
