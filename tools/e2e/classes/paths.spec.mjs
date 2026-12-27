// @ts-check
/**
 * The picks a class asks and the powers its paths gate, chosen in the Choose
 * class window on a character's Class tab: the open picks of the imported
 * classes and what a starting package closes, a warlock's and a witch's paths
 * level by level, a weakness picked twice, and the class sheet's fields for
 * them. The classes and abilities the window reads are the imported documents,
 * and what each grants at which level is read off the class document.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, type: string) => Promise<{uuid: string, name: string}[]>} actorRows
 * @property {(win: Locator) => Locator} shownPage
 * @property {(sheet: Locator) => Promise<void>} editing
 * @property {(field: Locator, want: string) => Promise<unknown>} pickFrom
 * @property {(win: Locator) => Promise<void>} drawnOut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, indexRows, wholeOf, openSheet, opens, tab, shut, dialog, actorRows, shownPage, editing, pickFrom, drawnOut, stored, tagOf, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART, valuesOf } = fixtures.casts;
const { worked } = fixtures.play;

const ID = "flags.acks-extras.cookbook.id";

/** @typedef {{kind: string, atLevel?: number, ref?: string, needs?: string, choice?: {from?: string, label?: string, refs?: string[], repeats?: boolean} | null}} Award a rung of a class's ladder */
/** @typedef {{uuid: string, awards: Award[], inventory: string}} Class an imported class as its document holds it */

/** @type {(text: string) => {system: {awards: Award[], inventory: unknown}}} */
const parseClass = JSON.parse;
/** @type {(text: string) => {items: {_id: string, flags?: {"acks-extras"?: {grantedFrom?: string, cookbook?: {id?: string}}}}[]}} */
const parseActor = JSON.parse;

/**
 * The imported class of a cookbook id; the test is blocked where the world has none.
 * @param {Page} judge
 * @param {string} id
 * @returns {Promise<Class>}
 */
async function importedClass(judge, id) {
  const found = (await indexRows(judge, "acks-extras.class", [ID])).find((row) => row.at[ID] === id);
  if (!found) return blocked(`needs import: ${id}`);
  const { system } = parseClass(await wholeOf(judge, found.uuid));
  return { uuid: found.uuid, awards: system.awards, inventory: JSON.stringify(system.inventory) };
}

/**
 * The names of the imported abilities by cookbook id, blocked where one of `ids` is missing.
 * @param {Page} judge
 * @param {string[]} ids
 * @returns {Promise<Map<string, string>>}
 */
async function named(judge, ids) {
  const names = new Map((await indexRows(judge, "ability", [ID])).map((row) => [String(row.at[ID]), row.name]));
  const missing = ids.filter((id) => !names.has(id));
  if (missing.length) blocked(`needs import: ${missing.join(", ")}`);
  return names;
}

/** A character with every score at twelve, so no class is out of its reach. */
const character = (/** @type {Ledger} */ ledger, /** @type {string} */ name) => ledger.create("Actor", { name, type: "character",
  system: { scores: Object.fromEntries(["str", "int", "wis", "dex", "con", "cha"].map((key) => [key, { value: 12 }])) } });

/** Open the Choose class window of an open sheet on this class and level. */
async function picking(/** @type {Locator} */ sheet, /** @type {Class} */ cls, /** @type {number} */ level) {
  await tab(sheet, "class");
  // A character that has a class shows the button in edit mode alone.
  const press = shownPage(sheet).locator('[data-action="classPick"]');
  if (!(await press.count())) await editing(sheet);
  const picker = await opens(press);
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), cls.uuid);
  await drawnOut(picker);
  const field = picker.locator('input[name="acks-level"]');
  await field.fill(String(level));
  await field.press("Tab");
  await drawnOut(picker);
  return picker;
}

/** The window's pick that offers `ref`. */
const offering = (/** @type {Locator} */ picker, /** @type {string} */ ref) => picker.locator('select[name^="rung-"]').filter({ has: picker.page().locator(`option[value="${ref}"]`) });

/** Set the class at a level through the window, answering the picks that offer each of `answers`. */
async function climb(/** @type {Locator} */ sheet, /** @type {Class} */ cls, /** @type {number} */ level, /** @type {string[]} */ answers = []) {
  const picker = await picking(sheet, cls, level);
  for (const ref of answers) {
    await pickFrom(offering(picker, ref), ref);
    await drawnOut(picker);
  }
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await expect(picker).toHaveCount(0, { timeout: 60_000 });
}

/**
 * Each of these powers that brings a companion asks for it as it is gained. The question is closed
 * unanswered, asked again from the sheet's empty row and answered with a name, and the creature stands in that row.
 * @param {Seats} seats
 * @param {Locator} sheet
 * @param {string[]} gained
 * @param {string} tag
 */
async function companionsNamed({ judge, ledger }, sheet, gained, tag) {
  const at = "flags.acks-extras.extras.effects";
  /** @typedef {{type?: string, ref?: string, actorUuid?: string}[] | null} Effects */
  const rows = await indexRows(judge, "ability", [ID, at]);
  for (const id of new Set(gained)) {
    const power = rows.find((one) => one.at[ID] === id);
    const effects = /** @type {Effects} */ (power?.at[at]) ?? [];
    if (effects.every((effect) => effect.type !== "companion" || [effect.ref, effect.actorUuid].some(Boolean))) continue;
    const asked = dialog(judge, label("ACKS-ABILITIES.companion.pickTitle", { ability: power?.name ?? id }));
    await expect(asked, id).toBeVisible();
    await shut(asked);
    await tab(sheet, "equipment");
    const gear = shownPage(sheet);
    await gear.locator('[data-action="companionChoose"]').click();
    const name = `Reed servant ${tag}`;
    await asked.locator('input[name="label"]').fill(name);
    await asked.locator('button[data-action="ok"]').click();
    await expect(asked).toHaveCount(0);
    await expect(gear.locator('[data-action="companionOpen"]').first()).toHaveText(name);
    for (const one of (await actorRows(judge, "monster")).filter((actor) => actor.name === name)) await ledger.track(one.uuid, "Actor");
  }
}

/** The references of the abilities a character holds, once per item. */
async function held(/** @type {Page} */ judge, /** @type {string} */ uuid) {
  return parseActor(await wholeOf(judge, uuid)).items.map((item) => item.flags?.["acks-extras"]?.grantedFrom ?? item.flags?.["acks-extras"]?.cookbook?.id ?? "");
}

/** The window's picks under a pick's own words. */
const rungsSaid = (/** @type {Locator} */ picker, /** @type {string | RegExp} */ words) => picker.locator(PART.group).filter({ hasText: words }).locator('select[name^="rung-"]');

test("a bard's pick offers other classes' proficiencies, thief skills and venturer powers, is closed by a package, and is asked again at its next rung @corpus",
  { annotation: { type: "replaces", description: "hand check: Bard pick: asked at 1st, what the list holds and leaves out, not asked with a template, asked again at the next rung" } }, async ({ judge, ledger }) => {
    const bard = await importedClass(judge, "def.class.bard");
    // The class and general proficiencies are picks too, asked at levels of their own.
    const own = bard.awards.find((award) => award.choice?.from === "anyClass")?.choice ?? blocked("needs import: the bard's pick");
    const words = own.label ?? "";
    const levels = bard.awards.filter((award) => award.choice?.from === "anyClass" && award.choice.label === words).map((award) => award.atLevel ?? 1).sort((a, b) => a - b);
    expect(levels[0]).toBe(1);
    const next = levels[1] ?? blocked("needs import: the bard's later picks");
    await named(judge, ["def.skill.hiding", "def.skill.backstabbing", "def.power.expertTraveling", "def.power.mercantileNetwork"]);
    const fields = ["system.proficiencytype", "flags.acks-extras.extras.category", ID];
    const outside = (await indexRows(judge, "ability", fields)).map((row) => ({ id: String(row.at[ID]), row }))
      .find(({ id, row }) => id.startsWith("def.prof.") && row.at["system.proficiencytype"] === "class" && !bard.inventory.includes(`"${id}"`))?.id
      ?? blocked("needs import: a class proficiency the bard's own list lacks");

    const hero = await character(ledger, `Bard ${tagOf()}`);
    const sheet = await openSheet(judge, hero.uuid);
    const picker = await picking(sheet, bard, 1);
    const pick = rungsSaid(picker, words);
    await expect(pick).toHaveCount(1);
    const offered = await valuesOf(pick.locator("option"));
    for (const ref of [outside, "def.skill.hiding", "def.power.expertTraveling"]) expect(offered).toContain(ref);
    for (const ref of ["def.skill.backstabbing", "def.power.mercantileNetwork"]) expect(offered).not.toContain(ref);

    const packages = picker.locator('select[name="acks-template"]');
    const bands = await valuesOf(packages.locator("option"));
    expect(bands.length, "the class's starting packages").toBeGreaterThan(0);
    await packages.selectOption(bands[0] ?? "");
    await drawnOut(picker);
    await expect(rungsSaid(picker, words)).toHaveCount(0);
    await packages.selectOption("");
    await drawnOut(picker);
    await shut(picker);

    await climb(sheet, bard, 1, ["def.skill.hiding"]);
    await expect.poll(() => held(judge, hero.uuid)).toContain("def.skill.hiding");
    const later = await picking(sheet, bard, next);
    await expect(rungsSaid(later, words)).toHaveCount(1);
    await shut(later);
  });

/** The picks of a proficiency a class asks at 1st level stand open, and each of its packages closes as many as it hands abilities over for. */
async function closedByPackages(/** @type {Seats} */ { judge, ledger }, /** @type {string} */ id) {
  const hero = await character(ledger, `Picker ${tagOf()}`);
  const sheet = await openSheet(judge, hero.uuid);
  const cls = await importedClass(judge, id);
  // The barbarian's tribal origin is a pick too, of no proficiency, and so are the class and general picks every class has, which list none by name.
  const picks = cls.awards.filter(({ kind, atLevel, choice }) => kind === "choice" && (atLevel ?? 1) === 1 && choice?.refs?.length && choice.refs.every((ref) => ref.startsWith("def.prof.")));
  const asked = picks.length;
  expect(asked, "picks of a proficiency at 1st level").toBeGreaterThan(0);
  const refs = [...new Set(picks.flatMap((award) => award.choice?.refs ?? []))];
  await named(judge, refs);
  // Every name the world holds each ability under: a copy may have been named by hand.
  const rows = await indexRows(judge, "ability", [ID]);
  const picker = await picking(sheet, cls, 1);
  const open = rungsSaid(picker, new RegExp(picks.map((award) => award.choice?.label ?? "").join("|"), "u"));
  await expect(open).toHaveCount(asked);
  const called = new Map(refs.map((ref) => [ref, rows.filter((row) => row.at[ID] === ref).map((row) => row.name.trim())]));

  const packages = picker.locator('select[name="acks-template"]');
  const bands = await valuesOf(packages.locator("option"));
  const opening = label("ACKS-CLASSES.chargen.templateGrants", { parts: "" }).trim();
  const brought = picker.locator("p.hint").filter({ hasText: opening });
  let closing = 0;
  for (const band of bands) {
    await packages.selectOption(band);
    await drawnOut(picker);
    const said = await brought.count() ? await brought.innerText() : "";
    // The line lists names, each with its speciality and count after it.
    const listed = new Set(said.replace(opening, "").split(", ").map((part) => part.replace(/ [(×].*$/u, "").trim()));
    const handed = refs.filter((ref) => called.get(ref)?.some((name) => listed.has(name))).length;
    if (handed) closing++;
    await expect(open, `${id}, package ${band}: ${said}, of ${JSON.stringify([...called])}`).toHaveCount(Math.max(0, asked - handed));
  }
  expect(closing, "a package that hands one of the abilities over").toBeGreaterThan(0);
  await shut(picker);
}

test("a barbarian and a venturer are asked their picks at 1st, and a package that hands one of the abilities over closes it @corpus",
  { annotation: { type: "replaces", description: "hand check: Barbarian Natural Proficiency picks, Venturer Expert Traveling; each closed by a template that hands one over" } }, async ({ judge, ledger }) => {
    for (const id of ["def.class.barbarian", "def.class.venturer"]) await test.step(id, () => closedByPackages({ judge, ledger }, id));
  });

test("a dwarven trader is asked its pick at 1st, and a package that hands the ability over closes it @corpus",
  { annotation: { type: "replaces", description: "hand check: Dwarven trader Mule Driver, closed by a template that hands it over" } }, async ({ judge, ledger }) => {
    const id = "def.class.dwarvenTrader";
    // A community class of a PDF of its own, which no rulebook brings.
    const classes = await indexRows(judge, "acks-extras.class", [ID]);
    if (classes.every((row) => row.at[ID] !== id)) blocked("needs import: the Dwarven Trader community class");
    await closedByPackages({ judge, ledger }, id);
  });

for (const id of ["def.class.warlock", "def.class.witch"]) {
  test(`each path of ${id} grants its own powers alone, each at its level, and the Class tab's next level lists no other path's @corpus`,
    { annotation: { type: "replaces", description: "hand check: warlock dark paths and witch traditions: only the chosen path powers arrive, each at its own level; class picker and class page leave other paths out" } }, async ({ judge, ledger }) => {
      const cls = await importedClass(judge, id);
      const gates = new Set(cls.awards.map((award) => award.needs).filter(Boolean));
      const paths = cls.awards.find((award) => award.kind === "choice" && award.choice?.refs?.some((ref) => gates.has(ref)))?.choice?.refs ?? [];
      expect(paths.length, "the class's paths, one pick at 1st level").toBeGreaterThan(1);
      const gated = cls.awards.filter((award) => award.kind === "fixed" && paths.includes(award.needs ?? ""));
      const common = new Set(cls.awards.filter((award) => award.kind === "fixed" && !award.needs).map((award) => award.ref));
      expect(gated.filter((award) => (award.atLevel ?? 1) < 1), "path powers the import read no level for").toEqual([]);
      const names = await named(judge, [...paths, ...gated.map((award) => String(award.ref))]);
      const tag = tagOf();
      for (const path of paths) {
        await test.step(path, async () => {
          const own = gated.filter((award) => award.needs === path);
          expect(own.length, `powers of ${path}`).toBeGreaterThan(0);
          const mine = new Set(own.map((award) => award.ref));
          const others = gated.filter((award) => award.needs !== path && !mine.has(award.ref) && !common.has(award.ref)).map((award) => String(award.ref));
          const hero = await character(ledger, `${path} ${tag}`);
          const sheet = await openSheet(judge, hero.uuid);
          const holds = async (/** @type {number} */ level) => {
            const due = own.filter((award) => (award.atLevel ?? 1) <= level).map((award) => String(award.ref));
            const not = [...others, ...own.filter((award) => (award.atLevel ?? 1) > level).map((award) => String(award.ref))];
            await expect.poll(async () => {
              const has = new Set(await held(judge, hero.uuid));
              return { missing: due.filter((ref) => !has.has(ref)), extra: not.filter((ref) => has.has(ref)) };
            }, { message: `level ${level}` }).toEqual({ missing: [], extra: [] });
          };
          await climb(sheet, cls, 1, [path]);
          await holds(1);
          let at = 1;
          let looked = false;
          for (const level of [...new Set(own.map((award) => award.atLevel ?? 1))].filter((one) => one > 1).sort((a, b) => a - b)) {
            if (!looked) {
              looked = true;
              if (level - 1 > at) await climb(sheet, cls, level - 1);
              await tab(sheet, "class");
              const listed = shownPage(sheet).locator(PART.rowName);
              for (const award of own.filter((one) => one.atLevel === level)) await expect(listed.getByText(names.get(String(award.ref)) ?? "", { exact: true })).toHaveCount(1);
              for (const ref of others) await expect(listed.getByText(names.get(ref) ?? ref, { exact: true })).toHaveCount(0);
            }
            await climb(sheet, cls, level);
            at = level;
            await companionsNamed({ judge, ledger }, sheet, own.filter((award) => award.atLevel === level).map((award) => String(award.ref)), tag);
            await holds(level);
          }
          await shut(sheet);
        });
      }
    });
}

/** A character's prepared Constitution. */
const constitution = async (/** @type {Page} */ judge, /** @type {string} */ uuid) => Number(await worked(judge, uuid, "system.scores.con.value"));

test("a warlock picks a weakness again at a later rung: Enervated lowers Constitution by as much each time, and Sleepless twice raises its throw @corpus",
  { annotation: { type: "replaces", description: "hand check: warlock weaknesses: pick Enervated twice, Constitution falls each time; Sleepless twice raises its target" } }, async ({ judge, ledger }) => {
    const warlock = await importedClass(judge, "def.class.warlock");
    const weaknesses = ["def.drawback.enervated", "def.drawback.sleepless"];
    await named(judge, weaknesses);
    const levels = warlock.awards.filter((award) => award.choice?.refs?.includes("def.drawback.enervated")).map((award) => award.atLevel ?? 1).sort((a, b) => a - b);
    expect(levels[0]).toBe(1);
    const second = levels[1] ?? blocked("needs import: the warlock's later weakness rungs");
    const path = warlock.awards.find((award) => award.needs)?.needs ?? blocked("needs import: the warlock's paths");
    const tag = tagOf();
    const twice = async (/** @type {string} */ weakness, /** @type {(sheet: Locator, uuid: string) => Promise<number>} */ read) => {
      const hero = await character(ledger, `${weakness} ${tag}`);
      const sheet = await openSheet(judge, hero.uuid);
      const copies = async () => (await held(judge, hero.uuid)).filter((ref) => ref === weakness).length;
      const bare = await constitution(judge, hero.uuid);
      await climb(sheet, warlock, 1, [path, weakness]);
      await expect.poll(copies).toBe(1);
      const once = await read(sheet, hero.uuid);
      await climb(sheet, warlock, second, [weakness]);
      await expect.poll(copies).toBe(2);
      const again = await read(sheet, hero.uuid);
      await shut(sheet);
      return { bare, once, again };
    };

    const enervated = await twice("def.drawback.enervated", (_sheet, uuid) => constitution(judge, uuid));
    expect(enervated.once, "Constitution after the first").toBeLessThan(enervated.bare);
    expect(enervated.once - enervated.again, "as much again").toBe(enervated.bare - enervated.once);

    const sleepless = await twice("def.drawback.sleepless", async (sheet) => {
      await tab(sheet, "rolls");
      await drawnOut(sheet);
      const figure = sheet.locator(`${PART.row}[data-roll$=":awake"] ${PART.rowValue}`).first();
      return Number.parseInt(await figure.innerText(), 10);
    });
    expect(sleepless.again, "the throw's figure").toBeGreaterThan(sleepless.once);
  });

test("on the class sheet an award's condition, a pick's May be picked again and its source save and read back",
  { annotation: { type: "replaces", description: "hand check: Awards tab: each award has a select; change one, save, reopen; May be picked again saves; a pick source offers Any Class Proficiencies" } }, async ({ judge, ledger }) => {
    const tag = tagOf();
    const refs = [];
    for (const name of ["Reed fork", "Eel fork", "Reed gift"]) {
      const { uuid } = await ledger.create("Item", { name: `${name} ${tag}`, type: "ability" });
      refs.push(`uuid:${uuid}`);
    }
    const [left, right, gift] = refs;
    const cls = await ledger.create("Item", { name: `Fork class ${tag}`, type: "acks-extras.class", system: {
      key: `fork${tag}`,
      levels: [1, 2].map((level) => ({ level, xp: (level - 1) * 100, title: "", hd: "1d4" })),
      awards: [{ atLevel: 1, kind: "choice", choice: { from: "custom", refs: [left, right], count: 1, label: "Fork" } }, { atLevel: 2, kind: "fixed", ref: gift }],
    } });
    const sheet = await openSheet(judge, cls.uuid);
    await tab(sheet, "awards");
    const needs = sheet.locator('select[name="system.awards.1.needs"]');
    await expect(needs).toHaveValue("");
    await expect(needs.locator('option[value=""]')).toHaveText(label("ACKS-CLASSES.sheet.awardRow.needsNone"));
    await needs.selectOption(String(right));
    await stored(judge, cls.uuid, "system.awards.1.needs").toBe(right);

    await tab(sheet, "offers");
    await sheet.locator('input[name="system.awards.0.choice.repeats"]').check();
    await stored(judge, cls.uuid, "system.awards.0.choice.repeats").toBe(true);
    const source = sheet.locator(PART.pickSource);
    await expect(source.locator('option[value="anyClass"]')).toHaveText(label("ACKS-LIB.enum.choiceSource.anyClass"));
    await shut(sheet);

    const again = await openSheet(judge, cls.uuid);
    await tab(again, "awards");
    await expect(again.locator('select[name="system.awards.1.needs"]')).toHaveValue(String(right));
    await tab(again, "offers");
    await expect(again.locator('input[name="system.awards.0.choice.repeats"]')).toBeChecked();
    await source.selectOption("anyClass");
    await stored(judge, cls.uuid, "system.awards.0.choice").toMatchObject({ from: "anyClass" });
  });
