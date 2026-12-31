// @ts-check
/**
 * A walk of many steps that goes on after a fault, and a walk of chosen steps alone.
 *
 * A step that fails is pictured, its console kept, the world put right by the walk's own `mend`, and the next one played, so one
 * run lists every fault. A fault in the first thing tried after such a jump, or in a step that needs a failed one, says that it may
 * come from the jump: a label, the test is red all the same, from the moment the step fails.
 *
 * Every step's state is in a file of the test's own, in a folder of the run beside its log, written as it changes, with the build
 * and the import it ran on. What to play again is chosen from it, or by name:
 *
 *   E2E_AGAIN   that file, or the run's folder: every step that failed or was not reached
 *   E2E_FROM    the step to start at, by its name or how that begins; E2E_TO, the last one
 *   E2E_BEFORE  how many steps before each chosen one are played first, 3 where it is not set
 *
 * A test that has its steps in its own words (`stage`) goes on after a fault too, and its steps rest on those before
 * them: played again, it stops after the last one that failed. A run of chosen steps is never a pass: the reporter calls it `partly` at best, and the run ends red.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { runtimeTree } from "../walk-results.mjs";
import { rejoin, reset } from "./clients.mjs";
import { hostDir, ROOT } from "./env.mjs";
import { ALLOWED, ringOf } from "./seat.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {"waiting" | "under way" | "passed" | "failed" | "blocked" | "jumped over"} State */
/** @typedef {{ at: string, state: State, seconds: number, gave: boolean, closing: boolean, jump: string, faults: string[], kept: string[], build: string, imported: string }} Row  `gave`: it brought what the closing needs; `closing`: what follows the steps, and rests on them; `jump`: why the world was put right before it, "" where nothing was; `kept`: its pictures and consoles. */
/** @typedef {{ at: string, act: () => Promise<unknown>, needs?: string[] }} Step  `needs`: the names of steps that bring what it uses. */
/** @typedef {{ again: { id: string, rows: Row[] }[], from: string, to: string, before: number }} Ask */
/** @typedef {{ foundry: { applications: { instances: Map<string, { id: string, hasFrame: boolean, close: (how: object) => Promise<unknown> }> } } }} Windows */
/** @typedef {{ asked: boolean, build: string, imported: string, rows: Row[] }} Told */
/**
 * @typedef {object} Ways
 * @property {() => Promise<unknown>} [before] what is remembered of the world before each thing tried
 * @property {((before: unknown) => Promise<string[]>)[]} [mend] what puts the world where the next step expects it, one act after another; each answers what is still not so
 * @property {() => number} [gave] how much was brought so far that the closing needs
 * @property {(at: string, run: () => Promise<void>) => Promise<void>} [around] the walk's own log of each thing tried
 * @property {string} [imported] what the world's import says of itself
 */

/** @type {(id: string) => string} Where the steps of the test with this id are kept, in the run's own folder. */
export const recordOf = (id) => path.join(ROOT, "aia-tmp", "e2e", `${hostDir()}-steps`, process.env["E2E_RUN"] ?? "alone", `${id}.json`);
/** How a step's own report opens, which the reporter prints as it comes. */
export const FAILED = "step failed: ";
/** How long one act of putting the world right may take before the page is loaded again. */
const MEND_MS = 120_000;
const LABEL = " [may come from the jump: ";
const OWED = new Set(["waiting", "under way", "failed", "blocked"]);

/** @type {(where: string) => string[]} The record at a path, or every one in the folder there. */
const recordsAt = (where) => (fs.statSync(where).isDirectory() ? fs.readdirSync(where).filter((file) => file.endsWith(".json")).map((file) => path.join(where, file)) : [where]);

/** @type {(file: string) => Told} What a test's file holds. */
export function readTold(file) {
  return /** @type {{ parse: (text: string) => Told }} */ (JSON).parse(fs.readFileSync(file, "utf8"));
}

/** @type {() => Ask | null} What the environment asks for alone; null for a whole walk. */
export function asked() {
  const { E2E_AGAIN: again = "", E2E_FROM: from = "", E2E_TO: to = "", E2E_BEFORE: before = "" } = process.env;
  if (!again && !from && !to) return null;
  const lead = before === "" ? 3 : Number(before);
  if (!Number.isInteger(lead) || lead < 0) throw new Error(`E2E_BEFORE is a whole number of steps, not "${before}"`);
  const files = again ? recordsAt(again) : [];
  if (again && files.length === 0) throw new Error(`E2E_AGAIN: no record of steps in ${again}`);
  return { again: files.map((file) => ({ id: path.basename(file, ".json"), rows: readTold(file).rows })), from, to, before: lead };
}

/** @type {(rows: Row[], before: number) => string[]} The steps of one record to play again, each with those before it. A closing that failed is played after the last steps that brought it something. */
function owed(rows, before) {
  const steps = rows.filter(({ closing }) => !closing);
  const wanted = steps.flatMap(({ state }, n) => (OWED.has(state) ? steps.slice(Math.max(0, n - before), n + 1) : []));
  const ends = rows.some(({ closing, state }) => closing && OWED.has(state));
  return [...wanted, ...(ends ? steps.filter(({ gave }) => gave).slice(-Math.max(1, before)) : [])].map(({ at }) => at);
}

/** @type {(names: string[], name: string) => number} The step of this name, or the first whose name begins so. */
function placeOf(names, name) {
  const at = names.includes(name) ? names.indexOf(name) : names.findIndex((one) => one.startsWith(name));
  if (at !== -1) return at;
  const near = names.filter((one) => one.includes(name.split(/[ ,]/u, 1)[0] ?? name)).slice(0, 12);
  throw new Error(`no step is called "${name}"${near.length > 0 ? `; near it: ${near.join("; ")}` : ""}`);
}

/**
 * The steps to play, in their own order: all of them, or those asked for, with every step one of them needs.
 * @template {Pick<Step, "at" | "needs">} S
 * @param {S[]} steps
 * @param {Ask | null} ask
 * @returns {Set<S>}
 */
export function chosenOf(steps, ask) {
  if (!ask) return new Set(steps);
  const names = steps.map(({ at }) => at);
  const wanted = new Set(ask.again.flatMap(({ rows }) => owed(rows, ask.before)));
  if (ask.from || ask.to) {
    const first = ask.from ? placeOf(names, ask.from) : 0;
    const last = ask.to ? placeOf(names, ask.to) : names.length - 1;
    if (last < first) throw new Error(`"${ask.to}" comes before "${ask.from}"`);
    for (const name of names.slice(Math.max(0, first - ask.before), last + 1)) wanted.add(name);
  }
  const byName = new Map(steps.map((step) => [step.at, step]));
  // A set goes on to what is added to it on the way.
  for (const name of wanted) for (const need of byName.get(name)?.needs ?? []) wanted.add(need);
  const chosen = new Set(steps.filter(({ at }) => wanted.has(at)));
  if (chosen.size === 0) throw new Error("none of the steps asked for is a step of this walk");
  return chosen;
}

/** @type {(mark: string, of: number) => { part: number, of: number }[]} The sittings a walk of `of` parts is played in: every part, or one alone where steps are asked for that `mark` names, at the start of a word, and none where they are another walk's. */
export function sittings(mark, of) {
  const ask = asked();
  if (!ask) return Array.from({ length: of }, (_, n) => ({ part: n + 1, of }));
  const names = (/** @type {string} */ at) => ` ${at}`.includes(` ${mark}`);
  // A record is this walk's where any of its steps is: a closing, or a map of another book, does not name the walk.
  const owes = ask.again.some(({ rows }) => rows.some(({ state }) => OWED.has(state)) && rows.some(({ at }) => names(at)));
  return owes || [ask.from, ask.to].some(names) ? [{ part: 1, of: 1 }] : [];
}

/** @type {(told: string) => { said: string, jump: boolean }} A fault without its label, and whether it had one. */
export function unlabelled(told) {
  const at = told.lastIndexOf(LABEL);
  return at === -1 ? { said: told, jump: false } : { said: told.slice(0, at), jump: true };
}

const wordsOf = (/** @type {unknown} */ error) => (error instanceof Error ? error.message : String(error));

/** @type {<T>(act: Promise<T>, ms: number) => Promise<T>} What `act` comes to, or a refusal once the time is over. */
async function within(act, ms) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  /** @type {Promise<never>} */
  const late = new Promise((_, refuse) => {
    timer = setTimeout(() => {
      refuse(new Error(`not done after ${String(ms / 1000)} s`));
    }, ms);
  });
  try {
    return await Promise.race([act, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The steps of one test as they are played, and what became of each. */
export class Steps {
  /** @type {Row[]} */
  rows = [];
  /** @type {string[]} Every fault, in order; what the walk itself adds to it counts for the step under way. */
  wrong = [];
  /** Why the world was put right last, "" once something has gone well since. */
  jump = "";
  /** How often the world was put right. */
  #jumps = 0;
  /** @type {Row | null} */
  #now = null;
  /** @type {{ type: string, text: string }[]} What the seats logged that no step may log. */
  #logged = [];
  #files = 0;
  /** Whether a step was left out because others were asked for. */
  #cut = false;
  #build = "";
  #ask = asked();
  #file = recordOf(test.info().testId);

  /**
   * @param {Page[]} pages the seats, the Judge's first
   * @param {Ways} [ways]
   */
  constructor(pages, ways = {}) {
    this.pages = pages;
    this.ways = ways;
  }

  /** Write down where the walk is. */
  #keep() {
    fs.mkdirSync(path.dirname(this.#file), { recursive: true });
    /** @type {Told} */
    const told = { asked: this.#cut, build: this.#build, imported: this.ways.imported ?? "", rows: this.rows };
    fs.writeFileSync(this.#file, JSON.stringify(told, null, 2));
  }

  /** Keep a fault, labelled where a jump may be its cause, with a picture of every seat and its console since the step began. */
  async fault(/** @type {string} */ at, /** @type {string} */ said, why = this.jump) {
    const told = `${at}: ${said}${why ? `${LABEL}${why}]` : ""}`;
    this.wrong.push(told);
    const name = `${String(++this.#files).padStart(3, "0")} ${at}`.replaceAll(/[^\w .-]+/gu, "_").slice(0, 100);
    for (const [n, page] of this.pages.entries()) {
      const file = test.info().outputPath("faults", `${name}, seat ${String(n + 1)}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const ring = ringOf(page.context());
      fs.writeFileSync(`${file}.txt`, `${told}\n\n${ring.format(ring.since(this.#marks[n] ?? 0))}\n`);
      const pictured = await page.screenshot({ path: `${file}.png`, timeout: 15_000 }).then(() => [`${file}.png`], () => []);
      this.#now?.kept.push(`${file}.txt`, ...pictured);
    }
    await test.step(`${FAILED}${at}`, () => {
      expect.soft(told, "a step failed").toBe("");
    });
    this.#keep();
  }

  /** @type {number[]} Where each seat's console stood as the step began. */
  #marks = [];

  /** Put the world right after a fault, loading the pages again where it cannot be done otherwise. */
  async #right(/** @type {string} */ at, /** @type {unknown} */ before) {
    const mend = async () => {
      /** @type {string[]} */
      const still = [];
      for (const act of this.ways.mend ?? []) still.push(...await within(act(before), MEND_MS));
      await within(Promise.all(this.pages.map(drawn)), MEND_MS);
      return still;
    };
    /** @type {string[]} */
    let left;
    try {
      left = await mend();
    } catch (error) {
      await within(this.#reload(), 2 * MEND_MS);
      left = [`the page was loaded again, since the world could not be put right in it (${wordsOf(error).split("\n", 1)[0] ?? ""})`, ...await mend()];
    }
    this.#jumps++;
    this.jump = [`${at} failed before it`, ...left].join("; ");
  }

  async #reload() {
    for (const page of this.pages) {
      await rejoin(page);
      await reset(page);
    }
  }

  /** What a walk found wrong by the way, told as it is found. */
  async noted(/** @type {string} */ told) {
    const cut = told.indexOf(": ");
    await (cut === -1 ? this.fault(this.#now?.at ?? "the walk", told) : this.fault(told.slice(0, cut), told.slice(cut + 2)));
  }

  /**
   * Try one thing: a step, or a part of one that the rest of it can do without. A fault in it is kept, the world put right, and the walk goes on.
   * @template T
   * @param {string} at
   * @param {() => Promise<T>} act
   * @param {(said: string) => string} [tell] a fault's words in the walk's own
   * @returns {Promise<{ went: boolean, value?: T }>}
   */
  async attempt(at, act, tell = (said) => said) {
    const jumps = this.#jumps;
    const around = this.ways.around ?? ((_, run) => run());
    /** @type {{ went: boolean, value?: T }} */
    let out = { went: false };
    await around(at, async () => {
      /** @type {unknown} */
      let before = null;
      try {
        before = await this.ways.before?.() ?? null;
        out = { went: true, value: await act() };
        if (this.#jumps === jumps) this.jump = "";
      } catch (error) {
        await this.fault(at, tell(wordsOf(error)));
        await this.#right(at, before);
      }
    });
    return out;
  }

  /** Play one row: its state, its time, what its seats logged, and what it brought. */
  async #row(/** @type {Row} */ row, /** @type {() => Promise<unknown>} */ act, /** @type {(said: string) => string} */ tell) {
    const [began, faults, had] = [Date.now(), this.wrong.length, this.ways.gave?.() ?? 0];
    this.#now = row;
    row.jump = this.jump;
    row.state = "under way";
    this.#logged = [];
    this.#marks = this.pages.map((page) => ringOf(page.context()).mark());
    this.#keep();
    try {
      const { went } = await this.attempt(row.at, act, tell);
      // What was logged while the world was put right is the test's to judge, not the step's.
      const logged = went ? this.#logged.splice(0) : [];
      if (logged.length > 0) await this.fault(row.at, `the console said: ${[...new Set(logged.map(({ type, text }) => `${type}: ${text}`))].slice(0, 5).join(" | ").slice(0, 600)}`, row.jump);
    } finally {
      for (let n = faults; row.jump && n < this.wrong.length; n++) {
        const told = this.wrong[n] ?? "";
        if (!unlabelled(told).jump) this.wrong[n] = `${told}${LABEL}${row.jump}]`;
      }
      row.faults = this.wrong.slice(faults);
      row.gave = (this.ways.gave?.() ?? 0) > had;
      row.seconds = Math.round((Date.now() - began) / 1000);
      const stopped = row.faults.filter((told) => told.includes(": BLOCKED: ")).length;
      if (row.faults.length === 0) row.state = "passed";
      else row.state = stopped === row.faults.length ? "blocked" : "failed";
      this.#now = null;
      this.#keep();
    }
  }

  /** Listen to the seats while `run` goes on. */
  async #heard(/** @type {() => Promise<void>} */ run) {
    const hear = (/** @type {import("@playwright/test").ConsoleMessage} */ message) => {
      if (["warning", "error"].includes(message.type()) && !ALLOWED.has(message.text())) this.#logged.push({ type: message.type(), text: message.text() });
    };
    const threw = (/** @type {Error} */ error) => {
      if (!ALLOWED.has(error.message)) this.#logged.push({ type: "error", text: error.message });
    };
    for (const page of this.pages) page.on("console", hear).on("pageerror", threw);
    try {
      await run();
    } finally {
      for (const page of this.pages) page.off("console", hear).off("pageerror", threw);
    }
  }

  /** @type {(at: string, closing?: boolean) => Row} */
  #rowOf(at, closing = false) {
    return { at, state: "waiting", seconds: 0, gave: false, closing, jump: "", faults: [], kept: [], build: this.#build, imported: this.ways.imported ?? "" };
  }

  /**
   * Play the steps, those asked for alone where any are.
   * @template {Step} S
   * @param {S[]} steps
   * @param {{ tell?: (said: string) => string, ready?: (step: S, n: number) => Promise<unknown>, after?: (step: S) => Promise<unknown> }} [how] `ready` comes before a step and is no part of it, `after` once it is over, passed or failed
   */
  async play(steps, { tell = (said) => said, ready, after } = {}) {
    this.#build = runtimeTree(ROOT).tree.slice(0, 12);
    const chosen = chosenOf(steps, this.#ask);
    const rows = steps.map((step) => ({ step, row: this.#rowOf(step.at) }));
    for (const { step, row } of rows) if (!chosen.has(step)) row.state = "jumped over";
    this.#cut ||= this.#ask !== null;
    this.rows.push(...rows.map(({ row }) => row));
    /** @type {Set<string>} */
    const failed = new Set();
    const played = rows.filter(({ step }) => chosen.has(step));
    await this.#heard(async () => {
      for (const [n, { step, row }] of played.entries()) {
        await ready?.(step, n);
        const lacks = (step.needs ?? []).filter((need) => failed.has(need));
        if (lacks.length > 0) this.jump = [this.jump, `it needs ${lacks.join(", ")}, which failed`].filter(Boolean).join("; ");
        else if (rows[rows.findIndex((one) => one.row === row) - 1]?.row.state === "jumped over") this.jump ||= "the steps before it were jumped over";
        await this.#row(row, step.act, tell);
        if (row.state !== "passed") failed.add(row.at);
        await after?.(step);
      }
    });
  }

  /** Do what follows the steps and rests on them, as a row of its own. */
  async close(/** @type {string} */ at, /** @type {() => Promise<unknown>} */ act, tell = (/** @type {string} */ said) => said) {
    const row = this.#rowOf(at, true);
    this.rows.push(row);
    await this.#heard(() => this.#row(row, act, tell));
  }

  /** Do one step of a test that tells its steps as it goes. */
  async one(/** @type {string} */ at, /** @type {() => unknown} */ act) {
    this.#build ||= runtimeTree(ROOT).tree.slice(0, 12);
    const row = this.#rowOf(at);
    const before = this.#ask?.again.find(({ id }) => id === test.info().testId)?.rows ?? [];
    const last = before.findLastIndex(({ state }) => OWED.has(state));
    if (last !== -1 && this.rows.length > last) {
      row.state = "jumped over";
      this.#cut = true;
    }
    this.rows.push(row);
    if (row.state === "waiting") await this.#heard(() => this.#row(row, () => test.step(at, () => Promise.resolve().then(act)), (said) => said));
    this.#keep();
    return row.faults.length === 0;
  }

  /** Whether steps were asked for, and not the whole walk. */
  get partly() {
    return this.#ask !== null;
  }

  /** Whether a step is under way. */
  get busy() {
    return this.#now !== null;
  }
}

/** The steps of the test under way (`stagesOn`). */
const current = { pages: () => /** @type {Page[]} */ ([]), steps: /** @type {Steps | null} */ (null) };

/** Begin a test: its stages are done on the seats it has open. */
export function stagesOn(/** @type {() => Page[]} */ pages) {
  Object.assign(current, { pages, steps: null });
}

/** Wait until a seat has drawn no map for a third of a second: core refuses, with a warning, a map asked for while another is drawn, and a step that failed may have left one on its way. */
const drawn = (/** @type {Page} */ page) => page.evaluate(async () => {
  let kept = 0;
  while (kept < 7) {
    await new Promise((done) => {
      setTimeout(done, 50);
    });
    const { canvas } = /** @type {{ canvas?: { loading: boolean } | null }} */ (/** @type {unknown} */ (globalThis));
    kept = canvas?.loading ? 0 : kept + 1;
  }
});

/** @type {(page: Page) => Promise<string[]>} The windows open on a seat, by their ids. */
const openOn = (page) => page.evaluate(() => {
  const { foundry } = /** @type {Windows} */ (/** @type {unknown} */ (globalThis));
  return [...foundry.applications.instances.values()].filter(({ hasFrame }) => hasFrame).map(({ id }) => id);
});

/** @type {(page: Page, known: string[]) => Promise<void>} Close every window of a seat but these. */
const shutOthers = (page, known) => page.evaluate(async (list) => {
  const { foundry } = /** @type {Windows} */ (/** @type {unknown} */ (globalThis));
  for (const app of [...foundry.applications.instances.values()].filter(({ id, hasFrame }) => hasFrame && !list.includes(id))) await app.close({ animate: false });
}, known);

/**
 * Do one stage of a test of many, as `test.step` does: a fault in it turns the test red and is kept, and the test goes on.
 * @param {string} at
 * @param {() => unknown} act
 * @param {{ shuts?: boolean }} [how] `shuts` off leaves the windows a failed stage opened; on, the rest of the test finds those it had
 * @returns {Promise<boolean>} whether it went well
 */
export function stage(at, act, { shuts = true } = {}) {
  current.steps ??= new Steps([]);
  const { pages, steps } = current;
  steps.pages = pages();
  steps.ways = {
    before: () => Promise.all(steps.pages.map(openOn)),
    mend: shuts ? [async (before) => {
      for (const [n, page] of steps.pages.entries()) await shutOthers(page, /** @type {string[][] | null} */ (before)?.[n] ?? []);
      return [];
    }] : [],
  };
  return steps.one(at, act);
}
