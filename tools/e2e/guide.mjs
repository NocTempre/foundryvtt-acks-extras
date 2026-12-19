// @ts-check
/**
 * A guide walked as it is written: `walkGuide` reads a section's numbered steps
 * (guide-steps.mjs) and does each on a seat's page, so a step that no longer
 * matches the module fails under its own number and the guide is rewritten.
 * With E2E_SHOTS set, a picture is saved over the guide's own, not in aia-tmp.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { ROOT } from "./env.mjs";
import { stepsOf } from "./guide-steps.mjs";
import { shot } from "./shot.mjs";

/** @import { Locator, Page } from "@playwright/test" */
/** @typedef {import("./guide-steps.mjs").Act} Act */
/** @typedef {{ judge: Page, ledger: { create: (kind: string, data: object, options?: object) => Promise<{ id: string, uuid: string }>, track: (uuid: string, kind: string) => unknown } }} Seats what a guide's spec is handed */

/** @type {(text: string) => RegExp} A control's whole text, with the count a tab or the summary a row may carry after it. */
const exactly = (text) => new RegExp(String.raw`^\s*${text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}(?:\s*[([]\d+[)\]]|\s*·.*)?\s*$`, "u");

/** @type {(page: Page) => Promise<Locator>} Where a step's words are looked for: the open dialog, else the window in front, else the sidebar. */
async function front(page) {
  const dialog = page.locator("dialog[open]").last();
  if (await dialog.count()) return dialog;
  const windows = await page.locator(".application:has(> .window-header)").evaluateAll((all) => all.map((el) => ({ id: el.id, z: Number(getComputedStyle(el).zIndex) })));
  const top = windows.toSorted((a, b) => b.z - a.z)[0];
  return top ? page.locator(`[id="${top.id}"]`) : page.locator("#sidebar");
}

/** @type {(where: Locator, text: string) => Locator} The control that shows `text`, or names itself so where it shows a picture alone. */
const control = (where, text) => where.locator("button, button span, a, [role=tab], [data-action]").filter({ hasText: exactly(text) })
  .or(where.locator(["aria-label", "data-tooltip", "data-tooltip-text"].map((name) => `[${name}=${JSON.stringify(text)}], [${name}^=${JSON.stringify(`${text} — `)}]`).join(", ")));

/** @type {(where: Locator, text: string) => Locator} The field under the label `text`, or named so where a table's head is all that shows. */
const field = (where, text) => where.locator("label").filter({ hasText: text }).filter({ visible: true }).first()
  .locator("xpath=(descendant::*|following::*)[self::input or self::select or self::textarea][1]")
  .or(where.locator("input, select, textarea").and(where.locator(`[aria-label=${JSON.stringify(text)}]`)));

/** @type {Record<string, [(where: Locator, act: Act, page: Page) => Locator, (at: Locator, act: Act) => Promise<unknown>]>} For each form of step, what it is done to and the doing. */
const ACTS = {
  sidebar: [(_where, { what }, page) => page.locator(`#sidebar-tabs [data-tab][aria-label=${JSON.stringify(what)}]`), (at) => at.click()],
  tab: [(where, { what }) => where.locator('[data-action="tab"]').filter({ hasText: exactly(what) }), (at) => at.click()],
  press: [(where, { what }) => control(where, what), (at) => at.click()],
  pick: [(where, act) => field(where, act.where), (at, { what }) => at.selectOption({ label: what })],
  type: [(where, act) => field(where, act.where), (at, { what }) => at.fill(what).then(() => at.blur())],
  enter: [(where) => where.locator("input[type=text]"), (at, { what }) => at.fill(what)],
  tick: [(where, { what }) => where.locator("label, li").filter({ hasText: what }).locator("input[type=checkbox], input[type=radio]"), (at) => at.check()],
  drag: [(_where, { what }, page) => page.locator("#sidebar .directory-item").filter({ hasText: exactly(what) }), async (at) => at.dragTo(await front(at.page()))],
  see: [(where, { what }) => where.getByText(what), (at) => expect(at).toBeVisible()],
  chat: [(_where, { what }, page) => page.locator("#chat, #chat-notifications").getByText(what), (at) => expect(at).toBeVisible()],
};

/** @type {(page: Page, act: Act) => Promise<void>} Do one sentence. A window opens and closes in its own time, so the front one is asked for until it holds what the sentence names. */
async function doAct(page, act) {
  const [find, go] = ACTS[act.does] ?? [];
  if (!find || !go) throw new Error(`no doing for ${act.does}`);
  const here = async () => find(await front(page), act, page).filter({ visible: true }).first();
  await expect.poll(async () => (await here()).isVisible(), { message: "nothing in the window in front is named so" }).toBe(true);
  await go(await here(), act);
}

/** @type {(page: Page, slug: string, anchor: string) => Promise<void>} Do the steps under `#anchor` of `docs/guides/<slug>.md`, saving each picture a step carries. */
export async function walkGuide(page, slug, anchor) {
  const guide = path.join(ROOT, "docs", "guides", `${slug}.md`);
  const steps = stepsOf(fs.readFileSync(guide, "utf8")).get(anchor) ?? [];
  expect(steps.length, `numbered steps under ${slug}.md#${anchor}`).toBeGreaterThan(0);
  for (const { n, acts, shots, unread } of steps) {
    const name = `REWRITE ${slug}.md#${anchor} step ${n}`;
    expect(unread, `${name}: sentences in no form of guide-steps.mjs`).toEqual([]);
    for (const act of acts) {
      try {
        await doAct(page, act);
      } catch (error) {
        throw new Error(`${name} (${act.does} ${act.what}): ${String(error)}`, { cause: error });
      }
    }
    for (const named of shots) {
      const file = process.env["E2E_SHOTS"] ? path.resolve(path.dirname(guide), named) : path.join(ROOT, "aia-tmp", "guide-shots", path.basename(named));
      await shot(await front(page), file);
    }
  }
}
