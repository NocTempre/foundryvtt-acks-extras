// @ts-check
/**
 * A faction built on its sheet as a Judge builds one, from the source of the
 * faction it should equal, and what that took: presses, drags, fields filled,
 * windows opened and pages turned, counted by the browser as they happen.
 * Nothing here writes a document. The actors it names stand in the sidebar first.
 */
import { expect } from "@playwright/test";
import { fillSocket, openSheet, pickFrom, sidebarTab, stored, tab } from "./helpers.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ uuid: string, name: string, hidden: boolean }} Row */
/** @typedef {Record<string, unknown>} Line a row a board of the sheet writes, by the names of its fields */
/** @typedef {{ kind: string, seatUuid: string, leaderUuid: string, color: string | null, banner: string, aims: { text: string, when: string, page: string, hidden: boolean }[], holdings: (Row & { note: string })[], relations: (Row & { note: string, stance: string })[], members: (Row & { title: string, quantity: number })[], controls: string[], services: Line[], duties: Line[], joining: Line & { parts: Line[], tableUuid: string, outcomes: { at: number, does: string, wait: string, waitUnit: string }[] }, strength: { columns: { label: string }[], rows: { level: number | null, label: string, counts: number[], revenue: number | null }[], note: string, hidden: boolean }, senate: { seats: number | null }, senators: { uuid: string, name: string, level: number | null, party: string }[], gmNotes: string }} Wanted the parts of a faction's system a Judge fills */
/** @typedef {{ clicks: number, drags: number, fields: number, windows: number, pages: number }} Effort */

/** @type {(page: Page) => Promise<void>} Start the count again. */
export const countEffort = (page) => page.evaluate(() => {
  const on = /** @type {{ handEffort?: Effort, Hooks: { on: (name: string, run: (app: unknown, el: unknown, context: unknown, options: { isFirstRender?: boolean }) => void) => void } }} */ (/** @type {unknown} */ (globalThis));
  const fresh = !on.handEffort;
  on.handEffort = { clicks: 0, drags: 0, fields: 0, windows: 0, pages: 0 };
  if (!fresh) return;
  const add = (/** @type {keyof Effort} */ what) => {
    if (on.handEffort) on.handEffort[what] += 1;
  };
  document.addEventListener("click", ({ target }) => {
    const turns = target instanceof Element && target.closest('[data-action="tab"], [data-action="openTabGroup"], #sidebar-tabs [data-tab]');
    add(turns ? "pages" : "clicks");
  }, true);
  document.addEventListener("drop", () => {
    add("drags");
  }, true);
  document.addEventListener("change", () => {
    add("fields");
  }, true);
  on.Hooks.on("renderApplicationV2", (_app, _el, _context, { isFirstRender }) => {
    if (isFirstRender) add("windows");
  });
});

/** @type {(page: Page) => Promise<Effort>} The count so far. */
export const effortOf = (page) => page.evaluate(() => /** @type {{ handEffort: Effort }} */ (/** @type {unknown} */ (globalThis)).handEffort);

/** @type {(page: Page, name: string) => Promise<string>} Make a faction from the Actors tab's own button; its uuid. */
async function makeFaction(page, name) {
  const actors = await /** @type {Promise<Locator>} */ (sidebarTab(page, "actors"));
  await typeIn(actors.locator('input[type="search"]'), "");
  await actors.locator('[data-action="createEntry"]').first().click();
  const asked = page.locator("dialog[open], .application.dialog").last();
  await asked.locator('select[name="type"]').selectOption("acks-extras.faction");
  await asked.locator('input[name="name"]').fill(name);
  await asked.locator('button[data-action="ok"]').click();
  const entry = actors.locator(".directory-item").filter({ hasText: name });
  await expect(entry).toHaveCount(1);
  return `Actor.${await entry.getAttribute("data-entry-id")}`;
}

/** @type {(field: Locator, value: string | number | null | undefined) => Promise<void>} Type into a field and leave it, where it does not already read so. */
async function typeIn(field, value) {
  const text = String(value ?? "");
  if (await field.inputValue() === text) return;
  await field.fill(text);
  await field.blur();
}

/** @type {(sheet: Locator, name: string, html: string) => Promise<void>} Paste a text into one of the sheet's editors, as a Judge copies it from elsewhere, and save it. */
async function pasteInto(sheet, name, html) {
  const box = sheet.locator(`prose-mirror[name="${name}"]`);
  // The pen shows while the pointer is over the text.
  await box.hover();
  await box.locator("button.toggle").click();
  const editor = box.locator('.ProseMirror[contenteditable="true"]');
  await editor.click();
  await editor.evaluate((el, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/html", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, html);
  await box.locator('[data-action="save"]').click();
  await expect(editor).toHaveCount(0);
}

/** @type {(page: Page, line: Line) => Promise<void>} Fill the board in front from a stored row, field by field, and save it. */
async function fillBoard(page, line) {
  const asked = page.locator(".application.dialog").last();
  for (const [name, value] of Object.entries(line)) {
    const field = asked.locator(`[name="${name === "key" && line["kind"] === "ability" ? "ability" : name}"]`);
    const said = /** @type {string} */ (value);
    if (value === null || value === "" || typeof value === "object" || !(await field.count())) continue;
    if (typeof value === "boolean") await field.setChecked(value);
    else if (await field.evaluate((el) => el.tagName === "SELECT")) await field.selectOption(said);
    else await typeIn(field, said);
  }
  await asked.locator('button[data-action="once"]').click();
  await expect(asked).toHaveCount(0);
}

/**
 * Build a faction through visible controls until it holds what `want` holds; its uuid.
 * @param {Page} page
 * @param {string} name
 * @param {Wanted} want
 */
export async function buildByHand(page, name, want) {
  const uuid = await makeFaction(page, name);
  const sheet = await openSheet(page, uuid);
  const has = (/** @type {string} */ at, /** @type {unknown} */ value) => stored(page, uuid, `system.${at}`).toBe(value);
  const actors = page.locator("#actors");
  // One in a closed folder is found as a Judge finds it, by the sidebar's own search.
  const bring = async (/** @type {string} */ actor, /** @type {Locator} */ onto) => {
    const entry = actors.locator(`[data-entry-id="${actor.replace(/^Actor\./u, "")}"]`);
    if (!(await entry.isVisible())) await typeIn(actors.locator('input[type="search"]'), await entry.locator(".entry-name").textContent().then((text) => text?.trim()));
    await entry.dragTo(onto);
  };
  const row = (/** @type {string} */ id, /** @type {string} */ of) => sheet.locator(`[data-tab="${id}"] tr[data-uuid="${of}"]`);

  await tab(sheet, "identity");
  await sheet.locator('select[name="system.kind"]').selectOption(want.kind);
  await has("kind", want.kind);
  // The sheet is drawn again with its kind on its first page, and a field typed in before that is drawn away.
  await expect(sheet.locator(".faction-stance p")).toContainText(await sheet.locator('select[name="system.kind"] option:checked').textContent() ?? "");
  await typeIn(sheet.locator('color-picker[name="system.color"] input[type="text"]'), want.color);
  await has("color", want.color);
  await typeIn(sheet.locator('file-picker[name="system.banner"] input[type="text"]'), want.banner);
  await has("banner", want.banner);
  await tab(sheet, "ground");
  if (want.seatUuid) await bring(want.seatUuid, sheet.locator('[data-drop-zone="seat"]'));
  await has("seatUuid", want.seatUuid);
  for (const [i, held] of want.holdings.entries()) {
    await bring(held.uuid, sheet.locator('[data-tab="ground"] .faction-places'));
    await has(`holdings.${i}.uuid`, held.uuid);
    await typeIn(row("ground", held.uuid).locator('[data-row-field="holdings.note"]'), held.note);
    if (held.hidden) await row("ground", held.uuid).locator('[data-action="toggleHoldingHidden"]').click();
    await has(`holdings.${i}.hidden`, held.hidden);
  }
  for (const [i, quarter] of want.controls.entries()) {
    await pickFrom(sheet.locator('[data-pick="controlPick"]'), quarter);
    await sheet.locator('[data-action="addControl"]').click();
    await has(`controls.${i}`, quarter);
  }

  await tab(sheet, "overview");
  if (want.leaderUuid) await bring(want.leaderUuid, sheet.locator('[data-drop-zone="leader"]'));
  await has("leaderUuid", want.leaderUuid);
  for (const [i, aim] of want.aims.entries()) {
    await sheet.locator('[data-action="addAim"]').click();
    const asked = page.locator(".application.dialog").last();
    await asked.locator('[name="text"]').fill(aim.text);
    await typeIn(asked.locator('[name="when"]'), aim.when);
    await typeIn(asked.locator('[name="page"]'), aim.page);
    if (aim.hidden) await asked.locator('[name="hidden"]').check();
    await asked.locator('button[data-action="ok"]').click();
    await has(`aims.${i}.text`, aim.text);
  }

  await tab(sheet, "members");
  for (const [i, person] of want.members.entries()) {
    await bring(person.uuid, sheet.locator('[data-tab="members"] [data-bucket-drop]'));
    await has(`members.${i}.uuid`, person.uuid);
    await sheet.locator(`[data-tab="members"] [data-key="${person.uuid}"]`).click();
    const at = sheet.locator(`[data-tab="members"] .faction-who[data-uuid="${person.uuid}"]`);
    await typeIn(at.locator('[data-row-field="members.title"]'), person.title);
    await has(`members.${i}.title`, person.title);
    if (person.quantity !== 1) await typeIn(at.locator('[data-row-field="members.quantity"]'), person.quantity);
    await has(`members.${i}.quantity`, person.quantity);
    if (person.hidden) await at.locator('[data-action="toggleMemberHidden"]').click();
    await has(`members.${i}.hidden`, person.hidden);
  }
  await tab(sheet, "strength");
  const figure = (/** @type {string} */ at) => sheet.locator(`[data-strength="${at}"]`);
  for (const [i, { label }] of want.strength.columns.entries()) {
    await sheet.locator('[data-action="addStrengthColumn"]').click();
    await typeIn(figure(`column.${i}.label`), label);
    await has(`strength.columns.${i}.label`, label);
  }
  for (const [i, line] of want.strength.rows.entries()) {
    await sheet.locator('[data-action="addStrengthRow"]').click();
    await typeIn(figure(`row.${i}.level`), line.level);
    await has(`strength.rows.${i}.level`, line.level);
    await typeIn(figure(`row.${i}.label`), line.label);
    for (const [col, n] of line.counts.entries()) {
      if (n) await typeIn(figure(`row.${i}.count.${col}`), n);
      await has(`strength.rows.${i}.counts.${col}`, n);
    }
    await typeIn(figure(`row.${i}.revenue`), line.revenue);
    await has(`strength.rows.${i}.revenue`, line.revenue);
  }
  if (want.strength.columns.length) await typeIn(figure("note"), want.strength.note);
  if (want.strength.hidden) await sheet.locator('[data-action="toggleStrengthHidden"]').click();
  await has("strength.hidden", want.strength.hidden);

  await tab(sheet, "relations");
  for (const [i, tie] of want.relations.entries()) {
    const at = row("relations", tie.uuid);
    await pickFrom(sheet.locator('[data-pick="relationPick"]'), tie.uuid);
    await sheet.locator('[data-action="addRelation"]').click();
    await has(`relations.${i}.uuid`, tie.uuid);
    if (tie.stance !== "neutral") await at.locator('[data-row-field="relations.stance"]').selectOption(tie.stance);
    await has(`relations.${i}.stance`, tie.stance);
    await typeIn(at.locator('[data-row-field="relations.note"]'), tie.note);
    await has(`relations.${i}.note`, tie.note);
    if (tie.hidden) await at.locator('[data-action="toggleRelationHidden"]').click();
    await has(`relations.${i}.hidden`, tie.hidden);
  }

  for (const [id, list, at] of /** @type {[string, string, Line[]][]} */ ([["services", "services", want.services], ["joining", "duties", want.duties], ["interview", "parts", want.joining.parts]])) {
    await tab(sheet, id);
    for (const [i, line] of at.entries()) {
      await sheet.locator(`[data-dealing-list="${list}"] [data-action="dealingAdd"]`).click();
      await fillBoard(page, line);
      await has(`${list === "parts" ? "joining.parts" : list}.length`, i + 1);
    }
  }
  await tab(sheet, "joining");
  await sheet.locator('[data-action="joiningEdit"]').click();
  await fillBoard(page, want.joining);
  await tab(sheet, "interview");
  if (want.joining.tableUuid) {
    await /** @type {Promise<Locator>} */ (sidebarTab(page, "tables"));
    await page.locator(`#tables [data-entry-id="${want.joining.tableUuid.replace(/^RollTable\./u, "")}"]`).dragTo(sheet.locator('[data-bucket-drop="outcomes"]'));
    await has("joining.tableUuid", want.joining.tableUuid);
    await /** @type {Promise<Locator>} */ (sidebarTab(page, "actors"));
  }
  for (const [i, { at, does, wait, waitUnit }] of want.joining.outcomes.entries()) {
    const led = sheet.locator(`[data-dealing-table] [data-index="${at}"]`);
    await led.locator('[data-outcome="does"]').selectOption(does);
    await has(`joining.outcomes.${i}.does`, does);
    if (does !== "wait") continue;
    await typeIn(led.locator('[data-outcome="wait"]'), wait);
    await has(`joining.outcomes.${i}.wait`, wait);
    await led.locator('[data-outcome="waitUnit"]').selectOption(waitUnit);
    await has(`joining.outcomes.${i}.waitUnit`, waitUnit);
  }

  if (want.senators.length) {
    await tab(sheet, "senate");
    await typeIn(sheet.locator('[data-senate="seats"]'), want.senate.seats);
    await has("senate.seats", want.senate.seats);
  }
  if (want.senators.length) await tab(sheet, "senators");
  for (const [i, senator] of want.senators.entries()) {
    const at = sheet.locator('[data-list="senators"]').nth(i);
    await fillSocket(sheet.locator('[data-bucket="senatorAdd"]'), senator.uuid);
    await expect(sheet.locator('[data-list="senators"]')).toHaveCount(i + 1);
    if (!(await at.evaluate((el) => el.hasAttribute("open")))) await at.locator("summary").click();
    await has(`senators.${i}.name`, senator.name);
    await typeIn(at.locator('[data-senate="level"]'), senator.level);
    await has(`senators.${i}.level`, senator.level);
    await typeIn(at.locator('[data-senate="party"]'), senator.party);
    await has(`senators.${i}.party`, senator.party);
  }
  if (want.gmNotes) {
    await tab(sheet, "notes");
    await pasteInto(sheet, "system.gmNotes", want.gmNotes);
    await has("gmNotes", want.gmNotes);
  }
  return uuid;
}

/** @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>} What is stored of a faction, each council seat without the random mark that keys its row. */
export const systemOf = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read } = /** @type {{ fromUuid: (uuid: string) => Promise<{ toObject: () => { system: { senators: { id?: string }[] } } }> }} */ (/** @type {unknown} */ (globalThis));
  const { system } = (await read(ref)).toObject();
  for (const seat of system.senators) delete seat.id;
  return system;
}, uuid);
