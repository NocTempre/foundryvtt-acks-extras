// @ts-check
/**
 * The Style window against what a tester who had not seen the code tried on it:
 * a table from a stranger, a press straight after typing, a window closed over a
 * value not yet left, a style deleted or changed for another under an unsaved
 * change, and more styles than the page has room for. Every style is made up.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object) => Promise<{ id: string, uuid: string, name: string }>, track: (uuid: string, kind: string) => void }} Ledger */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, player: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string) => Promise<unknown>} removeDoc
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 */
const { live, tagOf, opens, tab, shut, removeDoc, putSetting, card } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
/**
 * @typedef {object} StyleKit
 * @property {(page: Page) => Promise<Locator>} openStyleWindow
 * @property {(page: Page) => Promise<boolean>} mayOpenStyle
 * @property {(page: Page, paper: "light" | "dark", token: string) => Promise<string>} drawnColor
 * @property {(win: Locator) => Promise<number>} runsOver
 * @property {(win: Locator) => Promise<number>} onOffer
 * @property {(win: Locator) => Locator} titleOf
 * @property {(page: Page) => Locator} planted
 * @property {(page: Page, read: (banner: Locator) => Promise<string[]>) => Promise<string[]>} withPickBanner
 * @property {(part: Locator) => Promise<string[]>} misread
 * @property {(page: Page, look: { look: string, scheme: string, font: number }) => Promise<() => Promise<void>>} dress
 * @property {string} PLANTED
 * @property {Record<string, string>} HARMFUL
 * @property {(ledger: Ledger, name: string, rows?: Record<string, string>, base?: string) => Promise<{ id: string, uuid: string }>} styleTable
 */
const { openStyleWindow, mayOpenStyle, drawnColor, runsOver, onOffer, titleOf, planted, PLANTED, HARMFUL, styleTable, withPickBanner, misread, dress } = /** @type {{ looks: StyleKit }} */ (/** @type {unknown} */ (fixtures)).looks;

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const GREEN = { typed: "#c8e0c0", drawn: "rgb(200, 224, 192)" };
const CORNER = 'input[data-value="both --acks-extras-corner"]';
const PUT_BACK = 'button[data-value="both --acks-extras-corner"]';
const WIDEST = 'input[data-value="both --acks-extras-win-wide"]';

/** @type {(win: Locator) => Locator} */
const save = (win) => win.locator('footer [data-action="ok"]');
/** @type {(win: Locator) => Locator} The socket that holds the style in use. */
const socket = (win) => win.locator('[data-bucket="styleInUse"]');

/** @type {(judge: Page, style: string, walk: () => Promise<void>) => Promise<void>} Walk with a style in use, on a seat that draws the world's, and put back what stood. */
async function under(judge, style, walk) {
  const was = await putSetting(judge, "acks-extras", "style", style);
  const seat = await putSetting(judge, "acks-extras", "look", "world");
  try {
    await walk();
  } finally {
    await putSetting(judge, "acks-extras", "look", seat);
    await putSetting(judge, "acks-extras", "style", was);
  }
}

test("a stranger's table draws only values that fit: no window shrinks, no words of its own reach the page", NEW, async ({ judge, player, ledger }) => {
  const style = await styleTable(ledger, `${PLANTED} ${tagOf()}`, { ...HARMFUL, "light --acks-paper": GREEN.typed });
  await under(judge, style.id, async () => {
    await expect.poll(() => drawnColor(judge, "light", "--acks-paper")).toBe(GREEN.drawn);
    await expect(judge.locator("body")).toBeVisible();
    const win = await openStyleWindow(judge);
    expect((await win.boundingBox())?.width ?? 0).toBeGreaterThan(900);
    await expect(planted(judge)).toHaveCount(0);
    await expect(socket(win), "the six rows that say nothing here are counted").toContainText(/: 6$/mu);
    await tab(win, "shape");
    const was = await win.locator(WIDEST).inputValue();
    await win.locator(WIDEST).fill("0");
    await win.locator(WIDEST).press("Enter");
    await expect(win.locator(WIDEST)).toHaveValue(was);
    await shut(win);
  });
  await expect(mayOpenStyle(player), "a player has no such window").resolves.toBe(false);
});

test("the first press after typing counts, the keyboard keeps its place, and closing asks about a value not yet left", NEW, async ({ judge, ledger }) => {
  const style = await styleTable(ledger, `Reed ${tagOf()}`);
  await under(judge, style.id, async () => {
    let win = await openStyleWindow(judge);
    await tab(win, "shape");
    await win.locator(CORNER).fill("7");
    await save(win).click({ delay: 90 });
    await expect(save(win)).toBeDisabled();
    await expect(win.locator(CORNER)).toHaveValue("7");
    await win.locator(CORNER).fill("8");
    await win.locator(CORNER).press("Enter");
    await expect(win.locator(PUT_BACK)).toBeEnabled();
    await expect(win.locator(CORNER)).toBeFocused();
    await win.locator(CORNER).fill("9");
    const asks = await opens(win.locator('[data-action="close"]'));
    await asks.locator('[data-action="yes"]').click();
    await expect(win).toBeHidden();
    win = await openStyleWindow(judge);
    await tab(win, "shape");
    await expect(win.locator(CORNER)).toHaveValue("7");
    await shut(win);
  });
});

test("a style deleted under an unsaved change is made again whole, and a window with none follows the world", NEW, async ({ judge, ledger }) => {
  const name = `Reed ${tagOf()}`;
  const style = await styleTable(ledger, name, { "light --acks-paper": GREEN.typed }, "foundry");
  await under(judge, style.id, async () => {
    const win = await openStyleWindow(judge);
    await tab(win, "shape");
    await win.locator(CORNER).fill("8");
    await win.locator(CORNER).press("Enter");
    await removeDoc(judge, style.uuid);
    await expect(win.locator("footer")).toContainText("deleted");
    await save(win).click();
    await tab(win, "use");
    await expect(socket(win)).toContainText(name);
    ledger.track((await socket(win).locator("[data-uuid]").first().getAttribute("data-uuid")) ?? "", "RollTable");
    await tab(win, "controls");
    await expect(win.locator('input[data-value="light --acks-paper"]')).toHaveValue(GREEN.typed);
    await putSetting(judge, "acks-extras", "style", "acks");
    await expect(titleOf(win)).toContainText("ACKS");
    await expect.poll(() => drawnColor(judge, "light", "--acks-paper")).not.toBe(GREEN.drawn);
    await shut(win);
  });
});

test("with a dozen styles on offer the page stands whole and their list alone scrolls", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  for (let at = 1; at <= 12; at += 1) await styleTable(ledger, `Reed ${tag} ${at}`);
  await under(judge, "acks", async () => {
    const win = await openStyleWindow(judge);
    expect(await onOffer(win)).toBeGreaterThan(12);
    expect(await runsOver(win)).toBeLessThanOrEqual(1);
    await shut(win);
  });
});

for (const scheme of ["light", "dark"]) {
  for (const look of ["book", "core"]) {
    test(`a chat card and the words over a map are read in ${look} on a ${scheme} seat`, NEW, async ({ judge, ledger }) => {
      const text = `Reed ${tagOf()}`;
      const undress = await dress(judge, { look, scheme, font: 5 });
      try {
        expect(await withPickBanner(judge, misread)).toEqual([]);
        await ledger.create("ChatMessage", { content: `<div class="acks-extras-roll-card acks-chat"><header class="acks-chat-header"><span class="acks-chat-title">${text}</span></header><div class="acks-chat-body"><p>${text}</p><p class="hint">${text}</p><button type="button">${text}</button></div></div>` });
        const told = await card(judge, text);
        await expect(told).toBeVisible();
        expect(await misread(told)).toEqual([]);
      } finally {
        await undress();
      }
    });
  }
}
