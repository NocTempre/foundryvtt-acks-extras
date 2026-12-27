// @ts-check
/**
 * A faction built on its sheet as a Judge builds one, from the source of the
 * faction it should equal, and what that took: presses, drags, fields filled,
 * windows opened and pages turned, counted by the browser as they happen.
 * Nothing here writes a document. The actors it names stand in the sidebar first.
 */
import { expect } from "@playwright/test";
import { coreLabel, fillSocket, openSheet, pickFrom, pressTitle, sidebarTab, stored, tab } from "./helpers.mjs";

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

/** @type {(page: Page, kind: "Actor" | "Item", type: string, name: string) => Promise<string>} Make a blank document from its sidebar tab's own button; its uuid. A name the world holds already tells nothing, so the new entry is the one that was not there. */
export async function makeBlank(page, kind, type, name) {
  const directory = await sidebarTab(page, `${kind.toLowerCase()}s`);
  await typeIn(directory.locator('input[type="search"]'), "");
  const entries = directory.locator(".directory-item[data-entry-id]");
  const ids = () => entries.evaluateAll((all) => all.map((one) => one.getAttribute("data-entry-id") ?? ""));
  const before = new Set(await ids());
  await directory.locator('[data-action="createEntry"]').first().click();
  const asked = page.locator("dialog[open], .application.dialog").last();
  await asked.locator('select[name="type"]').selectOption(type);
  await asked.locator('input[name="name"]').fill(name);
  await asked.locator('button[data-action="ok"]').click();
  /** @type {string[]} */
  let made = [];
  await expect.poll(async () => {
    made = (await ids()).filter((id) => !before.has(id));
    return made.length;
  }).toBe(1);
  return `${kind}.${made[0]}`;
}

/** @type {(field: Locator, value: string | number | null | undefined) => Promise<void>} Type into a field and leave it, where it does not already read so. */
export async function typeIn(field, value) {
  const text = String(value ?? "");
  if (await field.inputValue() === text) return;
  await field.fill(text);
  await field.blur();
}

/**
 * Drag a document onto a place of a window, from its tab of the sidebar. One in a closed folder is found by the tab's own
 * search. One that lies in a compendium is let go there as its compendium's window would, since that window can lie over the target.
 * @param {Page} page
 * @param {string} uuid
 * @param {Locator} onto
 */
export async function bring(page, uuid, onto) {
  const [kind = "", id = ""] = uuid.split(".").slice(-2);
  if (uuid.startsWith("Compendium.")) {
    await onto.evaluate((el, data) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", JSON.stringify(data));
      for (const type of ["dragover", "drop"]) el.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, { type: kind, uuid });
    return;
  }
  const directory = await sidebarTab(page, { Item: "items", RollTable: "tables", Scene: "scenes" }[kind] ?? "actors");
  const entry = directory.locator(`[data-entry-id="${id}"]`);
  if (!(await entry.isVisible())) await typeIn(directory.locator('input[type="search"]'), await entry.locator(".entry-name").textContent().then((text) => text?.trim()));
  await pressTitle(onto);
  await entry.dragTo(onto);
}

/** @type {(page: Page, uuid: string, level: number) => Promise<void>} Set what every player may do with an actor, as a Judge does: a right click in the sidebar, Configure Ownership, the level for all players. */
export async function rightsByHand(page, uuid, level) {
  const id = uuid.replace(/^Actor\./u, "");
  const directory = await sidebarTab(page, "actors");
  await directory.locator(`[data-entry-id="${id}"]`).click({ button: "right" });
  await page.locator("#context-menu").getByText(await coreLabel(page, "OWNERSHIP.Configure"), { exact: true }).click();
  const config = page.locator(`[id="DocumentOwnershipConfig-Actor-${id}"]`);
  await expect(config).toBeVisible();
  await config.locator('select[name="default"]').selectOption(String(level));
  await config.locator('button[type="submit"]').click();
  await stored(page, uuid, "ownership.default").toBe(level);
}

/** @type {(sheet: Locator, name: string, html: string) => Promise<void>} Paste a text into one of the sheet's editors, as a Judge copies it from elsewhere, and save it. */
export async function pasteInto(sheet, name, html) {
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
 * Write on a faction's Relations page what it thinks of others, below the rows it has.
 * @param {Page} page
 * @param {Locator} sheet the faction's window, on that page
 * @param {string} uuid the faction
 * @param {Wanted["relations"]} ties
 */
export async function tiesByHand(page, sheet, uuid, ties) {
  const has = (/** @type {string} */ at, /** @type {unknown} */ value) => stored(page, uuid, `system.${at}`).toBe(value);
  const from = await sheet.locator('[data-tab="relations"] tr:has([data-row-field="relations.stance"])').count();
  for (const [i, tie] of ties.entries()) {
    const at = sheet.locator(`[data-tab="relations"] tr[data-uuid="${tie.uuid}"]`);
    // The list offers the world's factions; one that lies in a compendium is dragged onto the page.
    if (tie.uuid.startsWith("Compendium.")) await bring(page, tie.uuid, sheet.locator('section.tab[data-tab="relations"]'));
    else {
      await pickFrom(sheet.locator('[data-pick="relationPick"]'), tie.uuid);
      await sheet.locator('[data-action="addRelation"]').click();
    }
    await has(`relations.${from + i}.uuid`, tie.uuid);
    if (tie.stance !== "neutral") await at.locator('[data-row-field="relations.stance"]').selectOption(tie.stance);
    await has(`relations.${from + i}.stance`, tie.stance);
    await typeIn(at.locator('[data-row-field="relations.note"]'), tie.note);
    await has(`relations.${from + i}.note`, tie.note);
    if (tie.hidden) await at.locator('[data-action="toggleRelationHidden"]').click();
    await has(`relations.${from + i}.hidden`, tie.hidden);
  }
}

/**
 * Build a faction through visible controls until it holds what `want` holds; its uuid.
 * @param {Page} page
 * @param {string} name
 * @param {Wanted} want
 */
export async function buildByHand(page, name, want) {
  const uuid = await makeBlank(page, "Actor", "acks-extras.faction", name);
  const sheet = await openSheet(page, uuid);
  const has = (/** @type {string} */ at, /** @type {unknown} */ value) => stored(page, uuid, `system.${at}`).toBe(value);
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
  if (want.seatUuid) await bring(page, want.seatUuid, sheet.locator('[data-drop-zone="seat"]'));
  await has("seatUuid", want.seatUuid);
  for (const [i, held] of want.holdings.entries()) {
    await bring(page, held.uuid, sheet.locator('[data-tab="ground"] .faction-places'));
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
  if (want.leaderUuid) await bring(page, want.leaderUuid, sheet.locator('[data-drop-zone="leader"]'));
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
    await bring(page, person.uuid, sheet.locator('[data-tab="members"] [data-bucket-drop]'));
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
  await tiesByHand(page, sheet, uuid, want.relations);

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
    await bring(page, want.joining.tableUuid, sheet.locator('[data-bucket-drop="outcomes"]'));
    await has("joining.tableUuid", want.joining.tableUuid);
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

/** @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>} What a faction's system holds, without its metadata. */
export const systemOf = async (page, uuid) => /** @type {Record<string, unknown>} */ ((await contentsOf(page, uuid))["system"]);

/* ------------------------- what a comparison leaves out ------------------------- */

/** @typedef {Record<string, unknown>} Source a document, or a row of one, as Foundry stores it */

/**
 * What a comparison of a document built by hand with an imported one leaves out: its metadata, which Foundry or the module records about it
 * and no person enters. Everything a person can enter, see or play with stays. Every such comparison reads its two sides through `contentsOf` or `withoutMetadata`, and this is the whole list.
 */
export const METADATA = Object.freeze({
  /** Of a document and of each one it holds: which it is, when and by whom it was written, what it was copied from, where it is filed. */
  record: ["_id", "_stats", "folder"],
  /** The import's own flags, among the module's: its stamp, the book a place was made for (`ose`, which nothing reads), that it wrote the document, what it held then, that it is a copy off a shelf, and what a rebuild kept it from. */
  marks: ["cookbook", "ose", "minted", "asImported", "playStamp", "worldCopy", "keptFrom"],
  /** Among the world's flags: that a walk made it. */
  world: ["fixture"],
});

/** How long an id is that Foundry makes at random. */
const RANDOM_ID = 16;

/**
 * @param {unknown} value
 * @returns {value is Source}
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** @type {(held: Source, keys: readonly string[]) => Source} */
const without = (held, keys) => Object.fromEntries(Object.entries(held).filter(([key]) => !keys.includes(key)));
/**
 * Whether a field holds documents of its own: items, effects, results, walls.
 * @param {unknown} value
 * @returns {value is Source[]}
 */
function isDocuments(value) {
  return Array.isArray(value) && value.length > 0 && value.every((one) => isObject(one) && "_id" in one);
}
const placeOf = (/** @type {Source} */ { sort }) => (typeof sort === "number" ? sort : 0);

/** @type {(flags: Source) => Source} A document's flags without the marks, and without a scope that held nothing else. */
function ownFlags(flags) {
  const marks = new Map([["acks-extras", METADATA.marks], ["world", METADATA.world]]);
  const kept = Object.entries(flags).map(([scope, held]) => /** @type {[string, unknown]} */ ([scope, isObject(held) ? without(held, marks.get(scope) ?? []) : held]));
  return Object.fromEntries(kept.filter(([, held]) => !isObject(held) || Object.keys(held).length > 0));
}

/**
 * One document without its metadata. Those it holds stand in the order they are sorted in, and take their rights from it.
 * @param {Source} source
 * @param {boolean} [held] whether another document holds it
 * @returns {Source}
 */
function stripped(source, held = false) {
  const { sort, ownership, flags, ...rest } = without(source, METADATA.record);
  const own = isObject(flags) ? ownFlags(flags) : {};
  const fields = Object.entries(rest).map(([key, value]) => [key, isDocuments(value) ? value.toSorted((a, b) => placeOf(a) - placeOf(b)).map((one) => stripped(one, true)) : value]);
  return { .../** @type {Source} */ (Object.fromEntries(fields)), ...(Object.keys(own).length > 0 ? { flags: own } : {}), ...(held || ownership === undefined ? {} : { ownership }) };
}

/** @type {(value: unknown, at: string, ids: Map<string, string>) => void} Note the place of every row's id under a value. */
function noteIds(value, at, ids) {
  if (value === null || typeof value !== "object") return;
  const { id } = /** @type {{ id?: unknown }} */ (value);
  if (typeof id === "string" && id) ids.set(id, at);
  for (const [key, one] of Object.entries(value)) noteIds(one, `${at}/${key}`, ids);
}

/**
 * A stored document without its metadata. The random id of a row of its system reads as the row's place, and so does whatever names one of Foundry's random ids, so a tie between two rows still counts.
 * @param {object} source
 * @returns {Source}
 */
export function withoutMetadata(source) {
  const whole = stripped(/** @type {Source} */ (source));
  /** @type {Map<string, string>} */
  const ids = new Map();
  noteIds(whole["system"], "", ids);
  /** @type {unknown} */
  const read = JSON.parse(JSON.stringify(whole, (key, value) => (typeof value === "string" && (key === "id" || value.length === RANDOM_ID) ? ids.get(value) ?? value : /** @type {unknown} */ (value))));
  return /** @type {Source} */ (read);
}

/**
 * A document as it is stored, its rights told as a person sets them: a Judge's own are left out, since a Judge has them all, and one in a compendium has the compendium's.
 * @param {Page} page
 * @param {string} uuid
 * @returns {Promise<Source>}
 */
export const storedOf = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read, game } = /** @type {{ fromUuid: (uuid: string) => Promise<{ pack: string | null, toObject: () => Record<string, unknown> } | null>, game: { users: { id: string, isGM: boolean }[] } }} */ (/** @type {unknown} */ (globalThis));
  const doc = await read(ref);
  if (!doc) throw new Error(`nothing stands at ${ref}`);
  const judges = new Set(game.users.filter(({ isGM }) => isGM).map(({ id }) => id));
  const whole = doc.toObject();
  const rights = Object.entries(/** @type {Record<string, number>} */ (whole["ownership"] ?? {})).filter(([id]) => !judges.has(id));
  return { ...whole, ownership: doc.pack ? { default: 0 } : Object.fromEntries(rights) };
}, uuid);

/** @type {(page: Page, uuid: string) => Promise<Source>} What a document holds, without its metadata. */
export const contentsOf = async (page, uuid) => withoutMetadata(await storedOf(page, uuid));
