/**
 * A chart row's verbs on a faction sheet's Org chart tab, pressed from the pen's form on a
 * card: Remove from chart takes the row off the chart and moves the rows beneath it up, with no
 * document deleted; Delete asks first, Cancel writes nothing, and what it takes (the row, the
 * rows beneath it, their groups, the linked officer where the tick is on) comes back by the same
 * ids from Undo, which the sheet holds in memory, so a Delete and its Undo run in one test on
 * one open sheet. A Player seat that owns the host is offered Remove and is not offered Delete
 * over groups it only observes; one that does not own the host is offered no verb. Every
 * name here is the test's own and every document is swept at its end. No client setting is
 * written: the warning's "Don't warn me again" is not pressed.
 */
import { test, expect, live, label, openSheet, tab, shut, stored, storedSetting, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "lib-row-verbs" } };

/** A chart row, its fields in the schema's order. */
const row = (key, parentKey, holderUuid, name) => ({ key, parentKey, label: name, holderUuid, kind: "", notes: "", hidden: false, gen: {} });

/**
 * A faction host whose chart is a warband row over two gang rows, each row holding a group of its
 * own, and a character who is the first gang's officer. The host's ownership is `host`, the groups'
 * is `groups`; the Judge sees all of it.
 */
async function build(judge, ledger, { host = {}, groups = { default: OBSERVER } } = {}) {
  const tag = tagOf();
  const make = (name, type, extra = {}) => ledger.create("Actor", { name: `Row verbs ${name} ${tag}`, type, ownership: groups, ...extra });
  const officer = await ledger.create("Actor", { name: `Row verbs officer ${tag}`, type: "character" });
  const warband = await make("warband", "acks-extras.group");
  const one = await make("gang one", "acks-extras.group", { system: { unit: { officerUuid: officer.uuid } } });
  const two = await make("gang two", "acks-extras.group");
  const names = { warband: `Row verbs warband ${tag}`, one: `Row verbs gang one ${tag}`, two: `Row verbs gang two ${tag}` };
  const units = [row("w", "", warband.uuid, names.warband), row("g1", "w", one.uuid, names.one), row("g2", "w", two.uuid, names.two)];
  const faction = await ledger.create("Actor", { name: `Row verbs host ${tag}`, type: "acks-extras.faction", system: { units }, ownership: host });
  return { faction, officer, warband, one, two, names, units, pairs: [[warband.uuid, names.warband], [one.uuid, names.one], [two.uuid, names.two], [officer.uuid, officer.name]] };
}

/** A seat's open faction sheet on its Org chart tab. */
async function chartOf(page, faction) {
  const sheet = await openSheet(page, faction.uuid);
  await tab(sheet, "orgChart");
  return sheet;
}

/** One card of the chart, which the line above it also names in a chip of its own. */
const card = (sheet, key) => sheet.locator(`li[role="treeitem"][data-key="${key}"]`);

/** A control of one card's own head and foot, never of the cards beneath it. */
const verb = (sheet, key, action) => sheet.locator(`li[data-key="${key}"] > div [data-action="${action}"]`);

/** The dialog a press opened, which `clean` fails the test for leaving. */
const asked = (page) => page.getByRole("dialog");

/** The seat's pen on the warband's card, pressed: its form's foot is then drawn. */
async function intoForm(sheet) {
  await verb(sheet, "w", "orgEdit").click();
  await expect(verb(sheet, "w", "orgRemove")).toBeVisible();
}

/** Each document of `pairs` is in the world under its name now, or gone (null) where its index is in `gone`. */
async function held(judge, pairs, gone = []) {
  for (const [at, [uuid, name]] of pairs.entries()) await stored(judge, uuid, "name").toBe(gone.includes(at) ? null : name);
}

test("Remove from chart takes one row off, the rows beneath move up, and nothing is deleted", replaces, async ({ judge, ledger }) => {
  const made = await build(judge, ledger);
  const sheet = await chartOf(judge, made.faction);
  await intoForm(sheet);
  await expect(verb(sheet, "w", "orgDelete")).toBeVisible();

  // Rows move, so it asks first, naming them; Remove says what the press does and the dialog holds the same press.
  await verb(sheet, "w", "orgRemove").click();
  await expect(asked(judge)).toHaveCount(1);
  await expect(asked(judge)).toContainText(made.names.one);
  await expect(asked(judge)).toContainText(made.names.two);
  await asked(judge).locator('[data-action="yes"]').click();

  await stored(judge, made.faction.uuid, "system.units").toMatchObject([{ key: "g1", parentKey: "" }, { key: "g2", parentKey: "" }]);
  await expect(card(sheet, "w")).toHaveCount(0);
  await expect(card(sheet, "g1")).toHaveCount(1);
  await expect(card(sheet, "g2")).toHaveCount(1);
  // The line above the chart names the rows that moved, and no Undo strip is drawn: nothing was deleted.
  await expect(sheet.locator('[data-action="orgDismissUnlisted"]')).toBeVisible();
  await expect(sheet.locator('[data-action="orgUndo"]')).toHaveCount(0);
  await held(judge, made.pairs);
  await shut(sheet);
});

test("Delete's warning, cancelled, writes nothing", replaces, async ({ judge, ledger }) => {
  const made = await build(judge, ledger);
  const sheet = await chartOf(judge, made.faction);
  await intoForm(sheet);

  await verb(sheet, "w", "orgDelete").click();
  await expect(asked(judge)).toHaveCount(1);
  // One tick, on, and it names the linked officer.
  await expect(asked(judge).locator('[name="linked"]')).toBeChecked();
  await expect(asked(judge)).toContainText(label("ACKS-LIB.org.delete.alsoDelete", { names: made.officer.name }));
  await asked(judge).locator('[data-action="cancel"]').click();
  await expect(asked(judge)).toHaveCount(0);

  await stored(judge, made.faction.uuid, "system.units").toEqual(made.units);
  await held(judge, made.pairs);
  await expect(sheet.locator('[data-action="orgUndo"]')).toHaveCount(0);
  await storedSetting(judge, "acks-extras", "warnBeforeDeletingRows").toBe(true);
  await storedSetting(judge, "acks-extras", "confirmRemoveRows").toBe(true);
  await shut(sheet);
});

test("Delete takes the row, its groups and the ticked officer, and Undo brings the same ids back", replaces, async ({ judge, ledger }) => {
  const made = await build(judge, ledger);
  const sheet = await chartOf(judge, made.faction);
  const back = async () => {
    await sheet.locator('[data-action="orgUndo"]').click();
    await stored(judge, made.faction.uuid, "system.units").toMatchObject([{ key: "w", parentKey: "" }, { key: "g1", parentKey: "w" }, { key: "g2", parentKey: "w" }]);
    await held(judge, made.pairs);
    await expect(sheet.locator('[data-action="orgUndo"]')).toHaveCount(0);
  };

  // The tick on: the officer goes with the groups.
  await intoForm(sheet);
  await verb(sheet, "w", "orgDelete").click();
  await expect(asked(judge)).toHaveCount(1);
  await asked(judge).locator('[name="linked"]').check();
  await asked(judge).locator('[data-action="delete"]').click();
  await stored(judge, made.faction.uuid, "system.units").toEqual([]);
  await held(judge, made.pairs, [0, 1, 2, 3]);
  await expect(sheet.locator('[data-action="orgUndo"]')).toBeVisible();
  await expect(sheet.locator('[data-action="orgDismissUndo"]')).toBeVisible();
  await back();
  // The officer the gang held resolves again, to the same actor.
  await stored(judge, made.one.uuid, "system.unit.officerUuid").toBe(made.officer.uuid);

  // The tick off: the officer stays, the groups still go.
  await intoForm(sheet);
  await verb(sheet, "w", "orgDelete").click();
  await expect(asked(judge)).toHaveCount(1);
  await asked(judge).locator('[name="linked"]').uncheck();
  await asked(judge).locator('[data-action="delete"]').click();
  await stored(judge, made.faction.uuid, "system.units").toEqual([]);
  await held(judge, made.pairs, [0, 1, 2]);
  await back();
  await shut(sheet);
});

test("a Player who owns the host is offered Remove and no Delete over groups it only observes", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const made = await build(judge, ledger, { host: { default: 0, [ids.player]: OWNER }, groups: { default: OBSERVER } });
  const sheet = await chartOf(player, made.faction);
  await verb(sheet, "w", "orgEdit").click();
  await expect(verb(sheet, "w", "orgRemove")).toBeVisible();
  await expect(verb(sheet, "w", "orgDelete")).toHaveCount(0);

  // The Player's own Remove writes the host's rows and deletes no actor.
  await verb(sheet, "w", "orgRemove").click();
  await expect(asked(player)).toHaveCount(1);
  await asked(player).locator('[data-action="yes"]').click();
  await stored(judge, made.faction.uuid, "system.units").toMatchObject([{ key: "g1", parentKey: "" }, { key: "g2", parentKey: "" }]);
  await held(judge, made.pairs);
  await shut(sheet);
});

test("a Player who only observes the host is offered no verb and writes nothing", replaces, async ({ judge, player, ledger }) => {
  const ids = await playerIds(judge);
  const made = await build(judge, ledger, { host: { default: 0, [ids.player]: OBSERVER }, groups: { default: OBSERVER } });
  const sheet = await chartOf(player, made.faction);
  await expect(card(sheet, "w")).toBeVisible();
  for (const action of ["orgEdit", "orgRemove", "orgDelete"]) await expect(verb(sheet, "w", action)).toHaveCount(0);
  await expect(sheet.locator('[data-action="orgUndo"]')).toHaveCount(0);
  await stored(judge, made.faction.uuid, "system.units").toEqual(made.units);
  await shut(sheet);
});
