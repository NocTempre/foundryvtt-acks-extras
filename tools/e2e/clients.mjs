/** Page reads and the calls every seat fires at one shared instant, for a spec of more than one client; a spec reaches them through `fixtures.mjs` and runs no page code itself. */
import { expect, test } from "@playwright/test";
import { machine } from "./env.mjs";
import { openSeat, recordConsole } from "./seat.mjs";

/** A seat's load allowance in ms, the calls each seat fires at the shared instant, and Foundry's ownership level Owner. */
export const [LOAD_MS, N, OWNER] = [300_000, 20, 3];

/** The Trusted Player's seat: opened by the first test that asks and again after a test closed it; `errors` is what its page logged since last asked. */
export class Crew {
  #browser;
  seat = null;
  constructor(browser) { this.#browser = browser; }
  async page() { this.seat ??= await openSeat(this.#browser, { name: "trusted", role: "TRUSTED" }); return this.seat.page; }
  errors() { return this.seat?.errors.splice(0) ?? []; }
  async drop() { const { seat } = this; this.seat = null; await seat?.close().catch(() => {}); }
}

const ready = (page) => page.waitForFunction(() => globalThis.game?.ready && (globalThis.canvas?.ready || !game.scenes.viewed), null, { timeout: LOAD_MS });

/** A second window of a seat, in the seat's own context: its page and the errors it logs. Everything it logs also goes to the seat's console ring, as window `second`. */
export async function secondWindow(page) {
  const errors = [];
  const win = await page.context().newPage();
  win.on("pageerror", (e) => errors.push(e.message));
  win.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  recordConsole(win, "second");
  await win.goto(`${machine().origin}/game`);
  await ready(win);
  return { win, errors };
}

/** A window leaves the world, for a file of the module's origin (a blank page refuses the seat's script its storage), its icon request answered so no failed load is logged. */
export async function leave(page) {
  await page.context().route("**/favicon.ico", (route) => route.fulfill({ status: 204 }));
  await page.goto(`${machine().origin}/modules/acks-extras/module.json`);
}

/** A window that left comes back. */
export async function rejoin(page) {
  await page.goto(`${machine().origin}/game`);
  await ready(page);
  await page.evaluate(() => { globalThis.__acksSeen = new Set(game.messages.keys()); });
}

/** Put a page as a test finds it: no window open, no token controlled, the scene navigation collapsed (its open list covers the canvas's top left), the sidebar's folders shut, true dice, and the cards that stand counted as seen. */
export const reset = (/** @type {import("@playwright/test").Page} */ page) => page.evaluate(async () => {
  /** @typedef {{ hasFrame?: boolean, close: (options: { animate: boolean }) => Promise<unknown> }} Win */
  const { canvas: map, CONFIG: config, foundry: api, game: world, ui: side, __acksUniform: dice } = /** @type {{ canvas: { tokens?: { releaseAll: () => void } }, CONFIG: { Dice: { randomUniform: unknown } }, foundry: { applications: { instances: Map<string, Win> }, canvas: { interaction: { MouseInteractionManager: { LONG_PRESS_DURATION_MS: number } } } }, game: { messages: Map<string, unknown> }, ui: Record<string, { rendered: boolean, collapseAll: () => void }> & { notifications: { clear: () => void }, windows: Record<string, Win> }, __acksUniform?: unknown }} */ (/** @type {unknown} */ (globalThis));
  const windows = [...api.applications.instances.values()].filter((app) => app.hasFrame);
  for (const app of [...windows, ...Object.values(side.windows)]) {
    // One that refuses stays, and the test says so.
    await Promise.try(() => app.close({ animate: false })).catch(() => null);
  }
  side.notifications.clear();
  map.tokens?.releaseAll();
  document.querySelector('#scene-navigation.expanded [data-action="toggleExpand"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const { compendium, actors, items, journal, scenes, tables } = side;
  for (const directory of [compendium, actors, items, journal, scenes, tables]) if (directory?.rendered) directory.collapseAll(); // A player's page never draws some of them, and core throws there.
  api.canvas.interaction.MouseInteractionManager.LONG_PRESS_DURATION_MS = 60_000;
  if (dice) config.Dice.randomUniform = dice;
  Reflect.set(globalThis, "__acksSeen", new Set(world.messages.keys()));
});

/** One read of a page: census (who leads its seat), timings (the goods turn's), activeGM, transport, visibility, linked (a token's uuid), count or splits (of the row `[uuid, id]`), written (a line of a book, `arg`, as an import writes it, the importer started), or stall (hold the page `arg` ms). */
export const look = (page, what, arg) => page.evaluate(async ([what, arg]) => {
  if (what === "census") return (await import("/modules/acks-extras/scripts/lib/automation-client.mjs")).automationCensus();
  if (what === "timings") return (await import("/modules/acks-extras/scripts/lib/goods-turn.mjs")).TURN_TIMINGS ?? null;
  if (what === "written") await import("/modules/acks-extras/scripts/importer-stub/loader.mjs").then((/** @type {typeof import("../../scripts/importer-stub/loader.mjs")} */ stub) => stub.loadImporter());
  if (what === "written") return import("/modules/acks-extras/scripts/importer/prose.mjs").then((/** @type {typeof import("../../scripts/importer/prose.mjs")} */ prose) => prose.bookText([String(arg)], "MM p.1", { id: "test.refs", book: "ax1" }));
  if (what === "activeGM") return game.users.activeGM?.id ?? null;
  if (what === "transport") return [game.socket.io.engine?.transport?.name, game.socket.io.opts?.transports];
  if (what === "visibility") return document.visibilityState;
  if (what === "linked") return (await fromUuid(arg)).isLinked;
  if (what === "stall") for (const end = Date.now() + arg; Date.now() < end;);
  if (what !== "count" && what !== "splits") return null;
  const row = (await fromUuid(arg[0])).items.get(arg[1]);
  return what === "count" ? row.system.quantity : (await import("/modules/acks-extras/scripts/equipment/item-sheet/stack.mjs")).canSplit(row);
}, [what, arg]);

/** What a holder carries in coin, copper and rows (a token's uuid reads its own actor), and `cp`, the copper alone. */
export const held = (page, ref) => page.evaluate(async (uuid) => {
  const doc = await fromUuid(uuid);
  const rows = (doc?.actor ?? doc).itemTypes.money;
  return { cp: rows.reduce((sum, row) => sum + Number(row.system.quantity) * Number(row.system.coppervalue), 0), rows: rows.length };
}, ref);
export const cp = async (page, ref) => (await held(page, ref)).cp;
/** The units of the goods rows named `name` an actor carries, summed. */
export const units = (page, ref, name) => page.evaluate(async ([uuid, wanted]) => (await fromUuid(uuid)).items.filter((i) => i.name === wanted).reduce((sum, i) => sum + Number(i.system.quantity), 0), [ref, name]);

/** Fire a seat's `times` calls at the instant `t0`, each made unawaited, and answer when all have settled: `{value}` or `{error}` for each (a credit that wrote nothing is not `ok`), and the ms the lot took. `args` names documents by uuid: `holder`, `from` and `to`, `owner`, and a `row`. */
export const fire = (page, t0, call, args, times = N) => page.evaluate(async ({ t0, call, args, times }) => {
  const { money, storage } = acksExtras.lib;
  const doc = async (uuid) => { const d = await fromUuid(uuid); return d?.actor ?? d; };
  const [a, b] = [await doc(args.from ?? args.holder ?? args.owner), args.to ? await doc(args.to) : null];
  /** @type {Record<string, () => Promise<{ ok?: boolean, reason?: string, updates?: number, creates?: number } | null | undefined>>} */
  const calls = {
    mint: () => money.mintCoin(a, 1),
    credit: () => money.creditCoin(a, [{ cv: 100, count: 1 }]),
    hand: () => storage.handOver(a, b, [{ id: args.row, quantity: 1 }]),
    transfer: () => money.transferCoin({ from: a, to: b, gp: 1, gate: false }),
    give: () => money.giveCoin({ from: a, to: b, coins: [{ id: args.row, count: 1 }] }),
    split: async () => (await import("/modules/acks-extras/scripts/equipment/item-sheet/stack.mjs")).splitOne(a.items.get(args.row)),
  };
  while (Date.now() < t0) await new Promise((resolve) => setTimeout(resolve, 2));
  const started = performance.now();
  const settled = await Promise.allSettled(Array.from({ length: times }, () => calls[call]()));
  return { ms: Math.round(performance.now() - started), results: settled.map((s) => (s.status === "fulfilled" ? { value: s.value === null ? null : { ok: s.value?.ok ?? (s.value?.updates !== 0 || s.value.creates !== 0), reason: s.value?.reason } } : { error: String(s.reason?.message ?? s.reason) })) };
}, { t0, call, args, times });
/** @typedef {[page: import("@playwright/test").Page, call: string, args: { from?: string, to?: string, holder?: string, owner?: string, row?: string }, times?: number]} Job */
/** @type {(jobs: Job[], lead?: number) => Promise<unknown[]>} Every seat's job at one instant, `lead` ms ahead. The instant is set once every document has reached its seat, a moment after another seat made it. */
export const race = async (jobs, lead = 4000) => {
  await Promise.all(jobs.flatMap(([page, , { from, to, holder, owner }]) => [from, to, holder, owner].filter((uuid) => uuid !== undefined).map((uuid) => page.waitForFunction(async (ref) => Boolean(await fromUuid(ref)), uuid))));
  const t0 = Date.now() + lead;
  return Promise.all(jobs.map(([page, call, args, times]) => fire(page, t0, call, args, times)));
};
/** The calls of one run that threw or were refused, by reason. */
export const refused = (run) => run.results.filter((r) => r.error || r.value?.ok === false).map((r) => r.error ?? r.value.reason ?? "nothing was written");
/** Expect every call of every run to have gone through. */
export const allWent = (runs) => expect(runs.map(refused), "calls that threw or were refused").toEqual(runs.map(() => []));

/** The ids the Judge's world gives the player seat and the Trusted Player's. */
export const playerIds = (judge) => judge.evaluate((name) => ({ player: [...game.users].find((u) => u.name === name).id, trusted: [...game.users].find((u) => u.role === CONST.USER_ROLES.TRUSTED).id }), machine().player);
/** A character with `gp` of loose gold in one row (none when `gp` is null), owned as `owners` says. */
export async function person(ledger, name, { gp = null, owners = {} } = {}) {
  const actor = await ledger.create("Actor", { name, type: "character", system: {}, ownership: { default: 0, ...owners } });
  const row = gp === null ? null : await ledger.create("Item", { name: "Gold", type: "money", system: { coppervalue: 100, quantity: gp } }, { parent: actor.uuid });
  return { actor, row, uuid: actor.uuid };
}
/** A tag of the test's own, so a name of an earlier run is never this one's. */
export const tagOf = () => Math.random().toString(36).slice(2, 8);
/** @typedef {{ steps: string[], busy: number, draws: [string, number][] }} Watched */
/** @type {(page: import("@playwright/test").Page) => Promise<() => Promise<string>>} Watch a page work: the answer, once asked, says the steps the module marked, how long the page itself was busy and how many times a window was drawn. */
async function watchWork(page) {
  const watch = await page.evaluateHandle(() => {
    const { Hooks: hooks } = /** @type {{ Hooks: { on: (name: string, run: (app: object) => void) => number, off: (name: string, id: number) => void } }} */ (/** @type {unknown} */ (globalThis));
    const began = performance.now();
    let busy = 0;
    /** @type {Map<string, number>} */
    const draws = new Map();
    const add = (/** @type {PerformanceEntry[]} */ tasks) => {
      for (const { duration } of tasks) busy += duration;
    };
    const observer = new globalThis.PerformanceObserver((list) => {
      add(list.getEntries());
    });
    observer.observe({ type: "longtask" });
    const id = hooks.on("renderApplicationV2", (app) => {
      const { name } = app.constructor;
      draws.set(name, (draws.get(name) ?? 0) + 1);
    });
    return () => {
      add(observer.takeRecords());
      observer.disconnect();
      hooks.off("renderApplicationV2", id);
      const marks = performance.getEntriesByType("mark").filter(({ name, startTime }) => name.startsWith("acks-extras package: ") && startTime >= began);
      return { steps: marks.map(({ name, startTime }, i) => `${name.slice(name.indexOf(": ") + 2)} +${Math.round(startTime - (marks[i - 1]?.startTime ?? began))} ms`), busy: Math.round(busy), draws: [...draws] };
    };
  });
  return async () => {
    /** @type {Watched} */
    const { steps, busy, draws } = await watch.evaluate((read) => read());
    return `${steps.join("; ")}; page busy ${busy} ms, windows drawn ${draws.reduce((sum, [, times]) => sum + times, 0)} times (${draws.map((row) => row.join(" ")).join(", ")})`;
  };
}
/** @type {<T>(what: string, run: () => Promise<T>, page?: import("@playwright/test").Page) => Promise<T>} Run, and write into the details log how long it took, whether it went through or not; with `page`, what that page did meanwhile too. */
export async function timed(what, run, page) {
  const said = page ? await watchWork(page) : null;
  const from = performance.now();
  try {
    return await run();
  } finally {
    await test.info().attach("console-times", { body: `${what}: ${Math.round(performance.now() - from)} ms` });
    if (said) await test.info().attach("console-times", { body: `${what}, step by step: ${await said()}` });
  }
}
/** @type {(page: import("@playwright/test").Page) => Promise<string>} Hand Foundry's error hook an error naming the server and the world, as a hook that throws is handed and logged nowhere; the module's version. */
export const probeError = (page) => page.evaluate(() => {
  const { game: world, Hooks: hooks } = /** @type {{ game: { world: { title: string }, modules: Map<string, { version: string }> }, Hooks: { callAll: (...args: unknown[]) => unknown } }} */ (/** @type {unknown} */ (globalThis));
  hooks.callAll("error", "smoke", new Error(`smoke probe at ${location.origin}/game in ${world.world.title}`), {});
  return world.modules.get("acks-extras")?.version ?? "";
});
/** @type {(page: import("@playwright/test").Page, press: () => Promise<unknown>) => Promise<void>} `press`, which ends in the report window's button, opens the site's report page in a tab, answered here so the walk needs no internet and closed again. */
export async function opensReportPage(page, press) {
  const context = page.context();
  await context.route("https://noctempre.github.io/**", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  const [opened] = await Promise.all([context.waitForEvent("page"), press()]);
  await expect(opened).toHaveURL("https://noctempre.github.io/foundryvtt-acks-extras/start/report-a-bug/");
  await opened.close();
  await page.bringToFront();
}
