// @ts-check
/** What the walks of the Style window read off a page: how a paper draws one of the module's colors on a seat, and what every control of the window states. */
import * as helpers from "../helpers.mjs";
import { call, windowOf } from "./windows.mjs";

/** @typedef {import("@playwright/test").Page} Seat */
/** @typedef {import("@playwright/test").Locator} Part */
const { tab } = /** @type {{ tab: (win: Part, id: string) => Promise<void> }} */ (/** @type {unknown} */ (helpers));

/** The window's pages of values. */
const VALUE_TABS = Object.freeze(["controls", "meanings", "kinds", "shape", "letters"]);

/** @type {(page: Seat) => Promise<Part>} The Style window, on the style in use. */
export async function openStyleWindow(page) {
  await call(page, "lib/apps/style-app.mjs", "openStyle");
  return windowOf(page, "StyleApp");
}

/** @type {(page: Seat) => Promise<boolean>} Whether this seat may open the Style window. */
export const mayOpenStyle = (page) => page.evaluate(async () => {
  const { openStyle } = /** @type {{ openStyle: () => object | null }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/apps/style-app.mjs")));
  return openStyle() !== null;
});

/** @type {(page: Seat, paper: "light" | "dark", token: string) => Promise<string>} One of the module's colors as this seat draws it on a paper, in red, green and blue. */
export const drawnColor = (page, paper, token) => page.evaluate(([theme, name]) => {
  const probe = document.createElement("div");
  probe.className = `application themed theme-${theme}`;
  probe.style.cssText = `position: absolute; visibility: hidden; background-color: var(${name})`;
  document.body.append(probe);
  const drawn = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return drawn;
}, /** @type {const} */ ([paper, token]));

/** @type {(win: Part) => Promise<Record<string, string>>} What each control of the window states, by the value it is for. */
export const statedValues = (win) => win.locator(":is(input, select)[data-value]").evaluateAll((all) => {
  /** @type {Record<string, string>} */
  const stated = {};
  for (const one of all) stated[one.getAttribute("data-value") ?? ""] = /** @type {HTMLInputElement} */ (one).value;
  return stated;
});

/** @type {(page: Seat) => Promise<Record<string, string>>} What this seat draws every value of a style as, a header's sheen and an icon's glyph among them. */
export const drawnValues = (page) => page.evaluate(async () => {
  /** @typedef {{ paper: string, token: string, kind: string, wrap: string }} Value */
  const { VALUES } = /** @type {{ VALUES: Map<string, Value> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/style-logic.mjs")));
  /** @type {Record<string, string>} */
  const drawn = {};
  for (const [key, { paper, token, kind, wrap }] of VALUES) {
    const probe = document.createElement("div");
    probe.className = `application acks-extras themed theme-${paper === "dark" ? "dark" : "light"}`;
    const by = { color: wrap === "@" ? "background" : "box-shadow", px: "width", icon: "--probe" }[kind] ?? "font-family";
    probe.style.cssText = `position: absolute; visibility: hidden; ${by}: var(${token})`;
    document.body.append(probe);
    const seen = getComputedStyle(probe);
    const said = { color: `${seen.backgroundColor} ${seen.backgroundImage} ${seen.boxShadow}`, px: seen.width, font: seen.fontFamily.split(",", 1)[0] ?? "" }[kind] ?? seen.getPropertyValue(token);
    drawn[key] = said.replaceAll(/["']/gu, "").replace(/\\(?<code>[\da-f]{4})/iu, (_all, code) => String.fromCodePoint(Number.parseInt(String(code), 16))).trim();
    probe.remove();
  }
  return drawn;
});

/**
 * A style as a table of its own, as one brought in from another world is: rows of a value's name and the value.
 * @param {{ create: (kind: string, data: object) => Promise<{ id: string, uuid: string }> }} ledger
 * @param {string} name
 * @param {Record<string, string>} [rows]
 * @param {string} [base]
 */
export const styleTable = (ledger, name, rows = {}, base = "acks") => ledger.create("RollTable", {
  name, formula: "1d1", flags: { "acks-extras": { style: { base } } },
  results: Object.entries(rows).map(([row, description], at) => ({ type: "text", name: row, description, range: [at + 1, at + 1] })),
});

/** The rows of a stranger's table that must draw nothing: sizes too small to press, and values that try to reach the page as CSS or an address. */
export const HARMFUL = Object.freeze({
  "both --acks-extras-win-wide": "0", "both --acks-extras-win-tall": "0", "both --acks-extras-win-least-wide": "0",
  "dark --acks-ink": "red; } body { display: none }", "light --acks-tint": "url(/icons/svg/mystery-man.svg)", "nobody's value": "#000000",
});

/** @type {(page: Seat) => Part} The markup a stranger's style carries in its name, were it drawn as markup. */
export const planted = (page) => page.locator("b.planted");
export const PLANTED = '<b class="planted">Reed</b>';

/** @type {(win: Part) => Part} The name on the window's header. */
export const titleOf = (win) => win.locator(".window-title");

/** @type {(win: Part) => Promise<number>} How many other styles are on offer. */
export const onOffer = (win) => win.locator('[data-kind="style"]').count();

/** @type {(win: Part) => Promise<number>} How far the open page and the window's own box run past what they show, 0 where neither scrolls. */
export const runsOver = (win) => win.locator(".window-content, .tab.active").evaluateAll((all) => Math.max(...all.map((one) => one.scrollHeight - one.clientHeight)));

/** @type {(win: Part) => Promise<number>} How many dropdowns on the open page have a box too low for their letters. */
export const cutSelects = (win) => win.locator("select:visible").evaluateAll((selects) => selects.filter((one) => {
  const { paddingTop, paddingBottom, fontSize } = getComputedStyle(one);
  return one.clientHeight - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom) < 1.3 * Number.parseFloat(fontSize);
}).length);

/** @type {(win: Part) => Promise<number>} Type into every control of the window the value it already states, as a person copying a style from the screen does. */
export async function typeEveryValue(win) {
  let typed = 0;
  for (const id of VALUE_TABS) {
    await tab(win, id);
    const page = win.locator(`.tab[data-tab="${id}"]`);
    const keys = await page.locator(":is(input, select)[data-value]").evaluateAll((all) => all.map((one) => one.getAttribute("data-value") ?? ""));
    for (const key of keys) {
      const control = page.locator(`:is(input, select)[data-value="${key}"]`);
      const value = await control.inputValue();
      if (await control.evaluate((one) => one.tagName === "SELECT")) await control.selectOption(value);
      else await control.fill(value);
      await control.dispatchEvent("change");
      // The window counts a value as changed here once its arrow back can be pressed.
      await page.locator(`button[data-action="putBack"][data-value="${key}"]:enabled`).waitFor();
      typed += 1;
    }
  }
  return typed;
}

/** @type {(zone: Part, uuid: string) => Promise<void>} Drop a table on a socket, as a drag from the Rollable Tables tab does. */
export async function dropTable(zone, uuid) {
  const dataTransfer = await zone.page().evaluateHandle((at) => {
    const data = new DataTransfer();
    data.setData("text/plain", JSON.stringify({ type: "RollTable", uuid: at }));
    return data;
  }, uuid);
  await zone.dispatchEvent("drop", { dataTransfer });
}

/** @type {<T>(page: Seat, read: (banner: Part) => Promise<T>) => Promise<T>} Read the words a pick on a map shows, drawn over whatever stands there as `lib/door-pick.mjs` draws them. */
export async function withPickBanner(page, read) {
  const banner = await page.evaluateHandle(() => {
    const made = document.body.appendChild(document.createElement("div"));
    made.className = "acks-extras-pick-banner";
    made.innerHTML = '<span class="acks-tag">Press a door</span>';
    return made;
  });
  try {
    return await read(page.locator(".acks-extras-pick-banner"));
  } finally {
    await banner.evaluate((one) => {
      one.remove();
    });
  }
}
