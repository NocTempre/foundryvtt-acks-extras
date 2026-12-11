/**
 * A weapon is a stack, and equipping takes one from it, pressed on the
 * character sheet's own control. A row of three equipped leaves the handled row
 * drawn holding one and a resting row holding two; put away, the two fold back
 * into the one row of three. The same press and put-away made by a Player who
 * owns the character, on the Player seat, and by a seat that does not own it
 * (no control). The same equip pressed on a Judge's seat and a Player's at once
 * leaves one drawn copy, two rows in all, and no error on either seat.
 *
 * Every write is read stored on the Judge's seat, as the character's embedded
 * rows. The item sheet's Quantity field and a container's Contents count are
 * `item-sheet.spec.mjs`'s ("a stack's count is one value in the Record field
 * and the band, locked until the pencil, stored whole" and "a container's
 * Contents tab counts a stack above one and a coin always"), and are not
 * repeated here.
 */
import { test, expect, live, label, openSheet, shut, tab, stored, playerIds, person, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const replaces = { annotation: { type: "replaces", description: "equipment-weapon-stacks" } };
const ACTION = "ACKS-EQUIPMENT.action.";
const OBSERVER = 2;

/** A character owned as `ownership` says (by the Player, where none is given), holding one resting row of three of an invented weapon. */
async function stackOfThree(judge, ledger, ownership = null) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const { actor } = await person(ledger, `Stack holder ${tag}`, { owners: ownership ?? { [ids.player]: OWNER } });
  const blade = await ledger.create("Item", { name: `Stack blade ${tag}`, type: "weapon", system: { quantity: 3, equipped: false, damage: { base: { formula: "1d6" } } } }, { parent: actor.uuid });
  return { actor, blade };
}

/** The sheet's draw / sheathe control on a weapon's row. */
const control = (sheet, blade) => sheet.locator(`[data-item-id="${blade.id}"] [data-action="toggleEquip"]`).first();

/** What a weapon row is stored as: its id (any, where it is not the handled one), count and equipped mark. */
const rowOf = (id, quantity, equipped) => expect.objectContaining({ _id: id, system: expect.objectContaining({ quantity, equipped }) });

/** The character's embedded rows as the Judge's world stores them: exactly `want`, in any order. */
async function expectRows(judge, actor, ...want) {
  await stored(judge, actor.uuid, "items").toHaveLength(want.length);
  await stored(judge, actor.uuid, "items").toEqual(expect.arrayContaining(want));
}

/** Press the control of a row of three, and the same control again, on `page`'s open sheet, reading each result stored on the Judge's seat. */
async function equipAndPutAway(judge, page, { actor, blade }) {
  const sheet = await openSheet(page, actor.uuid);
  await tab(sheet, "equipment");
  const press = control(sheet, blade);
  // The row of three offers to take one and says what the stack keeps.
  await expect(press).toHaveAttribute("data-tooltip", label(`${ACTION}drawOne`, { rest: 2 }));
  await press.click();
  await expectRows(judge, actor, rowOf(blade.id, 1, true), rowOf(expect.any(String), 2, false));
  await expect(press).toHaveAttribute("data-tooltip", label(`${ACTION}sheathe`));

  // Put away, the rows fold into the one that was handled.
  await press.click();
  await expectRows(judge, actor, rowOf(blade.id, 3, false));
  await expect(press).toHaveAttribute("data-tooltip", label(`${ACTION}drawOne`, { rest: 2 }));
  await shut(sheet);
}

test("equipping a row of three from the sheet draws one beside a resting two, and putting it away folds them into three", replaces, async ({ judge, ledger }) => {
  await equipAndPutAway(judge, judge, await stackOfThree(judge, ledger));
});

test("the same equip and put-away by the Player who owns the character, and a seat that does not own it has no control", replaces, async ({ judge, player, ledger }) => {
  await equipAndPutAway(judge, player, await stackOfThree(judge, ledger));

  // A Player with Observer standing sees the row and is offered no control on it.
  const ids = await playerIds(judge);
  const held = await stackOfThree(judge, ledger, { [ids.player]: OBSERVER });
  const sheet = await openSheet(player, held.actor.uuid);
  await tab(sheet, "equipment");
  await expect(sheet.locator(`[data-item-id="${held.blade.id}"]`).first()).toBeVisible();
  await expect(control(sheet, held.blade)).toHaveCount(0);
  await shut(sheet);
  await expectRows(judge, held.actor, rowOf(held.blade.id, 3, false));
});

test("the same equip pressed on both seats at once leaves one drawn copy and no error on either seat", replaces, async ({ judge, player, ledger }) => {
  const held = await stackOfThree(judge, ledger);
  const sheets = [await openSheet(judge, held.actor.uuid), await openSheet(player, held.actor.uuid)];
  for (const sheet of sheets) await tab(sheet, "equipment");
  const presses = sheets.map((sheet) => control(sheet, held.blade));
  for (const press of presses) await expect(press).toHaveAttribute("data-tooltip", label(`${ACTION}drawOne`, { rest: 2 }));
  // The two presses are dispatched together, with no actionability wait between them, so neither seat reads the other's write first.
  await Promise.all(presses.map((press) => press.dispatchEvent("click")));

  await expectRows(judge, held.actor, rowOf(held.blade.id, 1, true), rowOf(expect.any(String), 2, false));
  // Both seats draw the same result, and neither is shown a notice.
  for (const press of presses) await expect(press).toHaveAttribute("data-tooltip", label(`${ACTION}sheathe`));
  for (const page of [judge, player]) await expect(page.locator("#notifications li[data-id]")).toHaveCount(0);
  for (const sheet of sheets) await shut(sheet);
});
