// @ts-check
/**
 * What a kind of map does to a party that walks on it: a map that declares
 * nothing keeps the party together and its clock still, while Turn and Rest
 * there still spend time, and the same map declared a dungeon counts the walk.
 */
import { test, expect, label, live, play, stored, storedSetting, tab, tagOf } from "../fixtures.mjs";

live(import.meta.url);

const { drag, field, party, person, worked } = play;
const NEW = { annotation: { type: "replaces", description: "none: a party kept together is new" } };
/** Far enough that a dungeon spends at least one turn on the way, whatever the party's speed. */
const FAR = [{ x: 2000, y: 500 }, { x: 300, y: 500 }, { x: 2000, y: 500 }];

test("walking on a map that is no dungeon takes no turn, Turn and Rest there do, and a dungeon counts the walk", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const walker = await person(ledger, `Reed walker ${tag}`);
  const made = await party(judge, ledger, `Reed column ${tag}`, [walker]);
  const { scene, tokens: [token] } = await field(judge, ledger, `Reed yard ${tag}`, [{ actor: made, column: 3 }]);
  if (!token) throw new Error("the party has no token");
  const mode = made.sheet.locator('select[name="travel.mode"]');
  await tab(made.sheet, "mode");
  await expect(mode).toHaveValue("together");

  const id = String(await worked(judge, made.uuid, "flags.acks-extras.formationId"));
  const clock = (/** @type {object} */ told) => storedSetting(judge, "acks-extras", "formations").toMatchObject({ [id]: { clock: told } });
  for (const to of FAR) await drag(judge, token.uuid, to);
  await clock({ turnsTotal: 0 });
  await made.sheet.locator('[data-action="advanceTurn"]:visible').first().click();
  await clock({ turnsTotal: 1, turnsSinceRest: 0 });
  await made.sheet.locator('[data-action="restTurn"]:visible').first().click();
  await clock({ turnsTotal: 2 });

  await judge.locator(`#scene-navigation [data-scene-id="${scene.id}"] button[data-system]`).click();
  await judge.locator("#context-menu li").filter({ hasText: label("ACKS-BATTLEMAP.system.delve") }).click();
  await stored(judge, scene.uuid, "flags.acks-extras.battlemap.mapSystem").toBe("delve");
  await expect(mode).toHaveValue("delve");
  for (const to of FAR) await drag(judge, token.uuid, to);
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [id]: { clock: expect.not.objectContaining({ turnsTotal: 2 }) } });
});
