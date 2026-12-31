// @ts-check
/**
 * One party through several adventures in one world: it hires in the first town until it is six, plays each adventure as
 * `adventure.mjs` plays it, and after each part deals the experience, sells what it brought back, divides the coin, rests, eats and
 * buys again. Between two adventures it walks the road on the region's map, a day at a time.
 *
 * The world is never cleared, so that each test goes on where the last one ended. What was done stands on the party itself, so that a world saved
 * after any part and put back goes on from there, and a world with no such party begins with one of its own.
 */
import { blocked } from "./env.mjs";
import * as helpers from "./helpers.mjs";
import { drawnAnew, imported, messages, played, Playthrough, readMaps, standing } from "./adventure.mjs";
import { expect, test } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {Parameters<typeof played>[0]} Seats */
/** @typedef {Parameters<typeof played>[1]} Adventure */
/** @typedef {Parameters<typeof played>[2]} Part */
/** @typedef {NonNullable<NonNullable<Parameters<typeof played>[3]>["trip"]>} Trip */
/** @typedef {{ provisionOf: (item: unknown) => { kind: string, perUnit: number | null, days: number | null } | null }} Provisions */
/** @typedef {{ lightTypeOf: (item: unknown) => string | null }} Lights */
/** @typedef {{ done: string[], spoken: string[], members: string[], hired: string[] }} Told  What the party's own record says of the journey so far; members and hirelings by uuid. */
/** @typedef {{ uuid: string, id: string, name: string, hp: number, max: number, food: number, water: number, torches: number, coin: number, goods: { id: string, name: string }[] }} Pack  What a member has: days of food and water, torches, copper, and everything else by item. */
/** @typedef {{ uuid: string, type: string, name: string, pack: string | null, system: { quantity: number }, items: { contents: Held[] }, toObject: () => { flags?: Record<string, Record<string, unknown>> }, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, getFlag: (scope: string, key: string) => unknown, x: number, y: number, actor: Held | null, id: string, _source: { x: number, y: number } }} Held */
/** @typedef {{ game: { actors: { contents: Held[], get: (id: string) => Held | undefined }, scenes: { get: (id: string) => { grid: { size: number }, tokens: { contents: Held[] } } | undefined }, settings: { get: (scope: string, key: string) => Record<string, { lights?: { type: string, remaining?: number }[], travel?: { dayCount?: number, day?: { miles?: number, offered?: boolean } } }> } }, fromUuid: (uuid: string) => Promise<Held>, fromUuidSync: (uuid: string) => Held | null }} Table */

/**
 * @typedef {object} Helpers
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(field: Locator, want: string | { label: string } | { index: number }) => Promise<unknown>} pickFrom
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(sheet: Locator, mode: string) => Promise<void>} travelMode
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<unknown>} quiet
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{ uuid: string, pack: string | null, at: Record<string, unknown> }[]>} actorRows
 */
const { label, openSheet, tab, opens, shut, viewScene, pickFrom, fillSocket, travelMode, advanceDay, rig, quiet, actorRows, putSetting } = /** @type {Helpers} */ (/** @type {unknown} */ (helpers));

/** How many the party is, and with how many of its own it sets out. */
const [COMPANY, FOUNDERS] = [6, 3];
/** The uniform that lands every die on its best face. */
const BEST = 0;
/** Days of food and torches each member sets out with. */
const [LARDER, TORCHES] = [7, 2];
/** How many weeks a search is given, and days a rest. */
const [WEEKS, REST] = [4, 14];
/** More days than any road here takes. */
const ROAD_DAYS = 60;
const COPPER_IN_GOLD = 100;
const COOKBOOK = "flags.acks-extras.cookbook";
const PERSON = /\.npc\d+$/u;
const said = (/** @type {unknown} */ error) => (error instanceof Error ? error.message : String(error)).split("\n").slice(0, 6).join(" ");

/** @type {(page: Page) => Promise<(Doc & { told: Told }) | null>} The party on its journey, and what its record says. */
const journeyer = (page) => page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const party = game.actors.contents.find((actor) => actor.type === "acks-extras.party" && actor.getFlag("world", "journey"));
  return party ? { id: party.id, uuid: party.uuid, name: party.name, told: /** @type {Told} */ (party.getFlag("world", "journey")) } : null;
});

/** @type {(page: Page, uuid: string, told: Told) => Promise<unknown>} Write the journey so far on the party. */
const tell = (page, uuid, told) => page.evaluate(async ([party, record]) => {
  const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  await (await fromUuid(party)).setFlag("world", "journey", record);
}, /** @type {const} */ ([uuid, told]));

/** @type {(page: Page, uuids: string[]) => Promise<Pack[]>} What these members have, food, water and light as the module itself reads them. */
const packsOf = (page, uuids) => page.evaluate(async (list) => {
  const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const { provisionOf } = /** @type {Provisions} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/formation/provisions.mjs")));
  const { lightTypeOf } = /** @type {Lights} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/light.mjs")));
  /** @type {Pack[]} */
  const out = [];
  for (const uuid of list) {
    const actor = await fromUuid(uuid);
    const { hp } = /** @type {{ hp: { value: number, max: number } }} */ (/** @type {unknown} */ (actor.system));
    const pack = { uuid, id: actor.id, name: actor.name, hp: hp.value, max: hp.max, food: 0, water: 0, torches: 0, coin: 0, goods: /** @type {{ id: string, name: string }[]} */ ([]) };
    for (const item of actor.items.contents) {
      const held = provisionOf(item);
      if (item.type === "money") pack.coin += item.system.quantity * /** @type {{ coppervalue: number }} */ (/** @type {unknown} */ (item.system)).coppervalue;
      else if (held?.kind === "food") pack.food += held.days ?? 0;
      else if (held?.kind === "water") pack.water += held.days ?? 0;
      else if (lightTypeOf(item) === "torch") pack.torches += item.system.quantity;
      else if (["item", "weapon", "armor"].includes(item.type)) pack.goods.push({ id: item.id, name: item.name });
    }
    out.push(pack);
  }
  return out;
}, uuids);

/** @type {(page: Page, partyUuid: string) => Promise<{ days: number, miles: number, asked: boolean, lights: (number | null)[] }>} The days the party has closed, the miles of this one, whether its end was offered, and the turns its lights have left. */
const roadOf = (page, partyUuid) => page.evaluate((uuid) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const { travel, lights = [] } = game.settings.get("acks-extras", "formations")[String(fromUuidSync(uuid)?.getFlag("acks-extras", "formationId"))] ?? {};
  return { days: travel?.dayCount ?? 0, miles: travel?.day?.miles ?? 0, asked: travel?.day?.offered === true, lights: lights.map(({ remaining }) => remaining ?? null) };
}, partyUuid);

/** @type {(page: Page, cids: string[]) => Promise<{ uuid: string, pack: string | null } | undefined>} The place that answers to one of these cookbook ids, the world's own before a shelf's. */
async function placeOf(page, cids) {
  const rows = await actorRows(page, "acks-extras.location", [`${COOKBOOK}.id`, `${COOKBOOK}.merged`]);
  return rows.filter(({ at }) => [at[`${COOKBOOK}.id`], at[`${COOKBOOK}.merged`]].flat().some((cid) => cids.includes(String(cid)))).toSorted((a, b) => Number(a.pack !== null) - Number(b.pack !== null))[0];
}

/** @type {(page: Page, scene: string) => Promise<{ cids: string[], uuid: string, name: string, x: number, y: number, words: string }[]>} The places pinned on a map: every cookbook id each answers to, where its pin stands, and its words. */
const pinsOn = (page, scene) => page.evaluate((id) => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return (game.scenes.get(id)?.tokens.contents ?? []).flatMap(({ actor, _source: { x, y } }) => {
    if (actor?.type !== "acks-extras.location") return [];
    const { id: own = "", merged = [] } = /** @type {{ id?: string, merged?: string[] }} */ (actor.toObject().flags?.["acks-extras"]?.["cookbook"] ?? {});
    return [{ cids: [own, ...merged], uuid: actor.uuid, name: actor.name, x, y, words: /** @type {{ notes?: string }} */ (/** @type {unknown} */ (actor.system)).notes ?? "" }];
  });
}, scene);

/** A journey under way: the party's record, and what it does in town and on the road. */
class Journey {
  /** @type {Told} */
  told = { done: [], spoken: [], members: [], hired: [] };
  /** @type {Map<string, Set<string>>} What each member owned as the part began, by item. */
  #owned = new Map();
  /** @type {{ name: string, gp: number }[]} What the last sale brought, thing by thing. */
  #sales = [];

  /**
   * @param {Page} page the Judge's
   * @param {string[]} home the cookbook ids the town of this leg answers to
   */
  constructor(page, home) {
    this.page = page;
    this.home = home;
  }

  /** The town of this leg, taken off its shelf where the world has it not. */
  async town() {
    const place = await placeOf(this.page, this.home);
    if (!place) return blocked(`the town ${String(this.home[0])} is in no world and on no shelf`);
    if (!place.pack) return place.uuid;
    const [made] = await imported(this.page, [place.uuid]);
    return made?.uuid ?? "";
  }

  /** Do one thing of a day in town; a fault in it is kept, and the day goes on. */
  async #try(/** @type {Playthrough} */ walk, /** @type {string} */ at, /** @type {() => Promise<unknown>} */ act) {
    await walk.part(`${String(this.home[0])}, ${at}`, act);
    await walk.shutAll();
  }

  /** @returns {Promise<Pack[]>} */
  packs() {
    return packsOf(this.page, this.told.members);
  }

  /** Bring the party of the journey, or make one from these characters. */
  async gather(/** @type {Playthrough} */ walk, /** @type {string[]} */ cast) {
    const going = await journeyer(this.page);
    if (going) {
      this.told = going.told;
      walk.party = { id: going.id, uuid: going.uuid, name: going.name };
      walk.spoken = new Set(going.told.spoken);
      this.lead(walk, await this.packs());
    } else {
      await walk.gather(cast.slice(0, FOUNDERS));
      this.told.members = walk.members.map(({ uuid }) => uuid);
      await this.write(walk);
      await this.#try(walk, "hiring", () => this.hire(walk));
      await this.#try(walk, "supplies", () => this.stock(walk));
    }
    this.#owned = new Map((await this.packs()).map(({ uuid, goods }) => [uuid, new Set(goods.map(({ id }) => id))]));
    walk.tally("company", walk.members.length);
  }

  /** Who of the party goes on: those who live. */
  lead(/** @type {Playthrough} */ walk, /** @type {Pack[]} */ packs) {
    const fallen = packs.filter(({ hp }) => hp <= 0);
    walk.left.push(...fallen.map(({ name }) => `${name} fell and goes no further`));
    walk.members = packs.filter(({ hp }) => hp > 0).map(({ id, uuid, name }) => ({ id, uuid, name }));
    this.told.members = walk.members.map(({ uuid }) => uuid);
  }

  write(/** @type {Playthrough} */ walk) {
    this.told.spoken = [...walk.spoken];
    return tell(this.page, walk.party.uuid, this.told);
  }

  played(/** @type {string} */ at) {
    return this.told.done.includes(at);
  }

  async mark(/** @type {Playthrough} */ walk, /** @type {string} */ at) {
    this.told.done.push(at);
    await this.write(walk);
  }

  /** After a part: the coin is made, divided and spent; and after the last one, whatever was never reached is named. */
  async close(/** @type {Playthrough} */ walk, /** @type {Parameters<Trip["close"]>[1]} */ { steps, people }) {
    await walk.shutAll();
    if (walk.earned) {
      await this.#try(walk, "the shares of experience", () => {
        this.checkShares(walk);
        return Promise.resolve();
      });
    }
    await this.#try(walk, "the sale", () => this.sell(walk));
    if (walk.pots.size > 0) await this.#try(walk, "the division", () => this.divide(walk));
    await this.#try(walk, "a light", () => this.burn(walk));
    await this.#try(walk, "the rest", () => this.rest(walk));
    this.lead(walk, await this.packs());
    if (walk.members.length < COMPANY) await this.#try(walk, "hiring", () => this.hire(walk));
    await this.#try(walk, "supplies", () => this.stock(walk));
    await this.write(walk);
    const { part, of } = walk.stretch.part ?? { part: 0, of: 0 };
    if (part !== of || walk.steps.partly) return;
    walk.wrong.push(...steps.filter(({ at }) => !this.played(at)).map(({ at }) => `${at}: never reached`));
    walk.wrong.push(...people.filter((cid) => PERSON.test(cid) && !walk.spoken.has(cid)).map((cid) => `${cid}: never talked to`));
  }

  /** The hirelings' weight in the last deal against the party's own: each founder one, and each henchman half of that. */
  checkShares(/** @type {Playthrough} */ walk) {
    const weigh = (/** @type {boolean} */ hired) => walk.shares.filter(({ uuid }) => this.told.hired.includes(uuid) === hired).map(({ share }) => share);
    const [own, theirs] = [weigh(false), weigh(true)];
    expect(walk.shares.length, "members with a share").toBe(this.told.members.length);
    expect(new Set(own).size, "different shares among the founders").toBe(1);
    expect([...new Set(theirs)], "a henchman's share").toEqual(theirs.length > 0 ? [(own[0] ?? 0) / 2] : []);
  }

  /** Look for henchmen on the town's boards, let the weeks pass, and make offers until the party is whole. */
  async hire(/** @type {Playthrough} */ walk) {
    const { page } = this;
    const town = await this.town();
    const [employer] = (await this.packs()).filter(({ uuid }) => !this.told.hired.includes(uuid)).toSorted((a, b) => b.coin - a.coin);
    if (!employer) throw new Error("none of the founders lives to hire anybody");
    let sheet = await openSheet(page, town);
    await tab(sheet, "recruitment");
    const name = `Board of ${walk.party.name}`;
    const known = sheet.locator('[data-action="openBoard"]').filter({ hasText: name });
    let board;
    if ((await known.count()) > 0) board = await opens(known.first());
    else {
      const asks = await opens(sheet.locator('[data-action="addBoard"]'));
      await asks.locator('[name="name"]').fill(name);
      await asks.getByRole("button", { name: label("ACKS-HENCHMEN.board.open") }).click();
      board = page.locator(".application").filter({ has: page.locator('.tab[data-tab="wanted"] [data-bucket="hirer"]') });
      await expect(board).toBeVisible();
    }
    await tab(board, "wanted");
    await fillSocket(board.locator('[data-bucket="hirer"]'), employer.uuid);
    await expect(board.locator('[data-bucket="hirer"]')).toContainText(employer.name);
    await tab(board, "henchmen");
    const search = board.locator('.tab[data-tab="henchmen"] [data-action="pressSearch"]').first();
    if ((await search.getAttribute("aria-pressed")) !== "true") await search.click();
    await expect(search).toHaveAttribute("aria-pressed", "true");
    await shut(board);
    for (let week = 0; week < WEEKS && this.told.members.length < COMPANY; week++) {
      sheet = await openSheet(page, town);
      await tab(sheet, "recruitment");
      await sheet.locator('[data-action="catchUp"]').click();
      await quiet(page);
      await tab(sheet, "henchmen");
      const offers = sheet.locator('.tab[data-tab="henchmen"] [data-action="recruit"]:not([aria-disabled])');
      for (let left = await offers.count(); left > 0 && this.told.members.length < COMPANY; left--) await this.recruit(walk, sheet, employer);
      if (this.told.members.length < COMPANY) for (let day = 0; day < 7; day++) await advanceDay(page);
    }
    expect(this.told.members.length, "the party after the hiring").toBe(COMPANY);
  }

  /** Make the first henchman for hire an offer, and take them into the party once they accept. */
  async recruit(/** @type {Playthrough} */ walk, /** @type {Locator} */ sheet, /** @type {Pack} */ employer) {
    const { page } = this;
    const people = () => page.evaluate(() => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).game.actors.contents.filter(({ type }) => type === "character").map(({ id, uuid, name }) => ({ id, uuid, name })));
    const before = new Set((await people()).map(({ uuid }) => uuid));
    await tab(sheet, "henchmen");
    await sheet.locator('.tab[data-tab="henchmen"] [data-action="recruit"]:not([aria-disabled])').first().click();
    const who = page.locator("dialog").filter({ has: page.locator('select[name="employerId"]') });
    await expect(who).toBeVisible();
    await pickFrom(who.locator('select[name="employerId"]'), { label: employer.name });
    await who.locator('[data-action="ok"]').click();
    const offer = page.locator(".application").filter({ has: page.locator('[name="finalTotal"]') });
    await expect(offer).toBeVisible();
    await rig(page, BEST);
    await offer.locator('[data-action="roll"]').click();
    const came = async () => (await people()).filter(({ uuid }) => !before.has(uuid));
    await expect.poll(async () => (await came()).length, { message: "the henchman enters service", timeout: 30_000 }).toBe(1);
    await expect(offer).toHaveCount(0);
    await walk.trueDice();
    const hired = await came();
    await walk.enrol(hired);
    walk.members.push(...hired);
    this.told.members.push(...hired.map(({ uuid }) => uuid));
    this.told.hired.push(...hired.map(({ uuid }) => uuid));
    await this.write(walk);
    walk.tally("hired");
    await openSheet(page, await this.town());
  }

  /** The town's sheet on a page of its trade, with this member at the counter. */
  async counter(/** @type {string} */ town, /** @type {Pack} */ member, /** @type {"trade" | "sales"} */ page) {
    const sheet = await openSheet(this.page, town);
    await tab(sheet, "trade");
    const trader = sheet.locator("select[data-trade-trader]").first();
    if ((await trader.count()) > 0 && (await trader.inputValue()) !== member.uuid) await pickFrom(trader, member.uuid);
    await tab(sheet, page);
    return sheet;
  }

  /** Sell everything a member has come by since the part began, at the price the town names, and see each price arrive in the seller's purse. */
  async sell(/** @type {Playthrough} */ walk) {
    const { page } = this;
    const town = await this.town();
    let [made, kept] = [0, 0];
    this.#sales = [];
    for (const member of await this.packs()) {
      const own = this.#owned.get(member.uuid) ?? new Set(member.goods.map(({ id }) => id));
      const loot = member.goods.filter(({ id }) => !own.has(id));
      if (loot.length === 0) continue;
      const sheet = await this.counter(town, member, "sales");
      for (const { id, name } of loot) {
        const row = sheet.locator(`[data-action="openSell"][data-item-id="${id}"]`);
        if ((await row.count()) === 0) {
          walk.left.push(`${member.name} keeps ${name}: the town names no price for it`);
          kept++;
          continue;
        }
        const win = await opens(row);
        const found = win.locator('input[name="found"]');
        if ((await found.count()) > 0) await found.check();
        const count = win.locator('input[name="qty"]:not([type="hidden"])');
        const many = (await count.count()) > 0 ? Number(await count.getAttribute("max")) : 1;
        if (many > 1) await count.fill(String(many));
        const price = Number(await win.locator('input[name="unitGp"]').inputValue());
        const purse = async () => (await packsOf(page, [member.uuid]))[0]?.coin ?? 0;
        const before = await purse();
        await win.locator('footer button[type="submit"]').click();
        try {
          await expect.poll(purse, { message: "the price is in the seller's purse" }).toBe(before + Math.round(price * many * COPPER_IN_GOLD));
          this.#sales.push({ name, gp: price * many });
          made += (await purse()) - before;
        } catch (error) {
          await walk.steps.noted(`${name}, sold by ${member.name} for ${String(price)} each: ${said(error)}`);
        }
        await expect(win).toHaveCount(0);
      }
    }
    walk.tally("sold", this.#sales.length);
    walk.tally("soldFor", Math.round(made / COPPER_IN_GOLD));
    walk.tally("unsold", kept);
  }

  /** Count each thing of the open pot for what it was sold for, and leave what nobody bought to whoever carries it. */
  async price(/** @type {Locator} */ win) {
    const sales = [...this.#sales];
    const lots = await win.locator('tr:has(input[data-field="count"])').evaluateAll((rows) => rows.map((row) => ({
      key: row.querySelector('input[data-field="count"]')?.getAttribute("data-key") ?? "",
      name: row.querySelector("th")?.textContent.trim() ?? "",
      coin: !row.querySelector('input[data-field="worth"]'),
    })));
    for (const { key, name } of lots.filter(({ coin }) => !coin)) {
      const at = sales.findIndex((sale) => sale.name === name);
      const [sale] = at === -1 ? [] : sales.splice(at, 1);
      const count = win.locator(`input[data-field="count"][data-key="${key}"]`);
      if (!sale) {
        await count.click();
        await expect(count).not.toBeChecked();
        continue;
      }
      const worth = win.locator(`input[data-field="worth"][data-key="${key}"]`);
      await worth.fill(String(sale.gp));
      await worth.press("Tab");
      await expect(worth).toHaveValue(String(sale.gp));
    }
  }

  /** Divide each pot the finds were dealt from in the Rewards window: every member's purse changes by what its row says, and no coin is made or lost. */
  async divide(/** @type {Playthrough} */ walk) {
    const { page } = this;
    const sheet = await openSheet(page, walk.party.uuid);
    const win = await opens(sheet.locator('[data-action="dealXp"]').first());
    for (const pot of walk.pots) {
      await tab(win, "treasure");
      const pots = win.locator('select[data-field="pot"]');
      const id = pot.split(".").at(-1) ?? "";
      if ((await pots.inputValue()) !== id) await drawnAnew(pots, () => pickFrom(pots, id));
      await this.price(win);
      await tab(win, "shares");
      const rows = await win.locator('tr:has(input[data-field="share"])').evaluateAll((all) => all.map((row) => ({
        id: row.querySelector('input[data-field="share"]')?.getAttribute("data-key") ?? "",
        share: Number(/** @type {HTMLInputElement | null} */ (row.querySelector('input[data-field="share"]'))?.value),
        net: [...row.querySelectorAll("td.num")].at(-1)?.textContent.trim() ?? "",
      })));
      const packs = await this.packs();
      const due = rows.map(({ id: member, net }) => {
        const [sum = "0"] = /\d[\d,]*(?:\.\d+)?/u.exec(net) ?? [];
        return /** @type {const} */ ([member, Math.round(Number(sum.replaceAll(",", "")) * COPPER_IN_GOLD) * (net === label("ACKS-FORMATION.rewards.pays", { gp: sum }) ? -1 : 1)]);
      });
      const weights = (/** @type {boolean} */ hired) => new Set(rows.filter(({ id: member }) => this.told.hired.includes(`Actor.${member}`) === hired).map(({ share }) => share));
      expect(weights(false).size, "different shares among the founders").toBe(1);
      expect(Math.max(0, ...weights(true)), "a henchman's share is no more than a founder's").toBeLessThanOrEqual(Math.max(...weights(false)));
      const press = win.locator('[data-action="divideTreasure"]');
      if (due.every(([, cp]) => cp === 0)) {
        walk.left.push(`${pot}: nobody owes anybody anything`);
        continue;
      }
      if (!(await press.isEnabled())) {
        await walk.steps.noted(`${pot}: cannot be divided: ${(await win.locator('.tab[data-tab="shares"] .acks-extras-rewards-why').textContent())?.trim() ?? ""}`);
        continue;
      }
      await press.click();
      const change = async () => {
        const now = await this.packs();
        return due.map(([member]) => [member, (now.find((one) => one.id === member)?.coin ?? 0) - (packs.find((one) => one.id === member)?.coin ?? 0)]);
      };
      await expect.poll(change, { message: "each member's purse changes by what its row says" }).toEqual(due);
      const [total, was] = [await this.packs(), packs].map((all) => all.reduce((n, { coin }) => n + coin, 0));
      expect(total, "the party's coin together, before and after").toBe(was);
      walk.tally("divided");
    }
    await shut(win);
  }

  /** Light a torch from a member's pack and let a turn go by: the pack has one less, and the flame has less to burn. */
  async burn(/** @type {Playthrough} */ walk) {
    const { page } = this;
    const bearer = (await this.packs()).find(({ torches }) => torches > 0);
    if (!bearer) {
      walk.left.push("nobody carried a torch, so none was lit");
      return;
    }
    const sheet = await openSheet(page, walk.party.uuid);
    await tab(sheet, "kit");
    const { lights } = await roadOf(page, walk.party.uuid);
    await sheet.locator('[data-pick="lightType"]').selectOption("torch");
    await sheet.locator('[data-pick="lightBearer"]').selectOption(bearer.id);
    await sheet.locator('[data-action="addLight"]').click();
    await expect.poll(async () => (await roadOf(page, walk.party.uuid)).lights.length, { message: "the torch burns" }).toBe(lights.length + 1);
    await expect.poll(async () => (await packsOf(page, [bearer.uuid]))[0]?.torches, { message: "torches left in the pack" }).toBe(bearer.torches - 1);
    const flame = async () => (await roadOf(page, walk.party.uuid)).lights.at(-1) ?? 0;
    const full = await flame();
    await sheet.locator('[data-action="advanceTurn"]:visible').first().click();
    await expect.poll(flame, { message: "turns the torch has left" }).toBeLessThan(full);
    await sheet.locator('[data-action="removeLight"]').last().click();
    await expect.poll(async () => (await roadOf(page, walk.party.uuid)).lights.length).toBe(lights.length);
  }

  /** Close a day from the party's sheet with no water at hand, and see everybody's food and water go down. */
  async endDay(/** @type {Playthrough} */ walk, /** @type {() => Promise<unknown>} */ press) {
    const { page } = this;
    const before = await this.packs();
    const { days } = await roadOf(page, walk.party.uuid);
    // The Judge has the table asked nothing on the road, where the days are many.
    const asks = await putSetting(page, "acks-extras", "automateTableTime", false);
    try {
      await press();
      await expect.poll(async () => (await roadOf(page, walk.party.uuid)).days, { message: "the day is closed", timeout: 30_000 }).toBeGreaterThan(days);
    } finally {
      await putSetting(page, "acks-extras", "automateTableTime", asks);
    }
    await quiet(page);
    const after = await this.packs();
    const sum = (/** @type {Pack[]} */ all, /** @type {"food" | "water"} */ kind) => all.reduce((n, pack) => n + pack[kind], 0);
    for (const kind of /** @type {const} */ (["food", "water"])) {
      const had = sum(before, kind);
      if (had === 0) await walk.steps.noted(`day ${String(days + 1)}: the party had no ${kind} left`);
      else expect(sum(after, kind), `days of ${kind} left`).toBeLessThan(had);
    }
    walk.tally("days");
  }

  /** Fill the skins where there is water. */
  async refill(/** @type {Playthrough} */ walk) {
    const sheet = await openSheet(this.page, walk.party.uuid);
    await travelMode(sheet, "journey");
    await tab(sheet, "day");
    const water = sheet.locator('[name="travel.camp.water"]');
    await water.check();
    await tab(sheet, "stores");
    const had = (await this.packs()).reduce((n, pack) => n + pack.water, 0);
    await sheet.locator('[data-action="refillVessels"]').click();
    await expect.poll(async () => (await this.packs()).reduce((n, pack) => n + pack.water, 0), { message: "days of water in the skins" }).toBeGreaterThanOrEqual(had);
    await quiet(this.page);
    await tab(sheet, "day");
    await water.uncheck();
    return sheet;
  }

  /** Rest in camp until everybody is whole, one day at least. */
  async rest(/** @type {Playthrough} */ walk) {
    const { page } = this;
    let hurt = true;
    for (let day = 0; hurt && day < REST; day++) {
      const sheet = await this.refill(walk);
      const camp = sheet.locator('[data-action="dayKind"][data-kind="camp"]');
      if ((await camp.getAttribute("aria-pressed")) !== "true") await camp.click();
      await this.endDay(walk, async () => {
        await tab(sheet, "mode");
        await sheet.locator('[data-action="travelEndDay"]:visible').first().click();
      });
      if ((await this.packs()).some(({ food }) => food < 1)) await this.stock(walk);
      hurt = (await this.packs()).some(({ hp, max }) => hp > 0 && hp < max);
    }
    if (hurt) walk.left.push(`somebody was still hurt after ${String(REST)} days of rest`);
    await openSheet(page, walk.party.uuid);
  }

  /** Buy food, torches and skins in the town, each member their own, up to what a member sets out with, and fill the skins. */
  async stock(/** @type {Playthrough} */ walk) {
    const town = await this.town();
    for (const member of await this.packs()) {
      const sheet = await this.counter(town, member, "trade");
      if (member.food < LARDER) await this.buy(walk, sheet, member, "food", LARDER - member.food);
      if (member.torches < TORCHES) await this.buy(walk, sheet, member, "torches", TORCHES - member.torches);
      if (member.water === 0 && !(await this.hasSkin(member.uuid))) await this.buy(walk, sheet, member, "water", 1);
    }
    await this.refill(walk);
  }

  /** @type {(uuid: string) => Promise<boolean>} Whether a member carries something to hold water, full or not. */
  hasSkin(uuid) {
    return this.page.evaluate(async (ref) => {
      const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const { provisionOf } = /** @type {Provisions} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/formation/provisions.mjs")));
      return (await fromUuid(ref)).items.contents.some((item) => provisionOf(item)?.kind === "water");
    }, uuid);
  }

  /** Buy the cheapest ware of a kind the shop has in stock, enough for so many days or torches, and see it in the pack and the price gone from the purse. */
  async buy(/** @type {Playthrough} */ walk, /** @type {Locator} */ sheet, /** @type {Pack} */ member, /** @type {"food" | "water" | "torches"} */ kind, /** @type {number} */ need) {
    const { page } = this;
    const wares = await sheet.locator('[data-shop-row]:not([data-out]):has([data-action="openPurchase"])').evaluateAll(async (rows, wanted) => {
      const { provisionOf } = /** @type {Provisions} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/formation/provisions.mjs")));
      const { lightTypeOf } = /** @type {Lights} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/light.mjs")));
      return rows.flatMap((row) => {
        const ware = { name: row.getAttribute("data-name") ?? "", type: "item", system: {}, flags: {} };
        const held = provisionOf(ware);
        let holds = held?.kind === wanted ? held.perUnit ?? 1 : 0;
        if (wanted === "torches") holds = Number(lightTypeOf(ware) === "torch");
        return holds > 0 ? [{ name: ware.name, holds, gp: Number(row.getAttribute("data-price")), key: row.querySelector('[data-action="openPurchase"]')?.getAttribute("data-key") ?? "" }] : [];
      });
    }, kind);
    const [ware] = wares.toSorted((a, b) => a.gp / a.holds - b.gp / b.holds);
    if (!ware) {
      await walk.steps.noted(`${member.name} found no ${kind} for sale`);
      return;
    }
    await sheet.locator("[data-shop-search]").fill(ware.name);
    const win = await opens(sheet.locator(`[data-action="openPurchase"][data-key="${ware.key}"]`));
    await pickFrom(win.locator('select[name="buyerUuid"]'), member.uuid);
    await win.locator('input[name="qty"]').fill(String(Math.ceil(need / ware.holds)));
    await win.locator('footer button[type="submit"]').click();
    const now = async () => (await packsOf(page, [member.uuid]))[0];
    await expect.poll(async () => (await now())?.[kind] ?? 0, { message: `${member.name}'s ${kind}` }).toBeGreaterThan(member[kind]);
    if (ware.gp > 0) expect((await now())?.coin, "the price has left the purse").toBeLessThan(member.coin);
    await sheet.locator("[data-shop-search]").fill("");
    walk.tally("bought");
    member.coin = (await now())?.coin ?? 0;
  }

  /** Walk the road between two places of a map, hex by hex and day by day, and answer how many days it took. */
  async road(/** @type {Playthrough} */ walk, /** @type {string} */ scene, /** @type {Point} */ from, /** @type {Point} */ to) {
    const { page } = this;
    await walk.setDown({ scene, ...from, level: null, elevation: 0, first: true });
    await viewScene(page, scene);
    const sheet = await openSheet(page, walk.party.uuid);
    await travelMode(sheet, "journey");
    await tab(sheet, "day");
    const march = sheet.locator('[data-action="dayKind"][data-kind="march"], [data-action="dayKind"][data-kind="travel"]');
    if ((await march.count()) > 0 && (await march.first().getAttribute("aria-pressed")) !== "true") await march.first().click();
    await shut(sheet);
    const size = await page.evaluate((id) => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).game.scenes.get(id)?.grid.size ?? 100, scene);
    const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / size));
    const { days: began } = await roadOf(page, walk.party.uuid);
    const asks = page.locator("dialog[open]").filter({ has: page.locator('button[data-action="push"]') });
    const other = page.locator("dialog[open]").filter({ hasNot: page.locator('button[data-action="push"]') });
    for (let n = 1; n <= steps; n++) {
      const at = { x: Math.round(from.x + ((to.x - from.x) * n) / steps), y: Math.round(from.y + ((to.y - from.y) * n) / steps) };
      const was = await roadOf(page, walk.party.uuid);
      const spot = { scene, ...at, level: null, elevation: 0, first: true };
      if (n === 1 && (await walk.canDrag(spot))) await walk.dragIn(spot);
      else await walk.step(at);
      await expect.poll(async () => (await roadOf(page, walk.party.uuid)).miles, { message: `miles walked by hex ${String(n)} of ${String(steps)}`, timeout: 30_000 }).toBeGreaterThan(was.miles);
      await quiet(page);
      if ((await other.count()) > 0) await walk.steps.noted(`the road, hex ${String(n)}: a question stands open that is not the day's end: ${(await other.first().textContent())?.trim().slice(0, 120) ?? ""}`);
      if (!(await roadOf(page, walk.party.uuid)).asked) continue;
      await expect(asks, "the question whether the day is done").toBeVisible();
      await this.endDay(walk, () => asks.locator('button[data-action="end"]').click());
      await rig(page, 0.5);
      if ((await roadOf(page, walk.party.uuid)).days - began > ROAD_DAYS) throw new Error("the road has no end");
      // At night the party drinks at the water by the road, and the skins are full again.
      await this.refill(walk);
      await walk.shutAll();
    }
    await walk.trueDice();
    expect((await standing(page, walk.party.uuid)).scene, "the map the party stands on").toBe(scene);
    return (await roadOf(page, walk.party.uuid)).days - began;
  }
}

/** @type {(ledger: Seats["ledger"], page: Page) => Seats["ledger"]} A ledger that leaves the party in the world and writes down nothing of what the adventures bring, since the next leg needs it all; what the walk itself sets up still goes. */
const lasting = (ledger, page) => ({
  ...ledger,
  track: (uuid) => uuid,
  create: (kind, data, options) => (kind === "Actor" && /** @type {{ type?: string }} */ (data).type === "acks-extras.party"
    ? page.evaluate(async (source) => {
        const { Actor } = /** @type {{ Actor: { create: (from: object) => Promise<Doc> } }} */ (/** @type {unknown} */ (globalThis));
        const { id, uuid, name } = await Actor.create(source);
        return { id, uuid, name };
      }, data)
    : ledger.create(kind, data, options)),
});

/**
 * Play one part of an adventure as a leg of the journey, and answer every fault.
 * @param {Seats} seats
 * @param {Adventure} adventure its `party`: the characters a journey that begins here sets out with
 * @param {Part} part
 * @param {{ home: string[] }} where the cookbook ids the leg's town answers to
 * @returns {Promise<string[]>}
 */
export async function playLeg({ judge, ledger }, adventure, part, { home }) {
  const trip = new Journey(judge, home);
  /** @type {Trip} */
  const how = {
    gather: (one, cast) => trip.gather(one, cast),
    played: (at) => trip.played(at),
    mark: (one, at) => trip.mark(one, at),
    close: (one, whole) => trip.close(one, whole),
  };
  const walk = await played({ judge, ledger: lasting(ledger, judge) }, adventure, part, { trip: how });
  await test.info().attach("played", { path: walk.count, contentType: "application/json" });
  return walk.wrong;
}

/**
 * Walk the journey's party from one town to another on a region's map, then go to every place pinned on it.
 * @param {Seats} seats
 * @param {{ map: string, from: string[], to: string[] }} way the map's cookbook id, and those the two towns answer to
 * @returns {Promise<string[]>}
 */
export async function walkRoad({ judge, ledger }, { map, from, to }) {
  const scene = (await readMaps(judge)).find(({ cid }) => cid === map)?.id ?? blocked(`the map ${map} is not in the world: an earlier leg takes it out`);
  if (!(await journeyer(judge))) blocked("no party of the journey is in the world: a leg sets one out");
  const trip = new Journey(judge, to);
  const walk = new Playthrough(judge, lasting(ledger, judge), { book: map, party: [] }, []);
  await trip.gather(walk, []);
  const pins = await pinsOn(judge, scene);
  const pin = (/** @type {string[]} */ ids) => pins.find(({ cids }) => cids.some((cid) => ids.includes(cid)));
  const [start, end] = [pin(from), pin(to)];
  try {
    const road = { at: "the road on the region's map", act: async () => {
      if (!start || !end) throw new Error(`the map has no pin for ${String((start ? to : from)[0])}`);
      const before = await messages(judge);
      const days = await trip.road(walk, scene, start, end);
      expect(days, "days on the road").toBeGreaterThan(0);
      expect(await messages(judge), "cards the days posted").toBeGreaterThan(before);
    } };
    const sites = pins.map(({ cids: [cid = ""], words, x, y }) => ({ at: `${cid} on the region's map`, act: async () => {
      await walk.setDown({ scene, x, y, level: null, elevation: 0, first: true });
      expect(words.trim(), "the place's words").not.toBe("");
      walk.tally("sites");
    } }));
    await walk.steps.play([road, ...sites].filter(({ at }) => walk.steps.partly || !trip.played(at)), { after: ({ at }) => trip.mark(walk, at) });
    // The party ends in the town it came for.
    if (end) await walk.setDown({ scene, x: end.x, y: end.y, level: null, elevation: 0, first: true });
  } finally {
    await walk.clear();
    walk.keep();
  }
  await test.info().attach("played", { path: walk.count, contentType: "application/json" });
  return walk.wrong;
}
