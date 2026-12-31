// @ts-check
/**
 * A guide walked as it is written: `walkGuide` reads a section's numbered steps
 * (guide-steps.mjs) and does each on a seat's page, so a step that no longer
 * matches the module fails under its own number and the guide is rewritten. The next step is still tried (`carry-on.mjs`).
 * With E2E_SHOTS set, a picture is saved over the guide's own, not in aia-tmp.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { stage } from "./carry-on.mjs";
import { ROOT } from "./env.mjs";
import { stepsOf } from "./guide-steps.mjs";
import { pickFrom } from "./helpers.mjs";
import { cutWords, floated, shot, windowMeasure } from "./shot.mjs";

/** @import { Locator, Page } from "@playwright/test" */
/** @typedef {import("./guide-steps.mjs").Act} Act */
/** @typedef {{ judge: Page, player: Page, seats?: { open: Map<string, { page: Page }> }, ledger: { create: (kind: string, data: object, options?: object) => Promise<{ id: string, uuid: string, name: string }>, track: (uuid: string, kind: string) => unknown, sweepTracked: (options?: { only?: string[] }) => Promise<{ failed: unknown[] }> } }} Seats what a guide's spec is handed */

/** @type {(text: string) => string} A text as a pattern that means its own letters. */
const literal = (text) => text.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`).replaceAll("'", String.raw`\x27`);

/** @type {(text: string) => RegExp} A control's whole text, with the count a tab or the summary a row may carry after it. One a guide cuts short with a space and an ellipsis, as before a price, may go on. */
const exactly = (text) => new RegExp(String.raw`^\s*${literal(text.replace(/ …$/u, " "))}${text.endsWith(" …") ? ".*" : ""}(?:\s*[([]?\d+[)\]]?|\s*·.*)?\s*$`, "u");

/** @type {(page: Page) => Promise<Locator>} Where a step's words are looked for: the open dialog or menu, else the window in front, else the sidebar. */
async function front(page) {
  const dialog = page.locator("dialog[open], #context-menu").last();
  if (await dialog.count()) return dialog;
  const windows = await page.locator('.application[id]:not([id=""]):has(> .window-header)').evaluateAll((all) => all.map((el) => ({ id: el.id, z: Number(getComputedStyle(el).zIndex) })));
  const top = windows.toSorted((a, b) => b.z - a.z)[0];
  return top ? page.locator(`[id="${top.id}"]`) : page.locator("#sidebar");
}

/** @type {(page: Page) => Promise<Locator>} The window in front, asked for until it is the same twice: a window opens and closes in its own time, and a board that was just saved is in front until it has gone. */
async function settled(page) {
  let last = "";
  await expect.poll(async () => {
    const now = await (await front(page)).evaluateAll(([el]) => (el ? `${el.id} ${el.classList.value} ${JSON.stringify(el.getBoundingClientRect())}` : ""));
    const same = now !== "" && now === last;
    last = now;
    return same;
  }, { intervals: [500] }).toBe(true);
  return front(page);
}

/** @type {(where: Locator, text: string) => Locator} The control that shows `text`, or names itself so where it shows a picture alone. */
const control = (where, text) => where.locator("button, button span, a, summary, [role=tab], [data-action], .context-item, .acks-extras-frame__row-label").and(where.locator('*:not([data-action="openTabGroup"], [data-action="openTabGroup"] *)')).filter({ hasText: exactly(text) })
  .or(where.locator(["aria-label", "data-tooltip", "data-tooltip-text"].map((name) => `[${name}=${JSON.stringify(text)}], [${name}^=${JSON.stringify(`${text} — `)}], [${name}^=${JSON.stringify(`${text} · `)}]`).join(", ")));

/** @type {(where: Locator, text: string) => Locator} The field the label `text` is for, else the one under it, whole or as words within a longer one (a list in the label runs on from its words with a capital), or named so where a table's head is all that shows. The name in a sheet's header shows no label, so it is never the one a step means. */
const field = (where, text) => where.locator("label").filter({ hasText: exactly(text) }).or(where.locator("label:has(input, select, textarea)").filter({ hasText: new RegExp(String.raw`${literal(text)}(?!\p{Ll})`, "u") })).filter({ visible: true }).first()
  .locator("xpath=(id(@for)|self::*[not(id(@for)[self::input or self::select or self::textarea])]/descendant::*|self::*[not(id(@for)[self::input or self::select or self::textarea])]/following::*)[self::input or self::select or self::textarea][1]")
  .or(where.locator("input:not(.acks-extras-window-head__name), select, textarea").and(where.locator(`[aria-label=${JSON.stringify(text)}]`)));

/** @type {(where: Locator, text: string) => Locator} The figure after the words `text` on a line, which says in a tooltip where it came from. */
const figure = (where, text) => where.getByText(text, { exact: true }).locator("xpath=following::*[@data-tooltip-text or @data-pages][1]");

/** @type {(where: Locator, text: string, kinds: string) => Locator} The tick box in the label or line that shows `text`, or the one a label elsewhere names. */
const box = (where, text, kinds) => where.locator("label, li").filter({ hasText: text }).locator(kinds).or(where.getByLabel(text).and(where.locator(kinds)));

/** @type {(where: Locator, text: string, holds: Locator) => Locator} The row that shows `text` and holds the control asked for: the innermost that does both. */
const row = (where, text, holds) => where.locator("*").filter({ hasText: text }).filter({ has: holds }).filter({ visible: true }).last();

/** @type {(on: boolean) => (at: Locator) => Promise<void>} Set a tick box. The press may redraw its window, so the box is not read again after it. */
const tickTo = (on) => async (at) => {
  if ((await at.isChecked()) !== on) await at.click();
};

/** @type {(page: Page, text: string) => Promise<Locator>} The words `text` in the window in front, which is asked for again until it holds them: a dialog the step before saved is in front until it has closed. */
async function wordsIn(page, text) {
  const words = async () => (await front(page)).getByText(text).filter({ visible: true }).first();
  await expect.poll(async () => (await words()).count(), { message: `nothing in the window in front shows ${text}` }).toBeGreaterThan(0);
  return words();
}

/** @type {(at: Locator, onto: Locator) => Promise<void>} Drag with the target already in sight and the source standing still: a list that scrolls or redraws under a held pointer drops the drag. */
async function dragOnto(at, onto) {
  await onto.scrollIntoViewIfNeeded();
  await expect.poll(() => at.evaluate((el) => new Promise((done) => {
    setTimeout(() => {
      done(el.isConnected);
    }, 700);
  }))).toBe(true);
  await at.dragTo(onto);
}

/** @type {(at: Locator) => Promise<void>} Press a control. A folder is pressed to open it and Edit to turn it on, so one an earlier section left open or on stands. The press answers once the window it opens is drawn, which a first opening of a long list takes its time over. */
async function pressOn(at) {
  const open = await at.evaluate((/** @type {HTMLElement} */ el) => {
    const { game } = /** @type {{ game: { folders: { _expanded: Record<string, boolean> } } }} */ (/** @type {unknown} */ (globalThis));
    if (el.dataset["action"] === "editMode") return el.getAttribute("aria-pressed") === "true";
    const id = el.dataset["action"] === "toggleFolder" ? el.closest("[data-folder-id]")?.getAttribute("data-folder-id") : null;
    return Boolean(id) && Object.entries(game.folders._expanded).some(([uuid, on]) => on && uuid.endsWith(`.${id}`));
  });
  if (!open) await at.click({ timeout: 60_000 });
}

/** @type {(where: Locator, name: string) => Locator} A window's tab, or its group of tabs, by the name it shows. */
const tabNamed = (where, name) => where.locator('[data-action="openTabGroup"], [data-action="tab"]').filter({ hasText: exactly(name), visible: true });

/** @type {Record<string, [(where: Locator, act: Act, page: Page) => Locator, (at: Locator, act: Act) => Promise<unknown>]>} For each form of step, what it is done to and the doing. */
const ACTS = {
  sidebar: [(_where, { what }, page) => page.locator(`#sidebar-tabs [data-tab][aria-label=${JSON.stringify(what)}]`), async (at) => {
    // Open already, with its list out: a press folds the list away.
    if (!await at.and(at.page().locator("#sidebar:has(#sidebar-content.expanded) .active")).count()) await at.click();
  }],
  // `Gear → Trade` is a group down the side, then its tab on top.
  tab: [(where, { what }) => tabNamed(where, what.split(" → ", 1)[0] ?? what), async (at, { what }) => {
    const within = what.split(" → ", 2)[1];
    // The row may be drawn again under the step, and a tab taken out of it is in no window.
    let id = "";
    await expect.poll(async () => (id = await at.evaluate((el) => el.closest(".application")?.id ?? ""))).not.toBe("");
    const held = at.page().locator(`[id="${id}"]`);
    await at.click();
    if (within) await tabNamed(held, within).last().click();
  }],
  press: [(where, { what }) => control(where, what), pressOn],
  pick: [(where, act) => field(where, act.where), (at, { what }) => pickFrom(at, { label: what })],
  type: [(where, act) => field(where, act.where), (at, { what }) => at.fill(what).then(() => at.blur())],
  enter: [(where) => where.locator("input[type=text]"), (at, { what }) => at.fill(what)],
  tick: [(where, { what }) => box(where, what, "input[type=checkbox], input[type=radio]"), tickTo(true)],
  untick: [(where, { what }) => box(where, what, "input[type=checkbox]"), tickTo(false)],
  drag: [(inside, { what, where }, page) => (where ? page.locator("#sidebar .directory-item").filter({ hasText: exactly(what) }) : inside.getByText(what, { exact: true })), async (at, { on }) => dragOnto(at, on ? await wordsIn(at.page(), on) : await settled(at.page()))],
  menu: [(inside, { what, where }, page) => (where ? page.locator("#sidebar .directory-item") : inside.locator("*")).filter({ hasText: exactly(what) }).or(control(inside, what)), (at) => at.click({ button: "right" })],
  // Words typed in a field are seen as any others are.
  see: [(where, { what }) => where.getByText(what).or(where.locator(`input:not([type=checkbox], [type=radio], [type=hidden])[value=${JSON.stringify(what)}]`)), (at) => expect(at).toBeVisible()],
  // A tooltip opens a moment after the pointer rests, and says why the picture is taken.
  point: [(where, { what }) => control(where, what).or(field(where, what)).or(figure(where, what)), (at) => at.hover().then(() => expect(at.page().locator("#tooltip")).toBeVisible())],
  chat: [(_where, { what }, page) => page.locator("#chat, #chat-notifications").getByText(what), (at) => expect(at).toBeVisible()],
  map: [(_where, _act, page) => page.locator("#board"), (at, { what }) => expect.poll(() => onMap(at.page())).toContain(what)],
};

/** @type {(page: Page) => Promise<string[]>} The names of the scene this seat views and of the tokens it sees there. */
const onMap = (page) => page.evaluate(() => {
  const { canvas } = /** @type {{ canvas: { scene?: { name: string }, tokens?: { placeables: { name: string, visible: boolean }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return [canvas.scene?.name ?? "", ...(canvas.tokens?.placeables ?? []).filter((token) => token.visible).map((token) => token.name)];
});

/** @type {(page: Page, act: Act | undefined) => Promise<Locator>} What a step whose last sentence is `act` leaves to picture. */
async function pictured(page, act) {
  // A pointer left on a control holds its tooltip open over the window.
  if (act?.does !== "point") await page.mouse.move(1, 1);
  if (act?.does === "chat") {
    // A folded sidebar holds its own copy of the card past the window's edge, so the one over the map is asked for first.
    const card = (/** @type {string} */ at) => page.locator(`${at} [data-message-id]`).filter({ hasText: act.what }).filter({ visible: true }).last();
    const [over, log] = [card("#chat-notifications"), card("#chat")];
    const either = over.or(log);
    await expect.poll(async () => (await either.evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().left < globalThis.innerWidth).length)) > 0, { message: "no card in sight to picture" }).toBe(true);
    return (await over.count()) ? over : log;
  }
  if (act?.does === "map") await floated(page);
  if (act?.does === "map") return page.locator("#board");
  return settled(page);
}

/** @type {(page: Page, name: string) => Promise<boolean>} Whether a token of this name is seen, the view brought close over it where one is, as a wheel and a drag of the map do. */
const closeOver = (page, name) => page.evaluate((named) => {
  const { canvas } = /** @type {{ canvas: { tokens?: { placeables: { name: string, visible: boolean, center: { x: number, y: number } }[] }, pan: (view: { x: number, y: number, scale: number }) => void } }} */ (/** @type {unknown} */ (globalThis));
  const token = (canvas.tokens?.placeables ?? []).find((each) => each.name === named && each.visible);
  if (token) canvas.pan({ ...token.center, scale: 1 });
  return Boolean(token);
}, name);

/** @type {(page: Page, act: Act | undefined) => Promise<void>} Bring what a step's last sentence names to the middle of the list it scrolls in, where that sentence left it out of sight or at the foot. */
async function inSight(page, act) {
  const find = act && !["chat", "map", "tab", "sidebar", "menu", "enter"].includes(act.does) && ACTS[act.does]?.[0];
  if (!find) return;
  const where = await front(page);
  const at = (act.does === "drag" ? where.getByText(act.on || act.what) : find(act.on ? row(where, act.on, find(page.locator(":scope"), act, page)) : where, act, page)).filter({ visible: true }).first();
  // The control is gone where the press that ended the step took it away.
  if (await at.count()) {
    await at.evaluate((el) => {
      let list = el.parentElement;
      while (list && !(list.scrollHeight > list.clientHeight + 1 && ["auto", "scroll"].includes(getComputedStyle(list).overflowY))) list = list.parentElement;
      if (!list) return;
      const [own, frame] = [el.getBoundingClientRect(), list.getBoundingClientRect()];
      if (own.top < frame.top || own.bottom > frame.top + frame.height * 0.75) list.scrollTop += own.top - frame.top - (frame.height - own.height) / 2;
    });
  }
}

/** @type {(page: Page, act: Act, from: string) => Promise<string>} Do one sentence, and answer the id of the dialog it was done in, or `from` where it was in none. A card is there once the dialog its throw was pressed in, `from`, has gone; a dialog the system opens after the card is left alone. A window opens and closes in its own time, so the front one is asked for until it holds what the sentence names. */
async function doAct(page, act, from) {
  const [find, go] = ACTS[act.does] ?? [];
  if (!find || !go) throw new Error(`no doing for ${act.does}`);
  // A drop down that picks documents is hidden behind the socket in its place, and pickFrom presses that.
  const socketed = page.locator("select:has(+ .acks-extras-pick-socket:visible)");
  const here = async () => {
    const at = find(act.on && act.does !== "drag" ? row(await front(page), act.on, find(page.locator(":scope"), act, page)) : await front(page), act, page);
    return (act.does === "pick" ? at.filter({ visible: true }).or(at.and(socketed)) : at.filter({ visible: true })).first();
  };
  // A large list or a filled window takes its time to draw, and a step after `You see` counts on it.
  await expect.poll(async () => (await here()).count(), { message: "nothing in the window in front is named so", timeout: act.does === "see" ? 60_000 : 15_000 }).toBeGreaterThan(0);
  const inside = await page.locator("dialog[open]").evaluateAll((all) => all.at(-1)?.id ?? "");
  // A dialog the step before saved may hold the same words until it closes, so what is seen is asked for where it stands then.
  if (act.does === "see") await expect(async () => go(await settled(page).then(here), act)).toPass({ timeout: 60_000 });
  else await go(await here(), act);
  if (act.does === "chat" && from) await expect(page.locator(`dialog[open][id="${from}"]`)).toHaveCount(0);
  return inside || from;
}

/** @typedef {ReturnType<typeof stepsOf> extends Map<string, (infer S)[]> ? S : never} GuideStep */

/** @type {(page: Page, guide: string, name: string, step: GuideStep, was: { dialog: string }) => Promise<void>} Do one numbered step and save its pictures; `was` keeps the dialog it was done in, as `doAct` answers it. */
async function doStep(page, guide, name, { acts, shots, unread }, was) {
  expect(unread, `${name}: sentences in no form of guide-steps.mjs`).toEqual([]);
  for (const act of acts) {
    try {
      Object.assign(was, { dialog: await doAct(page, act, was.dialog) });
    } catch (error) {
      const before = await front(page);
      const shown = await before.innerText().catch(() => "nothing");
      const named = await before.locator("[aria-label], [data-tooltip], [data-tooltip-text]").filter({ visible: true }).evaluateAll((all) => [...new Set(all.map((el) => [el.dataset["tooltip"], el.dataset["tooltipText"], el.getAttribute("aria-label")].find(Boolean)))]).catch(() => []);
      throw new Error(`${name} (${act.does} ${act.what}): ${String(error)}\nThe window in front shows: ${shown.replaceAll(/\s+/gu, " ").slice(0, 900)}\nIts pictures are named: ${named.join(" | ").slice(0, 3000)}`, { cause: error });
    }
  }
  for (const named of shots) {
    const file = process.env["E2E_SHOTS"] ? path.resolve(path.dirname(guide), named) : path.join(ROOT, "aia-tmp", "guide-shots", ...named.split("/").slice(-2));
    const last = acts.at(-1);
    const shown = await pictured(page, last);
    await inSight(page, last);
    expect(await cutWords(shown), `${name}: words its picture shows cut short`).toEqual([]);
    const { faults, notes } = await windowMeasure(shown);
    test.info().annotations.push(...notes.map((note) => ({ type: "window", description: `${name}: ${note}` })));
    expect(faults, `${name}: window rules its picture breaks`).toEqual([]);
    const close = last?.does === "map" && (await closeOver(page, last.what));
    await shot(shown, file, close ? { width: 1100, height: 760 } : null);
  }
}

/** @type {(page: Page, slug: string, anchor: string) => Promise<void>} Do the steps under `#anchor` of `docs/guides/<slug>.md`, saving each picture a step carries. After one that fails the next is still tried; where that fails too, the section ends. */
export async function walkGuide(page, slug, anchor) {
  const guide = path.join(ROOT, "docs", "guides", `${slug}.md`);
  const steps = stepsOf(fs.readFileSync(guide, "utf8")).get(anchor) ?? [];
  expect(steps.length, `numbered steps under ${slug}.md#${anchor}`).toBeGreaterThan(0);
  const at = { dialog: "", failed: false };
  for (const step of steps) {
    const name = `REWRITE ${slug}.md#${anchor} step ${step.n}`;
    const went = await stage(name, () => doStep(page, guide, name, step, at), { shuts: false });
    if (!went && at.failed) throw new Error(`${name}: two steps in a row failed, so the rest of the section was not tried`);
    at.failed = !went;
  }
}
