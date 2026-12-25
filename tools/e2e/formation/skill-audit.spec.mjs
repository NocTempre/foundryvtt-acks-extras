/**
 * The party sheet's Skills tab, the Skill audit window it opens, and the Skill
 * tab an ability's sheet grows once it is bound to a party roll. A party stands
 * of characters holding invented ability items, each with a stored target of
 * the test's own. The tab draws what every party check resolves to (the figure,
 * its source and the tooltip that says where it came from), and the window each
 * member's level, each ability's Sheet target and Used-for select; a bound ability
 * resolves and its sheet's Skill tab shows the same options and figures; a
 * ruling's press and a select change keep keyboard focus across the redraw; the
 * window draws again for a member's ability item and a member who joins, one
 * window to each party; a select is live for the ability's owner alone. What the
 * world's import supplies (an imported skill's table row and the page its copy
 * on a member cites) is read off the surface. Every document is the test's and is
 * swept at its end.
 */
import { test, expect, live, blocked, label, openSheet, opens, resizes, shut, sidebarTab, stored, tab, playerIds, tagOf, OWNER, tipWords } from "../fixtures.mjs";

live(import.meta.url);

const replaces = { annotation: { type: "replaces", description: "test-skill-audit-window" } };
const OBSERVER = 2;
/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{id: string, uuid: string, name: string}} Made a document the ledger made */
/** @typedef {{create: (kind: string, data: object, options?: object) => Promise<Made>}} Ledger */
/** @typedef {{judge: Page, judge2: Page, player: Page, ledger: Ledger}} Seats */
const A = (/** @type {string} */ key, /** @type {object|undefined} */ data) => label(`ACKS-FORMATION.audit.${key}`, data);
/** The Used-for flags in the order the window lists them, after "by name". */
const FLAGS = ["listen", "search", "bash", "trapbreak", "track", "mapping"];
const FLAG_LABELS = [A("flagNone"), ...FLAGS.map((key) => A(`flag.${key}`))];
/** The target the test gives an ability item: a figure of its own. */
const figureOf = () => 12 + Math.floor(Math.random() * 6);

/**
 * A character holding ability items, `held` as `[name, rollTarget]` pairs, each a throw rolled high against its target (the
 * system makes a new ability a plain result roll, which is no throw); `ownership` is the actor's own where a test needs one.
 * @param {Ledger} ledger
 * @param {string} name
 * @param {{level?: number, ownership?: object, held?: [string, number][]}} [options]
 * @returns {Promise<{actor: Made, items: Made[]}>}
 */
async function hero(ledger, name, { level = 1, ownership, held = [] } = {}) {
  const actor = await ledger.create("Actor", { name, type: "character", system: { details: { level } }, ...(ownership ? { ownership } : {}) });
  const items = [];
  for (const [title, target] of held) items.push(await ledger.create("Item", { name: title, type: "ability", system: { rollTarget: target, rollType: "above" } }, { parent: actor.uuid }));
  return { actor, items };
}

/**
 * A party whose members are dragged onto its sheet from the Judge's Actors tab, as a Judge builds one.
 * @param {Page} judge
 * @param {Ledger} ledger
 * @param {string} tag
 * @param {Made[]} members
 */
async function party(judge, ledger, tag, members) {
  const group = await ledger.create("Actor", { name: `Audit party ${tag}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
  const sheet = await openSheet(judge, group.uuid);
  const directory = await sidebarTab(judge, "actors");
  for (const member of members) {
    await directory.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
    await tab(sheet, "order");
    await expect(sheet.getByText(member.name).filter({ visible: true }).first()).toBeVisible();
  }
  return { group, sheet };
}

/**
 * The audit window the Skills tab's button opens on a seat. The sheet is left on that tab.
 * @param {Locator} sheet
 */
async function audit(sheet) {
  await tab(sheet, "skills");
  return opens(sheet.locator('[data-action="openSkillAudit"]'));
}

/** The Used-for select of the ability named `name`, in the audit window or on the ability's Skill tab. */
const usedFor = (where, name) => where.getByRole("combobox", { name: A("usedForLabel", { name }), exact: true });

/** The audit's ruling row of an ability item. */
const rulingRow = (win, item) => win.locator(`tr[data-item-uuid="${item.uuid}"]`);

/** The tooltip the audit and the Skill tab give a resolved figure. */
const tipOf = (target, source) => tipWords(A("checkTip", { target, source }));

/** Close windows newest first: an overlapped window's control cannot be pressed. */
async function shutAll(...wins) {
  for (const win of wins.reverse()) await shut(win);
}

test("the window opens from the party sheet and draws each member's level, Sheet target and Used-for select", replaces, async (/** @type {Seats} */ { judge, ledger }) => {
  const tag = tagOf();
  const figure = figureOf();
  const level = 2 + Math.floor(Math.random() * 6);
  const lead = await hero(ledger, `Audit lead ${tag}`, { level, held: [[`Craft ${tag}`, figure], [`Hobby ${tag}`, 0]] });
  const [craft, hobby] = lead.items;
  const { sheet } = await party(judge, ledger, tag, [lead.actor]);
  const win = await audit(sheet);

  await expect(win.getByRole("heading", { name: A("title") })).toBeVisible();
  await resizes(win);
  await expect(win.getByText(A("levelTag", { level }), { exact: true })).toBeVisible();

  // A throw nobody in the party can make says so, and offers no press.
  const nobody = sheet.locator('[data-tab="skills"] tbody tr').filter({ hasText: label("ACKS-FORMATION.skillsTab.nobody") });
  await expect(nobody.first()).toBeVisible();
  await expect(nobody.first().getByRole("button")).toHaveCount(0);
  // The ability with a target of its own is a row; the one without is not.
  await expect(sheet.getByRole("button", { name: label("ACKS-FORMATION.skillsTab.one", { throw: craft.name, name: lead.actor.name, target: `${figure}+` }), exact: true })).toBeVisible();
  await expect(sheet.locator('[data-tab="skills"]').getByText(hobby.name)).toHaveCount(0);

  // The Sheet target is the stored target, or nothing for a zero; with no import behind it the tooltip names the sheet.
  const row = (item) => win.getByRole("row").filter({ has: judge.getByRole("combobox", { name: A("usedForLabel", { name: item.name }), exact: true }) });
  const sheetTarget = row(craft).locator("td[data-tooltip-text]");
  await expect(sheetTarget).toHaveText(`${figure}+`);
  await expect(sheetTarget).toHaveAttribute("data-tooltip-text", A("sheetTargetTip"));
  const blank = row(hobby).locator("td[data-tooltip-text]");
  await expect(blank).toHaveText("");
  await expect(blank).toHaveAttribute("data-tooltip-text", A("sheetTargetTip"));
  await expect(win.getByText(/\b0\+/u)).toHaveCount(0);

  // Each select is named for its item, lists the flags by name and starts unbound, live for a Judge.
  for (const item of [craft, hobby]) {
    await expect(usedFor(win, item.name)).toBeEnabled();
    await expect(usedFor(win, item.name)).toHaveValue("");
    await expect(usedFor(win, item.name).getByRole("option")).toHaveText(FLAG_LABELS);
  }
  // A tooltip is core's, never a title attribute.
  await expect(win.locator(":scope > section [title]")).toHaveCount(0);
  await shutAll(win);
});

test("binding an ability through its Used-for select resolves it, and its Skill tab names the same options, figures and fields", replaces, async (/** @type {Seats} */ { judge, ledger }) => {
  const tag = tagOf();
  const figure = figureOf();
  const bonus = 1 + Math.floor(Math.random() * 3);
  const odd = `Odd "name" <b> ${tag}`;
  const lead = await hero(ledger, `Audit lead ${tag}`, { level: 3, held: [[`Craft ${tag}`, figure], [odd, figure]] });
  const [craft, quirky] = lead.items;
  const { sheet } = await party(judge, ledger, tag, [lead.actor]);
  const win = await audit(sheet);
  const cells = (target, source) => sheet.locator(`[data-tab="skills"] button[data-tooltip-text^="${tipOf(target, source)}"]`);
  const select = usedFor(win, craft.name);

  await expect(cells(`${figure}+`, craft.name)).toHaveCount(0);
  // The press: the select keeps keyboard focus through the redraw its write causes.
  await select.focus();
  await select.selectOption("search");
  await stored(judge, craft.uuid, "flags.acks-extras.checkKey").toBe("search");
  // Binding an item makes it a skill, which turns its Skill tab on.
  await stored(judge, craft.uuid, "flags.acks-extras.isSkill").toBe(true);
  // The search binding fills both search columns, each with the target and where it came from.
  await expect(cells(`${figure}+`, craft.name)).toHaveCount(2);
  await expect(cells(`${figure}+`, craft.name).first()).toContainText(`${figure}+`);
  await expect(select).toHaveValue("search");
  await expect(select).toBeFocused();
  const ruling = rulingRow(win, craft);
  await expect(ruling.getByText(A("autoOn"))).toBeVisible();
  const chip = ruling.getByText(label("ACKS-FORMATION.rolls.searchHasty"), { exact: true });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("data-tooltip", A("route.binding"));

  // The ability's Skill tab lists the options as the window does, shows the binding and the live resolution, and takes the Throw bonus.
  const held = await openSheet(judge, craft.uuid);
  await tab(held, "afmskill");
  await expect(usedFor(held, craft.name)).toHaveValue("search");
  await expect(usedFor(held, craft.name).getByRole("option")).toHaveText(FLAG_LABELS);
  const resolution = (target, source) => held.locator(`li[data-tooltip-text="${tipOf(target, source)}"]`);
  await expect(resolution(`${figure}+`, craft.name)).toHaveCount(2);
  const bonusBox = held.getByRole("spinbutton", { name: A("throwBonus"), exact: true });
  await bonusBox.hover();
  await expect(judge.getByRole("tooltip")).toContainText(A("throwBonusHint"));
  await bonusBox.fill(String(bonus));
  await bonusBox.press("Tab");
  await stored(judge, craft.uuid, "flags.acks-extras.targetMod").toBe(bonus);
  const part = label("ACKS-FORMATION.rolls.partThrowBonus");
  const lowered = `${figure - bonus}+`;
  const named = `${craft.name} [+${bonus}]`;
  const source = `${named}; +${bonus} ${part}`;
  await expect(resolution(lowered, source)).toHaveCount(2);
  await expect(resolution(lowered, source).first()).toContainText(`: ${lowered} (${source})`);
  // The Skills tab beneath draws the lowered figure with the same source.
  await expect(cells(lowered, source)).toHaveCount(2);
  await expect(held.locator('[data-tab="afmskill"] [title]')).toHaveCount(0);

  // A name with a quote and a tag is escaped into the select's name and drawn as text.
  const quirkySelect = usedFor(win, odd);
  await expect(quirkySelect).toBeVisible();
  await quirkySelect.selectOption("track");
  await stored(judge, quirky.uuid, "flags.acks-extras.checkKey").toBe("track");
  const strange = await openSheet(judge, quirky.uuid);
  await tab(strange, "afmskill");
  await expect(usedFor(strange, odd)).toHaveValue("track");
  await expect(strange.locator('[data-tab="afmskill"] b')).toHaveCount(0);
  await shutAll(win, held, strange);
});

test("a ruling's toggle keeps keyboard focus on its own row across the redraw", replaces, async (/** @type {Seats} */ { judge, ledger }) => {
  const tag = tagOf();
  const lead = await hero(ledger, `Audit lead ${tag}`, { level: 1, held: [[`Craft ${tag}`, figureOf()], [`Hobby ${tag}`, figureOf()]] });
  const [craft, hobby] = lead.items;
  const { sheet } = await party(judge, ledger, tag, [lead.actor]);
  const win = await audit(sheet);
  // Every row's toggle shares one control identity; focus must come back to the second row's, not the first's.
  const second = rulingRow(win, hobby);
  const toggle = (state) => second.getByRole("button", { name: state, exact: true });

  await toggle(A("autoOff")).focus();
  await expect(toggle(A("autoOff"))).toBeFocused();
  await judge.keyboard.press("Enter");
  await expect(toggle(A("forcedOff"))).toBeVisible();
  await expect(toggle(A("forcedOff"))).toBeFocused();
  await judge.keyboard.press("Enter");
  await expect(toggle(A("forcedOn"))).toBeVisible();
  await expect(toggle(A("forcedOn"))).toBeFocused();
  // The third press cycles the ruling back to automatic, so the world keeps none of this test's.
  await toggle(A("forcedOn")).click();
  await expect(toggle(A("autoOff"))).toBeVisible();
  await expect(toggle(A("autoOff"))).toBeFocused();
  await expect(rulingRow(win, craft).getByRole("button", { name: A("autoOff"), exact: true })).toBeVisible();
  await shutAll(win);
});

test("an open audit draws again for its own party's ability items and roster, one window to each party", replaces, async (/** @type {Seats} */ { judge, judge2, ledger }) => {
  const tag = tagOf();
  const first = await hero(ledger, `Audit first ${tag}`);
  const second = await hero(ledger, `Audit second ${tag}`);
  const joiner = await hero(ledger, `Audit joiner ${tag}`);
  const alpha = await party(judge, ledger, `${tag} alpha`, [first.actor]);
  const winA = await audit(alpha.sheet);
  const beta = await party(judge, ledger, `${tag} beta`, [second.actor]);
  const winB = await audit(beta.sheet);
  // Two audits stand side by side: each party's has an id of its own.
  await expect(winA).toBeVisible();
  await expect(winB).toBeVisible();
  expect(await winA.getAttribute("id")).not.toBe(await winB.getAttribute("id"));

  // An ability item created on a member shows in its party's window, and goes from it when deleted.
  const added = await ledger.create("Item", { name: `Audit added ${tag}`, type: "ability" }, { parent: first.actor.uuid });
  await expect(winA.getByText(added.name).first()).toBeVisible();
  await expect(winB.getByText(added.name)).toHaveCount(0);
  const other = await ledger.create("Item", { name: `Audit other ${tag}`, type: "ability" }, { parent: second.actor.uuid });
  await expect(winB.getByText(other.name).first()).toBeVisible();
  await expect(winA.getByText(other.name)).toHaveCount(0);
  expect((await ledger.sweepTracked({ only: [added.uuid] })).failed).toEqual([]);
  await expect(winA.getByText(added.name)).toHaveCount(0);

  // A member joining the first party, dragged onto its sheet on the other Judge's seat, shows in its window alone.
  const remote = await openSheet(judge2, alpha.group.uuid);
  await (await sidebarTab(judge2, "actors")).locator(`[data-entry-id="${joiner.actor.id}"]`).dragTo(remote);
  await expect(winA.getByText(joiner.actor.name).first()).toBeVisible();
  await expect(winB.getByText(joiner.actor.name)).toHaveCount(0);
  await shut(remote);
  await shutAll(winA, beta.sheet, winB);
});

test("a Used-for select is live for the ability's owner alone, on the window and on the Skill tab", replaces, async (/** @type {Seats} */ { judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const mine = await hero(ledger, `Audit mine ${tag}`, { ownership: { default: OBSERVER, [ids.player]: OWNER }, held: [[`Craft mine ${tag}`, figureOf()]] });
  const theirs = await hero(ledger, `Audit theirs ${tag}`, { ownership: { default: OBSERVER }, held: [[`Craft theirs ${tag}`, figureOf()]] });
  const [own] = mine.items;
  const [foreign] = theirs.items;
  const { group, sheet } = await party(judge, ledger, tag, [mine.actor, theirs.actor]);

  // The Judge's seat may bind either; binding the other's makes it a skill, which the player's seat then sees as a Skill tab.
  const jwin = await audit(sheet);
  await expect(usedFor(jwin, own.name)).toBeEnabled();
  await expect(usedFor(jwin, foreign.name)).toBeEnabled();
  await usedFor(jwin, foreign.name).selectOption("track");
  await stored(judge, foreign.uuid, "flags.acks-extras.checkKey").toBe("track");

  // The player's seat owns one member: it opens the window, and its select is live for its own ability only.
  const psheet = await openSheet(player, group.uuid);
  const pwin = await audit(psheet);
  await expect(usedFor(pwin, own.name)).toBeEnabled();
  await expect(usedFor(pwin, foreign.name)).toBeDisabled();
  await usedFor(pwin, own.name).selectOption("search");
  await stored(judge, own.uuid, "flags.acks-extras.checkKey").toBe("search");

  // The Skill tab of each: editable on the player's own ability, read-only on the other's.
  const ownSheet = await openSheet(player, own.uuid);
  await tab(ownSheet, "afmskill");
  await expect(usedFor(ownSheet, own.name)).toBeEnabled();
  await expect(ownSheet.getByRole("spinbutton", { name: A("throwBonus"), exact: true })).toBeEnabled();
  const foreignSheet = await openSheet(player, foreign.uuid);
  await tab(foreignSheet, "afmskill");
  await expect(usedFor(foreignSheet, foreign.name)).toBeDisabled();
  await expect(foreignSheet.getByRole("spinbutton", { name: A("throwBonus"), exact: true })).toBeDisabled();
  await shutAll(psheet, pwin, ownSheet, foreignSheet);
  await shutAll(jwin);
});

test("an imported skill's table row names its page, and a member's copy of it cites its own page @corpus", replaces, async (/** @type {Seats} */ { judge, ledger }) => {
  const tag = tagOf();
  const lead = await hero(ledger, `Audit lead ${tag}`, { level: 3 });
  const { sheet } = await party(judge, ledger, tag, [lead.actor]);
  const win = await audit(sheet);
  await expect(win.getByText(A("table"))).toBeVisible();

  // The progression table is read from the world's skills: each row is a skill's name and its rungs, hovering its page.
  const rows = win.locator("tr[data-pages]");
  await rows.first().waitFor({ timeout: 60_000 }).catch(() => null);
  if ((await rows.count()) === 0) blocked("needs import: the skills the progression table reads");
  const [name, rungs] = (await rows.first().getByRole("cell").allTextContents()).map((text) => text.trim());
  expect(await rows.first().getAttribute("data-pages"), "the row names its page").toMatch(/\S/u);
  expect(rungs).not.toMatch(/null|undefined/u);
  await expect(win).not.toContainText("def.skill");

  // A copy of the skill, dragged from a world pack the import wrote onto the member's sheet, shows in the window with its Sheet target hovering the copy's own page, not the sheet's.
  const { packWin, entry } = await inWorldPack(judge, name);
  const holder = await openSheet(judge, lead.actor.uuid);
  await entry.dragTo(holder);
  const row = win.getByRole("row").filter({ has: judge.getByRole("combobox", { name: A("usedForLabel", { name }), exact: true }) });
  const target = row.locator("td:is([data-tooltip-text], [data-pages])");
  await expect(target).toHaveAttribute("data-pages", /\S/u);
  await expect(target).not.toHaveAttribute("data-tooltip-text", A("sheetTargetTip"));
  await shutAll(win, holder, packWin);
});

/**
 * The entry named `name` in the world's packs, found as a Judge finds it: the Compendium Packs tab, each world pack
 * unfolded to and opened in turn, and searched by the name. Answers the pack's window, left open, and the entry. Blocks
 * where no world pack holds it.
 */
async function inWorldPack(judge, name) {
  const directory = await sidebarTab(judge, "compendium");
  const ids = await Promise.all((await directory.locator('[data-pack^="world."]').all()).map((pack) => pack.getAttribute("data-pack")));
  for (const id of ids) {
    const pack = directory.locator(`[data-pack="${id}"]`);
    // Its folders, outermost first: each is unfolded only where what it holds next is hidden, so an open one stays open.
    const chain = await directory.locator("[data-folder-id]").filter({ has: judge.locator(`[data-pack="${id}"]`) }).all();
    const header = (folder) => folder.locator('> [data-action="toggleFolder"]');
    for (const [i, folder] of chain.entries()) {
      if (!(await (i + 1 < chain.length ? header(chain[i + 1]) : pack).isVisible())) await header(folder).click();
    }
    const packWin = await opens(pack.locator('[data-action="activateEntry"]'));
    // The whole name, never a part of it: an item whose name holds the skill's would be dragged in its place.
    const entry = packWin.locator("[data-entry-id]").filter({ has: judge.getByText(name, { exact: true }) });
    if (await entry.count()) {
      await packWin.getByRole("searchbox").fill(name);
      return { packWin, entry: entry.first() };
    }
    await shut(packWin);
  }
  blocked("needs import: the skill in a world pack");
}
