// @ts-check
/**
 * A gladiator school and a place's games built through their windows as a Judge
 * builds them, from the source of the ones they should equal, and the reading of
 * both without the marks that say which document each is. Nothing here writes a
 * document but `keptAside`, which puts back what a run at the table changed.
 */
import { expect } from "@playwright/test";
import { bring, buildByHand, contentsOf, makeBlank, tiesByHand, typeIn } from "./by-hand.mjs";
import { coin, fillSocket, frames, openSheet, opens, pickFrom, shut, stored, tab } from "./helpers.mjs";

export { bring };

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("./by-hand.mjs").Wanted["relations"]} Ties */
/** @typedef {import("../../scripts/location/school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../../scripts/location/school/fields.mjs").SchoolWork} SchoolWork */
/** @typedef {import("../../scripts/location/games/fields.mjs").Games} Games */
/** @typedef {{ kind: string, school: SchoolWork, paidTo: number | null, log: { what: string, who: string, gp: number }[] }} Wanted */
/** @typedef {{ game: { time: { worldTime: number }, users: { id: string, isGM: boolean }[] }, fromUuid: (uuid: string) => Promise<Doc>, acksExtras: { lib: { worldTime: { secondsPerDay: () => number } } } }} World */
/** @typedef {{ toObject: () => Record<string, unknown>, uuid: string, update: (data: object) => Promise<unknown>, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, unsetFlag: (scope: string, key: string) => Promise<unknown>, items: { id: string }[], deleteEmbeddedDocuments: (kind: string, ids: string[]) => Promise<unknown>, createEmbeddedDocuments: (kind: string, rows: object[], options: object) => Promise<unknown>, updateEmbeddedDocuments: (kind: string, rows: object[]) => Promise<unknown>, effects: { id: string }[] }} Doc */

/** The board in front. */
const board = (/** @type {Page} */ page) => page.locator(".application.dialog").last();

/** @type {(asked: Locator) => Promise<void>} Keep what a board holds. */
async function keep(asked) {
  await asked.locator('button[data-action="once"]').click();
  await expect(asked).toHaveCount(0);
}

/** @type {(page: Page, time: number) => Promise<number>} How many days ago a world time was, unrounded. */
const daysAgo = (page, time) => page.evaluate((at) => {
  const { game, acksExtras } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  return (Math.floor(game.time.worldTime) - at) / acksExtras.lib.worldTime.secondsPerDay();
}, time);

/** @type {(sheet: Locator, uuid: string) => Promise<Locator>} The panel of a fighter picked in the yard. */
export async function pickFighter(sheet, uuid) {
  await sheet.locator(`[data-tab="yard"] [data-key="${uuid}"]`).click();
  const panel = sheet.locator(`[data-fighter][data-uuid="${uuid}"]`);
  await expect(panel).toBeVisible();
  return panel;
}

/**
 * Take one fighter in and write down what is its own.
 * @param {Page} page
 * @param {{ sheet: Locator, house: string }} at
 * @param {Fighter} fighter
 * @param {number} index
 */
async function takeIn(page, { sheet, house }, fighter, index) {
  const has = (/** @type {string} */ key, /** @type {unknown} */ value) => stored(page, house, `system.school.fighters.${index}.${key}`).toEqual(value);
  await bring(page, fighter.uuid, sheet.locator('[data-bucket-drop="schoolTake"]'));
  const taking = board(page);
  await typeIn(taking.locator('[name="style"]'), fighter.style);
  await taking.locator('[name="trained"]').setChecked(fighter.state !== "training");
  await taking.locator('[name="unfit"]').setChecked(fighter.unfit);
  await typeIn(taking.locator('[name="gp"]'), 0);
  await keep(taking);
  await has("uuid", fighter.uuid);
  const panel = await pickFighter(sheet, fighter.uuid);
  await panel.locator('[data-action="editFighter"]').click();
  const own = board(page);
  await own.locator('[name="state"]').selectOption(fighter.state);
  await typeIn(own.locator('[name="days"]'), fighter.ready === null ? null : -(await daysAgo(page, fighter.ready)));
  await typeIn(own.locator('[name="year"]'), fighter.fights.length);
  for (const key of /** @type {const} */ (["worth", "rent", "prize"])) await typeIn(own.locator(`[name="${key}"]`), fighter[key]);
  await keep(own);
  for (const key of /** @type {const} */ (["state", "style", "unfit", "ready", "worth", "rent", "prize", "fights"])) await has(key, fighter[key]);
}

/**
 * Fill the school's own pages of a faction built by hand (`buildByHand`, which makes it a school): terms, staff, yard and money.
 * @param {Page} page
 * @param {string} house
 * @param {Wanted} want
 */
export async function schoolByHand(page, house, want) {
  const sheet = await openSheet(page, house);
  await tab(sheet, "terms");
  for (const [key, value] of Object.entries(want.school.terms)) {
    await typeIn(sheet.locator(`input[name="system.school.terms.${key}"]`), value);
    await stored(page, house, `system.school.terms.${key}`).toBe(value);
  }
  await tab(sheet, "staff");
  for (const [i, member] of want.school.staff.entries()) {
    await sheet.locator('[data-action="addStaff"]').click();
    const asked = board(page);
    await asked.locator('[name="role"]').selectOption(member.role);
    if (member.uuid) await fillSocket(asked.locator('[data-bucket="school-actor"]'), member.uuid);
    // The wage follows the role, so it is typed after.
    for (const key of /** @type {const} */ (["name", "count", "wage", "note"])) await typeIn(asked.locator(`[name="${key}"]`), member[key]);
    await keep(asked);
    await stored(page, house, `system.school.staff.${i}.role`).toBe(member.role);
  }
  await tab(sheet, "yard");
  for (const [i, fighter] of want.school.fighters.entries()) await takeIn(page, { sheet, house }, fighter, i);
  await tab(sheet, "money");
  for (const { who, gp } of want.log) {
    await sheet.locator('[data-action="addMoneyRow"]').click();
    const asked = board(page);
    await typeIn(asked.locator('[name="who"]'), who);
    await typeIn(asked.locator('[name="gp"]'), gp);
    await keep(asked);
    await expect(sheet.locator("[data-money]").first()).toContainText(who);
  }
  await sheet.locator('[data-action="editPaidTo"]').click();
  await typeIn(board(page).locator('[name="ago"]'), want.paidTo === null ? null : await daysAgo(page, want.paidTo));
  await keep(board(page));
  await stored(page, house, "system.paidTo").toBe(want.paidTo);
}

/** @type {(row: { left?: string, right?: string, leftAt: number, rightAt: number }, at?: string) => [string, string | number][]} */
const pictured = ({ left = "", right = "", leftAt, rightAt }, at = "") => [[`${at}left`, left], [`${at}right`, right], [`${at}leftAt`, leftAt], [`${at}rightAt`, rightAt]];

/** @type {(page: Page, place: string) => Promise<Locator>} The setup form of a place's games, opened from the place's Games page. */
async function setupOf(page, place) {
  const sheet = await openSheet(page, place);
  await tab(sheet, "games");
  return opens(sheet.locator('[data-action="setUpGames"]'));
}

/**
 * One contest a list's result stands for, on its board; a side's next name gets its line once the ones before it are kept.
 * @param {Page} page
 * @param {Locator} pen
 * @param {{ row: Games["rows"][number], on: string }} what `on` is the id, in the games being built, of the list it rolls on
 */
async function contestByHand(page, pen, { row, on }) {
  const lines = Math.max(1, row.a.length, row.b.length);
  for (let i = 0; i < lines; i += 1) {
    await pen.click();
    const asked = board(page);
    for (const side of /** @type {const} */ (["a", "b"])) {
      const member = row[side][i];
      if (!member) continue;
      await typeIn(asked.locator(`[name="${side}.${i}.count"]`), member.count);
      await typeIn(asked.locator(`[name="${side}.${i}.name"]`), member.name);
      if (member.tableUuid) {
        await bring(page, member.tableUuid, asked.locator(`[data-bucket-drop="member-${side}.${i}"]`));
        await expect(asked.locator(`[data-bucket="member-${side}.${i}"] li[data-uuid="${member.tableUuid}"]`)).toBeVisible();
      }
    }
    for (const key of /** @type {const} */ (["oddsA", "oddsB", "value", "again", "times"])) await typeIn(asked.locator(`[name="${key}"]`), row[key]);
    for (const key of /** @type {const} */ (["house", "once"])) await asked.locator(`[name="${key}"]`).setChecked(row[key]);
    if (on) await asked.locator('[name="on"]').selectOption(on);
    await keep(asked);
  }
}

/**
 * Set up a place's games by hand until they hold what `want` holds: the bill, its pictures, the lists with what each result stands for, the day, the crowd and the costs of a sponsor.
 * @param {Page} page
 * @param {string} name
 * @param {Games} want
 * @returns {Promise<string>} the place's uuid
 */
export async function gamesByHand(page, name, want) {
  const place = await makeBlank(page, "Actor", "acks-extras.location", name);
  const form = await setupOf(page, place);
  const has = (/** @type {string} */ at, /** @type {unknown} */ value) => stored(page, place, `system.games.${at}`).toEqual(value);
  const now = (/** @type {string} */ at) => page.evaluate(async ([ref, key]) => /** @type {{ foundry: { utils: { getProperty: (from: object, key: string) => string } } }} */ (/** @type {unknown} */ (globalThis)).foundry.utils.getProperty((await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(ref ?? "")).toObject(), key ?? ""), [place, `system.games.${at}`]);
  // The form saves each field as it is left, and is drawn again with what it saved.
  const set = async (/** @type {string} */ at, /** @type {unknown} */ value) => {
    const field = form.locator(`[name="${at}"]`);
    const kind = await field.evaluate((el) => (el instanceof HTMLInputElement ? el.type : el.localName));
    if (kind === "checkbox") await field.setChecked(value === true);
    else if (kind === "select") await field.selectOption(String(value));
    else if (kind === "file-picker") await typeIn(field.locator('input[type="text"]'), String(value));
    else if (kind === "range-picker") await typeIn(field.locator('input[type="number"]'), Number(value));
    else await typeIn(field, /** @type {string | number | null} */ (value));
    await has(at, value);
  };
  const socket = async (/** @type {string} */ key, /** @type {string} */ uuid, /** @type {string} */ at) => {
    if (uuid) await bring(page, uuid, form.locator(`[data-bucket-drop="${key}"]`));
    await has(at, uuid);
  };

  await tab(form, "bill");
  for (const key of /** @type {const} */ (["heading", "line"])) await set(key, want[key]);
  await tab(form, "pictures");
  for (const [key, value] of [["paper", want.paper], ["mark", want.mark], ...pictured(want)]) await set(/** @type {string} */ (key), value);
  for (const [i, mark] of want.marks.entries()) {
    await form.locator('[data-action="addMark"]').click();
    await has("marks.length", i + 1);
    await set(`marks.${i}`, mark);
  }
  await tab(form, "lists");
  /** @type {Map<string, string>} what each list of the wanted games is called by in these */
  const ids = new Map();
  for (const [i, list] of want.lists.entries()) {
    await form.locator('[data-action="addList"]').click();
    await has("lists.length", i + 1);
    const id = await now(`lists.${i}.id`);
    ids.set(list.id, id);
    for (const key of /** @type {const} */ (["name", "share", "prize", "ends", "fighters", "fresh"])) await set(`lists.${i}.${key}`, list[key]);
    await socket(`list-${id}`, list.tableUuid, `lists.${i}.tableUuid`);
  }
  for (const [i, row] of want.rows.entries()) {
    await contestByHand(page, form.locator(`[data-list="${ids.get(row.list)}"] [data-action="editRow"][data-at="${row.at}"]`), { row, on: ids.get(row.on) ?? "" });
    await has(`rows.${i}.at`, row.at);
  }
  await socket("level", want.levelUuid, "levelUuid");
  await set("levelAt", want.levelAt);
  await tab(form, "pairs");
  for (const [i, pair] of want.pairs.entries()) {
    await form.locator('[data-action="addPair"]').click();
    await has("pairs.length", i + 1);
    await set(`pairs.${i}.list`, ids.get(pair.list) ?? "");
    for (const [key, value] of pictured(pair, `pairs.${i}.`)) await set(key, value);
  }
  await tab(form, "day");
  for (const key of /** @type {const} */ (["count", "budget", "volunteers", "fix", "fee", "visitRoll", "visitAt", "initStep"])) await set(key, want[key]);
  await socket("shift", want.shiftUuid, "shiftUuid");
  await tab(form, "crowd");
  const { tableUuid, map, ...figures } = want.crowd;
  await socket("crowd", tableUuid, "crowd.tableUuid");
  for (const [i, { at, verdict }] of map.entries()) {
    await form.locator(`[name="meant.${at}"]`).selectOption(verdict);
    await has(`crowd.map.${i}.verdict`, verdict);
  }
  for (const [key, value] of Object.entries(figures)) await set(`crowd.${key}`, value);
  await set("xpBy", want.xpBy);
  await tab(form, "sponsor");
  const { open, plan: _plan, ...costs } = want.sponsoring;
  await set("sponsoring.open", open);
  for (const [key, value] of Object.entries(costs)) await set(`sponsoring.${key}`, value);
  await shut(form);
  return place;
}

export { contentsOf as unmarked };

/** @type {(page: Page) => Promise<number>} The world's time, in whole seconds. */
export const nowOf = (page) => page.evaluate(() => Math.floor(/** @type {World} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime));

/**
 * Build a whole school by hand from the source of the one it should equal: the faction, its picture, then what the school adds.
 * @param {Page} page
 * @param {Record<string, unknown>} want what is stored of the other, from `sourceOf`
 * @returns {Promise<string>} the uuid of the one built
 */
export async function houseByHand(page, want) {
  const { name, img, system } = /** @type {{ name: string, img: string, system: Wanted }} */ (/** @type {unknown} */ (want));
  const house = await buildByHand(page, name, /** @type {import("./by-hand.mjs").Wanted} */ (/** @type {unknown} */ (system)));
  const sheet = await openSheet(page, house);
  await tab(sheet, "identity");
  await typeIn(sheet.locator('file-picker[name="img"] input[type="text"]'), img);
  await stored(page, house, "img").toBe(img);
  await schoolByHand(page, house, system);
  return house;
}

/**
 * What the world's other factions have written about a school, written about its copy too: on each one's own sheet, as a Judge would, since
 * a school's window only reads it. After `run` each takes its row back.
 * @template T
 * @param {Page} page
 * @param {string} house
 * @param {string} copy
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function regardedAlike(page, house, copy, run) {
  const held = await page.evaluate((ref) => {
    const { game } = /** @type {{ game: { actors: { contents: { uuid: string, toObject: () => { system: { relations?: Ties } } }[] } } }} */ (/** @type {unknown} */ (globalThis));
    return game.actors.contents.flatMap((one) => (one.toObject().system.relations ?? []).filter(({ uuid }) => uuid === ref).map((tie) => ({ from: one.uuid, tie })));
  }, house);
  /** @type {string[]} */
  const wrote = [];
  try {
    for (const { from, tie } of held) {
      const sheet = await openSheet(page, from);
      await tab(sheet, "relations");
      wrote.push(from);
      await tiesByHand(page, sheet, from, [{ ...tie, uuid: copy }]);
      await shut(sheet);
    }
    return await run();
  } finally {
    for (const from of wrote) {
      const sheet = await openSheet(page, from);
      await tab(sheet, "relations");
      const row = sheet.locator(`[data-tab="relations"] tr[data-uuid="${copy}"]:has([data-action="removeRelation"])`);
      if (await row.count()) await row.locator('[data-action="removeRelation"]').click();
      await expect(row).toHaveCount(0);
      await shut(sheet);
    }
  }
}

/** @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>} All that is stored of a document. */
export const sourceOf = (page, uuid) => page.evaluate(async (ref) => (await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(ref)).toObject(), uuid);

/** @type {(page: Page, alias: string, after: number) => Promise<string[]>} What the cards one speaker posted say, past the first `after` messages of the chat. */
const saidBy = (page, alias, after) => page.evaluate(([who, from]) => {
  const { game } = /** @type {{ game: { messages: { contents: { speaker: { alias: string }, content: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.messages.contents.slice(from).filter(({ speaker }) => speaker.alias === who).map(({ content }) => new DOMParser().parseFromString(content, "text/html").body.textContent.replaceAll(/\s+/gu, " ").trim());
}, /** @type {[string, number]} */ ([alias, after]));

/**
 * A month at a school, pressed through its window: one fighter rented out and winning, one sent to a place's games and winning there, one rented to the death and slain, and the month's costs paid.
 * @param {Page} page
 * @param {string} house
 * @param {{ ring: { uuid: string, name: string }, fighters: string[], keeper: string, free?: boolean }} how the three fighters by uuid, who stand ready; `ring` is a place whose games have no list, and `free` says a month costs this school nothing
 * @returns {Promise<{ coin: number[], said: string[], stored: unknown, pages: Awaited<ReturnType<typeof pagesOf>> }>} the keeper's coin after each step, what the cards said, and what is stored and drawn at the end
 */
export async function monthAt(page, house, { ring, fighters: [first = "", second = "", third = ""], keeper, free = false }) {
  const { name } = /** @type {{ name: string }} */ (/** @type {unknown} */ (await sourceOf(page, house)));
  const fightsOf = (/** @type {string} */ uuid) => page.evaluate(async ([ref, who]) => {
    const { system } = /** @type {{ system: Wanted }} */ (/** @type {unknown} */ ((await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(ref ?? "")).toObject()));
    const one = system.school.fighters.find((fighter) => fighter.uuid === who);
    return { fights: one?.fights.length ?? 0, state: one?.state ?? "", bout: one?.booked.bout ?? "" };
  }, [house, uuid]);
  const posted = await page.evaluate(() => /** @type {{ game: { messages: { size: number } } }} */ (/** @type {unknown} */ (globalThis)).game.messages.size);
  const purse = () => coin(page, keeper);
  const held = [await purse()];
  // The contest or the bill is written before its coin moves.
  const moved = async () => {
    await expect.poll(purse).not.toBe(held.at(-1));
    held.push(await purse());
  };
  const sheet = await openSheet(page, house);
  const rent = async (/** @type {string} */ uuid, /** @type {string} */ fate, /** @type {boolean} */ death) => {
    const before = await fightsOf(uuid);
    const panel = await pickFighter(sheet, uuid);
    await panel.locator('[data-action="rentOut"]').click({ button: "right" });
    const asked = board(page);
    if (death) await asked.locator('[name="death"]').check();
    await asked.locator('[name="fate"]').selectOption(fate);
    await keep(asked);
    await expect.poll(async () => (await fightsOf(uuid)).fights).toBe(before.fights + 1);
    await moved();
  };
  await tab(sheet, "yard");
  await rent(first, "won", false);

  const panel = await pickFighter(sheet, second);
  const send = await opens(panel.locator('[data-action="sendToGames"]'));
  await pickFrom(send.locator('select[name="ring"]'), { label: ring.name });
  await send.locator('input[name="foe"]').fill("Bramble");
  await keep(send);
  await expect.poll(async () => (await fightsOf(second)).bout).not.toBe("");
  const { bout, fights } = await fightsOf(second);
  const hall = await openSheet(page, ring.uuid);
  await tab(hall, "games");
  const games = await opens(hall.locator('[data-action="openGames"]'));
  const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await keep(ruling);
  await expect.poll(async () => (await fightsOf(second)).fights).toBe(fights + 1);
  await moved();
  await shut(games);
  await shut(hall);

  await rent(third, "slain", true);
  await expect.poll(async () => (await fightsOf(third)).state).toBe("dead");

  await tab(sheet, "money");
  await sheet.locator('[data-action="editPaidTo"]').click();
  await typeIn(board(page).locator('[name="ago"]'), 40);
  await keep(board(page));
  const pay = sheet.locator('[data-action="payMonth"]');
  // The button names what is owed; where a month costs nothing it is grey, and a Judge's right click still pays.
  await (free ? expect(pay).toHaveClass(/is-locked/u) : expect(pay).toHaveText(/\d/u));
  await pay.click({ button: "right" });
  const bill = board(page);
  for (const [part, gp] of /** @type {const} */ ([["upkeep", 3], ["wages", 2], ["healer", 1]])) await typeIn(bill.locator(`[name="${part}"]`), gp);
  await keep(bill);
  await expect(pay).toHaveClass(/is-locked/u);
  await moved();
  // The last card is posted once its coin has moved.
  /** @type {number[]} */
  const cards = [];
  await expect.poll(async () => {
    cards.push((await saidBy(page, name, posted)).length);
    return cards.at(-1) === cards.at(-2);
  }, { intervals: [500] }).toBe(true);
  return {
    coin: held,
    said: (await saidBy(page, name, posted)).map((text) => text.replaceAll(ring.name, "the ring")),
    stored: /** @type {unknown} */ (JSON.parse(JSON.stringify(await contentsOf(page, house)).replaceAll(bout, "the bout"))),
    pages: await pagesOf(page, house, first),
  };
}

/**
 * What a page shows, in words, figures and controls that wait, and all that the list a tie is added from offers, by name.
 * @param {Element} el
 * @returns {{ words: string, fields: string[], locked: string[], offers: string[] }}
 */
function drawnOn(el) {
  const options = /** @type {NodeListOf<HTMLOptionElement>} */ (el.querySelectorAll('select[data-pick="relationPick"] option'));
  return {
    words: /** @type {HTMLElement} */ (el).innerText,
    fields: [...el.querySelectorAll("input, select")].map((one) => (one instanceof HTMLInputElement && one.type === "checkbox" ? String(one.checked) : /** @type {HTMLInputElement} */ (one).value)),
    locked: [...el.querySelectorAll("button.is-locked, button:disabled")].map((one) => one.getAttribute("data-action") ?? ""),
    // In the order of their names, since the world lists them as it made them.
    offers: [...options].map(({ text, value }) => `${text.trim()} (${value})`).toSorted((a, b) => a.localeCompare(b)),
  };
}

/** The pages a school is read and run from. */
const PAGES = Object.freeze(["overview", "yard", "record", "members", "staff", "money", "terms", "relations", "ground"]);

/**
 * What each page of a school shows its Judge, in words, figures and controls that wait; the fighter picked is the one named.
 * @param {Page} page
 * @param {string} house
 * @param {string} fighter
 * @returns {Promise<Record<string, ReturnType<typeof drawnOn>>>}
 */
export async function pagesOf(page, house, fighter) {
  const sheet = await openSheet(page, house);
  /** @type {Record<string, ReturnType<typeof drawnOn>>} */
  const said = {};
  for (const id of PAGES) {
    await tab(sheet, id);
    if (id === "yard") await pickFighter(sheet, fighter);
    said[id] = await sheet.locator(`.tab[data-group="primary"][data-tab="${id}"]`).evaluate(drawnOn);
  }
  return said;
}

/**
 * Run the same thing at each of several documents while they and the people it moves are kept aside: each is put back as it stood, before each run and after the last. A contest counts at every school that keeps the fighter, so the schools are put back too.
 * @template T
 * @param {Page} page
 * @param {string[]} people
 * @param {string[]} houses
 * @param {(house: string) => Promise<T>} run
 * @returns {Promise<T[]>}
 */
export async function keptAside(page, people, houses, run) {
  const kept = [...new Set([...people, ...houses])];
  const before = await page.evaluate(async (refs) => {
    const { fromUuid: read } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
    return Promise.all(refs.map(async (ref) => (await read(ref)).toObject()));
  }, kept);
  const back = async () => {
    // A sheet left open still sends what its form holds.
    for (const win of (await frames(page).all()).toReversed()) if (await win.isVisible()) await win.locator('[data-action="close"]').first().click();
    await page.evaluate(async ([refs, held]) => {
      const { fromUuid: read } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
      for (const [i, ref] of refs.entries()) {
        const doc = await read(ref);
        const { system, flags, items = [], effects = [] } = /** @type {{ system: object, flags: Record<string, Record<string, unknown>>, items?: { _id: string }[], effects?: { _id: string }[] }} */ (held[i]);
        const { ringRecord = null } = flags["acks-extras"] ?? {};
        await doc.update({ system });
        await (ringRecord ? doc.setFlag("acks-extras", "ringRecord", ringRecord) : doc.unsetFlag("acks-extras", "ringRecord"));
        for (const [kind, rows, now] of /** @type {[string, { _id: string }[], { id: string }[]][]} */ ([["Item", items, [...doc.items]], ["ActiveEffect", effects, [...doc.effects]]])) {
          const own = new Set(rows.map(({ _id }) => _id));
          const stand = new Set(now.map(({ id }) => id));
          await doc.deleteEmbeddedDocuments(kind, [...stand].filter((id) => !own.has(id)));
          await doc.updateEmbeddedDocuments(kind, rows.filter(({ _id }) => stand.has(_id)));
          await doc.createEmbeddedDocuments(kind, rows.filter(({ _id }) => !stand.has(_id)), { keepId: true });
        }
      }
    }, /** @type {[string[], Record<string, unknown>[]]} */ ([kept, before]));
  };
  const out = [];
  try {
    for (const house of houses) {
      await back();
      // The two stand in one world and name each other where they name a school, so each says "itself" and "the other"; what one names and the other does not still differs.
      const told = JSON.stringify(await run(house)).replaceAll(house, "itself");
      out.push(/** @type {T} */ (JSON.parse(houses.reduce((text, one) => text.replaceAll(one, "the other"), told))));
    }
  } finally {
    await back();
  }
  return out;
}

/** An effect that keeps a body to its bed, as the wounds' own button writes it. */
export const BED = Object.freeze({ name: "Bed rest", flags: { "acks-extras": { bedRest: { message: "", healsTo: null } } } });

/** @type {(page: Page, uuid: string) => Promise<string>} Copy an actor as the sidebar's own menu does; the copy's uuid. */
export const copyOf = (page, uuid) => page.evaluate(async (ref) => {
  /** @typedef {{ name: string, clone: (data: object, options: object) => Promise<{ uuid: string }> }} Copied */
  const actor = await /** @type {{ fromUuid: (at: string) => Promise<Copied> }} */ (/** @type {unknown} */ (globalThis)).fromUuid(ref);
  return (await actor.clone({ name: `${actor.name} copy` }, { save: true, addSource: true })).uuid;
}, uuid);

/** @type {(page: Page, names: string[]) => Promise<{ uuid: string, name: string }[]>} The world's actors of some names. */
export const actorsNamed = (page, names) => page.evaluate((wanted) => {
  const { game } = /** @type {{ game: { actors: { contents: { uuid: string, name: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.actors.contents.filter(({ name }) => wanted.includes(name)).map(({ uuid, name }) => ({ uuid, name }));
}, names);

/** @type {(page: Page, uuid: string) => Promise<unknown>} Take the mark of the dead off a body, as the token's own menu of states does. */
export const raise = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read, CONFIG } = /** @type {{ fromUuid: (at: string) => Promise<{ toggleStatusEffect: (id: string, how: object) => Promise<unknown> }>, CONFIG: { specialStatusEffects: { DEFEATED: string } } }} */ (/** @type {unknown} */ (globalThis));
  return Boolean(await (await read(ref)).toggleStatusEffect(CONFIG.specialStatusEffects.DEFEATED, { active: false }));
}, uuid);
