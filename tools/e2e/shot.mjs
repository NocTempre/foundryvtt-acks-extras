// @ts-check
/**
 * A picture of one window, card or element for a guide, or of the whole map:
 * every other window hidden for the frame and put back after it, so that a walk
 * goes on from the state it left. `shot(locator, file)` writes a PNG of the
 * locator's box and answers `file`. The map (`#board`) keeps the windows over
 * it, and `middle` cuts its picture to that much of the middle.
 */

/** @type {(page: import("@playwright/test").Page) => Promise<unknown>} Wait until no words float over a token, such as a condition's: core draws them there for a moment, and fails on a token deleted under them. */
export const floated = (page) => page.waitForFunction(() => {
  const { canvas, foundry: api } = /** @type {{ canvas?: { interface?: { children: { children: object[] }[] } | null }, foundry: { canvas: { containers: { PreciseText: new () => object } } } }} */ (/** @type {unknown} */ (globalThis));
  return !canvas?.interface?.children.some((layer) => layer.children.some((shown) => shown instanceof api.canvas.containers.PreciseText));
}, null, { timeout: 10_000 });

/** @type {(locator: import("@playwright/test").Locator) => Promise<string[]>} The labels, headings and blank fields' hints a module's window cuts short, the lists too narrow to read, and the controls past its edge. A name a user gave may be cut; these are the module's own words. */
export const cutWords = (locator) => locator.evaluate((el) => {
  if (!el.closest(".acks-extras")) return [];
  const pen = document.createElement("canvas").getContext("2d");
  const cut = [...el.querySelectorAll("label, legend, th, [class*='caps'] > span, [class$='label'], [class*='cell-name'], [class*='terrain-name'], [class*='palette-name'], input[placeholder]")].filter((each) => {
    const { font, overflowX, paddingLeft, paddingRight } = getComputedStyle(each);
    if (each.clientWidth < 5) return false;
    if (!(each instanceof HTMLInputElement)) return overflowX !== "visible" && each.scrollWidth > each.clientWidth + 1;
    if (pen) pen.font = font;
    return !each.value && (pen?.measureText(each.placeholder).width ?? 0) > each.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight) + 1;
  });
  // A list that shows under half of its pick: the pick can be a user's long name, which may be cut.
  const squeezed = [...el.querySelectorAll("select")].filter((each) => {
    const { font, fontSize, paddingLeft, paddingRight } = getComputedStyle(each);
    if (pen) pen.font = font;
    const room = each.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight) - Number.parseFloat(fontSize);
    return each.clientWidth > 0 && room < (pen?.measureText(each.selectedOptions[0]?.text ?? "").width ?? 0) / 2;
  });
  const frame = (el.closest(".application") ?? el).getBoundingClientRect();
  const off = [...el.querySelectorAll("button, select, input")].filter((each) => {
    const { width, right } = each.getBoundingClientRect();
    if (width < 5 || right <= frame.right + 1) return false;
    for (let up = each.parentElement; up && up !== el; up = up.parentElement) if (/auto|scroll/u.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth && !up.matches(".window-content, .tab")) return false;
    return true;
  });
  return [
    ...cut.map((each) => (each instanceof HTMLInputElement ? each.placeholder : each.textContent.trim())),
    ...squeezed.map((each) => `list: ${each.selectedOptions[0]?.text ?? ""}`),
    ...off.map((each) => `past the edge: ${each.textContent.trim() || (each.getAttribute("aria-label") ?? each.getAttribute("name") ?? each.className)}`),
  ];
});

/**
 * What a module's window breaks of the window rules (`.claude/rules/ui-style.md`).
 * `faults` fail a walk; `notes` go into its report, since a long form can have a reason for each.
 * @type {(locator: import("@playwright/test").Locator) => Promise<{ faults: string[], notes: string[] }>}
 */
export const windowMeasure = (locator) => locator.evaluate((el) => {
  const root = el.closest(".application");
  /** @type {{ faults: string[], notes: string[] }} */
  const found = { faults: [], notes: [] };
  if (!root?.matches(".acks-extras:has(> .window-header)") || root.matches(".minimized")) return found;
  const LEAST = 24;
  const HALF = 2;
  const SUBJECTS = 3;
  const frame = root.getBoundingClientRect();
  const shown = (/** @type {string} */ what, from = root) => [...from.querySelectorAll(what)].filter((each) => each.getClientRects().length > 0);
  const named = (/** @type {Element} */ each) => each.getAttribute("aria-label") ?? (each.textContent.trim() || (each.getAttribute("name") ?? each.className));
  const scrolls = (/** @type {Element} */ each) => /auto|scroll/u.test(getComputedStyle(each).overflowY) && each.scrollHeight > each.clientHeight + 1;
  if (shown(":scope > .window-header > button").at(-1)?.getAttribute("data-action") !== "close") found.faults.push("close is not the last button of the title bar");
  const bar = root.querySelector(":scope > .window-header .acks-extras-window-head__name") ?? root.querySelector(":scope > .window-header .window-title");
  const middle = (/** @type {Element} */ each) => (each.getBoundingClientRect().top + each.getBoundingClientRect().bottom) / HALF;
  if (bar && shown(":scope > .window-header .acks-extras-scene-strip").length) for (const each of shown(".window-header :is(.header-control, .acks-extras-window-head__switch)")) if (Math.abs(middle(each) - middle(bar)) > HALF) found.faults.push(`not in the name's row: ${named(each)}`);
  const title = (bar?.getAttribute("value") ?? bar?.textContent ?? "").trim();
  for (const each of shown(".window-content :is(h1, h2, h3)")) if (title && each.textContent.trim() === title) found.faults.push(`the page repeats the title bar: ${title}`);
  const corner = shown(":scope > .window-resize-handle").at(0)?.getBoundingClientRect();
  if (root.matches(".acks-extras-loose")) {
    if (corner) found.faults.push("a window without a frame has a resize corner");
  } else if (!corner || frame.right - corner.right > LEAST || frame.bottom - corner.bottom > LEAST) found.faults.push("no resize corner at the bottom right");
  for (const strip of shown("nav.tabs, .acks-tabs")) {
    const tabs = shown("[data-tab]", strip).map((tab) => tab.getBoundingClientRect());
    if (tabs.some(({ top }) => top > (tabs[0]?.bottom ?? top) - 1)) found.faults.push("tabs stand in more than one row");
    if (strip.scrollWidth > strip.clientWidth + 1) found.faults.push("tabs scroll sideways");
  }
  // Every tab, group and page has an icon, and every glyph named is one the font holds.
  for (const tab of root.querySelectorAll('nav.tabs [data-action="tab"]')) if (!tab.querySelector(":scope > :is(i, .acks-extras-glyph)")) found.faults.push(`no icon: ${named(tab)}`);
  for (const button of shown(".acks-extras-tabrail__group")) if (!shown(":scope > :is(i, .acks-extras-glyph)", button).length) found.faults.push(`no icon in the side column: ${named(button)}`);
  for (const glyph of shown("i[class*='fa-']")) {
    const { content } = getComputedStyle(glyph, "::before");
    if (["", "none", "normal"].includes(content)) found.faults.push(`the font has no such icon: ${glyph.className}`);
  }
  const linesOf = (/** @type {Element} */ each) => {
    const words = document.createRange();
    words.selectNodeContents(each);
    const middles = [...words.getClientRects()].filter(({ width }) => width > 1).map(({ top, bottom }) => (top + bottom) / HALF);
    return middles.toSorted((a, b) => a - b).filter((at, i, all) => i === 0 || at - (all[i - 1] ?? at) > LEAST / HALF / HALF).length;
  };
  for (const row of shown(".window-content :is(thead tr, .acks-extras-scale)")) {
    const lines = [...row.children].filter((each) => each.textContent.trim() !== "").map(linesOf);
    if (new Set(lines).size > 1) found.notes.push(`uneven lines in one row: ${row.textContent.trim().replaceAll(/\s+/gu, " ")}`);
  }
  for (const pane of shown(".window-content, .window-content .tab.active")) if (/auto|scroll/u.test(getComputedStyle(pane).overflowX) && pane.scrollWidth > pane.clientWidth + 1) found.faults.push("the page scrolls sideways");
  for (const pane of shown(".window-content, .window-content :is(.tab.active, :has(> .tab.active))")) if (scrolls(pane)) found.notes.push("the page scrolls");
  for (const foot of shown(".form-footer")) if (foot.getBoundingClientRect().bottom > frame.bottom + 1) found.faults.push("the footer is below the window's edge");
  for (const each of shown(".window-content :is(button, input, select, textarea)")) {
    const { width, height, top } = each.getBoundingClientRect();
    if (Math.min(width, height) < LEAST && each.matches("button")) found.notes.push(`under ${LEAST} px: ${named(each)}`);
    if (each.closest("table, ul, ol, details")) continue;
    /** @type {Element[]} */
    const panes = [];
    for (let up = each.parentElement; up && up !== root; up = up.parentElement) if (scrolls(up)) panes.push(up);
    const [pane] = panes;
    if (pane && top + height / HALF + pane.scrollTop > pane.getBoundingClientRect().bottom) found.notes.push(`below the fold: ${named(each)}`);
    if (panes.length > 1) found.notes.push(`in a scroller inside a scroller: ${named(each)}`);
  }
  // The same count the template check makes (`acks/stacked` in analysis/html-validate.config.mjs), with every partial drawn.
  for (const page of shown(".window-content .tab.active")) {
    const heads = shown("h1, h2, h3, h4, h5, h6, legend, summary", page).filter((head) => head.closest(".tab") === page && !head.closest("li, tr"));
    if (heads.length > SUBJECTS) found.notes.push(`${String(heads.length)} subjects stacked on ${page.getAttribute("data-tab") ?? "a page"}`);
  }
  return found;
});

/** @type {(locator: import("@playwright/test").Locator, file: string, middle?: { width: number, height: number } | null) => Promise<string>} */
export async function shot(locator, file, middle = null) {
  const page = locator.page();
  const [id, keep] = await locator.evaluate((el) => [el.id, el.closest(".application")?.id ?? ""]);
  const map = id === "board";
  await page.evaluate(() => {
    const { ui } = /** @type {{ ui: { notifications: { clear: () => void } } }} */ (/** @type {unknown} */ (globalThis));
    ui.notifications.clear();
  });
  const hidden = ["#notifications", "#pause", map ? "#interface" : `.application:has(> .window-header):not([id=${JSON.stringify(keep)}])`];
  // A card over the map fades out in its own time, so it is held whole for the frame.
  const whole = "#chat-notifications .message { opacity: 1 !important; animation: none !important; transition: none !important; }";
  const cover = await page.addStyleTag({ content: [...hidden.map((at) => `${at}, ${at} * { visibility: hidden !important; }`), whole].join("\n") });
  try {
    const box = await locator.boundingBox();
    // What stands past the window's edge comes out black.
    const view = page.viewportSize();
    if (box && view && (box.x >= view.width || box.y >= view.height || box.x + box.width <= 0 || box.y + box.height <= 0)) throw new Error(`nothing to picture for ${file}: it stands outside the window`);
    if (middle && box) await page.screenshot({ path: file, animations: "disabled", clip: { x: box.x + (box.width - middle.width) / 2, y: box.y + (box.height - middle.height) / 2, ...middle } });
    else await locator.screenshot({ path: file, animations: "disabled" });
  } finally {
    await cover.evaluate((el) => {
      el.parentNode?.removeChild(el);
    });
  }
  return file;
}
