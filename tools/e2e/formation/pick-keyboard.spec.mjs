// @ts-check
/**
 * The sockets of the party sheet, a troop's roster and a weapon set, filled with
 * the keyboard alone: the list opens on Enter, the arrows pick, Enter takes,
 * and the focus is back on the list button.
 */
import { test, live, play, reach } from "../fixtures.mjs";

live(import.meta.url);

const {
  byKeyboard, editing, openSheet, party, person, shut, tab, tagOf, weapon,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: sockets by keyboard" } };

test("the party sheet, a troop's roster and a weapon set are filled by keyboard, and the focus comes back", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const people = [await person(ledger, `Reed lantern ${tag}`), await person(ledger, `Reed second ${tag}`)];
  const [first, second] = people;
  if (!first || !second) return;
  await test.step("the party's light bearer", async () => {
    const { sheet } = await party(judge, ledger, `Reed keys ${tag}`, people);
    await tab(sheet, "kit");
    await byKeyboard(judge, sheet, '[data-pick="lightBearer"]', second.name);
    await shut(sheet);
  });
  await test.step("a troop's employer", async () => {
    const troop = await ledger.create("Actor", { name: `Reed troop ${tag}`, type: "acks-extras.group" });
    const sheet = await openSheet(judge, troop.uuid);
    await reach(sheet, '[name="system.unit.employerUuid"]');
    await byKeyboard(judge, sheet, '[name="system.unit.employerUuid"]', first.name);
  });
  await test.step("a weapon set", async () => {
    const blade = await weapon(ledger, first, `Reed blade ${tag}`, "1d6");
    const sheet = await openSheet(judge, first.uuid);
    await editing(sheet);
    await tab(sheet, "equipment");
    await byKeyboard(judge, sheet, '[data-weapon-set-slot][data-slot="main"]', blade.name);
  });
});
