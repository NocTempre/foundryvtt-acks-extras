// @ts-check
/**
 * A class built in its own window as a Judge builds one, from the stored data
 * of the class it should equal; what is unlike between the two; and what a
 * caster's sheet shows of its class. A page function here reads and never
 * writes: every value goes in through a visible control or a drop. A spec
 * reaches these as `classes` through `fixtures.mjs`.
 */
import { stripVTControlCharacters } from "node:util";
import { expect } from "@playwright/test";
import { makeBlank, storedOf, typeIn, withoutMetadata } from "./by-hand.mjs";
import { dropItem } from "./casts.mjs";
import { tagOf } from "./clients.mjs";
import { drawnOut, frames, label, openSheet, opens, pickFrom, shut, stored, tab } from "./helpers.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {Record<string, unknown>} Line a stored row, by the names of its fields */
/** @typedef {{ ref: string, name: string, kind: string, choice: Line & { refs: string[] } } & Line} Award */
/** @typedef {{ spellList: string[], spellLevels: { ref: string, level: number }[], slots: Line[], pool: Line[], costs: Line } & Line} Casting */
/** @typedef {{ enabled: boolean, magic: Line[], thievery: { skills: string[], unlocks: { ref: string, atLevel: number }[] }, tradeoffs: string[], trades: Line[], powers: ({ ref: string, name: string } & Line)[] } & Record<string, unknown>} Builder the class builder's own record */
/** @typedef {{ inventory: { classProfs: string[], powers: string[], skills: { ref: string, ladderKey: string }[] }, unresolvedProfs: string[], racialTraits: { ref: string, name: string }[], languages: { granted: string[], count: number }, awards: Award[], ladders: ({ values: Line[] } & Line)[], casting: Casting[], paths: ({ options: ({ training: Line } & Line)[] } & Line)[], templateTable: string, race: string, builder: Builder, description: string, codeOfBehavior: string } & Record<string, unknown>} ClassSystem */
/** @typedef {{ key: string, value: string }} Change */
/** @typedef {{ name: string, img: string, system: ClassSystem, effects: { changes?: Change[], system?: { changes?: Change[] } }[], flags: Record<string, Record<string, unknown> | undefined> }} ClassSource a class as Foundry stores it */
/** @typedef {{ page: Page, uuid: string, sheet: Locator, gaps: string[] | undefined, stood: string[], refused: Map<string, number> }} Bench the window the class is built in, and where asked for, what a hand could not enter there */
/** @typedef {{ fromUuid: (uuid: string) => Promise<{ uuid: string, toObject: () => ClassSource } | null>, acksExtras: { lib: { library: { byCookbookIdAsync: (kind: string, id: string) => Promise<{ uuid: string } | null> } } } }} World */

/** The plain fields of each page, by their place in the class's system. */
const FIELDS = Object.freeze({
  overview: ["maximumLevel", "hitDie", "startingAge", "factored", "stronghold.name", "stronghold.minimum", "stronghold.followers"],
  source: ["key", "source.book", "source.cite", "sortOrder", "core"],
  combat: ["saveChassis", "attackChassis", "cleaves.kind", "cleaves.base", "cleaves.per", "cleaves.round", "cleaves.flat"],
  languages: ["languages.count"],
  templates: ["templatesAssumeIntBonus"],
});
/** Where the class's training stands on its effect, by the part of the Combat page that writes it. */
const TRAINING = Object.freeze({ weapons: "flags.acks-extras.weaponProf", armour: "flags.acks-extras.armourProficiency", styles: "flags.acks-extras.styleProficient" });

/** @type {(from: unknown, path: string) => unknown} */
const at = (from, path) => path.split(".").reduce((held, part) => /** @type {Line | null | undefined} */ (held)?.[part], from);
/** @type {(value: unknown) => value is object} */
const holds = (value) => value !== null && typeof value === "object";

/**
 * Every value under `value`, by its path.
 * @param {unknown} value
 * @param {string} [path]
 * @returns {[string, unknown][]}
 */
function valuesUnder(value, path = "") {
  if (!holds(value)) return [[path, value]];
  const entries = Object.entries(value);
  if (!entries.length) return [[path, Array.isArray(value) ? "[]" : "{}"]];
  return entries.flatMap(([key, under]) => valuesUnder(under, path ? `${path}.${key}` : key));
}

/** @type {(wanted: object, made: object) => string[]} Every value that is not the same in both documents, as `path: wanted, made`. Nothing but their metadata is left out. */
export function unlike(wanted, made) {
  const [a, b] = [wanted, made].map((doc) => new Map(valuesUnder(withoutMetadata(doc))));
  if (!a || !b) return [];
  return [...new Set([...a.keys(), ...b.keys()])].filter((path) => a.get(path) !== b.get(path)).map((path) => `${path}: ${JSON.stringify(a.get(path))}, ${JSON.stringify(b.get(path))}`);
}

/** @type {(page: Page, uuid: string) => Promise<ClassSource>} A document as it is stored. */
export const sourceOf = async (page, uuid) => /** @type {ClassSource} */ (await storedOf(page, uuid));

/** @type {(page: Page, ref: string) => Promise<string>} The document a stored reference answers with. */
const documentOf = (page, ref) => page.evaluate(async (stands) => {
  const world = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const direct = stands.replace(/^uuid:/u, "");
  const doc = /^(?:Item|Compendium)\./u.test(direct) ? await world.fromUuid(direct) : await world.acksExtras.lib.library.byCookbookIdAsync("Item", stands);
  if (!doc) throw new Error(`the library holds nothing for ${stands}`);
  return doc.uuid;
}, ref);

/** @type {(bench: Bench, path: string) => ReturnType<typeof expect.poll>} Expect on a stored value of the class. */
const has = ({ page, uuid }, path) => /** @type {ReturnType<typeof expect.poll>} */ (stored(page, uuid, path));

/** @type {(page: Page) => Promise<string[]>} The ids of the windows that stand open. */
const standing = (page) => frames(page).evaluateAll((all) => all.map((el) => el.id));

/** After this many refusals of one kind, the rest of that kind are listed untried. */
const ENOUGH = 3;

/** @type {(error: unknown) => string} The first line of a failure, and the control it waited for. */
function told(error) {
  const text = stripVTControlCharacters(String(error instanceof Error ? error.message : error));
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  return [lines[0], lines.find((line) => /waiting for|Expected|Received/u.test(line))].filter(Boolean).join(", ");
}

/**
 * Do one step of the building. It throws as it fails, unless the bench lists
 * gaps: then the step is written down, the windows it left open are shut, and
 * the building goes on.
 * @param {Bench} bench
 * @param {string} what
 * @param {() => Promise<unknown>} act
 */
async function attempt(bench, what, act) {
  const { gaps, page, refused } = bench;
  if (!gaps) {
    await act();
    return;
  }
  const kind = what.replaceAll(/\(.*\)|\d+/gu, "#");
  const times = refused.get(kind) ?? 0;
  if (times >= ENOUGH) {
    gaps.push(`${what}: not tried, ${ENOUGH} like it were refused`);
    return;
  }
  try {
    await act();
  } catch (error) {
    refused.set(kind, times + 1);
    gaps.push(`${what}: ${told(error)}`);
    if (page.isClosed()) throw error;
    const own = await bench.sheet.getAttribute("id", { timeout: 1000 }).catch(() => "");
    for (const id of await standing(page)) if (id !== own && !bench.stood.includes(id)) await shut(page.locator(`[id="${id}"]`)).catch(() => gaps.push(`${what}: a window it opened does not shut`));
    if (!own) bench.sheet = await openSheet(page, bench.uuid);
  }
}

/**
 * Do the same step for every row, each on its own.
 * @template T
 * @param {Bench} bench
 * @param {string} what
 * @param {T[]} rows
 * @param {(row: T, i: number) => Promise<unknown>} act
 */
async function each(bench, what, rows, act) {
  for (const [i, row] of rows.entries()) await attempt(bench, `${what} ${i}${typeof row === "string" ? ` (${row})` : ""}`, () => act(row, i));
}

/**
 * Put one value in the control that writes `path`, and wait until it is stored.
 * @param {Bench} bench
 * @param {string} path
 * @param {unknown} value
 */
async function write(bench, path, value) {
  const was = at(await sourceOf(bench.page, bench.uuid), path);
  if (JSON.stringify(was ?? null) === JSON.stringify(value ?? null)) return;
  await attempt(bench, path, async () => {
    const control = bench.sheet.locator(`[name="${path}"]`);
    if (typeof value === "boolean") await control.setChecked(value);
    else if (await control.evaluate((el) => el.tagName === "SELECT")) await pickFrom(control, String(/** @type {string | number | null} */ (value) ?? ""));
    else await typeIn(control, Array.isArray(value) ? value.join(", ") : /** @type {string | number | null} */ (value));
    await has(bench, path).toEqual(value ?? null);
  });
}

/** @type {(bench: Bench, base: string, row: Line) => Promise<void>} Fill the plain fields of one row. */
async function fill(bench, base, row) {
  for (const [name, value] of Object.entries(row)) if (!holds(value) && await bench.sheet.locator(`[name="${base}.${name}"]`).count()) await write(bench, `${base}.${name}`, value);
}

/** @type {(bench: Bench, list: string, act: () => Promise<unknown>) => Promise<number>} Do what adds a row to a list, wait for it, and answer its place. */
async function grown(bench, list, act) {
  const before = at((await sourceOf(bench.page, bench.uuid)).system, list);
  const i = Array.isArray(before) ? before.length : 0;
  await act();
  await has(bench, `system.${list}.length`).toBe(i + 1);
  return i;
}

/** @type {(bench: Bench, list: string) => Promise<number>} Press the plus of a list, and answer the new row's place. */
async function addRow(bench, list) {
  const i = await grown(bench, list, () => bench.sheet.locator(`[data-action="rowAdd"][data-array="${list}"]`).click());
  // One row of a long list shows at a time.
  const row = bench.sheet.locator(`[data-action="showRow"][data-list-of="${list}"][data-index="${i}"]`);
  if (await row.count()) await row.click();
  return i;
}

/** @type {(bench: Bench, list: string, rows: Line[]) => Promise<void>} Add and fill every row of a list. */
const addRows = (bench, list, rows) => each(bench, `row of ${list}`, rows, async (row) => fill(bench, `system.${list}.${await addRow(bench, list)}`, row));

/** @type {(bench: Bench, bucket: string, ref: string, list: string) => Promise<number>} Drop the document of a reference on a list, and answer its place. */
const drop = (bench, bucket, ref, list) => grown(bench, list, async () => dropItem(bench.sheet.locator(`[data-bucket-drop="${bucket}"]`), await documentOf(bench.page, ref)));

/** @type {(bench: Bench, bucket: string, name: string, list: string) => Promise<number>} Write a name no document answers to, by the list's plus, and answer its place. */
const writeName = (bench, bucket, name, list) => grown(bench, list, async () => {
  const asked = await opens(bench.sheet.locator(`[data-bucket="${bucket}"] [data-action="socketMake"]`));
  await asked.locator('input[name="value"]').fill(name);
  await asked.locator('button[data-action="ok"]').click();
});

/** @type {(bench: Bench, path: string, html: string) => Promise<void>} Put a text in one of the window's editors through the editor's own source view, and save it. */
async function writeText(bench, path, html) {
  if (!html) return;
  const box = bench.sheet.locator(`prose-mirror[name="${path}"]`);
  // The pen shows while the pointer is over the text.
  await box.hover();
  await box.locator("button.toggle").click();
  const source = box.locator('[data-action="source-code"]').first();
  await source.click();
  const code = box.locator("code-mirror [contenteditable]").first();
  await code.click();
  await bench.page.keyboard.press("ControlOrMeta+a");
  await bench.page.keyboard.insertText(html);
  await source.click();
  await box.locator('[data-action="save"]').first().click();
  await expect(box.locator('.ProseMirror[contenteditable="true"]')).toHaveCount(0);
}

/** @type {(bench: Bench, list: string, wanted: string[]) => Promise<void>} Tick the boxes of a group of choices. */
async function tickAll(bench, list, wanted) {
  await each(bench, list, wanted, async (value) => {
    await bench.sheet.locator(`input[name="system.${list}"][value="${value}"]`).check();
    await expect.poll(async () => at((await sourceOf(bench.page, bench.uuid)).system, list)).toContain(value);
  });
}

/** @type {(bench: Bench, award: Award) => Promise<void>} One award, or one offer with what it draws from. */
async function writeAward(bench, award) {
  const offered = award.kind === "choice";
  await tab(bench.sheet, offered ? "offers" : "awards");
  if (!offered) {
    const i = award.ref ? await drop(bench, "awards", award.ref, "awards") : await writeName(bench, "awards", award.name, "awards");
    await fill(bench, `system.awards.${i}`, award);
    return;
  }
  const i = await addRow(bench, "awards");
  await fill(bench, `system.awards.${i}`, award);
  // What an offer draws from decides which of its other fields show.
  await write(bench, `system.awards.${i}.choice.from`, award.choice["from"]);
  await fill(bench, `system.awards.${i}.choice`, award.choice);
  await each(bench, `pick of offer ${i}`, award.choice.refs, (ref) => drop(bench, `offer-${i}`, ref, `awards.${i}.choice.refs`));
}

/** @type {(bench: Bench, casting: Casting[]) => Promise<void>} The ways the class casts, then each one's spells with the levels its own list prints. */
async function writeCasting(bench, casting) {
  await tab(bench.sheet, "casting");
  await each(bench, "way of casting", casting, async (way) => {
    const i = await addRow(bench, "casting");
    await fill(bench, `system.casting.${i}`, way);
    await addRows(bench, `casting.${i}.slots`, way.slots);
    await addRows(bench, `casting.${i}.pool`, way.pool);
    await fill(bench, `system.casting.${i}.costs`, way.costs);
  });
  if (casting.every((way) => !way.spellList.length)) return;
  await tab(bench.sheet, "spells");
  for (const [i, way] of casting.entries()) {
    await each(bench, `spell of list ${i}`, way.spellList, (ref) => drop(bench, `spells-${i}`, ref, `casting.${i}.spellList`));
    await each(bench, `spell level of list ${i}`, way.spellLevels, async ({ ref, level }) => {
      await typeIn(bench.sheet.locator(`[data-list-level="${ref}"][data-tradition="${i}"]`), level);
      await expect.poll(async () => (await sourceOf(bench.page, bench.uuid)).system.casting[i]?.spellLevels.find((row) => row.ref === ref)?.level).toBe(level);
    });
  }
}

/** @type {(bench: Bench, want: ClassSource) => Promise<void>} What the class trains in, as its one effect holds it. */
async function writeTraining(bench, want) {
  const changes = want.effects.flatMap((effect) => effect.system?.changes ?? effect.changes ?? []);
  for (const [part, key] of Object.entries(TRAINING)) {
    const value = changes.find((change) => change.key === key)?.value;
    if (value === undefined) continue;
    await attempt(bench, `training.${part}`, async () => {
      const control = bench.sheet.locator(`[data-class-training] [name="training.${part}"]`);
      if (part === "armour") await control.selectOption(value);
      else await typeIn(control, value);
      await expect.poll(async () => JSON.stringify((await sourceOf(bench.page, bench.uuid)).effects)).toContain(JSON.stringify(value));
    });
  }
}

/** @type {(bench: Bench, img: string) => Promise<void>} Choose the class's picture in the file picker its header opens. */
async function choosePicture(bench, img) {
  if ((await sourceOf(bench.page, bench.uuid)).img === img) return;
  const picker = await opens(bench.sheet.locator('[data-action="editImage"]'));
  await picker.locator('input[name="file"]').fill(img);
  await picker.locator('button[type="submit"]').last().click();
  await has(bench, "img").toBe(img);
}

/** @type {(bench: Bench, id: string, paths: string[], want: ClassSource) => Promise<void>} A page of plain fields, with the lists that stand on it. */
async function writeFields(bench, id, paths, want) {
  const { system } = want;
  await tab(bench.sheet, id);
  for (const path of paths) if (await bench.sheet.locator(`[name="system.${path}"]`).count()) await write(bench, `system.${path}`, at(system, path));
  if (id === "overview") {
    await tickAll(bench, "keyAttributes", /** @type {string[]} */ (system["keyAttributes"]));
    await addRows(bench, "requirements", /** @type {Line[]} */ (system["requirements"]));
  }
  if (id === "combat") {
    await tickAll(bench, "magicItemsAs", /** @type {string[]} */ (system["magicItemsAs"]));
    await writeTraining(bench, want);
  }
}

/** The builder's plain fields, by the page of the builder they stand on. */
const BUILDER_FIELDS = Object.freeze({
  builder: ["builder.hdValue", "builder.fighting.value", "builder.fighting.sub", "builder.fighting.damageBonus", "builder.thievery.value"],
  buildRace: ["race", "builder.race.value", "builder.stronghold", "builder.xpAdjustment", "builder.notes"],
});

/** @type {(bench: Bench, system: ClassSystem) => Promise<void>} What the class was built from, on the builder's own pages. They stand only while the builder is on, so one that is off is turned on for the writing. */
async function writeBuilder(bench, system) {
  const { builder } = system;
  const blank = (await sourceOf(bench.page, bench.uuid)).system;
  if (JSON.stringify([builder, system.race]) === JSON.stringify([blank.builder, blank.race])) return;
  await write(bench, "system.builder.enabled", true);
  /** @type {(id: string, act: () => Promise<unknown>) => Promise<void>} */
  const page = (id, act) => attempt(bench, `page ${id}`, async () => {
    await tab(bench.sheet, id);
    await drawnOut(bench.sheet);
    await act();
  });
  for (const [id, paths] of Object.entries(BUILDER_FIELDS)) {
    await page(id, async () => {
      for (const path of paths) await write(bench, `system.${path}`, at(system, path));
    });
  }
  await page("buildMagic", () => addRows(bench, "builder.magic", builder.magic));
  await page("buildSkills", async () => {
    await each(bench, "built skill", builder.thievery.skills, (ref) => drop(bench, "builderSkills", ref, "builder.thievery.skills"));
    await each(bench, "level of a built skill", builder.thievery.unlocks, async ({ ref, atLevel }) => {
      await typeIn(bench.sheet.locator(`[data-skill-level="${ref}"]`), atLevel);
      await expect.poll(async () => (await sourceOf(bench.page, bench.uuid)).system.builder.thievery.unlocks.find((row) => row.ref === ref)?.atLevel).toBe(atLevel);
    });
  });
  await page("buildTrades", async () => {
    await tickAll(bench, "builder.tradeoffs", builder.tradeoffs);
    await addRows(bench, "builder.trades", builder.trades);
  });
  await page("buildPowers", () => each(bench, "built power", builder.powers, async (power) => fill(bench, `system.builder.powers.${await drop(bench, "builderPowers", power.ref, "builder.powers")}`, power)));
  if (!builder.enabled) await page("builder", () => write(bench, "system.builder.enabled", false));
}

/** @type {(bench: Bench, paths: ClassSystem["paths"]) => Promise<void>} The paths, each with its options and what they train in. */
const writePaths = (bench, paths) => each(bench, "path", paths, async (group) => {
  const i = await addRow(bench, "paths");
  await fill(bench, `system.paths.${i}`, group);
  await each(bench, `option of path ${i}`, group.options, async (option) => {
    const base = `system.paths.${i}.options.${await addRow(bench, `paths.${i}.options`)}`;
    await fill(bench, base, option);
    for (const [part, value] of Object.entries(option.training)) await write(bench, `${base}.training.${part}`, value);
  });
});

/** Where a class keeps the race its languages belong to. */
const TONGUES_RACE = "flags.acks-extras.tongues.race";

/** @type {(page: Page, uuid: string, race: string) => Promise<void>} Name the race a class's languages belong to, in the class's own window. */
export async function lendTongues(page, uuid, race) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "languages");
  await pickFrom(sheet.locator(`[name="${TONGUES_RACE}"]`), race);
  await stored(page, uuid, TONGUES_RACE).toBe(race);
  await shut(sheet);
}

/** @type {(bench: Bench, want: ClassSource) => Promise<void>} The languages a class gives, and the race that lends its own. */
async function writeLanguages(bench, want) {
  await each(bench, "language", want.system.languages.granted, async (spoken) => {
    await grown(bench, "languages.granted", async () => {
      if (!(await pickLanguage(bench, spoken))) await writeName(bench, "languages", spoken, "languages.granted");
    });
  });
  const race = /** @type {{ race?: string } | undefined} */ (want.flags["acks-extras"]?.["tongues"])?.race;
  if (race) await write(bench, TONGUES_RACE, race);
}

/** @type {(want: ClassSource) => Record<string, (bench: Bench) => Promise<unknown>>} What each page after the plain fields is given, in the order the window is worked through. */
const pagesOf = ({ system, ...want }) => ({
  builder: (bench) => writeBuilder(bench, system),
  progression: (bench) => addRows(bench, "levels", /** @type {Line[]} */ (system["levels"])),
  saves: (bench) => addRows(bench, "saves", /** @type {Line[]} */ (system["saves"])),
  attack: (bench) => addRows(bench, "attack", /** @type {Line[]} */ (system["attack"])),
  ladders: (bench) => each(bench, "ladder", system.ladders, async (ladder) => {
    const i = await addRow(bench, "ladders");
    await fill(bench, `system.ladders.${i}`, ladder);
    await addRows(bench, `ladders.${i}.values`, ladder.values);
  }),
  paths: (bench) => writePaths(bench, system.paths),
  inventory: async (bench) => {
    await each(bench, "class proficiency", system.inventory.classProfs, (ref) => drop(bench, "classProfs", ref, "inventory.classProfs"));
    await each(bench, "unread proficiency", system.unresolvedProfs, (unread) => writeName(bench, "classProfs", unread, "unresolvedProfs"));
  },
  powers: async (bench) => {
    await each(bench, "power", system.inventory.powers, (ref) => drop(bench, "powers", ref, "inventory.powers"));
    await each(bench, "racial trait", system.racialTraits, ({ ref, name }) => (ref ? drop(bench, "racialTraits", ref, "racialTraits") : writeName(bench, "racialTraits", name, "racialTraits")));
  },
  skills: (bench) => each(bench, "skill", system.inventory.skills, async ({ ref, ladderKey }) => {
    const i = await drop(bench, "skills", ref, "inventory.skills");
    await write(bench, `system.inventory.skills.${i}.ladderKey`, ladderKey);
  }),
  casting: (bench) => writeCasting(bench, system.casting),
  awards: (bench) => each(bench, "award", system.awards, (award) => writeAward(bench, award)),
  languages: (bench) => writeLanguages(bench, { system, ...want }),
  templates: async (bench) => {
    if (!system.templateTable) return;
    await dropItem(bench.sheet.locator('[data-bucket-drop="templateTable"]'), system.templateTable, "RollTable");
    await has(bench, "system.templateTable").toBe(system.templateTable);
  },
  description: async (bench) => {
    await attempt(bench, "description", () => writeText(bench, "system.description", system.description));
    await attempt(bench, "code of behavior", () => writeText(bench, "system.codeOfBehavior", system.codeOfBehavior));
  },
});

/**
 * Build a class in its own window until it holds what `want` holds; its uuid.
 * @param {Page} page
 * @param {string} name
 * @param {ClassSource} want
 * @param {(uuid: string) => void} [track]  told the uuid once the blank class is made
 * @param {string[]} [gaps]  filled with what a hand could not enter, the building going on; without it the first such thing throws
 */
export async function buildClass(page, name, want, track, gaps) {
  const uuid = await makeBlank(page, "Item", "acks-extras.class", name);
  track?.(uuid);
  const stood = await standing(page);
  /** @type {Bench} */
  const bench = { page, uuid, sheet: await openSheet(page, uuid), gaps, stood, refused: new Map() };
  await attempt(bench, "picture", () => choosePicture(bench, want.img));
  for (const [id, paths] of Object.entries(FIELDS)) await attempt(bench, `page ${id}`, () => writeFields(bench, id, paths, want));
  for (const [id, act] of Object.entries(pagesOf(want))) {
    await attempt(bench, `page ${id}`, async () => {
      await tab(bench.sheet, id);
      await act(bench);
    });
  }
  await attempt(bench, "shutting the window", () => shut(bench.sheet));
  return uuid;
}

/** @type {(bench: Bench, spoken: string) => Promise<boolean>} Take a language from the list of the library's own, by the name it is shown under; false where the list has none of that name, as a book's short word for one. */
async function pickLanguage(bench, spoken) {
  const list = await opens(bench.sheet.locator('[data-bucket="languages"] [data-action="socketList"]'));
  const own = list.getByRole("radio", { name: spoken, exact: true });
  await expect(list.getByRole("radio").first()).toBeAttached();
  const offered = await own.count() > 0;
  if (offered) {
    await own.check();
    await list.locator('[data-action="ok"]').click();
    await expect(list).toHaveCount(0);
  } else await shut(list);
  return offered;
}

/** @typedef {{ list: string, source: string, color: string, rows: string[] }} ListPage one list's page: its source, the color drawn for it, and each spell's name, level and mark */
/** @typedef {{ tabs: string[], pages: ListPage[], board: string[] }} CasterFace */

/** @type {(sheet: Locator) => Promise<CasterFace>} What a caster's sheet shows of its class: the Magic tabs, each list's page, and the slot and point cells of the board. */
export async function casterFace(sheet) {
  const tabs = await sheet.locator('nav [data-action="tab"]').evaluateAll((all) => all.filter((el) => /^magic|^casting$/u.test(el.getAttribute("data-tab") ?? "")).map((el) => `${el.getAttribute("data-tab")}: ${el.textContent.trim()}`));
  /** @type {ListPage[]} */
  const pages = [];
  for (const id of new Set(tabs.map((line) => line.split(":", 1)[0] ?? "").filter((name) => name.startsWith("magic")))) {
    await tab(sheet, id);
    pages.push(...await sheet.locator(`section[data-tab="${id}"] [data-list], .tab[data-tab="${id}"] > [data-list]`).filter({ visible: true }).evaluateAll((all) => all.filter((el) => el.hasAttribute("data-magic-source")).map((el) => {
      const badge = el.querySelector(".acks-extras-source");
      const words = (/** @type {Element | null} */ part) => part?.getAttribute("aria-label") ?? part?.textContent.trim() ?? "";
      const rows = [...el.querySelectorAll("[data-item-id]")].map((row) => [words(row.querySelector('[data-action="itemEdit"]')), ...[...row.querySelectorAll('[role="img"]')].map(words), words(row.querySelector('[data-action="spellKnown"]'))].join(" | "));
      return { list: el.getAttribute("data-list") ?? "", source: el.getAttribute("data-magic-source") ?? "", color: badge ? `${getComputedStyle(badge).color} on ${getComputedStyle(badge).backgroundColor}` : "", rows };
    })));
  }
  const board = await sheet.locator('[data-action="boardCell"]').evaluateAll((all) => all.map((el) => `${el.getAttribute("data-cell")}: ${el.textContent.replaceAll(/\s+/gu, " ").trim()}`).filter((line) => /^(?:slot|points|rung|stored)-/u.test(line)));
  return { tabs: [...new Set(tabs)], pages, board };
}

/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (type: string, data: object, opts?: object) => Promise<Doc> }} Ledger */

/** @type {(key: string, repertoire: string, more?: object) => object} A list with two slots at the first level and one at the second. */
export const list = (key, repertoire, more = {}) => ({ key, label: key, kind: "vancian", repertoire, slots: [{ atLevel: 1, s1: 2, s2: 1 }], ...more });

/** @type {(ledger: Ledger, name: string, casting: object[], more?: object) => Promise<Doc>} A class of two levels that casts in these ways. */
export const castingClass = (ledger, name, casting, more = {}) => ledger.create("Item", { name, type: "acks-extras.class", system: { key: name.toLowerCase().replaceAll(/[^a-z0-9]/gu, ""), hitDie: "1d4", levels: [1, 2].map((n) => ({ level: n, xp: (n - 1) * 100, title: "", hd: `${n}d4` })), casting, ...more } });

/** @type {(ledger: Ledger, casting: object[], more?: { level?: number, scores?: Record<string, { value: number }>, ladders?: object[] } & Record<string, unknown>) => Promise<{ hero: Doc, tag: string, spell: (name: string, on: string, lvl?: number) => Promise<Doc> }>} A character whose class casts in these ways, and a maker of spells it holds. */
export async function caster(ledger, casting, { level = 1, scores, ladders = [], ...more } = {}) {
  const tag = tagOf();
  const { name } = await castingClass(ledger, `Kinds class ${tag}`, casting, { ladders });
  const hero = await ledger.create("Actor", { name: `Kinds caster ${tag}`, type: "character", system: { details: { level, class: name }, ...(scores ? { scores } : {}), spells: { enabled: true } }, ...more });
  return { hero, tag, spell: (called, on, lvl = 1) => ledger.create("Item", { name: `${called} ${tag}`, type: "spell", system: { lvl, class: on } }, { parent: hero.uuid }) };
}

/** @type {(sheet: Locator, cell: string) => Locator} A cell of the resource board, by its key. */
export const cellOf = (sheet, cell) => sheet.locator(`[data-action="boardCell"][data-cell="${cell}"]`);

/** @type {(sheet: Locator, cell: string, left: number) => Promise<void>} Write a board cell's figure by hand, through its right click. */
export async function writeCell(sheet, cell, left) {
  const board = await opens(cellOf(sheet, cell), "right");
  await board.locator('input[name="left"]').fill(String(left));
  await board.getByRole("button", { name: label("ACKS-CHARACTER.board.set"), exact: true }).click();
  await expect(board).toHaveCount(0);
}

/** @type {(sheet: Locator, on: string, name: string) => Locator} A spell's row on a list's page, by the spell's name. */
export const rowOn = (sheet, on, name) => sheet.locator(`[data-list="${on}"] [data-item-id]`).filter({ hasText: name });

/** @type {(sheet: Locator, on: string, uuid: string) => Promise<void>} Drop a spell on a list's page. */
export const dropOnList = (sheet, on, uuid) => dropItem(sheet.locator(`[data-list="${on}"] [data-bucket-drop="spells"]`), uuid);

/** @type {(page: Page, uuid: string, lists: string[]) => Promise<void>} Put a spell on these lists at its own level, on its own sheet. */
export async function standOn(page, uuid, lists) {
  const sheet = await openSheet(page, uuid);
  await tab(sheet, "overview");
  const base = "flags.acks-extras.spell.lists";
  for (const [i, source] of lists.entries()) {
    await sheet.locator('[data-action="listAdd"]').click();
    await typeIn(sheet.locator(`input[name="${base}.${i}.source"]`), source);
    await /** @type {ReturnType<typeof expect.poll>} */ (stored(page, uuid, `${base}.${i}.source`)).toBe(source);
    await typeIn(sheet.locator(`input[name="${base}.${i}.level"]`), 1);
    await /** @type {ReturnType<typeof expect.poll>} */ (stored(page, uuid, `${base}.${i}.level`)).toBe(1);
  }
  await shut(sheet);
}

/** @type {(sheet: Locator, name: string) => Promise<void>} Put a held thing on the resource board, from the list its empty socket opens. */
export async function socketOnBoard(sheet, name) {
  await cellOf(sheet, "socket").click();
  await sheet.page().locator(".acks-extras-frame__menu").getByText(name).click();
}
