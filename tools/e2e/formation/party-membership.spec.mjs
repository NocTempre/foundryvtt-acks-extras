/**
 * The player's party presses through the relay. A Player seat's presses on a
 * party reach the Judge's client and are written there: joining from the HUD
 * of its own token, bringing its own follower in from the Order tab's list and
 * taking it out, and leaving. What the seat may not do (bring in an actor that
 * is not its own, or one that stands in another party, or take out a member it
 * does not own) is shown as no control or as a press that writes nothing. Each
 * write is read back as the stored party on the Judge's seat. The scene, the
 * parties and every actor are the test's own and are swept at its end.
 */
import { test, expect, live, label, openSheet, tab, shut, sidebarTab, stored, storedSetting, actorRows, tokenPoint, viewScene, coreLabel, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const NONE = 0;
const OBSERVER = 2;
const replaces = { annotation: { type: "replaces", description: "formation-membership" } };
const M = (key, data) => label(`ACKS-FORMATION.membership.${key}`, data);

/** The stored party `fid` holds exactly these actors as members, in order. */
const roster = (judge, fid, ...actors) => storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { members: actors.map((actor) => ({ actorId: actor.id })) } });

/** The record id the world made for a party actor, once its create hook has made one. */
async function formationOf(judge, party) {
  let fid = null;
  await expect(async () => {
    const rows = await actorRows(judge, "acks-extras.party", ["flags.acks-extras.formationId"]);
    fid = rows.find((row) => row.uuid === party.uuid)?.at["flags.acks-extras.formationId"] ?? null;
    expect(fid).toBeTruthy();
  }).toPass();
  return fid;
}

/** The Judge drops each actor from the Actors directory onto the party's Order tab, then closes the sheet. */
async function enrol(judge, party, actors) {
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  for (const actor of actors) {
    await directory.locator(`[data-entry-id="${actor.id}"]`).dragTo(sheet);
    await expect(sheet.locator(`li[data-actor-id="${actor.id}"]`)).toBeVisible();
  }
  await shut(sheet);
}

/**
 * A party of the Judge's anchor alone, another party holding the player's
 * `taken`, and the player's lead and follower and a stranger nobody owns. A
 * scene with the party's token is built where `onScene`, and on it the
 * player's token of the lead where `withLead`.
 */
async function ground(judge, ledger, { onScene, withLead = false }) {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const theirs = { default: NONE, [ids.player]: OWNER };
  const person = (name, ownership) => ledger.create("Actor", { name: `${name} ${tag}`, type: "character", system: {}, ownership });
  const party = await ledger.create("Actor", { name: `Door party ${tag}`, type: "acks-extras.party", ownership: { default: NONE } });
  const rival = await ledger.create("Actor", { name: `Other party ${tag}`, type: "acks-extras.party", ownership: { default: NONE } });
  const [anchor, lead, follower, taken] = [await person("Anchor", { default: NONE }), await person("Lead", theirs), await person("Follower", theirs), await person("Taken", theirs)];
  const stranger = await person("Stranger", { default: OBSERVER });
  const [fid, rivalFid] = [await formationOf(judge, party), await formationOf(judge, rival)];
  const scene = onScene ? await ledger.create("Scene", { name: `Door scene ${tag}`, width: 1200, height: 800, grid: { size: 100 }, tokenVision: false, ownership: { default: OBSERVER } }) : null;
  let leadToken = null;
  if (scene) {
    const partyToken = await ledger.create("Token", { name: party.name, actorId: party.id, x: 300, y: 300 }, { parent: scene.uuid });
    await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { tokenId: partyToken.id, sceneId: scene.id } });
    if (withLead) leadToken = await ledger.create("Token", { name: lead.name, actorId: lead.id, x: 500, y: 300, actorLink: true }, { parent: scene.uuid });
  }
  await enrol(judge, party, [anchor]);
  await enrol(judge, rival, [taken]);
  await roster(judge, fid, anchor);
  await roster(judge, rivalFid, taken);
  // The token of an actor the other party holds stays on the map: it is made after the party took the actor in.
  const takenToken = scene && !withLead ? await ledger.create("Token", { name: taken.name, actorId: taken.id, x: 700, y: 300, actorLink: true }, { parent: scene.uuid }) : null;
  return { ids, party, rival, fid, rivalFid, anchor, lead, follower, taken, stranger, scene, leadToken, takenToken };
}

/** The player's page is pulled to the scene the Judge views: the Judge's own navigation bar offers the pull. */
async function pullPlayer(judge, scene) {
  await viewScene(judge, scene.id);
  await judge.locator(`#scene-navigation-viewed [data-scene-id="${scene.id}"]`).click({ button: "right" });
  await judge.locator("#context-menu").getByText(await coreLabel(judge, "SCENE.PullEveryone"), { exact: true }).click();
}

/** The token's HUD on a seat, opened with the pointer on that token alone once its canvas holds the token and has stopped panning. */
async function openHud(page, token) {
  const hud = page.locator("#token-hud");
  let last = null;
  await expect(async () => {
    const at = await tokenPoint(page, token.id);
    const settled = last && Math.hypot(at.x - last.x, at.y - last.y) < 1;
    last = at;
    expect(settled, "the canvas still pans").toBe(true);
    // A press on bare map closes a HUD left open by the last press.
    await page.mouse.click(at.x, at.y + 200);
    await expect(hud).toBeHidden();
    await page.mouse.click(at.x, at.y);
    await page.mouse.click(at.x, at.y, { button: "right" });
    await expect(hud).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 60_000 });
  return hud;
}

/** The seat's own party sheet, on the Order tab. */
async function orderOf(page, party) {
  const sheet = await openSheet(page, party.uuid);
  await tab(sheet, "order");
  return sheet;
}

const leaveOf = (sheet, actor) => sheet.locator(`li[data-actor-id="${actor.id}"] [data-action="removeMember"]`);
const listed = (sheet, actor) => sheet.locator(`[data-action="bringIn"][data-actor-id="${actor.id}"]`);

test("a player joins the party from the HUD of its own token, and leaves by its row", replaces, async ({ judge, player, ledger }) => {
  const { ids, party, fid, anchor, lead, scene, leadToken } = await ground(judge, ledger, { onScene: true, withLead: true });
  await pullPlayer(judge, scene);
  const actors = await sidebarTab(player, "actors");
  // A seat that owns no member is shown nothing of the party.
  await expect(actors.locator(`[data-entry-id="${party.id}"]`)).toHaveCount(0);

  const hud = await openHud(player, leadToken);
  await hud.getByRole("button", { name: label("ACKS-FORMATION.hud.bringIn"), exact: true }).click();
  // The press is carried to the Judge's client and written there: the lead stands in the party, their token is off the map, and the party is the seat's own.
  await roster(judge, fid, anchor, lead);
  await stored(judge, leadToken.uuid, "name").toBe(null);
  await stored(judge, party.uuid, `ownership.${ids.player}`).toBe(OWNER);
  await expect(actors.locator(`[data-entry-id="${party.id}"]`)).toHaveCount(1);

  // The sheet the seat just gained is live: its own member has the leave control, the Judge's has none.
  const sheet = await orderOf(player, party);
  await expect(leaveOf(sheet, lead)).toBeEnabled();
  await expect(leaveOf(sheet, anchor)).toHaveCount(0);
  await leaveOf(sheet, lead).click();
  await roster(judge, fid, anchor);
  await stored(judge, party.uuid, `ownership.${ids.player}`).toBe(null);
  await expect(actors.locator(`[data-entry-id="${party.id}"]`)).toHaveCount(0);
  // The seat no longer sees the party, so its open sheet closes itself.
  await expect(sheet).toHaveCount(0);
});

test("a player brings its own follower in from the list and takes it out by its row, and is offered neither another's actor nor another's member", replaces, async ({ judge, player, ledger }) => {
  const { fid, party, anchor, lead, follower, stranger, taken } = await ground(judge, ledger, { onScene: false });
  await enrol(judge, party, [lead]);
  await roster(judge, fid, anchor, lead);
  const sheet = await orderOf(player, party);

  // The list offers the follower; the stranger's and the other party's actor are not on it.
  await expect(listed(sheet, follower)).toBeVisible();
  await expect(listed(sheet, stranger)).toHaveCount(0);
  await expect(listed(sheet, taken)).toHaveCount(0);
  // Nor is there a way to take out a member the seat does not own.
  await expect(leaveOf(sheet, anchor)).toHaveCount(0);
  await expect(leaveOf(sheet, lead)).toBeEnabled();

  await listed(sheet, follower).click();
  await roster(judge, fid, anchor, lead, follower);
  // The sheet redraws: off the list, and on a row with a leave control.
  await expect(listed(sheet, follower)).toHaveCount(0);
  await expect(leaveOf(sheet, follower)).toBeEnabled();

  await leaveOf(sheet, follower).click();
  await roster(judge, fid, anchor, lead);
  await expect(listed(sheet, follower)).toBeVisible();
  await shut(sheet);
});

test("a token of an actor the other party holds is refused at the HUD and writes nothing", replaces, async ({ judge, player, ledger }) => {
  const { fid, rivalFid, rival, anchor, lead, taken, scene, takenToken } = await ground(judge, ledger, { onScene: true });
  await pullPlayer(judge, scene);

  // The seat's own token of an actor that stands in the other party: the press is refused with the party's name, and neither party changes.
  const refused = await openHud(player, takenToken);
  await refused.getByRole("button", { name: label("ACKS-FORMATION.hud.bringIn"), exact: true }).click();
  await expect(player.getByText(M("refused.inParty", { name: taken.name, party: rival.name })).first()).toBeVisible();

  // A legitimate press after it is written, so the refused one had its turn: the party holds the lead and not the taken actor, and the other party still holds it.
  const leadToken = await ledger.create("Token", { name: lead.name, actorId: lead.id, x: 500, y: 300, actorLink: true }, { parent: scene.uuid });
  const allowed = await openHud(player, leadToken);
  await allowed.getByRole("button", { name: label("ACKS-FORMATION.hud.bringIn"), exact: true }).click();
  await roster(judge, fid, anchor, lead);
  await roster(judge, rivalFid, taken);
  await stored(judge, takenToken.uuid, "name").toBe(taken.name);
});
