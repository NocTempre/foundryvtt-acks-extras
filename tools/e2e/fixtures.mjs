/**
 * The test a spec imports: the three seats, the fixture ledger, the checks
 * every test makes of the pages it used, and `live()`, which a spec calls once.
 *
 * A seat is opened by the first test that asks for it and kept for the worker,
 * so a world load is paid once for many files. A failed test ends the worker,
 * and the next one opens its seats again.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test as base } from "@playwright/test";
import { runtimeTree } from "../walk-results.mjs";
import { blocked, E2E, machine, ROOT } from "./env.mjs";
import { langFile } from "./helpers.mjs";
import { fixtureLedger } from "./ledger.mjs";
import { openSeat } from "./seat.mjs";

export { blocked } from "./env.mjs";
export * from "./helpers.mjs";
export * from "./clients.mjs";
export { walkGuide } from "./guide.mjs";
export { expect };

/** Logged errors and warnings that are not a failure, by their exact text. */
const ALLOWED = new Set();
/** A seat's load, with the time its page is given to settle. */
const SEAT_MS = 300_000;

/** Put a page as a test finds it: no window open, no token controlled, the scene navigation collapsed (its open list covers the canvas's top left), true dice, and the cards that stand counted as seen. */
const reset = (page) => page.evaluate(async () => {
  const windows = [...foundry.applications.instances.values()].filter((app) => app.hasFrame);
  for (const app of [...windows, ...Object.values(ui.windows)]) try { await app.close({ animate: false }); } catch { /* one that refuses stays, and the test says so */ }
  ui.notifications.clear();
  canvas.tokens?.releaseAll();
  document.querySelector('#scene-navigation.expanded [data-action="toggleExpand"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  if (globalThis.__acksUniform) CONFIG.Dice.randomUniform = globalThis.__acksUniform;
  globalThis.__acksSeen = new Set(game.messages.keys());
});

/** What is wrong with a page as a test leaves it: a raw lang key in a window or in a card of the test's, a dialog left open. */
const faults = (page) => page.evaluate((roots) => {
  const key = new RegExp(`(?<![\\w-])(?:${roots.join("|")})\\.[\\w.-]+`, "gu");
  const windows = [...foundry.applications.instances.values()].filter((app) => app.hasFrame).map((app) => app.element);
  const cards = [...document.querySelectorAll("#chat [data-message-id]")].filter((el) => !globalThis.__acksSeen?.has(el.dataset.messageId));
  const raw = new Set([...windows, ...cards].flatMap((el) => el?.innerText.match(key) ?? []));
  const dialogs = document.querySelectorAll("dialog[open]").length;
  return [...[...raw].map((k) => `raw key ${k}`), ...(dialogs ? [`${dialogs} dialog(s) left open`] : [])];
}, [...new Set(Object.keys(langFile()).map((k) => k.split(".", 1)[0]).filter((k) => /^[A-Z]+-[A-Z]+$/u.test(k)))]);

/** The seats a worker holds, opened as they are asked for. */
class Seats {
  #browser;
  /** The seats open now, by name. */
  open = new Map();
  /** The runtime tree the open seats loaded under. */
  tree = null;

  constructor(browser) {
    this.#browser = browser;
  }

  /** The page of the seat `name`, opened now where it is not open. The second Judge joins after the first, which is then the active GM. */
  async page(name) {
    if (!this.open.has(name)) {
      if (name === "judge2") await this.page("judge");
      const who = { judge: { user: machine().judge }, player: { user: machine().player }, judge2: { role: "ASSISTANT" } }[name];
      const seat = await openSeat(this.#browser, { name, ...who });
      this.open.set(name, seat);
      await reset(seat.page);
      if (name === "judge") await this.#checkJudge(seat.page);
    }
    return this.open.get(name).page;
  }

  async #checkJudge(page) {
    const declared = JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8")).documentTypes ?? {};
    const seen = await page.evaluate(() => ({ active: game.user.isActiveGM, types: game.documentTypes }));
    if (!seen.active) blocked("another client is the active GM");
    for (const [kind, types] of Object.entries(declared)) {
      for (const type of Object.keys(types)) if (!seen.types[kind]?.includes(`acks-extras.${type}`)) blocked(`the world has not loaded the ${kind} sub-type ${type}: relaunch the world`);
    }
  }

  async closeAll() {
    for (const seat of this.open.values()) await seat.close().catch(() => {});
    this.open.clear();
  }
}

const seat = (name) => [async ({ seats }, use) => use(await seats.page(name)), { timeout: SEAT_MS }];

export const test = /** @type {import("@playwright/test").TestType<import("./guide.mjs").Seats, object>} */ (/** @type {unknown} */ (base.extend({
  seats: [async ({ browser }, use) => {
    const seats = new Seats(browser);
    await use(seats);
    await seats.closeAll();
  }, { scope: "worker" }],

  /** Every test: the pages reset before it, and each page open at its end free of logged errors, warnings and faults. */
  clean: [async ({ seats }, use, testInfo) => {
    for (const { page } of seats.open.values()) await reset(page);
    // Where each seat's console ring stood as the test began; a seat the test opens reads from its first entry.
    const began = new Map([...seats.open].map(([name, seat]) => [name, seat.console.mark()]));
    await use();
    const wrong = [];
    for (const { name, page, errors, console: ring } of seats.open.values()) {
      const logged = errors.splice(0).filter((text) => !ALLOWED.has(text));
      // A console warning fails a test as an error does: Foundry logs `ui.notifications` warnings there too.
      const warned = ring.since(began.get(name) ?? 0).filter((e) => e.type === "warning" && !ALLOWED.has(e.text)).map((e) => e.text);
      wrong.push(...[...logged.map((text) => `error: ${text}`), ...warned.map((text) => `warning: ${text}`), ...await faults(page)].map((text) => `${name}: ${text}`));
    }
    // A test that ends other than expected, runs as a draft or leaves something wrong carries each seat's console since it began.
    const dump = testInfo.status !== testInfo.expectedStatus || process.env.E2E_DRAFT || wrong.length > 0;
    const dumps = dump ? [...seats.open].map(([name, seat]) => [name, seat.console, seat.console.since(began.get(name) ?? 0)]).filter(([, , entries]) => entries.length) : [];
    for (const [name, ring, entries] of dumps) await testInfo.attach(`console-${name}`, { body: ring.format(entries), contentType: "text/plain" });
    expect(wrong, "errors, warnings, raw keys and dialogs the test left").toEqual([]);
  }, { auto: true }],

  /** The Judge's page. */
  judge: seat("judge"),
  /** A player's page. */
  player: seat("player"),
  /** The page of a second Judge, an Assistant, who is never the active GM. */
  judge2: seat("judge2"),

  /**
   * The fixture ledger on the Judge's page (ledger.mjs). What it builds is read back, and a `system` field stored otherwise than as stated blocks the test.
   * A marked fixture is kept; one built with no marker goes at the test's end, once no seat is still drawing a chat card in (core throws on one deleted then).
   */
  ledger: async (/** @type {{judge: import("@playwright/test").Page, seats: {open: Map<string, {page: import("@playwright/test").Page}>}}} */ { judge, seats }, use) => {
    const made = fixtureLedger(judge.evaluate.bind(judge), { own: machine().own });
    const ledger = { ...made, sweepTracked: (/** @type {object} */ options) => Promise.all([...seats.open.values()].map(({ page }) => page.waitForFunction(() => !document.querySelector("#chat-notifications .chat-log :is(.spacer, .message[hidden])")))).then(() => made.sweepTracked(options)) };
    const readBack = async (doc, data) => {
      const bad = await judge.evaluate(async ([uuid, system]) => {
        const stored = (await fromUuid(uuid))._source.system;
        return Object.entries(foundry.utils.flattenObject(system)).filter(([key, value]) => JSON.stringify(foundry.utils.getProperty(stored, key)) !== JSON.stringify(value)).map(([key]) => key);
      }, [doc.uuid, data?.system ?? {}]);
      if (!bad.length) return doc;
      // Gone before the next run can find it by its marker and take it as built.
      await ledger.sweepTracked({ only: [doc.uuid] });
      return blocked(`the world stored another value than the fixture states for system.${bad.join(", system.")}`);
    };
    await use({
      ...ledger,
      create: async (kind, data, options) => readBack(await ledger.create(kind, data, options), data),
      fixture: async (marker, kind, data, options) => {
        const doc = await ledger.fixture(marker, kind, data, options);
        return doc.built ? readBack(doc, data) : doc;
      },
    });
    const unkept = ledger.tracked().filter((e) => !e.marker).map((e) => e.uuid);
    if (unkept.length) expect((await ledger.sweepTracked({ only: unkept })).failed, "fixtures that would not go").toEqual([]);
  },
})));

/**
 * Mark this file's run on its node: `live(import.meta.url)`, once, at the top
 * of a spec. It takes no lease, so a run on one node holds up no landing and
 * no run on another; a landing that moves the runtime tree mid-run leaves a
 * result the ledger refuses as stale (`walk-results.mjs`, "the runtime changed
 * during its run"). A tree that moved since the seats loaded loads them again.
 */
export function live(url) {
  // A run that is never recorded (`E2E_DRAFT`, `E2E_FAULT`) writes no marker.
  if (process.env.E2E_DRAFT || process.env.E2E_FAULT) return;
  const name = path.relative(E2E, fileURLToPath(url)).replaceAll("\\", "/").replace(/\.spec\.mjs$/u, "");
  const session = process.env.CLAUDE_CODE_SESSION_ID || null;
  const marker = path.join(ROOT, "aia-tmp", "live", "running", `${process.pid}.json`);

  test.beforeAll(async ({ seats }) => {
    test.setTimeout(SEAT_MS);
    const { tree } = runtimeTree(ROOT);
    if (seats.tree !== tree) await seats.closeAll();
    seats.tree = tree;
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, `${JSON.stringify({ walk: name, session, host: new URL(machine().origin).host, startedAt: new Date().toISOString(), pid: process.pid })}\n`);
  });

  test.afterAll(() => {
    fs.rmSync(marker, { force: true });
  });
}
