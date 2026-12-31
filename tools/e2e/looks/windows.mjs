// @ts-check
/**
 * What the walks of the module's windows share: opening one window by its
 * class, dressing the world in a look, and holding every page of the window to
 * the window rules (`.claude/rules/ui-style.md`) at its opening size and at the
 * smallest its corner drags it to. Geometry is `windowMeasure` and `cutWords`
 * (`shot.mjs`); contrast, names and the size of a press are axe-core's. Each
 * page is pictured under `aia-tmp/looks`, with one sheet of pictures a window
 * for what no check can judge.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import * as clients from "../clients.mjs";
import { blocked as blocks } from "../env.mjs";
import * as helpers from "../helpers.mjs";
import { cutWords, shot, windowMeasure } from "../shot.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ judge: Page, player?: Page, ledger: Ledger, tag: string }} Ground `player` for a row that names the player's seat or needs one connected */
/** @typedef {() => Promise<Locator>} Opens */
/**
 * One window: what the test calls it, the class that draws it, and the fixtures it stands on, which answer how it is opened. `after` closes what is no framed window, `only` names the one look a row is held in, for a window with too many pages for one test, and `seat` whose window is looked at, the Judge's where it names none.
 * @typedef {{ name: string, shows: string, ground: (ground: Ground) => Promise<Opens>, after?: (judge: Page) => Promise<unknown>, only?: string, seat?: "player" }} WindowRow
 */
/** @typedef {{ look: "book" | "core", scheme: "light" | "dark", font: number, sizes: boolean }} Look */
/**
 * @typedef {object} Helpers
 * @property {() => string} tagOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Locator} corner
 * @property {(win: Locator) => Promise<string[]>} pagesOffered
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(sheet: Locator, classUuid: string) => Promise<void>} chooseClass
 * @property {(reason: string) => never} blocked
 */
const { tagOf, openSheet, tab, corner, pagesOffered, sidebarTab, putSetting, chooseClass, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ ({ ...clients, ...helpers, blocked: blocks }));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = path.join(ROOT, "aia-tmp", "looks");
/** A window of many pages, in four looks and two sizes. */
const LONGEST_WALK = 900_000;
/** The smallest screen the windows are made for. */
const SCREEN = { width: 1366, height: 768 };
const NORMAL_FONT = 5;
const LARGEST_FONT = 9;
/** @type {Record<string, Look>} The three looks, then the largest letters, which are held at the opening size alone. */
const LOOKS = {
  light: { look: "book", scheme: "light", font: NORMAL_FONT, sizes: true },
  dark: { look: "book", scheme: "dark", font: NORMAL_FONT, sizes: true },
  system: { look: "core", scheme: "light", font: NORMAL_FONT, sizes: true },
  largestLetters: { look: "book", scheme: "light", font: LARGEST_FONT, sizes: false },
};
/** The notes of `windowMeasure` that break a rule on every window; a small press is axe's to measure, and stacked subjects are for an eye. */
const BROKEN = /^(?:the page scrolls|below the fold|in a scroller inside a scroller|uneven lines)/u;
const AXE_RULES = ["button-name", "label", "select-name", "link-name", "image-alt", "input-button-name", "aria-input-field-name", "aria-toggle-field-name", "color-contrast", "nested-interactive", "scrollable-region-focusable", "aria-allowed-attr", "aria-valid-attr-value", "aria-required-attr", "list", "listitem", "duplicate-id-aria", "summary-name", "target-size"];
/** @type {() => string} axe-core's own build, from the analysis tools' install. */
const axeSource = () => {
  try {
    return fs.readFileSync(createRequire(path.join(ROOT, "analysis", "package.json")).resolve("axe-core/axe.min.js"), "utf8");
  } catch {
    return blocked("axe-core is not installed: npm ci --prefix analysis");
  }
};

/**
 * The window of class `shows` this page draws, once it stands.
 * @param {Page} page
 * @param {string} shows
 * @returns {Promise<Locator>}
 */
export async function windowOf(page, shows) {
  const id = await page.waitForFunction((name) => {
    const { foundry: api } = /** @type {{ foundry: { applications: { instances: Map<string, { id: string, rendered: boolean, constructor: { name: string } }> } } }} */ (/** @type {unknown} */ (globalThis));
    return [...api.applications.instances.values()].find((app) => app.rendered && app.constructor.name === name)?.id;
  }, shows, { timeout: 60_000 }).catch(() => {
    throw new Error(`no window of class ${shows} opened`);
  });
  const win = page.locator(`[id="${String(await id.jsonValue())}"]`);
  await expect(win).toBeVisible();
  // A part that waits for its imported tables stands as an outline until they are read.
  await expect(win.locator(".acks-extras-rules-pending")).toHaveCount(0, { timeout: 60_000 });
  return win;
}

/**
 * Call one of the module's own openers, on the page. `file` is under `scripts/` and on the list here, since an import names its file. An argument `{ doc: uuid }` is that
 * document, `{ party: uuid }` the record its party actor keeps and `{ partyId: uuid }` that record's id; `new Name` makes the class and draws it.
 * @param {Page} page
 * @param {string} file
 * @param {string} name
 * @param {...unknown} args
 */
export const call = (page, file, name, ...args) => page.evaluate(async ([from, what, given]) => {
  const { fromUuid } = /** @type {{ fromUuid: (uuid: string) => Promise<{ getFlag: (scope: string, key: string) => string }> }} */ (/** @type {unknown} */ (globalThis));
  /** @type {Record<string, () => Promise<unknown>>} */
  const files = {
    "battlemap/assistant-app.mjs": () => import("/modules/acks-extras/scripts/battlemap/assistant-app.mjs"),
    "battlemap/map-modes.mjs": () => import("/modules/acks-extras/scripts/battlemap/map-modes.mjs"),
    "battlemap/terrain-paint.mjs": () => import("/modules/acks-extras/scripts/battlemap/terrain-paint.mjs"),
    "character-sheet/pdf/app.mjs": () => import("/modules/acks-extras/scripts/character-sheet/pdf/app.mjs"),
    "classes/assign-app.mjs": () => import("/modules/acks-extras/scripts/classes/assign-app.mjs"),
    "classes/legacy.mjs": () => import("/modules/acks-extras/scripts/classes/legacy.mjs"),
    "domains/apps/vagaries-window.mjs": () => import("/modules/acks-extras/scripts/domains/apps/vagaries-window.mjs"),
    "formation/door-app.mjs": () => import("/modules/acks-extras/scripts/formation/door-app.mjs"),
    "formation/formation-model.mjs": () => import("/modules/acks-extras/scripts/formation/formation-model.mjs"),
    "formation/skirmish-orders.mjs": () => import("/modules/acks-extras/scripts/formation/skirmish-orders.mjs"),
    "formation/rest-prompt.mjs": () => import("/modules/acks-extras/scripts/formation/rest-prompt.mjs"),
    "formation/rewards-app.mjs": () => import("/modules/acks-extras/scripts/formation/rewards-app.mjs"),
    "formation/skill-audit.mjs": () => import("/modules/acks-extras/scripts/formation/skill-audit.mjs"),
    "formation/sludge-window.mjs": () => import("/modules/acks-extras/scripts/formation/sludge-window.mjs"),
    "formation/trapbreak-app.mjs": () => import("/modules/acks-extras/scripts/formation/trapbreak-app.mjs"),
    "henchmen/apps/board-window.mjs": () => import("/modules/acks-extras/scripts/henchmen/apps/board-window.mjs"),
    "henchmen/apps/roster-app.mjs": () => import("/modules/acks-extras/scripts/henchmen/apps/roster-app.mjs"),
    "henchmen/apps/throw-dialog.mjs": () => import("/modules/acks-extras/scripts/henchmen/apps/throw-dialog.mjs"),
    "importer-stub/api.mjs": () => import("/modules/acks-extras/scripts/importer-stub/api.mjs"),
    "influence/influence-app.mjs": () => import("/modules/acks-extras/scripts/influence/influence-app.mjs"),
    "judge-screen/table-window.mjs": () => import("/modules/acks-extras/scripts/judge-screen/table-window.mjs"),
    "lib/apps/hp-app.mjs": () => import("/modules/acks-extras/scripts/lib/apps/hp-app.mjs"),
    "lib/apps/repair-app.mjs": () => import("/modules/acks-extras/scripts/lib/apps/repair-app.mjs"),
    "lib/apps/status-palette-app.mjs": () => import("/modules/acks-extras/scripts/lib/apps/status-palette-app.mjs"),
    "lib/apps/style-app.mjs": () => import("/modules/acks-extras/scripts/lib/apps/style-app.mjs"),
    "location/apps/blank-tables.mjs": () => import("/modules/acks-extras/scripts/location/apps/blank-tables.mjs"),
    "location/apps/games-setup.mjs": () => import("/modules/acks-extras/scripts/location/apps/games-setup.mjs"),
    "location/apps/occupants-window.mjs": () => import("/modules/acks-extras/scripts/location/apps/occupants-window.mjs"),
    "location/apps/sponsor-window.mjs": () => import("/modules/acks-extras/scripts/location/apps/sponsor-window.mjs"),
    "location/apps/storage-manager.mjs": () => import("/modules/acks-extras/scripts/location/apps/storage-manager.mjs"),
    "location/apps/unrest-meet.mjs": () => import("/modules/acks-extras/scripts/location/apps/unrest-meet.mjs"),
    "location/apps/unrest-window.mjs": () => import("/modules/acks-extras/scripts/location/apps/unrest-window.mjs"),
    "magic/apps/devotion-window.mjs": () => import("/modules/acks-extras/scripts/magic/apps/devotion-window.mjs"),
    "magic/apps/item-design-window.mjs": () => import("/modules/acks-extras/scripts/magic/apps/item-design-window.mjs"),
    "magic/sacrifice-open.mjs": () => import("/modules/acks-extras/scripts/magic/sacrifice-open.mjs"),
    "magic/sacrifice-record-live.mjs": () => import("/modules/acks-extras/scripts/magic/sacrifice-record-live.mjs"),
    "markets/apps/demand-generator.mjs": () => import("/modules/acks-extras/scripts/markets/apps/demand-generator.mjs"),
    "markets/apps/routes-window.mjs": () => import("/modules/acks-extras/scripts/markets/apps/routes-window.mjs"),
    "monsters/group-generator.mjs": () => import("/modules/acks-extras/scripts/monsters/group-generator.mjs"),
    "monsters/kits-app.mjs": () => import("/modules/acks-extras/scripts/monsters/kits-app.mjs"),
    "monsters/recipe-editor.mjs": () => import("/modules/acks-extras/scripts/monsters/recipe-editor.mjs"),
    "scene-search/screen.mjs": () => import("/modules/acks-extras/scripts/scene-search/screen.mjs"),
    "treasure/pot.mjs": () => import("/modules/acks-extras/scripts/treasure/pot.mjs"),
  };
  /** @type {(value: unknown) => Promise<unknown>} */
  const filled = async (value) => {
    if (Array.isArray(value)) return Promise.all(value.map(filled));
    if (value === null || typeof value !== "object") return value;
    if ("doc" in value) return fromUuid(String(value.doc));
    if ("partyId" in value) return (await fromUuid(String(value.partyId))).getFlag("acks-extras", "formationId");
    if ("party" in value) {
      const model = /** @type {{ getFormation: (id: string) => unknown }} */ (await files["formation/formation-model.mjs"]?.());
      return model.getFormation((await fromUuid(String(value.party))).getFlag("acks-extras", "formationId"));
    }
    /** @type {[string, unknown][]} */
    const pairs = await Promise.all(Object.entries(value).map(async ([key, each]) => /** @type {[string, unknown]} */ ([key, await filled(each)])));
    /** @type {Record<string, unknown>} */
    const whole = Object.fromEntries(pairs);
    return whole;
  };
  const load = files[from];
  if (!load) throw new Error(`no opener is listed for ${from}`);
  const module = /** @type {Record<string, unknown>} */ (await load());
  const ready = /** @type {unknown[]} */ (await filled(given));
  if (what.startsWith("new ")) {
    const Made = /** @type {new (...all: unknown[]) => { render: (options: object) => Promise<unknown> }} */ (module[what.slice("new ".length)]);
    await new Made(...ready).render({ force: true });
  } else await /** @type {(...all: unknown[]) => unknown} */ (module[what])(...ready);
}, /** @type {const} */ ([file, name, args]));

/** @type {(row: WindowRow) => WindowRow[]} One row for each look: together they hold a window of many pages to all that one row would. */
export const eachLook = (row) => Object.keys(LOOKS).map((only) => ({ ...row, name: `${row.name}, ${only}`, only }));

/** @type {(judge: Page, uuid: string, shows: string) => Opens} Opens a document's own sheet. */
export const sheetOpens = (judge, uuid, shows) => async () => {
  await openSheet(judge, uuid);
  return windowOf(judge, shows);
};

/** @type {(name: string, shows: string, kind: string, data: object) => WindowRow} A document's own sheet, on a document of the test's own. */
export const sheetRow = (name, shows, kind, data) => ({
  name, shows,
  ground: async ({ judge, ledger, tag }) => {
    const { uuid } = await ledger.create(kind, { name: `Reed ${name} ${tag}`, ...data });
    return sheetOpens(judge, uuid, shows);
  },
});

/** @type {(name: string, shows: string, file: string, opener: string, ...args: unknown[]) => WindowRow} A window that stands on no document. */
export const toolRow = (name, shows, file, opener, ...args) => ({
  name, shows,
  ground: ({ judge }) => Promise.resolve(async () => {
    await call(judge, file, opener, ...args);
    return windowOf(judge, shows);
  }),
});

/** @type {(row: Omit<WindowRow, "ground"> & { kind: string, data: object, file: string, opener: string, args?: (uuid: string) => unknown[] }) => WindowRow} A window opened on one document of the test's own. */
export const openRow = ({ kind, data, file, opener, args = (uuid) => [{ doc: uuid }], ...row }) => ({
  ...row,
  ground: async ({ judge, ledger, tag }) => {
    const { uuid } = await ledger.create(kind, { name: `Reed ${row.name} ${tag}`, ...data });
    return async () => {
      await call(judge, file, opener, ...args(uuid));
      return windowOf(judge, row.shows);
    };
  },
});

/** @type {(judge: Page, uuid: string, press: { page: string, control: string, shows: string, button?: "left" | "right" }) => Promise<Locator>} The window a control on a page of a document's sheet opens. */
export async function pressed(judge, uuid, { page, control, shows, button = "left" }) {
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, page);
  await sheet.locator(control).first().click({ button });
  return windowOf(judge, shows);
}

/** @type {(name: string, shows: string, key: string) => WindowRow} A window one of the module's settings menus opens. */
export const menuRow = (name, shows, key) => ({
  name, shows,
  ground: ({ judge }) => Promise.resolve(async () => {
    await judge.evaluate(async (at) => {
      const { game } = /** @type {{ game: { settings: { menus: Map<string, { type: new () => { render: (options: object) => Promise<unknown> } }> } } }} */ (/** @type {unknown} */ (globalThis));
      const Menu = game.settings.menus.get(at)?.type;
      if (!Menu) throw new Error(`no settings menu ${at}`);
      await new Menu().render({ force: true });
    }, `acks-extras.${key}`);
    return windowOf(judge, shows);
  }),
});

/** @type {(ground: Ground, scene?: string) => Promise<{ party: Made, member: Made }>} A party of one, its token on `scene` where one is given, the member dragged on as a Judge does it. */
export async function partyOf({ judge, ledger, tag }, scene = "") {
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: "acks-extras.party" });
  const member = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  if (scene) await ledger.create("Token", { name: party.name, actorId: party.id, x: 300, y: 300 }, { parent: scene });
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  await (await sidebarTab(judge, "actors")).locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
  await expect(sheet.locator(`li[data-actor-id="${member.id}"]`)).toBeVisible();
  await closeAll(judge);
  return { party, member };
}

/** @type {(sheet: Locator, classUuid: string) => Promise<void>} Give an open character's sheet a class, and the experience that earns its second level. */
export async function readyToRise(sheet, classUuid) {
  await tab(sheet, "class");
  await chooseClass(sheet, classUuid);
  await tab(sheet, "class");
  const xp = sheet.locator('[name="system.details.xp.value"]');
  await xp.fill("1000");
  await xp.press("Tab");
  await expect(sheet.locator('[data-action="levelUp"]')).toBeVisible();
}

/** @type {(page: Page) => Promise<unknown>} Close every window of the page, and wait until each has gone. */
export const closeAll = (page) => page.evaluate(async () => {
  const { foundry: api } = /** @type {{ foundry: { applications: { instances: Map<string, { hasFrame: boolean, close: (options: object) => Promise<unknown> }> } } }} */ (/** @type {unknown} */ (globalThis));
  await Promise.all([...api.applications.instances.values()].filter((app) => app.hasFrame).map((app) => app.close({ animate: false })));
});

/**
 * Dress the Judge's client in a look, and answer what puts the old one back.
 * @param {Page} page
 * @param {Look} look
 * @returns {Promise<() => Promise<void>>}
 */
export async function dress(page, { look, scheme, font }) {
  const old = await page.evaluate(() => {
    const { game: { settings } } = /** @type {{ game: { settings: { get: (scope: string, key: string) => object } } }} */ (/** @type {unknown} */ (globalThis));
    return settings.get("core", "uiConfig");
  });
  const wasLook = await putSetting(page, "acks-extras", "look", look);
  await putSetting(page, "core", "uiConfig", { ...old, colorScheme: { applications: scheme, interface: scheme }, fontScale: font });
  return async () => {
    await putSetting(page, "core", "uiConfig", old);
    await putSetting(page, "acks-extras", "look", wasLook);
  };
}

/**
 * What axe-core finds wrong in one window as it stands, and what it could not tell.
 * @param {Locator} win
 * @returns {Promise<{ wrong: string[], unsure: string[] }>}
 */
async function axeOf(win) {
  const page = win.page();
  if (!(await page.evaluate(() => "axe" in globalThis))) await page.evaluate(axeSource());
  return win.evaluate(async (root, values) => {
    /** @typedef {{ html: string, any: { data?: { contrastRatio?: number, fgColor?: string, bgColor?: string } | null }[] }} Hit */
    /** @typedef {{ id: string, nodes: Hit[] }} Found */
    const { axe } = /** @type {{ axe: { run: (at: Element, options: object) => Promise<{ violations: Found[], incomplete: Found[] }> } }} */ (/** @type {unknown} */ (globalThis));
    const { violations, incomplete } = await axe.run(root, { resultTypes: ["violations", "incomplete"], runOnly: { type: "rule", values } });
    const LONGEST = 140;
    const told = (/** @type {Found[]} */ all) => all.flatMap(({ id, nodes }) => nodes.map(({ html, any }) => {
      const data = any[0]?.data;
      const ratio = data?.contrastRatio ? `${String(data.contrastRatio)} to 1, ${data.fgColor ?? "?"} on ${data.bgColor ?? "?"}: ` : "";
      return `${id}: ${ratio}${html.slice(0, LONGEST)}`;
    }));
    return { wrong: told(violations), unsure: told(incomplete) };
  }, AXE_RULES);
}

/** @type {(part: Locator) => Promise<string[]>} What axe-core finds wrong in one part of the page: a word too close to its ground, a press with no name. */
export const misread = async (part) => (await axeOf(part)).wrong;

/** @type {(win: Locator) => Promise<string[]>} How a window stands past the screen's edges. */
const offScreen = async (win) => {
  const [box, view] = [await win.boundingBox(), win.page().viewportSize()];
  if (!box || !view) return ["the window has no box"];
  const past = { left: -box.x, top: -box.y, right: box.x + box.width - view.width, bottom: box.y + box.height - view.height };
  return Object.entries(past).filter(([, by]) => by > 1).map(([side, by]) => `the window stands ${String(Math.round(by))} px past the screen's ${side}`);
};

/** @type {(win: Locator) => Promise<string[]>} The pages of a tabbed window, or one blank name where it has none. */
export const pagesOf = async (win) => {
  const ids = await pagesOffered(win);
  return ids.length > 0 ? ids : [""];
};

/** @type {(win: Locator) => Promise<void>} Drag a window's corner as far in as it goes. */
async function shrink(win) {
  const handle = corner(win);
  await handle.click({ trial: true });
  const [at, frame] = [await handle.boundingBox(), await win.boundingBox()];
  if (!at || !frame) throw new Error("the window has no corner to drag");
  const { mouse } = win.page();
  await mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await mouse.down();
  await mouse.move(frame.x + 1, frame.y + 1, { steps: 10 });
  await mouse.up();
}

/** @type {(win: Locator) => Promise<unknown>} Wait until nothing in a window fades or moves: a tab's color halfway to its new one is no color it has. */
const still = (win) => win.evaluate((root) => Promise.allSettled(root.getAnimations({ subtree: true }).filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity).map(({ finished }) => finished)));

/** @typedef {{ faults: string[], unsure: string[], eye: string[], shots: string[] }} Report */
/**
 * Hold every page of a window to the rules at the size it stands at, and picture it.
 * @param {Locator} win
 * @param {{ folder: string, at: string, axe: boolean }} how
 * @param {Report} report
 */
async function read(win, { folder, at, axe }, report) {
  for (const id of await pagesOf(win)) {
    if (id) await tab(win, id);
    await still(win);
    const where = id ? `${at}, ${id}` : at;
    const { faults, notes } = await windowMeasure(win);
    const wrong = [...faults, ...notes.filter((note) => BROKEN.test(note)), ...await offScreen(win), ...(await cutWords(win)).map((word) => `cut short: ${word}`)];
    report.eye.push(...notes.filter((note) => note.includes("subjects stacked")).map((note) => `${where}: ${note}`));
    if (axe) {
      const found = await axeOf(win);
      wrong.push(...found.wrong);
      report.unsure.push(...found.unsure.map((each) => `${where}: ${each}`));
    }
    report.faults.push(...new Set(wrong.map((each) => `${where}: ${each}`)));
    report.shots.push(await shot(win, path.join(OUT, folder, `${`${at} ${id}`.trim().replaceAll(/[ ,]+/gu, "-")}.png`)));
  }
}

/** @type {(folder: string, shots: string[]) => void} One page with every picture of a window, for the eye. */
function sheetOf(folder, shots) {
  const rows = shots.map((file) => path.basename(file)).map((file) => `<figure><figcaption>${file}</figcaption><img src="${folder}/${file}" alt=""></figure>`);
  fs.writeFileSync(path.join(OUT, `${folder}.html`), `<!doctype html><meta charset="utf-8"><title>${folder}</title>${rows.join("\n")}\n`);
}

/**
 * Open one window in every look and answer what it breaks. A tabbed window is held on every page.
 * @param {{ judge: Page, player?: Page, ledger: Ledger }} seats
 * @param {WindowRow} row
 * @returns {Promise<Report>}
 */
async function lookOver({ judge, player, ledger }, row) {
  const page = row.seat === "player" ? player : judge;
  if (!page) throw new Error(`${row.name} is looked at from a player's seat, and the test opens none`);
  /** @type {Report} */
  const report = { faults: [], unsure: [], eye: [], shots: [] };
  const folder = row.name.replaceAll(/[^a-z0-9]+/giu, "-");
  const view = page.viewportSize();
  await page.setViewportSize(SCREEN);
  try {
    const open = await row.ground({ judge, ...(player ? { player } : {}), ledger, tag: tagOf() });
    // A window keeps the size it was dragged to, so every look opens it before any is drawn small.
    const looks = Object.entries(LOOKS).filter(([name]) => row.only === undefined || name === row.only).map(([name, look]) => ({ name, look, small: false }));
    for (const { name, look, small } of [...looks, ...looks.filter((each) => each.look.sizes).map((each) => ({ ...each, small: true }))]) {
      const undress = await dress(page, look);
      try {
        const win = await open();
        if (!small) await read(win, { folder, at: `${name} opening`, axe: true }, report);
        else if (await corner(win).isVisible()) {
          await shrink(win);
          await read(win, { folder, at: `${name} smallest`, axe: false }, report);
        }
      } finally {
        await row.after?.(judge);
        await closeAll(page);
        await undress();
      }
    }
  } finally {
    if (view) await page.setViewportSize(view);
  }
  sheetOf(folder, report.shots);
  return report;
}

/**
 * What one window breaks, in every look and size; what no check can judge is noted on the test.
 * @param {{ judge: Page, player?: Page, ledger: Ledger }} seats
 * @param {WindowRow} row
 * @param {import("@playwright/test").TestInfo} info
 * @returns {Promise<string[]>}
 */
export async function broken(seats, row, info) {
  info.setTimeout(LONGEST_WALK);
  const { faults, unsure, eye } = await lookOver(seats, row);
  for (const [type, all] of Object.entries({ "for the eye": eye, "axe could not tell": unsure })) if (all.length > 0) info.annotations.push({ type, description: [...new Set(all)].join("\n") });
  return faults;
}
