// @ts-check
/**
 * The rules tables a roll's board holds in sockets, on each board that has one.
 * The imported table stands there with no X and its name opens it; a table laid
 * out otherwise is not offered and its drop is refused in words; a changed copy
 * is read by Roll once for that roll alone, by every later roll once saved, and
 * no more once taken out. One board also keeps its copy through a reload, and a
 * player's board has no socket. Every table put in is the test's own copy.
 */
// owner-asked: "About 550 older checks by hand that never ran. Why are there any of these left?"
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ name: string, results: object[] }} TableData */
/** @typedef {Made & { tag: string, own: { uuid: string, name: string, data: TableData } }} Copy */
/**
 * @typedef {object} Board one press that rolls on a table
 * @property {string} key the table's key
 * @property {"marked" | "last"} how how its copy is told from the imported table
 * @property {() => Locator} press
 * @property {string} [list] the board's list that is drawn from the table
 * @property {() => Promise<void>} [confirm] what a second roll asks first
 * @property {((copy: Copy, read: boolean) => Promise<void>)} [reads] a roll was made, and it was read from the copy or not; a board with none is never rolled
 */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(control: Locator, button?: "left" | "right") => Promise<void>} pressIt
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(socket: Locator, uuid: string) => Promise<void>} fillSocket
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void>, toBeTruthy: () => Promise<void> }} stored
 * @property {(page: Page, scope: string, key: string) => { toEqual: (want: unknown) => Promise<void>, toHaveLength: (n: number) => Promise<void> }} storedSetting
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page) => Promise<void>} leave
 * @property {(page: Page) => Promise<void>} rejoin
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, ledger: Ledger, key: string, how: "marked" | "last") => Promise<Copy>} copyRules
 * @property {(page: Page, next: number[][]) => Promise<void>} faces
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, uuid: string, from: string, to: string) => Promise<void>} reword
 * @property {(data: TableData, at: number) => string} wordsOf
 * @property {(page: Page, ledger: Ledger, name: string, people: Made[], more?: object) => Promise<Made & { sheet: Locator }>} partyOf
 * @property {(page: Page, people: string[], ship: string) => Promise<void>} putToSea
 * @property {(magic: object) => object} magicFlags
 * @property {(work: { id: string, kind: string, researcher: string, name: string, gp: number, more?: object }) => object} finishedWork
 * @property {(page: Page, attacker: string, token: string) => Promise<void>} criticalHit
 * @property {(at: Locator, name: string) => Promise<void>} picture
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const {
  live, tagOf, label, openSheet, tab, opens, pressIt, shut, fillSocket, sidebarTab, card, cardsHolding, rig, advanceMonths, viewScene, stored, storedSetting, putSetting, leave, rejoin, playerIds,
  copyRules, faces, removeDoc, reword, wordsOf, partyOf, putToSea, magicFlags, finishedWork, criticalHit, picture,
} = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const SPACE = "acks-extras";
/** Just under 1: every die shows its lowest face, so an imported table gives its first row and a copy left with its last gives that. */
const LOWEST = 0.999;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const T = (key, data) => label(`ACKS-LIB.boardTable.${key}`, data);
const F = (/** @type {string} */ key, data = {}) => label(`ACKS-FORMATION.${key}`, data);
const PLACE = "acks-extras.location";
const press = (/** @type {Locator} */ at, /** @type {string} */ action) => at.locator(`[data-action="${action}"]`).first();

/** A roll posts one more card of a title, and its newest one is read. */
const onCard = (/** @type {Page} */ judge, /** @type {string} */ title, word = (/** @type {Copy} */ copy) => copy.tag) => {
  const held = { before: 0 };
  return {
    count: async () => {
      const now = await cardsHolding(judge, title);
      held.before = now;
    },
    reads: async (/** @type {Copy} */ copy, /** @type {boolean} */ read) => {
      await expect.poll(() => cardsHolding(judge, title), { message: `a card: ${title}` }).toBeGreaterThan(held.before);
      const now = await cardsHolding(judge, title);
      held.before = now;
      const said = await card(judge, title);
      await (read ? expect(said).toContainText(word(copy)) : expect(said).not.toContainText(word(copy)));
    },
  };
};

/** The board of a press, its tables unfolded, and the socket of one. */
async function boardOf(/** @type {Board} */ at) {
  const board = await opens(at.press(), "right");
  const socket = board.locator(`[data-bucket="${at.key}"]`);
  const fold = board.locator("details:not([open]) > summary");
  await expect(socket).toBeAttached();
  if (await fold.count()) await fold.click();
  await expect(socket).toBeVisible();
  return { board, socket };
}
const once = (/** @type {Locator} */ board) => board.locator('button[data-action="once"]').click();
/** The save of a board that keeps its figures too, and of one that keeps its tables alone, is one button. */
async function keep(/** @type {Locator} */ board) {
  await board.locator('button[data-action="save"]').click();
  await expect(board).toHaveCount(0);
}

/**
 * One board through every state of its socket.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {Board} at
 */
async function walks(judge, ledger, at) {
  const copy = await copyRules(judge, ledger, at.key, at.how);
  const plain = await ledger.create("RollTable", { name: `Reed plain ${tagOf()}`, formula: "1d6", results: [{ type: "text", name: "Sedge", range: [1, 6] }] });
  const rolled = async (/** @type {boolean} */ read) => {
    await at.confirm?.();
    await at.reads?.(copy, read);
  };
  await rig(judge, LOWEST);
  const was = await putSetting(judge, SPACE, "tableSwaps", []);
  try {
    // The imported table: named, opened by its name, and no X.
    const first = await boardOf(at);
    await expect(first.socket).toContainText(copy.own.name);
    await expect(first.socket).toContainText(T("imported"));
    await expect(first.socket.locator('[data-action="socketClear"]')).toHaveCount(0);
    await shut(await opens(first.socket.locator('[data-action="socketOpen"]')));
    // A table laid out otherwise is not on the list, and its drop is refused by name.
    const list = await opens(first.socket.locator('[data-action="socketList"]'));
    await expect(list.locator(`input[value="${copy.uuid}"]`)).toHaveCount(1);
    await expect(list.locator(`input[value="${plain.uuid}"]`)).toHaveCount(0);
    await shut(list);
    await (await sidebarTab(judge, "tables")).locator(`[data-entry-id="${plain.id}"]`).dragTo(first.socket);
    await expect(judge.locator("#notifications li").filter({ hasText: T("refused", { name: copy.own.name }) })).toBeVisible();
    await expect(first.socket).toContainText(copy.own.name);

    // The copy for this roll alone, the board's list drawn again from it.
    await fillSocket(first.socket, copy.uuid);
    await expect(first.socket).toContainText(copy.name);
    await expect(first.socket).toContainText(T("pending"));
    if (at.list) await expect(first.board.locator(`select[name="${at.list}"] option`).last()).toContainText(copy.tag);
    if (at.reads) {
      await once(first.board);
      await rolled(true);
      await at.press().click();
      await rolled(false);
    } else await shut(first.board);
    await storedSetting(judge, SPACE, "tableSwaps").toHaveLength(0);

    // Saved: nothing rolls, and every later roll reads the copy.
    const kept = await boardOf(at);
    await fillSocket(kept.socket, copy.uuid);
    await keep(kept.board);
    await storedSetting(judge, SPACE, "tableSwaps").toEqual([{ key: at.key, uuid: copy.uuid }]);
    if (at.reads) {
      await at.press().click();
      await rolled(true);
    }

    // The X puts the imported one back: once for one roll, and for good when saved.
    const back = await boardOf(at);
    await expect(back.socket).toContainText(T("swapped"));
    await back.socket.locator('[data-action="socketClear"]').click();
    await expect(back.socket).toContainText(copy.own.name);
    if (at.reads) {
      await once(back.board);
      await rolled(false);
      const last = await boardOf(at);
      await expect(last.socket).toContainText(copy.name);
      await last.socket.locator('[data-action="socketClear"]').click();
      await keep(last.board);
      await at.press().click();
      await rolled(false);
    } else await keep(back.board);
    await storedSetting(judge, SPACE, "tableSwaps").toHaveLength(0);
  } finally {
    await putSetting(judge, SPACE, "tableSwaps", was);
  }
}

/** A domain whose ruler answers to a lord's. */
async function vassal(/** @type {Ledger} */ ledger) {
  const [lord, ruler] = [await ledger.create("Actor", { name: "Sedge the lord", type: "character" }), await ledger.create("Actor", { name: "Osric of Reed", type: "character" })];
  const over = await ledger.create("Actor", { name: `Duchy of Sedge ${tagOf()}`, type: "acks-extras.domain", system: { rulerUuid: lord.uuid } });
  return ledger.create("Actor", { name: `Barony of Reed ${tagOf()}`, type: "acks-extras.domain", system: { rulerUuid: ruler.uuid, parentUuid: over.uuid } });
}

test("a vagary's board reads a changed copy once, always once saved, and the imported table when it is taken out @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const sheet = await openSheet(judge, (await vassal(ledger)).uuid);
  await tab(sheet, "realmMonth");
  await sheet.locator('[data-action="realmRecruiting"]').first().click();
  const at = onCard(judge, label("ACKS-DOMAINS.vagary.title.recruitment"));
  await at.count();
  await walks(judge, ledger, { key: "vagaries.recruitment", how: "marked", list: "entry", press: () => sheet.locator('[data-action="realmVagaries"][data-uuid]').first(), reads: at.reads });
});

test("a favor's board does @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const domain = await vassal(ledger);
  const sheet = await openSheet(judge, domain.uuid);
  await tab(sheet, "favors");
  const at = onCard(judge, label("ACKS-DOMAINS.favor.title"));
  await at.count();
  const again = judge.getByRole("dialog").filter({ hasText: label("ACKS-DOMAINS.favor.again", { name: domain.name }) });
  let rolls = 0;
  await walks(judge, ledger, {
    key: "domain.favorsDuties", how: "marked", list: "entry", press: () => press(sheet, "rollFavor"), reads: at.reads,
    // The month's second roll is asked about, and each one after it.
    confirm: async () => {
      rolls += 1;
      if (rolls > 1) await again.locator('button[data-action="yes"]').click();
    },
  });
});

test("a disease's and a party of strangers' boards do @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const { sheet } = await partyOf(judge, ledger, `Reed company ${tagOf()}`, [await ledger.create("Actor", { name: "Moss", type: "character" })]);
  await tab(sheet, "judge");
  const at = onCard(judge, F("disease.title"));
  await at.count();
  await walks(judge, ledger, { key: "encounters.diseases", how: "marked", press: () => press(sheet, "exposeDisease"), reads: at.reads });
  // A party of strangers makes a whole company of actors, so its board is saved and not rolled.
  await walks(judge, ledger, { key: "npcs.alignments", how: "marked", list: "alignment", press: () => press(sheet, "makeNpcParty") });
});

test("a building's, a person's and a show's boards do @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const place = await ledger.create("Actor", { name: `Reed quarter ${tagOf()}`, type: PLACE });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "gmSettings");
  await sheet.locator('[data-action="addMarket"]').click();
  await stored(judge, place.uuid, "system.market").toBeTruthy();
  await tab(sheet, "buildings");
  const rows = sheet.locator("[data-building-id]");
  let met = 0;
  await walks(judge, ledger, {
    key: "buildings.walls", how: "marked", press: () => press(sheet, "buildingMeet"),
    reads: async (copy, read) => {
      met += 1;
      await expect(rows).toHaveCount(met);
      // The building just met stands on top.
      const walls = sheet.locator('[data-building-field="walls"]');
      await expect.poll(async () => (await Promise.all((await walls.all()).map((one) => one.inputValue()))).at(0)?.includes(copy.tag)).toBe(read);
    },
  });

  // Who is met is written on the building as one line more.
  const own = rows.first();
  await own.locator('[data-building-field="type"]').selectOption("tavern");
  await expect(press(own, "buildingShow")).toBeVisible();
  for (const [key, action] of [["buildings.people", "buildingPerson"], ["buildings.shows", "buildingShow"]]) {
    const people = own.locator('[data-building-field="people"]');
    let [length, tagged] = [(await people.inputValue()).length, 0];
    await walks(judge, ledger, {
      key: String(key), how: "marked", list: "line", press: () => press(own, String(action)),
      reads: async (copy, read) => {
        await expect.poll(async () => (await people.inputValue()).length).toBeGreaterThan(length);
        const said = await people.inputValue();
        const now = [...said.matchAll(new RegExp(copy.tag, "gu"))].length;
        expect(now > tagged, `${key}: read from the copy`).toBe(read);
        [length, tagged] = [said.length, now];
      },
    });
  }
});

test("the boards that stock rooms and one room do @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const place = await ledger.create("Actor", { name: `Reed cellars ${tagOf()}`, type: PLACE, system: { stocking: { level: 1, rooms: 1, empty: null, trap: null } } });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "rooms");
  const rows = sheet.locator("[data-room-id]");
  const kind = (/** @type {Locator} */ row) => row.locator('[data-room-field="kind"]');
  let stocked = 0;
  await walks(judge, ledger, {
    key: "stocking.contents", how: "last", press: () => press(sheet, "roomStock"),
    reads: async (copy, read) => {
      stocked += 1;
      await expect(rows).toHaveCount(stocked);
      await expect(kind(rows.last())).toHaveValue(wordsOf(copy.own.data, read ? -1 : 0));
    },
  });
  const row = rows.first();
  await walks(judge, ledger, {
    key: "stocking.contents", how: "last", press: () => press(row, "roomAgain"),
    reads: async (copy, read) => {
      await expect(kind(row)).toHaveValue(wordsOf(copy.own.data, read ? -1 : 0));
    },
  });
});

test("a trial's board does @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const ids = ["a", "b", "c", "d", "e"];
  const faction = await ledger.create("Actor", {
    name: `Reed hands ${tagOf()}`, type: "acks-extras.faction",
    system: { kind: "syndicate", syndicate: { marketClass: 4, treasuryGp: 1000 }, arrests: ids.map((id) => ({ id, name: `Reed ${id}`, level: 1, crime: "theft", since: 0, days: 0, lawyer: 0, bribe: 0, briber: false, modifier: 0 })) },
  });
  const sheet = await openSheet(judge, faction.uuid);
  await tab(sheet, "trials");
  const at = onCard(judge, label("ACKS-FACTIONS.hijinks.card.trial"));
  await at.count();
  // One caught hand stands one trial.
  let turn = 0;
  await walks(judge, ledger, {
    key: "hijinks.verdicts", how: "marked", press: () => sheet.locator(`[data-arrest="${ids[turn]}"] [data-action="arrestTrial"]`),
    reads: async (copy, read) => {
      await at.reads(copy, read);
      turn += 1;
    },
  });
});

/** A crew of two aboard a ship under sail, on the party sheet's Wind tab. */
async function aboard(/** @type {Page} */ judge, /** @type {Ledger} */ ledger) {
  const ration = (/** @type {string} */ name, /** @type {string} */ kind) => ({ name, type: "item", system: { quantity: 400 }, flags: { [SPACE]: { provision: { kind, perUnit: 1, fresh: false } } } });
  const ship = await ledger.create("Actor", {
    name: `Reed Petrel ${tagOf()}`, type: "acks-extras.vehicle",
    system: { kind: "sea", shp: { value: 60, max: 60 }, speeds: { voyageSail: 72, voyageOar: 30 }, crew: { roles: [{ key: "sailors", required: 2, aboard: 2, motive: true }] } },
    items: [ration("Biscuit", "food"), ration("Water cask", "water")],
  });
  const people = [await ledger.create("Actor", { name: "Moss", type: "character" }), await ledger.create("Actor", { name: "Sedge", type: "character" })];
  const { sheet } = await partyOf(judge, ledger, `Reed voyage ${tagOf()}`, people);
  await putToSea(judge, people.map((one) => one.uuid), ship.uuid);
  return { ship, sheet };
}

test("the wind's board and a day at sea's do @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const { ship, sheet } = await aboard(judge, ledger);
  await tab(sheet, "wind");
  const strength = (/** @type {Copy} */ copy) => label(`ACKS-VEHICLES.wind.${wordsOf(copy.own.data, -1)}`);
  const wind = onCard(judge, F("sea.wind.title"), strength);
  await wind.count();
  await walks(judge, ledger, { key: "voyages.windStrength", how: "last", press: () => press(sheet, "seaWindRoll"), reads: wind.reads });

  await tab(sheet, "mode");
  const dayBoard = async (/** @type {number} */ sockets) => {
    const board = await opens(press(sheet, "travelEndDay"), "right");
    await expect(board).toContainText(F("sea.day.boardTitle", { ship: ship.name }));
    await expect(board.locator("[data-bucket]")).toHaveCount(sockets);
    await shut(board);
  };
  // The wind rolled above stands for its own day, whose board holds no table; the next day rolls its own.
  await dayBoard(0);
  // The table's question before the hours pass is walked in sea-aboard.spec.mjs; here each day closes at its press.
  const asks = await putSetting(judge, "acks-extras", "automateTableTime", false);
  try {
    await press(sheet, "travelEndDay").click();
    await expect.poll(() => cardsHolding(judge, F("sea.day.title"))).toBeGreaterThan(0);
    await dayBoard(2);
    // The wind's quarter is read back off the board the next press opens: it is named in the day's card by its heading.
    // The table's last row is the water's usual wind, a west wind here.
    const day = onCard(judge, F("sea.day.title"), (copy) => {
      const quarter = wordsOf(copy.own.data, -1);
      return F(`sea.from`, { heading: F(`where.compass.${quarter === "usual" ? "w" : quarter}`) });
    });
    await day.count();
    await walks(judge, ledger, { key: "voyages.windDirection", how: "last", press: () => press(sheet, "travelEndDay"), reads: day.reads });
  } finally {
    await putSetting(judge, "acks-extras", "automateTableTime", asks);
  }
});

test("the sky is rolled on a card for the Judge alone, keeps its dice for the day, says what a hand changed, reads a copy once, and has no wind aboard @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const one = await ledger.create("Actor", { name: "Moss", type: "character", ownership: { default: 0, [seat]: 3 } });
  const { uuid, sheet } = await partyOf(judge, ledger, `Reed walkers ${tagOf()}`, [one], { ownership: { default: 2 } });
  await fixtures.travelMode(sheet, "journey");
  await tab(sheet, "hand");
  const climate = sheet.locator('select[name="travel.override.climate"]');
  await climate.selectOption({ index: 1 });
  await tab(sheet, "sky");
  const roll = press(sheet, "travelWeatherRoll");
  const copy = await copyRules(judge, ledger, "weather.dailyWind", "last");
  await expect(roll).toBeEnabled();
  const W = (/** @type {string} */ key) => F(`travel.weather.${key}`);
  const title = W("card.title");
  const newest = async (/** @type {() => Promise<void>} */ act) => {
    const before = await cardsHolding(judge, title);
    await act();
    await expect.poll(() => cardsHolding(judge, title)).toBe(before + 1);
    return card(judge, title);
  };
  const last = label(`ACKS-VEHICLES.wind.${wordsOf(copy.own.data, -1)}`);
  await rig(judge, LOWEST);

  // Each of the four rows with its dice; nothing on the player's seat.
  const told = await newest(() => roll.click());
  for (const row of ["temperature", "night", "precipitation", "wind"]) await expect(told).toContainText(W(row));
  await expect(told).not.toContainText(W("card.kept"));
  await expect(await card(player, title)).toHaveCount(0);
  const said = (await told.innerText()).match(/^.*2d6.*$/gmu) ?? [];

  // The same day keeps its dice.
  await rig(judge, 0);
  const again = await newest(() => roll.click());
  await expect(again).toContainText(W("card.kept"));
  for (const line of said) await expect(again).toContainText(line);

  // The board: three sockets under one line, their headings nearer their own box, one filled button.
  const board = await opens(roll, "right");
  await board.locator("details > summary").click();
  await expect(board.locator("[data-bucket]")).toHaveCount(3);
  await picture(board, "sky-board-tables");
  // One more than the climate and season give, which differs by the world's date.
  const figure = board.locator('input[type="number"]').first();
  await figure.fill(String(Number(await figure.inputValue()) + 1));
  const changed = await newest(() => once(board));
  await expect(changed).toContainText(label("ACKS-LIB.throwDialog.changed", { changes: "" }).trim());

  // A copy whose words the module cannot read is refused; one that reads is taken for one roll, which throws the day again.
  const { board: copied, socket } = await boardOf({ key: "weather.dailyWind", how: "last", press: () => roll });
  await fillSocket(socket, copy.uuid);
  const swapped = await newest(() => once(copied));
  await expect(swapped).toContainText(last);
  await expect(await newest(() => roll.click())).toContainText(last);

  // The player's right click opens no board.
  const theirs = await openSheet(player, uuid);
  await tab(theirs, "sky");
  await press(theirs, "travelWeatherRoll").click({ button: "right" });
  await expect(player.locator("[data-board-table]")).toHaveCount(0);

  const sea = await aboard(judge, ledger);
  await tab(sea.sheet, "hand");
  await sea.sheet.locator('select[name="travel.override.climate"]').selectOption({ index: 1 });
  await tab(sea.sheet, "sky");
  const atSea = await newest(() => press(sea.sheet, "travelWeatherRoll").click());
  await expect(atSea).toContainText(W("precipitation"));
  await expect(atSea.getByText(W("wind"), { exact: true })).toHaveCount(0);
});

test("an investment month's board does @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const M = (/** @type {string} */ key, data = {}) => label(`ACKS-MARKETS.invest.${key}`, data);
  const owner = await ledger.create("Actor", { name: "Reed investor", type: "character" });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 20_000, coppervalue: 100 } }, { parent: owner.uuid });
  const place = await ledger.create("Actor", { name: `Reed town ${tagOf()}`, type: PLACE, system: { market: { marketClassOverride: 4 } } });
  const sheet = await openSheet(judge, place.uuid);
  await expect(() => tab(sheet, "ventures")).toPass({ timeout: 40_000 });
  await pickFrom(sheet.locator('[data-tab="ventures"] [data-trade-trader]'), owner.uuid);
  await sheet.locator('[data-venture-view="holdings"]').click();
  const form = await opens(sheet.locator('[data-holding="invest"]'));
  await form.locator('[name="investName"]').fill("Reed looms");
  await form.locator('[name="investKind"]').selectOption("business");
  await form.locator('[name="investRisk"]').selectOption({ index: 1 });
  await form.locator('[name="investGp"]').fill("5000");
  // The town stands on no map, so the investor is not there: Invest is grey, and a Judge's right click passes it.
  const ok = form.locator('footer button[data-action="ok"]');
  await expect(ok).toHaveAttribute("aria-disabled", "true");
  await pressIt(ok, "right");
  await expect(sheet.locator('[data-venture-panel="holdings"]')).toContainText("Reed looms");
  // A month's fortune is thrown for once a whole month has passed since the coin went in, which the next month's start may not be.
  await advanceMonths(judge, 2);
  await expect(sheet.locator('[data-holding="fortune"]').first()).toBeVisible();
  // Each roll fills the month's form, which is left unwritten.
  const month = judge.getByRole("dialog").filter({ hasText: M("formTitle", { name: "Reed looms" }) });
  await walks(judge, ledger, {
    key: "fortunes.business", how: "marked", press: () => sheet.locator('[data-holding="fortune"]').first(),
    reads: async (copy, read) => {
      const note = month.locator('[name="note"]');
      await (read ? expect(note).toHaveValue(new RegExp(copy.tag, "u")) : expect(note).not.toHaveValue(new RegExp(copy.tag, "u")));
      await shut(month);
    },
  });
});

test("an experiment's board does, an ordinary work's has no socket, and the mishap's own buttons do @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const R = (/** @type {string} */ key, data = {}) => label(`ACKS-MAGIC.research.${key}`, data);
  const mage = await ledger.create("Actor", { name: "Moss the mage", type: "character", system: { details: { class: "Mage", level: 11 }, scores: { int: { value: 16 } } } });
  const kind = { kind: "necromancy", researcher: mage.uuid, gp: 15_000 };
  const creature = { hd: 5, extraHd: null, minor: null, major: 1, undead: false, unwilling: false, mindless: false };
  const experiment = { method: "method2", picks: ["", ""] };
  const ids = ["a", "b", "c", "d", "e"];
  const more = ["necromancy", "spell"].flatMap((of) => Array.from({ length: 10 }, (_, n) => `${of}-${n + 1}`));
  const done = new Set();
  const works = [
    ...more.map((id) => finishedWork({ ...kind, kind: id.replace(/-\d+$/u, ""), id, name: `Reed work ${id}`, more: { level: 1, creature, experiment } })),
    ...ids.map((id) => finishedWork({ ...kind, id, name: `Reed bones ${id}`, more: { creature, experiment } })),
    finishedWork({ ...kind, id: "plain", name: "Reed plain bones", more: { creature } }),
  ];
  const facilities = { library: 15_000, workshop: null, laboratory: null, mortuary: 15_000 };
  const place = await ledger.create("Actor", { name: `Reed tower ${tagOf()}`, type: PLACE, flags: magicFlags({ facilities, projects: works }) });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "research");
  const work = (/** @type {string} */ id) => sheet.locator(`[data-project-id="${id}"]`);
  const finish = (/** @type {string} */ id) => press(work(id), "finishResearchProject");
  const show = async (/** @type {string} */ id) => {
    if (!(await finish(id).isVisible())) await sheet.locator(`[data-pick-project="${id}"]`).click();
  };

  await show("plain");
  const ordinary = await opens(finish("plain"), "right");
  await expect(ordinary.locator("[data-bucket]")).toHaveCount(0);
  await shut(ordinary);

  // The lowest face always fails, and an experiment that fails comes to a mishap. Each work is thrown once.
  let turn = 0;
  await show("a");
  await walks(judge, ledger, {
    key: "experiments.mishaps", how: "marked", press: () => finish(String(ids[turn])),
    reads: async (copy, read) => {
      const said = await card(judge, R("card.title", { name: `Reed bones ${ids[turn]}` }));
      await (read ? expect(said).toContainText(copy.tag) : expect(said).not.toContainText(copy.tag));
      turn += 1;
      if (ids[turn]) await show(String(ids[turn]));
    },
  });

  // Two of the mishaps send their maker to a table of its own, by a button on the card. The mishaps are thrown in turn until both have.
  for (const table of ["mutations", "signatures"]) {
    const button = judge.locator(`#chat [data-action="researchAftermath"][data-table="${table}"]`);
    for (const id of more) {
      if (await button.count()) break;
      if (done.has(id)) continue;
      done.add(id);
      await show(id);
      await faces(judge, [[1, 20], [Number(/\d+$/u.exec(id)?.[0]), 10]]);
      await finish(id).click();
      await expect(await card(judge, R("card.title", { name: `Reed work ${id}` }))).toBeVisible();
    }
    await expect(button.last(), `a mishap offers ${table}`).toBeVisible();
    const at = onCard(judge, R(`aftermath.cite.${table}`));
    await at.count();
    await walks(judge, ledger, { key: `experiments.${table}`, how: "marked", press: () => button.last(), reads: at.reads });
  }
});

test("a critical hit's failed save reads the copy, the player's press reads the saved one, and neither a player's nor a second Judge's board has a socket @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const scene = await ledger.create("Scene", { name: `Reed yard ${tagOf()}`, width: 1000, height: 1000 });
  const by = await ledger.create("Actor", { name: `Reed striker ${tagOf()}`, type: "character" });
  const struck = await ledger.create("Actor", { name: `Moss ${tagOf()}`, type: "character", ownership: { default: 0, [seat]: 3 } });
  const token = await ledger.create("Token", { name: struck.name, actorId: struck.id, actorLink: true, x: 400, y: 400 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  const key = "optionalRules.criticalHits.character";
  const copy = await copyRules(judge, ledger, key, "marked");
  const title = label("ACKS-EQUIPMENT.critical.title", { attacker: by.name, target: struck.name });
  const effect = label("ACKS-EQUIPMENT.critical.effectTitle", { target: struck.name });
  const save = async (/** @type {Page} */ page) => (await card(page, title)).locator('[data-action="itemRun.roll"]').first();
  const was = await putSetting(judge, SPACE, "tableSwaps", []);
  try {
    await rig(judge, LOWEST);
    await rig(player, LOWEST);
    await criticalHit(judge, by.uuid, token.uuid);
    const mine = await save(judge);
    const { board, socket } = await boardOf({ key, how: "marked", press: () => mine });
    await fillSocket(socket, copy.uuid);
    await once(board);
    await expect(await card(judge, effect)).toContainText(copy.tag);

    await criticalHit(judge, by.uuid, token.uuid);
    const other = await save(judge);
    const kept = await boardOf({ key, how: "marked", press: () => other });
    await fillSocket(kept.socket, copy.uuid);
    await keep(kept.board);
    // The player's own board changes no table, and its press rolls on the one the Judge saved.
    const theirs = await save(player);
    const own = await opens(theirs, "right");
    await expect(own.locator('button[data-action="once"]')).toBeVisible();
    await expect(own.locator("[data-board-table] [data-bucket]")).toHaveCount(0);
    await player.keyboard.press("Escape");
    await expect(own).toHaveCount(0);
    const before = await cardsHolding(judge, effect);
    await theirs.click();
    await expect.poll(() => cardsHolding(judge, effect)).toBe(before + 1);
    await expect(await card(judge, effect)).toContainText(copy.tag);
  } finally {
    await putSetting(judge, SPACE, "tableSwaps", was);
  }
});

test("a saved copy is still read after a reload, an edit of it is read by the next roll, and deleting it brings the imported table back @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const domain = await vassal(ledger);
  const key = "vagaries.recruitment";
  const copy = await copyRules(judge, ledger, key, "marked");
  const was = await putSetting(judge, SPACE, "tableSwaps", [{ key, uuid: copy.uuid }]);
  const title = label("ACKS-DOMAINS.vagary.title.recruitment");
  const roll = async () => {
    const sheet = await openSheet(judge, domain.uuid);
    await tab(sheet, "realmMonth");
    const at = sheet.locator('[data-action="realmVagaries"][data-uuid]').first();
    if (!(await at.isVisible())) await sheet.locator('[data-action="realmRecruiting"]').first().click();
    const before = await cardsHolding(judge, title);
    await at.click();
    await expect.poll(() => cardsHolding(judge, title)).toBeGreaterThan(before);
    return card(judge, title);
  };
  try {
    await leave(judge);
    await rejoin(judge);
    await rig(judge, LOWEST);
    await expect(await roll()).toContainText(copy.tag);
    await reword(judge, copy.uuid, copy.tag, `${copy.tag}-edited`);
    await expect(await roll()).toContainText(`${copy.tag}-edited`);
    await removeDoc(judge, copy.uuid);
    const said = await roll();
    await expect(said).not.toContainText(copy.tag);
  } finally {
    await putSetting(judge, SPACE, "tableSwaps", was);
  }
});
