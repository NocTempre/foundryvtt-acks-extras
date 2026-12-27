/**
 * Two clients writing one coin or stack at the same moment both count: the
 * goods turn spans every client (`scripts/lib/goods-turn.mjs`). Each seat fires
 * its calls at a shared instant and the totals are read back: a Judge and an
 * Assistant minting onto one holder, two windows of one Judge's seat, two
 * players handing coin over with a Judge connected and with none, a token's
 * own actor, a Judge's transfer beside a player's pay-in, a stack's Split
 * beside a hand-over of the same stack. The keeper's failure modes run too: a
 * keeper that closes mid-loop, one in a hidden tab, one that stays silent. Every
 * document here is the test's own and is swept at its end; a Judge's window
 * that leaves the world for a test is back before the sweep.
 *
 * This is the live two-client check of the coin race, kept as a spec
 * (T-1039); no offline suite can see two clients.
 */
import {
  test as base, expect, label, live, openSheet, tab, shut,
  Crew, LOAD_MS, N, OWNER, secondWindow, leave, rejoin, look, held, cp, units, fire, race, refused, allWent, playerIds, person, tagOf,
} from "../fixtures.mjs";

live(import.meta.url);

const replaces = { annotation: { type: "replaces", description: "T-1039" } };

const test = base.extend({
  crew: [async ({ browser }, use) => {
    const crew = new Crew(browser);
    await use(crew);
    await crew.drop();
  }, { scope: "worker" }],
  /** A Trusted Player's page. */
  trusted: [async ({ crew }, use) => use(await crew.page()), { timeout: LOAD_MS }],
  /** What the Trusted Player's page logged, which the base test's own check does not read. */
  logged: [async ({ crew }, use) => {
    await use();
    expect(crew.errors(), "errors the Trusted Player's page logged").toEqual([]);
  }, { auto: true }],
});

/**
 * The fixtures of two players handing coin to one holder: each gives from a
 * character that holds `givenFrom` gold, to a holder that holds `holderGp`
 * (none: no gold row, so both seats race its create).
 */
async function handSetup({ judge, ledger, givenFrom, holderGp }) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const holder = await person(ledger, `Coin turn holder ${tag}`, { gp: holderGp, owners: { [ids.player]: OWNER, [ids.trusted]: OWNER } });
  const giverP = await person(ledger, `Coin turn giver P ${tag}`, { gp: givenFrom, owners: { [ids.player]: OWNER } });
  const giverT = await person(ledger, `Coin turn giver T ${tag}`, { gp: givenFrom, owners: { [ids.trusted]: OWNER } });
  return { holder, giverP, giverT, givenFrom, holderGp };
}

/**
 * Each player hands over `N` gold pieces, one gold piece a call, all at once,
 * and `reader`'s page says what the three characters hold after.
 * @returns {Promise<number>} the milliseconds the race took
 */
async function handRun({ reader, player, trusted }, { holder, giverP, giverT, givenFrom, holderGp }) {
  expect((await held(reader, holder.uuid)).rows, "the holder's coin rows at the start").toBe(holderGp === null ? 0 : 1);
  const started = Date.now();
  const runs = await race([
    [player, "hand", { from: giverP.uuid, to: holder.uuid, row: giverP.row.id }],
    [trusted, "hand", { from: giverT.uuid, to: holder.uuid, row: giverT.row.id }],
  ]);
  const took = Date.now() - started;
  allWent(runs);
  await expect.poll(() => cp(reader, holder.uuid), { timeout: 20_000 }).toBe((holderGp ?? 0) * 100 + N * 2 * 100);
  expect((await held(reader, holder.uuid)).rows, "the holder's coin rows at the end").toBe(1);
  for (const giver of [giverP, giverT]) {
    await expect.poll(() => cp(reader, giver.uuid), { timeout: 20_000 }).toBe((givenFrom - N) * 100);
    // A row the last take empties is deleted, not left at none.
    if (givenFrom === N) expect((await held(reader, giver.uuid)).rows, "the emptied giver's coin rows").toBe(0);
  }
  return took;
}

test("a Judge and an Assistant minting onto one holder count both", replaces, async ({ judge, judge2, ledger }) => {
  for (const gp of [5, null]) {
    const holder = await person(ledger, `Coin turn mint holder ${tagOf()}`, { gp });
    allWent(await race([[judge, "mint", { holder: holder.uuid }], [judge2, "mint", { holder: holder.uuid }]]));
    await expect.poll(() => cp(judge, holder.uuid), { timeout: 20_000 }).toBe((gp ?? 0) * 100 + N * 2 * 100);
    // A holder with no gold row has one made, once.
    expect((await held(judge, holder.uuid)).rows).toBe(1);
  }
});

test("two windows of one Judge's seat count both", replaces, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const { win, errors } = await secondWindow(judge);
  try {
    await expect.poll(async () => (await look(judge, "census")).settled && (await look(win, "census")).settled).toBe(true);
    const [one, two] = [await look(judge, "census"), await look(win, "census")];
    expect([one.isLead, two.isLead].filter(Boolean), "windows that lead the seat").toHaveLength(1);
    expect(one.lead).toBe(two.lead);
    const holder = await person(ledger, `Coin turn windows ${tagOf()}`, { gp: 5 });
    allWent(await race([[judge, "mint", { holder: holder.uuid }], [win, "mint", { holder: holder.uuid }]]));
    await expect.poll(() => cp(judge, holder.uuid), { timeout: 20_000 }).toBe(500 + N * 2 * 100);
  } finally {
    await win.close();
  }
  expect(errors, "errors the second window logged").toEqual([]);
});

test("two players' hand-overs count both while a Judge is connected", replaces, async ({ judge, player, trusted, ledger }) => {
  const seats = { reader: judge, player, trusted };
  await handRun(seats, await handSetup({ judge, ledger, givenFrom: 100, holderGp: 5 }));
  // Givers holding exactly what they give, to a holder with no gold row: the last take deletes the row and both seats race the create.
  await handRun(seats, await handSetup({ judge, ledger, givenFrom: N, holderGp: null }));
});

test("two players' hand-overs count both with no Judge connected", replaces, async ({ judge, judge2, player, trusted, ledger }) => {
  test.setTimeout(900_000);
  const made = [await handSetup({ judge, ledger, givenFrom: 100, holderGp: 5 }), await handSetup({ judge, ledger, givenFrom: N, holderGp: null })];
  await leave(judge);
  await leave(judge2);
  try {
    await expect.poll(() => look(player, "activeGM")).toBeNull();
    for (const fixtures of made) await handRun({ reader: player, player, trusted }, fixtures);
  } finally {
    await rejoin(judge);
    await rejoin(judge2);
  }
});

test("two Judges' mints count on an unlinked token's own actor", replaces, async ({ judge, judge2, ledger }) => {
  const tag = tagOf();
  const scene = await ledger.create("Scene", { name: `Coin turn scene ${tag}`, width: 1000, height: 1000 });
  const base = await person(ledger, `Coin turn token actor ${tag}`, { gp: 5 });
  const token = await ledger.create("Token", { name: `Coin turn token ${tag}`, actorId: base.actor.id, actorLink: false, x: 100, y: 100 }, { parent: scene.uuid });
  expect(await look(judge, "linked", token.uuid), "whether the token is linked to its actor").toBe(false);
  allWent(await race([[judge, "mint", { holder: token.uuid }], [judge2, "mint", { holder: token.uuid }]]));
  await expect.poll(() => cp(judge, token.uuid), { timeout: 20_000 }).toBe(500 + N * 2 * 100);
  await expect.poll(() => cp(judge2, token.uuid), { timeout: 20_000 }).toBe(500 + N * 2 * 100);
});

test("coin and goods sent to a token that is not there are refused, said on screen, and stay with the giver", replaces, async ({ judge, ledger }) => {
  const giver = await person(ledger, `Coin turn giver ${tagOf()}`, { gp: 5 });
  const nowhere = "Scene.aaaaaaaaaaaaaaaa.Token.aaaaaaaaaaaaaaaa";
  for (const [call, args] of /** @type {[string, Record<string, string>][]} */ ([["mint", { holder: nowhere }], ["credit", { holder: nowhere }], ["transfer", { from: giver.uuid, to: nowhere }], ["hand", { from: giver.uuid, to: nowhere, row: giver.row.id }]])) {
    expect(refused(await fire(judge, 0, call, args, 1)), `${call} is refused`).toHaveLength(1);
    await expect(judge.locator("#notifications li").filter({ hasText: label("ACKS-LIB.storage.missing") }).first()).toBeVisible();
  }
  expect(await cp(judge, giver.uuid)).toBe(500);
});

test("an Assistant's transfer and a player's pay-in count both at a place", replaces, async ({ judge, judge2, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const place = await ledger.create("Actor", { name: `Coin turn place ${tag}`, type: "acks-extras.location", system: {}, ownership: { default: 0, [ids.player]: OWNER, [ids.trusted]: OWNER } });
  const house = await person(ledger, `Coin turn payer J ${tag}`, { gp: 100 });
  const mine = await person(ledger, `Coin turn payer P ${tag}`, { gp: 100, owners: { [ids.player]: OWNER } });
  allWent(await race([
    [judge2, "transfer", { from: house.uuid, to: place.uuid }],
    [player, "give", { from: mine.uuid, to: place.uuid, row: mine.row.id }],
  ]));
  await expect.poll(() => cp(judge, place.uuid), { timeout: 20_000 }).toBe(N * 2 * 100);
  await expect.poll(() => cp(judge, house.uuid), { timeout: 20_000 }).toBe((100 - N) * 100);
  await expect.poll(() => cp(judge, mine.uuid), { timeout: 20_000 }).toBe((100 - N) * 100);
});

test("a keeper that closes mid-loop leaves the other player's calls finishing", replaces, async ({ judge, judge2, player, trusted, crew, ledger }) => {
  test.setTimeout(900_000);
  // Long enough loops that the keeper goes with most of them still to run.
  const loop = 120;
  const made = await handSetup({ judge, ledger, givenFrom: loop + 30, holderGp: 5 });
  await leave(judge);
  await leave(judge2);
  try {
    await expect.poll(() => look(player, "activeGM")).toBeNull();
    const timings = await look(player, "timings");
    const t0 = Date.now() + 4000;
    const theirs = fire(trusted, t0, "hand", { from: made.giverT.uuid, to: made.holder.uuid, row: made.giverT.row.id }, loop).catch(() => null);
    const mineRun = fire(player, t0, "hand", { from: made.giverP.uuid, to: made.holder.uuid, row: made.giverP.row.id }, loop);
    // The keeper, the Trusted Player, goes once a few of the calls have landed.
    await expect.poll(() => cp(player, made.holder.uuid), { timeout: 60_000 }).toBeGreaterThanOrEqual(500 + 5 * 100);
    await crew.drop();
    const run = await mineRun;
    await theirs;
    test.info().annotations.push({ type: "measured", description: `the player's ${loop} calls took ${run.ms} ms with the keeper closing mid-loop (heardMs ${timings?.heardMs ?? "-"}, turnMs ${timings?.turnMs ?? "-"})` });
    expect(refused(run), "calls that threw or were refused").toEqual([]);
    // The keeper's disconnect releases its waiters at once, so the loop never
    // sits out turnMs; a bound above turnMs would pass a stalled hand-over.
    expect(run.ms, "the calls' wall time").toBeLessThan((timings?.heardMs ?? 3000) + 12_000);
    await expect.poll(() => cp(player, made.giverP.uuid), { timeout: 20_000 }).toBe(30 * 100);
  } finally {
    await rejoin(judge);
    await rejoin(judge2);
  }
});

test("a keeper in a hidden tab still orders two players' hand-overs", replaces, async ({ judge, player, trusted, ledger }) => {
  const made = await handSetup({ judge, ledger, givenFrom: 100, holderGp: 5 });
  const blank = await judge.context().newPage();
  try {
    await blank.bringToFront();
    const state = await look(judge, "visibility");
    // A browser that keeps the tab shown leaves the case unexercised, and the run says so.
    test.fixme(state !== "hidden", `the keeper's tab reads ${state}: a hidden keeper is not exercised`);
    const took = await handRun({ reader: judge, player, trusted }, made);
    test.info().annotations.push({ type: "measured", description: `${N * 2} hand-overs took ${took} ms with the keeper's tab hidden` });
  } finally {
    await blank.close();
  }
});

test("a window's own writes each cost a round trip and the slowest turn stays inside the lease", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const holder = await person(ledger, `Coin turn timing ${tagOf()}`, { gp: 5, owners: { [ids.player]: OWNER } });
  // One write at a time, each timed by the page that made it.
  const each = [];
  for (let i = 0; i < 20; i++) each.push((await fire(player, 0, "credit", { holder: holder.uuid }, 1)).ms);
  await expect.poll(() => cp(judge, holder.uuid), { timeout: 20_000 }).toBe(500 + 20 * 100);
  const [timings, transport] = [await look(player, "timings"), await look(player, "transport")];
  const slowest = Math.max(...each);
  test.info().annotations.push({ type: "measured", description: `20 sequential writes: ${Math.round(each.reduce((a, b) => a + b, 0) / 20)} ms each, slowest ${slowest} ms, lease ${timings?.leaseMs ?? "-"} ms; transport ${JSON.stringify(transport)}` });
  expect(slowest, "the slowest write against the lease").toBeLessThan(timings?.leaseMs ?? 15_000);
});

test("a stack's Split beside a hand-over of the same stack keeps every unit, and two presses of the scissors both count", replaces, async ({ judge, player, trusted, ledger }) => {
  test.setTimeout(600_000);
  const tag = tagOf();
  const ids = await playerIds(judge);
  const both = { [ids.player]: OWNER, [ids.trusted]: OWNER };
  const from = await person(ledger, `Coin turn stack holder ${tag}`, { owners: both });
  const to = await person(ledger, `Coin turn stack taker ${tag}`, { owners: both });
  const name = `Coin turn cloaks ${tag}`;
  // An item with somewhere to be worn, which its name gives it: its stack splits one out.
  const stack = await ledger.create("Item", { name, type: "item", system: { quantity: 30 } }, { parent: from.uuid });
  expect(await look(judge, "splits", [from.uuid, stack.id]), "the stack can split").toBe(true);

  allWent(await race([
    [player, "split", { owner: from.uuid, row: stack.id }, 10],
    [trusted, "hand", { from: from.uuid, to: to.uuid, row: stack.id }, 10],
  ]));
  await expect.poll(() => units(judge, from.uuid, name), { timeout: 20_000 }).toBe(20);
  await expect.poll(() => units(judge, to.uuid, name), { timeout: 20_000 }).toBe(10);

  // The scissors, pressed in two seats' sheets at once.
  const giver = String(from.uuid);
  const sheets = [await openSheet(player, giver), await openSheet(trusted, giver)];
  for (const sheet of sheets) await tab(sheet, "equipment");
  const scissors = sheets.map((sheet) => sheet.locator(`[data-item-id="${stack.id}"] [data-action="splitStack"]`));
  const before = await look(judge, "count", [from.uuid, stack.id]);
  await Promise.all(scissors.map((button) => button.click()));
  await expect.poll(() => look(judge, "count", [from.uuid, stack.id]), { timeout: 20_000 }).toBe(before - 2);
  expect(await units(judge, from.uuid, name), "the units on the holder after both presses").toBe(20);
  for (const sheet of sheets) await shut(sheet);
});

test("a keeper that stays silent costs one wait of heardMs and the writes still land", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const holder = await person(ledger, `Coin turn silent ${tagOf()}`, { gp: 5, owners: { [ids.player]: OWNER } });
  const heardMs = (await look(player, "timings"))?.heardMs ?? 3000;
  // The keeper's page is held in a loop across the instant the calls start, so it answers nothing for longer than heardMs.
  const stalled = look(judge, "stall", heardMs + 3000);
  const run = (await race([[player, "credit", { holder: holder.uuid }]], 500))[0];
  await stalled;
  test.info().annotations.push({ type: "measured", description: `${N} writes took ${run.ms} ms with a silent keeper (heardMs ${heardMs})` });
  expect(refused(run), "calls that threw or were refused").toEqual([]);
  expect(run.ms, "one wait of heardMs, then writes unordered").toBeGreaterThanOrEqual(heardMs - 200);
  expect(run.ms, "no wait beyond it").toBeLessThan(heardMs + 8000);
  await expect.poll(() => cp(judge, holder.uuid), { timeout: 20_000 }).toBe(500 + N * 100);
});
