// @ts-check
/**
 * Spells held by two members of one party: the warning a day's travel gives for
 * each, the one frame on the party's token, and what a player's seat is shown.
 */
import { test, expect, live, play } from "../fixtures.mjs";

live(import.meta.url);

const {
  FRIENDLY, OBSERVER, OWNER, field, glyphParts, label, openSheet, party, person, picture, playerIds, tab, tagOf, visit,
} = play;
const NEW = { annotation: { type: "replaces", description: "hand checks: held spell on both seats" } };

/** @type {(key: string, data?: Record<string, unknown>) => string} */
const H = (key, data) => label(`ACKS-FORMATION.held.${key}`, data);
const GLYPH = "acks-extras-held-glyph";

test("two members holding spells are each warned of on a day's travel, on one framed token, and a player with a member there is shown both", NEW, async ({ judge, player, ledger }, info) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const own = { ownership: { default: OBSERVER, [ids.player]: OWNER } };
  const people = [await person(ledger, `Reed holder ${tag}`, {}, own), await person(ledger, `Reed keeper ${tag}`, {}, { ownership: { default: OBSERVER } })];
  const made = await party(judge, ledger, `Reed holders ${tag}`, people);
  const { scene, tokens: [token] } = await field(judge, ledger, `Reed heath ${tag}`, [{ actor: made, column: 5, side: FRIENDLY }]);
  const spells = people.map(({ name }) => `Moss veil of ${name}`);
  for (const [at, one] of people.entries()) await ledger.create("ActiveEffect", { name: spells[at], statuses: ["concentrating"] }, { parent: one.uuid });
  await expect.poll(() => glyphParts(judge, token?.id ?? "", GLYPH)).toBeGreaterThan(0);

  const sheet = await openSheet(judge, made.uuid);
  await sheet.locator('select[name="travel.mode"]').selectOption("journey");
  await tab(sheet, "order");
  for (const [at, { name }] of people.entries()) await expect(sheet.getByText(H("warn.journey", { name, spells: spells[at] })).first()).toBeVisible();

  await visit(player, scene.id);
  await expect.poll(() => glyphParts(player, token?.id ?? "", GLYPH)).toBeGreaterThan(0);
  const theirs = await openSheet(player, made.uuid);
  const figure = theirs.getByRole("button", { name: new RegExp(`^${label("ACKS-FORMATION.frame.figure.held")}`, "u") });
  await expect(figure).toBeVisible();
  await tab(theirs, "order");
  for (const { name } of people) await expect(theirs.getByRole("paragraph").filter({ hasText: name }).first()).toBeVisible();

  await picture(info, "held-spell-token", judge.locator("body"));
  await picture(info, "held-spell-player", theirs);
});
