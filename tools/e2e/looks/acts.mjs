// @ts-check
/**
 * What a spec of the windows does on a page that takes more than a press: one
 * of the module's openers, where a window stands from frame to frame, a page's
 * scrollers, and the parts with nothing but a class to be found by. A state
 * that only a cast or an import leaves behind is made here as its fixture.
 */
import { expect } from "@playwright/test";
import * as helpers from "../helpers.mjs";
import { call, windowOf } from "./windows.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("./windows.mjs").Made} Made */
/** @typedef {import("./windows.mjs").Ledger} Ledger */
/** @typedef {{ left: number, top: number, width: number, height: number }} Box */
const { corner } = /** @type {{ corner: (win: Locator) => Locator }} */ (/** @type {unknown} */ (helpers));

/* ------------------------- windows no document's sheet opens ------------------------- */

/** @type {(page: Page, uuid: string) => Promise<Locator>} The hit points tool, over one actor. */
export async function openHitPoints(page, uuid) {
  await call(page, "lib/apps/hp-app.mjs", "openHpTool", { actors: [{ doc: uuid }] });
  return windowOf(page, "HpApp");
}
/** @type {(page: Page, uuid: string) => Promise<Locator>} */
export async function openDevotion(page, uuid) {
  await call(page, "magic/apps/devotion-window.mjs", "openDevotion", { doc: uuid });
  return windowOf(page, "DevotionWindow");
}
/** @type {(page: Page, uuid: string) => Promise<Locator>} */
export async function openSacrifice(page, uuid) {
  await call(page, "magic/sacrifice-record-live.mjs", "openSacrifice", { doc: uuid });
  return windowOf(page, "SacrificeWindow");
}
/** @type {(page: Page) => Promise<Locator>} */
export async function openMapModes(page) {
  await call(page, "battlemap/map-modes.mjs", "openMapModes");
  return windowOf(page, "MapModesApp");
}
/** @type {(page: Page, uuid: string) => Promise<Locator>} A group's kits, over one of its stacks. */
export async function openKits(page, uuid) {
  await call(page, "monsters/kits-app.mjs", "openKits", { doc: uuid }, { scope: "stack" });
  return windowOf(page, "KitsWindow");
}
/** @type {(page: Page) => Promise<Locator>} */
export async function openImports(page) {
  await call(page, "importer/apps/import-manager.mjs", "openImportManager", {});
  return windowOf(page, "ImportManagerApp");
}
/** @type {(page: Page, id: string) => Promise<Locator>} One table of the Judge's screen in a window of its own, wherever its panel stands. */
export async function popOut(page, id) {
  await call(page, "judge-screen/table-window.mjs", "openTable", id);
  const win = page.locator(`#acks-extras-judge-screen-${id}`);
  await expect(win).toBeVisible();
  return win;
}

/* ------------------------- how a window stands ------------------------- */

/** @type {(win: Locator) => Promise<{ scroll: number[], focus: string }>} Where every scroller of a window stands, and the field that has the cursor. */
export const placeOf = (win) => win.evaluate((el) => ({
  scroll: [el, ...el.querySelectorAll("*")].filter((each) => /auto|scroll/u.test(getComputedStyle(each).overflowY)).map((each) => Math.round(each.scrollTop)),
  focus: el.contains(document.activeElement) ? (document.activeElement?.getAttribute("name") ?? document.activeElement?.getAttribute("data-action") ?? document.activeElement?.tagName ?? "") : "nothing in the window",
}));

/** @type {(page: Page, uuid: string) => Promise<number>} When a document was last written. */
export const writtenAt = (page, uuid) => page.evaluate(async (at) => {
  const { fromUuid } = /** @type {{ fromUuid: (uuid: string) => Promise<{ _stats: { modifiedTime: number } }> }} */ (/** @type {unknown} */ (globalThis));
  return (await fromUuid(at))._stats.modifiedTime;
}, uuid);

/** @type {(win: Locator, uuid: string, had: number) => Promise<void>} Wait until what was typed is stored and the window has stood unchanged since. */
export async function drawnAgain(win, uuid, had) {
  await expect.poll(() => writtenAt(win.page(), uuid), "what was typed is stored").toBeGreaterThan(had);
  await win.evaluate((el) => new Promise((done) => {
    const STILL = 400;
    const end = () => {
      watch.disconnect();
      done(null);
    };
    let last = setTimeout(end, STILL);
    const watch = new MutationObserver(() => {
      clearTimeout(last);
      last = setTimeout(end, STILL);
    });
    watch.observe(el, { childList: true, subtree: true, attributes: true });
  }));
}

/** @type {(win: Locator) => Promise<void>} Make a window as low as it goes. */
export async function lowest(win) {
  const [at, frame] = [await corner(win).boundingBox(), await win.boundingBox()];
  if (!at || !frame) throw new Error("the window has no corner to drag");
  const { mouse } = win.page();
  await mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await mouse.down();
  await mouse.move(at.x + at.width / 2, frame.y + 1, { steps: 10 });
  await mouse.up();
}

/** @type {(win: Locator, shows: string) => Promise<void>} Draw a window of class `shows` again, twice. */
export async function redraw(win, shows) {
  await win.page().evaluate(async (name) => {
    const { foundry: api } = /** @type {{ foundry: { applications: { instances: Map<string, { constructor: { name: string }, render: (options: object) => Promise<unknown> }> } } }} */ (/** @type {unknown} */ (globalThis));
    for (const app of api.applications.instances.values()) if (app.constructor.name === name) for (let time = 0; time < 2; time += 1) await app.render({ force: true });
  }, shows);
  await expect(win).toBeVisible();
}

/** A second of frames. */
const FRAMES = 60;

/** @type {(page: Page) => Promise<void>} Write down where every window stands, frame by frame, from now on. */
export const watchBoxes = (page) => page.evaluate(() => {
  const kept = /** @type {{ e2eBoxes?: Record<string, Box[]> }} */ (globalThis);
  /** @type {Record<string, Box[]>} */
  const boxes = {};
  kept.e2eBoxes = boxes;
  const look = () => {
    if (kept.e2eBoxes !== boxes) return;
    for (const win of document.querySelectorAll(".application:has(> .window-header)")) {
      const { left, top, width, height } = win.getBoundingClientRect();
      if (win.checkVisibility({ opacityProperty: true, visibilityProperty: true })) boxes[win.id] = [...(boxes[win.id] ?? []), { left, top, width, height }];
    }
    requestAnimationFrame(look);
  };
  look();
});

/** @type {(win: Locator) => Promise<Box[]>} Where a window stood in each of its first frames since `watchBoxes`, which this ends. */
export async function boxesOf(win) {
  const [id, page] = [(await win.getAttribute("id")) ?? "", win.page()];
  await page.waitForFunction(([at, frames]) => {
    const kept = /** @type {{ e2eBoxes?: Record<string, Box[]> }} */ (globalThis);
    return (kept.e2eBoxes?.[at]?.length ?? 0) >= frames;
  }, /** @type {const} */ ([id, FRAMES]));
  return page.evaluate((at) => {
    const kept = /** @type {{ e2eBoxes?: Record<string, Box[]> }} */ (globalThis);
    const mine = kept.e2eBoxes?.[at] ?? [];
    delete kept.e2eBoxes;
    return mine;
  }, id);
}

/* ------------------------- what a page holds ------------------------- */

/** @type {(all: Locator, name: string) => Promise<string[]>} One attribute of every element found. */
export const attributes = (all, name) => all.evaluateAll((each, at) => each.map((one) => one.getAttribute(at) ?? ""), name);
/** @type {(all: Locator) => Promise<number>} How many of these pictures have loaded. */
export const loaded = (all) => all.evaluateAll((each) => each.filter((one) => one instanceof HTMLImageElement && one.naturalWidth > 0).length);
/** @type {(told: Locator) => { title: Locator, body: Locator }} The head and the body of the shared card a chat message shows. */
export const sharedCard = (told) => ({ title: told.locator(".acks-extras-roll-card.acks-chat > .acks-chat-header .acks-chat-title"), body: told.locator(".acks-chat-body") });
/** @type {(page: Page) => Promise<void>} Clear what the seat was told in notices. */
export const clearNotices = (page) => page.evaluate(() => {
  const { ui } = /** @type {{ ui: { notifications: { clear: () => void } } }} */ (/** @type {unknown} */ (globalThis));
  ui.notifications.clear();
});
/** @type {(on: Locator, name: string, text: string) => Promise<void>} Drop a file from the desktop on an element. */
export async function dropFile(on, name, text) {
  const dataTransfer = await on.page().evaluateHandle(([called, holds]) => {
    const held = new DataTransfer();
    held.items.add(new File([holds], called, { type: "application/json" }));
    return held;
  }, /** @type {const} */ ([name, text]));
  await on.dispatchEvent("drop", { dataTransfer });
}
/** @type {(page: Page, words: string) => Promise<void>} Say a line in the chat. */
export const say = (page, words) => page.evaluate(async (line) => {
  const { ui } = /** @type {{ ui: { chat: { processMessage: (text: string) => Promise<unknown> } } }} */ (/** @type {unknown} */ (globalThis));
  await ui.chat.processMessage(line);
}, words);
/** @type {(page: Page, uuid: string) => Promise<void>} An actor saves against death, the system's skip key held so that no window asks. */
export const savesAgainstDeath = (page, uuid) => page.evaluate(async (at) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ rollSave: (save: string, options: object) => Promise<unknown> }> }} */ (/** @type {unknown} */ (globalThis));
  const { skipDialogKey } = /** @type {{ skipDialogKey: () => string }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/roll-dialog.mjs")));
  await (await fromUuid(at)).rollSave("death", { event: { [skipDialogKey()]: true } });
}, uuid);
/** @type {(page: Page, uuid: string) => Promise<number>} What an actor's coins come to, in copper. */
export const purse = (page, uuid) => page.evaluate(async (at) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ itemTypes: { money: { system: { quantity: number, coppervalue: number } }[] } }> }} */ (/** @type {unknown} */ (globalThis));
  return (await fromUuid(at)).itemTypes.money.reduce((sum, { system }) => sum + system.quantity * system.coppervalue, 0);
}, uuid);
/** @type {(page: Page, id: string) => Promise<number>} How many tokens stand on a scene. */
export const tokenCount = (page, id) => page.evaluate((at) => /** @type {{ game: { scenes: { get: (id: string) => { tokens: { size: number } } } } }} */ (/** @type {unknown} */ (globalThis)).game.scenes.get(at).tokens.size, id);

/* ------------------------- states a walk starts from ------------------------- */

/** @type {(page: Page, place: string, id: string, employer: string) => Promise<{ error: string, uuid: string }>} Take on a candidate of a place, as the hiring board does once its throw has gone well. */
export const hireFrom = (page, place, id, employer) => page.evaluate(async ([from, who, by]) => {
  const { fromUuid } = /** @type {{ fromUuid: (uuid: string) => Promise<object> }} */ (/** @type {unknown} */ (globalThis));
  const { hire } = /** @type {{ hire: (place: object, id: string, employer: object, how: object) => Promise<{ error?: string, actor?: { uuid: string } }> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/henchmen/engine/hire.mjs")));
  const { error = "", actor } = await hire(await fromUuid(from), who, await fromUuid(by), { skipLimit: true, judge: true });
  return { error, uuid: actor?.uuid ?? "" };
}, /** @type {const} */ ([place, id, employer]));

/** @type {(name: string, variant: string) => object} A creature the group generator made as one of a variant, which needs an import to make. */
export const generated = (name, variant) => ({ name, type: "monster", flags: { "acks-extras": { generated: { choices: { variant } } } } });

/**
 * What a summoning of one hour leaves behind: the record on its caster, and the creature on the scene in view.
 * @param {Page} page
 * @param {Ledger} ledger
 * @param {{ caster: Made, scene: Made, castId: string, spell: string, creature: string }} cast
 */
export async function summoned(page, ledger, { caster, scene, castId, spell, creature }) {
  const made = await ledger.create("Actor", { name: creature, type: "monster", flags: { "acks-extras": { summonedBy: caster.uuid, summon: { castId } } } });
  await ledger.create("Token", { name: made.name, actorId: made.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  const time = await page.evaluate(() => /** @type {{ game: { time: { worldTime: number } } }} */ (/** @type {unknown} */ (globalThis)).game.time.worldTime);
  await ledger.create("ActiveEffect", {
    name: spell, start: { time }, duration: { value: 1, units: "hours" },
    flags: { "acks-extras": { spellEffect: { spellUuid: "", castId, casterUuid: caster.uuid, role: "caster" } } },
  }, { parent: caster.uuid });
}
