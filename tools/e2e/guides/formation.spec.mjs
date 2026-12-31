// @ts-check
/**
 * The formations guide walked as written: a party made and filled, its sheet's
 * frame and tabs, its travel on a journey and in a city, and a trap made by
 * hand. Every document but the made party and trap is the ledger's.
 */
// owner-asked: "every guide and .io explainer should get a matching playwright to trigger a rewrite if they start to fail"
import { test, expect, actorRows, coreLabel, editView, indexRows, label, live, opens, openSheet, play, rig, sceneScale, select, shut, sidebarTab, stored, storedSetting, tab, tokenPoint, viewScene, walkGuide } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {Omit<import("../guide.mjs").Seats, "player">} Seats */
/** @typedef {{ uuid: string, pack: string | null, name: string, at: Record<string, unknown> }} Row */

/** @type {(seats: Seats) => Promise<{ id: string, uuid: string }[]>} The two characters the guide's steps name, both unhurt and a player's own, so that they earn experience. */
async function people({ ledger }) {
  const made = [];
  for (const name of ["Ilsa Varne", "Bran Oke"]) {
    made.push(await ledger.create("Actor", { name, type: "character", ownership: { default: 3 }, system: { hp: { value: 8, max: 8 } } }));
  }
  return made;
}

/** @type {(judge: Seats["judge"], uuid: string) => Promise<string>} The record id the world made for a party actor, once its create hook has made one. */
async function formationOf(judge, uuid) {
  let fid = "";
  await expect(async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.party", ["flags.acks-extras.formationId"]);
    fid = /** @type {string | null | undefined} */ (/** @type {Row[]} */ (rows).find((r) => r.uuid === uuid)?.at["flags.acks-extras.formationId"]) ?? "";
    expect(fid).toBeTruthy();
  }).toPass();
  return fid;
}

/** @type {(judge: Seats["judge"], fid: string, members: { id: string }[]) => Promise<void>} The stored party holds exactly these members. */
const roster = (judge, fid, members) =>
  storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { members: members.map((m) => ({ actorId: m.id })) } });

/** @type {(seats: Seats, members: { id: string }[], party: { uuid: string }) => Promise<string>} Open the party's sheet and add the members as the guide says. */
async function fill({ judge }, members, party) {
  const fid = await formationOf(judge, party.uuid);
  await openSheet(judge, party.uuid);
  await walkGuide(judge, "formation", "add-members-from-the-actors-sidebar");
  await roster(judge, fid, members);
  return fid;
}

/** @type {(seats: Seats) => Promise<{ fid: string, members: { id: string, uuid: string }[], party: { id: string, uuid: string } }>} A party of the two, its sheet open. */
async function company(seats) {
  const members = await people(seats);
  const party = await seats.ledger.create("Actor", { name: "Lantern company", type: "acks-extras.party" });
  return { fid: await fill(seats, members, party), members, party };
}

test("Make a party and fill it", { annotation: { type: "replaces", description: "guide:formation#make-a-party, #add-members-from-the-actors-sidebar, #take-a-member-out" } }, async ({ judge, ledger }) => {
  const members = await people({ judge, ledger });
  /** @returns {Promise<Row[]>} The parties in the Actors directory. */
  const parties = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.party");
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await parties()).map((r) => r.uuid));
  const made = async () => (await parties()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "formation", "make-a-party");
    await expect.poll(async () => (await made()).length).toBe(1);
    const fid = await formationOf(judge, (await made())[0]?.uuid ?? "");
    await walkGuide(judge, "formation", "add-members-from-the-actors-sidebar");
    await roster(judge, fid, members);
    await walkGuide(judge, "formation", "take-a-member-out");
    await roster(judge, fid, members.slice(0, 1));
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Actor");
  }
});

test("The frame, the column and a marching order", { annotation: { type: "replaces", description: "guide:formation#roll-a-save-and-fold-the-tabs, #set-how-the-column-shows, #keep-and-load-a-marching-order" } }, async ({ judge, ledger }) => {
  const { fid } = await company({ judge, ledger });
  await walkGuide(judge, "formation", "roll-a-save-and-fold-the-tabs");
  await walkGuide(judge, "formation", "set-how-the-column-shows");
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { frontage: 2 } });
  await expect(judge.locator('select[name="tokenShape"]')).toHaveValue("fixed");
  await walkGuide(judge, "formation", "keep-and-load-a-marching-order");
  await expect(judge.locator("dialog[open]")).toHaveCount(0);
});

test("The Dungeon tab", { annotation: { type: "replaces", description: "guide:formation#lock-a-choice-and-spend-turns, #begin-and-end-a-crossing, #listen-as-a-party, #open-the-trapbreaking-window" } }, async ({ judge, ledger }) => {
  await company({ judge, ledger });
  await walkGuide(judge, "formation", "lock-a-choice-and-spend-turns");
  await expect(judge.locator('[data-action="planUnlock"]')).toHaveCount(0);
  await walkGuide(judge, "formation", "begin-and-end-a-crossing");
  await expect(judge.locator('[data-action="crossingBegin"]')).toBeVisible();
  await walkGuide(judge, "formation", "listen-as-a-party");
  await walkGuide(judge, "formation", "open-the-trapbreaking-window");
  await expect(judge.getByText(label("ACKS-FORMATION.traps.breakWhich"))).toBeVisible();
});

test("Flag a custom skill and roll it", { annotation: { type: "replaces", description: "guide:formation#flag-a-custom-skill-and-roll-it" } }, async ({ judge, ledger }) => {
  const members = await people({ judge, ledger });
  const knack = await ledger.create("Item", { name: "Keen ears", type: "ability", system: { rollTarget: 14, rollType: "above" } }, { parent: members[0]?.uuid });
  const party = await ledger.create("Actor", { name: "Lantern company", type: "acks-extras.party" });
  await fill({ judge, ledger }, members, party);
  await walkGuide(judge, "formation", "flag-a-custom-skill-and-roll-it");
  await stored(judge, knack.uuid, "flags.acks-extras.checkKey").toBeTruthy();
});

test("Deal the experience", { annotation: { type: "replaces", description: "guide:formation#deal-the-experience" } }, async ({ judge, ledger }) => {
  await company({ judge, ledger });
  await walkGuide(judge, "formation", "deal-the-experience");
  await expect(judge.locator('[data-field="total"]')).toHaveValue("");
});

test("Hit points for the whole party", { annotation: { type: "replaces", description: "guide:formation#damage-the-party-and-take-it-back" } }, async ({ judge, ledger }) => {
  const { members } = await company({ judge, ledger });
  await walkGuide(judge, "formation", "damage-the-party-and-take-it-back");
  for (const member of members) await stored(judge, member.uuid, "system.hp.value").toBe(8);
});

/** @type {(seats: Seats) => Promise<{ fid: string, party: { uuid: string }, token: { id: string, uuid: string } }>} The two on a map of six-mile hexes, their journey begun and their sheet open. */
async function onTheRoad({ judge, ledger }) {
  const members = await people({ judge, ledger });
  const party = await ledger.create("Actor", { name: "Lantern company", type: "acks-extras.party" });
  // Filled first: on a map of six-mile hexes the marching order is the Train tab.
  const fid = await fill({ judge, ledger }, members, party);
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 3000, height: 3000, grid: { type: 2, size: 100, distance: 6, units: "mi" }, tokenVision: false, environment: { darknessLevel: 0, darknessLock: true } });
  await viewScene(judge, scene.id);
  const token = await ledger.create("Token", { name: "Lantern company", actorId: party.id, x: 1400, y: 1400 }, { parent: scene.uuid });
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { tokenId: token.id, sceneId: scene.id } });
  await openSheet(judge, party.uuid);
  await walkGuide(judge, "formation", "take-the-party-on-a-journey");
  return { fid, party, token };
}

/** @type {(judge: Seats["judge"], party: string, hour: string) => Promise<void>} Set the world's hour by hand on the party's Sky page: a march after dark asks whether the day is done. */
async function setHour(judge, party, hour) {
  await tab(await openSheet(judge, party), "sky");
  await judge.getByRole("button", { name: label("ACKS-FORMATION.travel.clock.set"), exact: true }).click();
  await judge.getByLabel(label("ACKS-FORMATION.travel.clock.hour"), { exact: true }).fill(hour);
  await judge.getByRole("button", { name: label("ACKS-FORMATION.travel.clock.setTitle"), exact: true }).click();
}

/** @type {(judge: Seats["judge"], party: string, token: { id: string, uuid: string }) => Promise<void>} Put the party's sheet away and drag its token onto the next hex. */
async function march(judge, party, token) {
  await shut(await openSheet(judge, party));
  // The walk is not what these steps show, so the table is asked nothing.
  await play.withSettings(judge, { automateTableTime: false }, async () => {
    const at = await tokenPoint(judge, token.id);
    await judge.mouse.down();
    await judge.mouse.move(at.x + 60, at.y, { steps: 15 });
    await judge.mouse.up();
    await stored(judge, token.uuid, "x").toBeGreaterThan(1400);
  });
}

test("When the day has been walked", { annotation: { type: "replaces", description: "guide:formation#when-the-day-has-been-walked" } }, async ({ judge, ledger }) => {
  const { fid, party, token } = await onTheRoad({ judge, ledger });
  await setHour(judge, party.uuid, "23");
  await march(judge, party.uuid, token);
  await walkGuide(judge, "formation", "when-the-day-has-been-walked");
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { travel: { day: { offered: true } } } });
});

test("Mark a door", { annotation: { type: "replaces", description: "guide:formation#mark-a-door" } }, async ({ judge, ledger }) => {
  const [basher] = await people({ judge, ledger });
  const scene = await ledger.create("Scene", { name: "Old cellar", width: 2000, height: 1000, tokenVision: false });
  const door = await ledger.create("Wall", { c: [900, 300, 900, 500], door: 1 }, { parent: scene.uuid });
  const token = await ledger.create("Token", { name: "Ilsa Varne", actorId: basher?.id, actorLink: true, x: 700, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  await select(judge, "walls", door.id);
  const win = await opens(judge.locator('button[data-tool="acksDoor"]'));
  await select(judge, "tokens", token.id);
  await expect(win).toContainText("Ilsa Varne");
  await walkGuide(judge, "formation", "mark-a-door");
  await expect(win.getByLabel(label("ACKS-FORMATION.doors.jammed"), { exact: true })).toBeChecked();
});

test("Give a table its monster level", { annotation: { type: "replaces", description: "guide:formation#give-a-table-its-monster-level" } }, async ({ judge, ledger }) => {
  const table = await ledger.create("RollTable", { name: "What the reeds hide", formula: "1d6" });
  await editView(await openSheet(judge, table.uuid));
  await walkGuide(judge, "formation", "give-a-table-its-monster-level");
  await expect(judge.getByLabel(label("ACKS-FORMATION.scaling.levelLabel"), { exact: true })).toHaveValue("2");
});

test("Surprise, on one card", { annotation: { type: "replaces", description: "guide:formation#surprise-on-one-card" } }, async ({ judge, ledger }) => {
  const [ilsa, bran] = await people({ judge, ledger });
  const runner = await ledger.create("Actor", { name: "Bog runner", type: "monster", system: { hp: { value: 5, max: 5 } } });
  const scene = await ledger.create("Scene", { name: "Reed fields", width: 1200, height: 800, tokenVision: false });
  const sides = [{ name: "Ilsa Varne", id: ilsa?.id, disposition: 1 }, { name: "Bran Oke", id: bran?.id, disposition: 1 }, { name: "Bog runner", id: runner.id, disposition: -1 }];
  const combat = await ledger.create("Combat", { scene: scene.id, active: true });
  for (const [at, { name, id, disposition }] of sides.entries()) {
    const token = await ledger.create("Token", { name, actorId: id, actorLink: true, x: 100 + 200 * at, y: 300, disposition }, { parent: scene.uuid });
    await ledger.create("Combatant", { tokenId: token.id, sceneId: scene.id, actorId: id }, { parent: combat.uuid });
  }
  await viewScene(judge, scene.id);
  /** @type {unknown} */
  const tracker = await sidebarTab(judge, "combat");
  const panel = /** @type {import("@playwright/test").Locator} */ (tracker);
  /** @type {(key: string) => Promise<void>} Press the tracker's button of this core wording. */
  const press = async (key) => {
    /** @type {unknown} */
    const name = await coreLabel(judge, key);
    await panel.getByRole("button", { name: String(name), exact: true }).click();
  };
  await press("COMBAT.Begin");
  await judge.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
  await walkGuide(judge, "formation", "surprise-on-one-card");
  await judge.locator('button[data-action="yes"]').click();
  await stored(judge, combat.uuid, "round").toBe(1);
  // Ended before the scene's tokens are taken away.
  await press("COMBAT.End");
  await judge.locator('button[data-action="yes"]').click();
});

test("On a journey", { annotation: { type: "replaces", description: "guide:formation#take-the-party-on-a-journey, #choose-how-the-party-moves, #declare-the-day, #move-the-worlds-clock, #give-your-own-word-for-the-country, #make-and-break-camp, #declare-them-astray-and-end-it, #make-the-throw-by-hand" } }, async ({ judge, player, seats, ledger }) => {
  const { fid, party, token } = await onTheRoad({ judge, ledger });
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { travel: { mode: "journey" } } });
  await walkGuide(judge, "formation", "choose-how-the-party-moves");
  await walkGuide(judge, "formation", "declare-the-day");
  await expect(judge.locator('input[name="travel.camp.water"]')).toBeChecked();
  await walkGuide(judge, "formation", "move-the-worlds-clock");
  await expect(judge.getByRole("button", { name: label("ACKS-FORMATION.travel.clock.setTitle") })).toHaveCount(0);
  await walkGuide(judge, "formation", "give-your-own-word-for-the-country");
  await expect(judge.locator('input[name="travel.shown"][value="believed"]')).toBeChecked();
  await walkGuide(judge, "formation", "make-and-break-camp");
  // They can only stray once the journey has moved them on the map. It sets out in the morning, whatever hour the tests before left.
  await setHour(judge, party.uuid, "9");
  await march(judge, party.uuid, token);
  await openSheet(judge, party.uuid);
  await walkGuide(judge, "formation", "declare-them-astray-and-end-it");
  // Every seat but the one that said so is told, and answers: the player's, and a second Judge's that an earlier test left joined.
  await expect(player.locator("dialog[open]")).toHaveCount(1);
  for (const { page } of [...seats?.open.values() ?? []].filter((s) => s.page !== judge)) {
    const told = page.locator("dialog[open]").filter({ hasText: label("ACKS-FORMATION.lost.discovered.title") });
    await told.getByRole("button", { name: label("ACKS-FORMATION.lost.discovered.ok"), exact: true }).click();
    await expect(told).toHaveCount(0);
  }
  await expect(judge.locator('[data-action="lostBegin"]')).toBeVisible();
  await walkGuide(judge, "formation", "make-the-throw-by-hand");
  await expect(judge.locator('[data-action="navigationThrowNow"]')).toBeVisible();
});

test("Throw for an encounter on a journey @corpus", { annotation: { type: "replaces", description: "guide:formation#encounters" } }, async ({ judge, ledger }) => {
  await onTheRoad({ judge, ledger });
  await walkGuide(judge, "formation", "give-your-own-word-for-the-country");
  const cards = judge.locator("#chat [data-message-id]").filter({ hasText: label("ACKS-FORMATION.travel.enc.title") });
  const terrain = ["dangerousTerrain", "valuableTerrain", "uniqueTerrain"].map((of) => label(`ACKS-FORMATION.travel.enc.outcome.${of}`));
  // The dice are held on one face after another until a throw lands on terrain, and the guide's own press is then made on that face.
  let found = false;
  for (let face = 0; face < 20 && !found; face++) {
    await rig(judge, (face + 0.5) / 20);
    const before = await cards.count();
    await judge.locator('[data-action="travelEncounterThrow"]').click();
    await expect.poll(() => cards.count()).toBe(before + 1);
    const said = await cards.last().textContent();
    found = terrain.some((word) => said?.includes(word));
  }
  expect(found, "one face of the territory throw lands on terrain").toBe(true);
  await walkGuide(judge, "formation", "encounters");
});

test("Throw for a wandering monster @corpus", { annotation: { type: "replaces", description: "guide:formation#wandering-monsters" } }, async ({ judge, ledger }) => {
  const { fid } = await company({ judge, ledger });
  await walkGuide(judge, "formation", "wandering-monsters");
  await storedSetting(judge, "acks-extras", "formations").toHaveProperty(fid);
});

test("Walk into a trap @corpus", { annotation: { type: "replaces", description: "guide:formation#what-happens-when-the-party-walks-in" } }, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: "Old cellar", width: 2000, height: 2000, tokenVision: false });
  await viewScene(judge, scene.id);
  const { party } = await company({ judge, ledger });
  await shut(await openSheet(judge, party.uuid));
  const token = await ledger.create("Token", { name: "Lantern company", actorId: party.id, x: 1000, y: 1000 }, { parent: scene.uuid });
  // Made up: it springs on any die and catches the whole column.
  const row = { text: "", resolution: "save", onSuccess: "half", saveKey: "paralysis", attackThrow: 0, damageFormula: "1d4", pitDepthFeet: 0, spiked: false, radiusFeet: 150, rider: "" };
  const trap = await ledger.create("Item", { name: "Loose flagstone", type: "acks-extras.trap", system: { level: 1, triggerOn: 6, scope: "area", levels: Array.from({ length: 6 }, () => ({ ...row })) } });
  const region = await ledger.create("Region", { name: "Loose flagstone", shapes: [{ type: "rectangle", x: 1200, y: 900, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const zone = await ledger.create("RegionBehavior", { name: "Loose flagstone", type: "acks-extras.trapZone", system: { trapUuid: trap.uuid } }, { parent: region.uuid });
  // The dice read their middle face, so no search finds the trap first.
  await rig(judge, 0.5);
  const at = await tokenPoint(judge, token.id);
  await judge.mouse.down();
  // Three squares on, whatever the scene's zoom, is inside the trap.
  await judge.mouse.move(at.x + 300 * await sceneScale(judge), at.y, { steps: 15 });
  await judge.mouse.up();
  await stored(judge, zone.uuid, "system.state").toBe("discharged");
  await walkGuide(judge, "formation", "what-happens-when-the-party-walks-in");
});

test("In a city", { annotation: { type: "replaces", description: "guide:formation#set-the-party-in-a-city" } }, async ({ judge, ledger }) => {
  await company({ judge, ledger });
  await walkGuide(judge, "formation", "set-the-party-in-a-city");
  await expect(judge.locator('select[name="travel.settlement.where"]')).toHaveValue("alley");
});

test("The kit and a role", { annotation: { type: "replaces", description: "guide:formation#track-a-spell-and-give-out-a-light, #give-a-member-the-mappers-role" } }, async ({ judge, ledger }) => {
  const { fid } = await company({ judge, ledger });
  await walkGuide(judge, "formation", "track-a-spell-and-give-out-a-light");
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { lights: [] } });
  await walkGuide(judge, "formation", "give-a-member-the-mappers-role");
  await storedSetting(judge, "acks-extras", "formations").toMatchObject({ [fid]: { members: [{ roles: ["mapper"] }, { roles: [] }] } });
});

test("Make a trap", { annotation: { type: "replaces", description: "guide:formation#making-one" } }, async ({ judge, ledger }) => {
  /** @returns {Promise<Row[]>} What the sidebar's directory holds of this type. */
  const held = async () => {
    /** @type {unknown} */
    const rows = await indexRows(judge, "acks-extras.trap", ["system.level", "system.trigger"]);
    return /** @type {Row[]} */ (rows).filter((r) => r.pack === null);
  };
  const before = new Set((await held()).map((r) => r.uuid));
  const made = async () => (await held()).filter((r) => !before.has(r.uuid));
  try {
    await walkGuide(judge, "formation", "making-one");
    await expect.poll(async () => (await made()).map((r) => r.at)).toEqual([{ "system.level": 3, "system.trigger": "A step on the third stone" }]);
  } finally {
    for (const row of await made()) await ledger.track(row.uuid, "Item");
  }
});

test("The column on the map, a known trap and a light in the dark", { annotation: { type: "replaces", description: "guide:formation#deploying-and-which-way-the-column-points, #working-a-trap-from-its-marker, #seeing-in-the-dark" } }, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: "Old cellar", width: 2000, height: 2000, tokenVision: false });
  await viewScene(judge, scene.id);
  const { members, party } = await company({ judge, ledger });
  await shut(await openSheet(judge, party.uuid));
  const token = await ledger.create("Token", { name: "Lantern company", actorId: party.id, x: 1000, y: 1000 }, { parent: scene.uuid });
  await stored(judge, token.uuid, "name").toBe("Lantern company");
  await walkGuide(judge, "formation", "deploying-and-which-way-the-column-points");
  const trap = await ledger.create("Item", { name: "Loose flagstone", type: "acks-extras.trap" });
  const region = await ledger.create("Region", { name: "Loose flagstone", shapes: [{ type: "rectangle", x: 1200, y: 1000, width: 100, height: 100, rotation: 0, hole: false }] }, { parent: scene.uuid });
  await ledger.create("RegionBehavior", { name: "Loose flagstone", type: "acks-extras.trapZone", system: { trapUuid: trap.uuid, state: "armed", known: true } }, { parent: region.uuid });
  await walkGuide(judge, "formation", "working-a-trap-from-its-marker");

  const dark = await ledger.create("Scene", { name: "Old mine", width: 2000, height: 2000, tokenVision: true, environment: { darknessLevel: 1, darknessLock: true } });
  await ledger.create("Token", { name: "Ilsa Varne", actorId: members[0]?.id, actorLink: true, x: 1000, y: 1000, sight: { enabled: true }, light: { bright: 20, dim: 40 } }, { parent: dark.uuid });
  await viewScene(judge, dark.id);
  await walkGuide(judge, "formation", "seeing-in-the-dark");
});

test("Say what a street and a district are", { annotation: { type: "replaces", description: "guide:formation#streets-and-quarters, #set-a-districts-figures" } }, async ({ judge, ledger }) => {
  const scene = await ledger.create("Scene", { name: "Reedham", width: 1000, height: 1000 });
  await viewScene(judge, scene.id);
  const wall = await ledger.create("Wall", { c: [100, 100, 400, 100], move: 0, sight: 0, light: 0, sound: 0 }, { parent: scene.uuid });
  await openSheet(judge, wall.uuid);
  await walkGuide(judge, "formation", "streets-and-quarters");
  await stored(judge, wall.uuid, "flags.acks-extras.road.street").toBe("alley");
  const region = await ledger.create("Region", { name: "Eel market", shapes: [{ type: "rectangle", x: 100, y: 100, width: 300, height: 300, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const district = await ledger.create("RegionBehavior", { name: "Eel market", type: "acks-extras.district" }, { parent: region.uuid });
  await openSheet(judge, district.uuid);
  await walkGuide(judge, "formation", "set-a-districts-figures");
  await stored(judge, district.uuid, "name").toBe("Eel market");
});
