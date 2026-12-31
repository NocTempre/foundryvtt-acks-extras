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
import { REGISTRY } from "../../scripts/lib/books.mjs";
import { runtimeTree } from "../walk-results.mjs";
import { blocked, E2E, machine, ROOT } from "./env.mjs";
import { stagesOn } from "./carry-on.mjs";
import { reset } from "./clients.mjs";
import { langFile, outOfEdit, quiet } from "./helpers.mjs";
import { fixtureLedger } from "./ledger.mjs";
import { hearing } from "./import-faults.mjs";
import { ALLOWED, openSeat } from "./seat.mjs";
import { fightsFirst } from "./fights-first.mjs";
import { floated } from "./shot.mjs";

export { blocked } from "./env.mjs";
export * from "./helpers.mjs";
export * from "./clients.mjs";
export * from "./places.mjs";
export * as play from "./play.mjs";
export * as casts from "./casts.mjs";
export * as covers from "./covers.mjs";
export * as trading from "./trading.mjs";
export * as wilds from "./wilds.mjs";
export * as skirmishes from "./skirmishes.mjs";
export * as looks from "./looks/kit.mjs";
export * as screen from "./screen.mjs";
export { walkGuide } from "./guide.mjs";
export { bookGaps, playAdventure } from "./adventure.mjs";
export { sittings, stage } from "./carry-on.mjs";
export { playLeg, walkRoad } from "./journey.mjs";
export * as classes from "./class-by-hand.mjs";
export { bring, buildByHand, contentsOf, countEffort, effortOf, rightsByHand, storedOf, systemOf, withoutMetadata } from "./by-hand.mjs";
export * as ring from "./by-hand-school.mjs";
export * as yard from "./school-kit.mjs";
export { expect };

/** A seat's load, with the time its page is given to settle. */
const SEAT_MS = 300_000;

/** How long a dialog that is closing may take to be gone. */
const CLOSING_MS = 2000;

/** What is wrong with a page as a test leaves it: a raw lang key in a window or in a card of the test's, a dialog left open. One already closing is given the time to go; one that nobody closed is not waited for. */
const faults = (page) => page.evaluate(async (/** @type {{ roots: string[], wait: number }} */ { roots, wait }) => {
  const { CLOSING } = foundry.applications.api.ApplicationV2.RENDER_STATES;
  const leaving = (el) => foundry.applications.instances.get(el.id)?.state === CLOSING;
  const until = performance.now() + wait;
  while (performance.now() < until && [...document.querySelectorAll("dialog[open]")].some(leaving)) {
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }
  const key = new RegExp(`(?<![\\w-])(?:${roots.join("|")})\\.[\\w.-]+`, "gu");
  const windows = [...foundry.applications.instances.values()].filter((app) => app.hasFrame).map((app) => app.element);
  const cards = [...document.querySelectorAll("#chat [data-message-id]")].filter((el) => !globalThis.__acksSeen?.has(el.dataset.messageId));
  const raw = new Set([...windows, ...cards].flatMap((el) => el?.innerText.match(key) ?? []));
  const dialogs = document.querySelectorAll("dialog[open]").length;
  return [...[...raw].map((k) => `raw key ${k}`), ...(dialogs ? [`${dialogs} dialog(s) left open`] : [])];
}, { roots: [...new Set(Object.keys(langFile()).map((k) => k.split(".", 1)[0]).filter((k) => /^[A-Z]+-[A-Z]+$/u.test(k)))], wait: CLOSING_MS });

/**
 * The tables of the test's own cards that a chat message cannot show whole: one that runs past the message, and each word broken inside itself.
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<string[]>}
 */
const cramped = (page) => page.evaluate(() => {
  const { __acksSeen: seen } = /** @type {{ __acksSeen?: Set<string | undefined> }} */ (/** @type {unknown} */ (globalThis));
  const cards = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("#chat [data-message-id]"))].filter((el) => !seen?.has(el.dataset["messageId"]));
  /** @type {string[]} */
  const wrong = [];
  for (const table of cards.flatMap((card) => [...card.querySelectorAll("table")])) {
    const room = table.closest(".acks-chat-body, .message-content");
    if (!room || table.getClientRects().length === 0) continue;
    if (table.getBoundingClientRect().right > room.getBoundingClientRect().right + 1) wrong.push(`a card's table runs past its message: ${table.textContent.slice(0, 80)}`);
    const texts = document.createTreeWalker(table, globalThis.NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (texts.nextNode()) {
      const node = /** @type {Text} */ (texts.currentNode);
      for (const { 0: word, index } of node.data.matchAll(/[\p{L}\p{N}]+/gu)) {
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        const lines = new Set([...range.getClientRects()].filter((box) => box.width > 0).map((box) => Math.round(box.top)));
        if (lines.size > 1) wrong.push(`a card's table breaks the word ${word}`);
      }
    }
  }
  return wrong;
});

/**
 * A pointer move in steps takes one step a frame, each past core's 10 px drag resistance: core drops the moves that reach a canvas within
 * one frame. The first step is 2 px, still on a window's corner, which core holds on to only from a move over it. `reset` lengthens core's long press, which ends a drag that a slow canvas has not begun within half a second.
 * @param {import("@playwright/test").Page} page
 */
function paceDrags(page) {
  const move = page.mouse.move.bind(page.mouse);
  let at = { x: 0, y: 0 };
  page.mouse.move = async (x, y, { steps = 1 } = {}) => {
    const from = at;
    at = { x, y };
    const far = Math.hypot(x - from.x, y - from.y);
    const paces = Math.min(steps, Math.max(1, Math.floor(far / 12)));
    for (const part of [...(steps > 1 && far > 2 ? [2 / far] : []), ...Array.from({ length: paces }, (_, i) => (i + 1) / paces)]) {
      await move(from.x + (x - from.x) * part, from.y + (y - from.y) * part);
      if (steps > 1) await page.evaluate(() => new Promise(requestAnimationFrame));
    }
  };
}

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
      paceDrags(seat.page);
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

/**
 * A field that never came is often one its sheet draws in edit mode alone, so a failed wait names the open windows out of it, once a test.
 * `ledger` asks before it closes its fixtures' sheets, `clean` for a test that used none.
 * @param {{ open: Map<string, { page: import("@playwright/test").Page }> }} seats
 * @param {import("@playwright/test").TestInfo} testInfo
 */
async function hint(seats, testInfo) {
  const missed = testInfo.errors.some(({ message }) => /waiting for|element\(s\) not found/u.test(message ?? ""));
  if (!missed || testInfo.attachments.some(({ name }) => name.startsWith("hint-"))) return;
  for (const [name, { page }] of seats.open) {
    const shut = await outOfEdit(page).catch(() => []);
    if (shut.length) await testInfo.attach(`hint-${name}`, { body: `out of edit mode: ${shut.join(", ")}. A field that sets a thing up is drawn after editing(sheet) alone.`, contentType: "text/plain" });
  }
}

const seat = (name) => [async ({ seats }, use) => use(await seats.page(name)), { timeout: SEAT_MS }];

export const test = /** @type {import("@playwright/test").TestType<import("./guide.mjs").Seats, object>} */ (/** @type {unknown} */ (base.extend({
  seats: [async ({ browser }, use) => {
    const seats = new Seats(browser);
    await use(seats);
    await seats.closeAll();
  }, { scope: "worker" }],

  /** Every test: the pages reset before it, and each page open at its end free of logged errors, warnings and faults, and of what `import-faults.mjs` hears where the test ran an import. */
  clean: [async (/** @type {{ seats: Seats }} */ { seats }, use, /** @type {import("@playwright/test").TestInfo} */ testInfo) => {
    for (const { page } of seats.open.values()) await reset(page);
    // Where each seat's console ring stood as the test began; a seat the test opens reads from its first entry.
    const began = new Map([...seats.open].map(([name, seat]) => [name, seat.console.mark()]));
    const heard = hearing(seats, testInfo);
    stagesOn(() => [...seats.open.values()].map(({ page }) => page));
    await use();
    await hint(seats, testInfo);
    const wrong = [];
    for (const { name, page, errors, console: ring } of /** @type {{ name: string, page: import("@playwright/test").Page, errors: string[], console: Awaited<ReturnType<typeof openSeat>>["console"] }[]} */ ([...seats.open.values()])) {
      const logged = errors.splice(0).filter((text) => !ALLOWED.has(text));
      // A console warning fails a test as an error does: Foundry logs `ui.notifications` warnings there too.
      const warned = ring.since(began.get(name) ?? 0).filter((e) => e.type === "warning" && !ALLOWED.has(e.text)).map((e) => e.text);
      wrong.push(...[...logged.map((text) => `error: ${text}`), ...warned.map((text) => `warning: ${text}`), ...await faults(page), ...await cramped(page)].map((text) => `${name}: ${text}`));
    }
    wrong.push(...await heard());
    // A test that ends other than expected, runs as a draft or leaves something wrong carries each seat's console since it began.
    const dump = testInfo.status !== testInfo.expectedStatus || process.env.E2E_DRAFT || wrong.length > 0;
    const dumps = dump ? [...seats.open].map(([name, seat]) => [name, seat.console, seat.console.since(began.get(name) ?? 0)]).filter(([, , entries]) => entries.length) : [];
    for (const [name, ring, entries] of dumps) await testInfo.attach(`console-${name}`, { body: ring.format(entries), contentType: "text/plain" });
    expect(wrong, "errors, warnings, raw keys, cramped card tables and dialogs the test left").toEqual([]);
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
  ledger: async (/** @type {{judge: import("@playwright/test").Page, seats: {open: Map<string, {page: import("@playwright/test").Page}>}}} */ { judge, seats }, use, testInfo) => {
    const made = fixtureLedger(judge.evaluate.bind(judge), { own: machine().own });
    // Until nothing the last act began is left: a chat card drawing in, a sheet's writes, then the words those writes float over a token.
    const settle = () => Promise.all([...seats.open.values()].map(({ page }) => page.waitForFunction(() => !document.querySelector("#chat-notifications .chat-log :is(.spacer, .message[hidden])")).then(() => quiet(judge)).then(() => floated(page))));
    const ledger = { ...made, sweepTracked: fightsFirst(made, settle) };
    const readBack = async (doc, data) => {
      const bad = await judge.evaluate(async ([uuid, system]) => {
        const stored = (await fromUuid(uuid))._source.system;
        // A row of a list is held to every field it states, as the fields outside a list are: one the model adds beside them is no other value. A stated empty object or list is held whole.
        const same = (/** @type {unknown} */ held, /** @type {unknown} */ stated) => {
          if (Array.isArray(stated)) return Array.isArray(held) && held.length === stated.length && stated.every((each, at) => same(held[at], each));
          if (stated && typeof stated === "object" && Object.keys(stated).length) return Boolean(held) && typeof held === "object" && !Array.isArray(held) && Object.entries(stated).every(([key, value]) => same(Reflect.get(held, key), value));
          return JSON.stringify(held) === JSON.stringify(stated);
        };
        return Object.entries(foundry.utils.flattenObject(system)).filter(([key, value]) => !same(foundry.utils.getProperty(stored, key), value)).map(([key]) => key);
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
    await hint(seats, testInfo);
    const unkept = ledger.tracked().filter((e) => !e.marker).map((e) => e.uuid);
    // Each one's windows go first: a sheet closed by its document's deletion still sends what its form held.
    await judge.evaluate(async (gone) => {
      for (const app of [...foundry.applications.instances.values()]) if (gone.includes(app.document?.uuid)) await app.close({ animate: false });
    }, unkept);
    if (unkept.length) expect((await ledger.sweepTracked({ only: unkept })).failed, "fixtures that would not go").toEqual([]);
  },
})));

/**
 * Leaves out what tests a book that is switched off (`off`, `scripts/lib/books.mjs`): called at the top of a spec for its
 * whole file, or in a test for that one.
 * @type {(book: string) => void}
 */
export const onlyWhenOn = (book) => {
  const { off = false } = /** @type {Record<string, {off?: boolean}|undefined>} */ (REGISTRY)[book] ?? {};
  test.skip(off, `${book} is switched off`);
};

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
