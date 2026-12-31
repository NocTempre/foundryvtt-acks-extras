// @ts-check
/**
 * What the walks of places and tables read off a page and set up that no sheet
 * makes in a few presses: a changed copy of an imported table, a crew aboard a
 * vessel, a magical work whose days are done. A spec reaches them through
 * `fixtures.mjs` and runs no page code itself.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "@playwright/test";
import { rejoin, tagOf } from "./clients.mjs";
import { blocked, ROOT } from "./env.mjs";
import { coreLabel, label, openSheet, opens, pressMenu, shut, sidebarTab, tab } from "./helpers.mjs";
import { shot } from "./shot.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ _id?: string, name?: string, description?: string, range: number[], flags?: Record<string, { row?: Record<string, unknown> }> }} Row */
/** @typedef {{ name: string, results: Row[], formula?: string }} TableData */

/**
 * The imported rules table a board rolls on, by its key: its address, its name and its rows' words. Null where it was never imported.
 * @type {(page: Page, key: string) => Promise<{ uuid: string, name: string, data: TableData } | null>}
 */
export const rulesTable = (page, key) => page.evaluate(async (id) => {
  const { rulesTableUuid } = /** @type {typeof import("../../scripts/lib/document-socket.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/document-socket.mjs")));
  const { parseTableId } = /** @type {typeof import("../../scripts/lib/table-codecs.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/table-codecs.mjs")));
  const { docId = "", tableId = "", subKey = null } = parseTableId(id) ?? {};
  const uuid = rulesTableUuid(docId, tableId, subKey);
  const { fromUuid, game } = /** @type {{ fromUuid: (at: string) => Promise<{ name: string } | null>, game: { tables: { fromCompendium: (doc: object) => TableData } } }} */ (/** @type {unknown} */ (globalThis));
  const doc = await fromUuid(uuid).catch(() => null);
  return doc ? { uuid, name: doc.name, data: game.tables.fromCompendium(doc) } : null;
}, key);

/** @type {(page: Page) => Promise<{ held: number, unread: string[], asleep: boolean }>} The world's stored tables, those no reader claims, and whether the importer is still not loaded. */
export const storedTables = (page) => page.evaluate(async () => {
  const { rulesPack, shelfIndex } = /** @type {typeof import("../../scripts/lib/library.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/library.mjs")));
  const { parseTableId, stampedTableId } = /** @type {typeof import("../../scripts/lib/table-codecs.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/table-codecs.mjs")));
  const { importerHere } = /** @type {typeof import("../../scripts/importer-stub/loader.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/importer-stub/loader.mjs")));
  const pack = rulesPack();
  if (pack) await shelfIndex(pack);
  const ids = [...(pack?.index?.values?.() ?? [])].flatMap((row) => stampedTableId(row) ?? []);
  return { held: ids.length, unread: ids.filter((id) => !parseTableId(id)), asleep: importerHere() === null };
});

/** A table's rows in the order of its die, and what the module reads off one. */
const inOrder = (/** @type {TableData} */ data) => data.results.toSorted((a, b) => (a.range[0] ?? 0) - (b.range[0] ?? 0));
const rowOf = (/** @type {Row | undefined} */ result) => result?.flags?.["acks-extras"]?.row ?? {};

/** The words of a row a reader is shown. */
const WORDS = ["name", "text", "first", "second", "third"];
/** The words a result itself holds, where its row keeps none: a list of plain bands. */
const saidBy = (/** @type {Row | undefined} */ result) => (result?.description ?? "").replaceAll(/<[^>]*>/gu, "").trim();

/**
 * A copy of an imported table in the world, as Foundry's Import Entry makes one, changed so its results can be told apart.
 * `marked` ends every row's words with a tag; `last` leaves the table's last row alone, over the whole die, for a table whose
 * rows are named in words the module reads. Stops the test as blocked where the table was never imported. Rigged to its lowest face, the imported table gives its first row instead.
 * @param {Page} page
 * @param {Ledger} ledger
 * @param {string} key
 * @param {"marked" | "last"} how
 */
export async function copyRules(page, ledger, key, how) {
  const own = await rulesTable(page, key);
  if (!own) return blocked(`needs import: the table ${key}`);
  const tag = tagOf();
  // The imported rows are read beside the copy's, so only the copy is changed.
  const data = structuredClone(own.data);
  if (how === "marked") {
    let marked = false;
    for (const result of data.results) {
      const row = rowOf(result);
      for (const word of WORDS) {
        if (typeof row[word] !== "string" || !row[word]) continue;
        row[word] = `${row[word]} ${tag}`;
        marked = true;
      }
    }
    if (!marked) for (const result of data.results) result.description = `<p>${saidBy(result)} ${tag}</p>`;
  } else {
    const last = /** @type {Row} */ (inOrder(data).at(-1));
    const row = rowOf(last);
    if ("min" in row) row["min"] = 1;
    if ("max" in row) row["max"] = 1000;
    last.range = [-1000, 1000];
    data.results = [last];
  }
  const made = await ledger.create("RollTable", { ...data, name: `Reed copy ${tag}` });
  return { ...made, tag, own, key };
}

/** The word the module knows a table's row by, by its place in the die's order. */
export const wordsOf = (/** @type {TableData} */ data, /** @type {number} */ at) => {
  const { key, id, name } = /** @type {Record<string, string | undefined>} */ (rowOf(inOrder(data).at(at)));
  return key ?? id ?? name ?? saidBy(inOrder(data).at(at));
};

/**
 * A party on its own sheet, its people dropped on it from the sidebar.
 * @param {Page} page
 * @param {Ledger} ledger
 * @param {string} name
 * @param {Made[]} people
 * @param {object} [more]
 */
export async function partyOf(page, ledger, name, people, more = {}) {
  const made = await ledger.create("Actor", { name, type: "acks-extras.party", ...more });
  const sheet = /** @type {Locator} */ (await openSheet(page, made.uuid));
  await tab(sheet, "order");
  /** @type {unknown} */
  const panel = await sidebarTab(page, "actors");
  const directory = /** @type {Locator} */ (panel);
  for (const one of people) {
    await directory.locator(`[data-entry-id="${one.id}"]`).dragTo(sheet);
    await expect(sheet.locator(`li[data-actor-id="${one.id}"]`)).toBeVisible();
  }
  // A chat card is only shown, and pressed, on its own tab.
  await sidebarTab(page, "chat");
  return { ...made, sheet };
}

/** Put a party of these people aboard a ship under sail, its journey begun: the sheet's own dialogs do it one passenger at a time. */
export const putToSea = (/** @type {Page} */ page, /** @type {string[]} */ people, /** @type {string} */ ship) => page.evaluate(async ([uuids, to]) => {
  /** @typedef {{ setFlag: (scope: string, key: string, value: object) => Promise<unknown> }} Flagged */
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<Flagged> }} */ (/** @type {unknown} */ (globalThis));
  for (const uuid of /** @type {string[]} */ (uuids)) await (await fromUuid(uuid)).setFlag("acks-extras", "attachedTo", { uuid: to, role: "passenger" });
  /** @typedef {{ getFormationForActor: (id: string) => { id: string }, patchFormation: (id: string, change: (record: { travel?: { weather?: object } }) => void) => Promise<unknown> }} Model */
  /** @type {unknown} */
  const model = await import("/modules/acks-extras/scripts/formation/formation-model.mjs");
  const { getFormationForActor, patchFormation } = /** @type {Model} */ (model);
  const { id = "" } = /** @type {{ id?: string }} */ (/** @type {unknown} */ (await fromUuid(/** @type {string[]} */ (uuids)[0] ?? "")));
  const formation = getFormationForActor(id);
  await patchFormation(formation.id, (record) => {
    record.travel = /** @type {object} */ ({ ...record.travel, mode: "journey", weather: { ...record.travel?.weather, wind: "moderate" }, sea: { usual: "w", heading: "ne", from: "w", way: "sail" } });
  });
}, /** @type {[string[], string]} */ ([people, ship]));

/** A flag of the module's own on a document a fixture builds, for a spec, which writes none. */
export const magicFlags = (/** @type {object} */ magic) => ({ "acks-extras": { magic } });

/** A magical work with its costs met and its days done, so that only its throw is left. */
export const finishedWork = (/** @type {{ id: string, kind: string, researcher: string, name: string, gp: number, more?: object }} */ { id, kind, researcher, name, gp, more = {} }) => ({
  id, kind, researcher, assistants: [], subject: { uuid: "", name }, status: "open", opened: 1,
  costs: { material: gp, component: 0, research: gp }, paid: { material: gp, day: 1 },
  credited: [{ day: 1, amount: gp, by: researcher }], ...more,
});

/** The world's own data of a document as a user's copy: what its importer wrote and a hand changed, without its id or its time. */
export const contentOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ toObject: () => { _id: unknown, _stats: unknown } }> }} */ (/** @type {unknown} */ (globalThis));
  const { _id, _stats, ...data } = (await fromUuid(ref)).toObject();
  return JSON.stringify(data);
}, uuid);

/** How far, in pixels, each row of a window's buckets stands from its bucket's left edge, the most of them. */
export const rowInset = (/** @type {Locator} */ win) => win.locator("[data-bucket]").evaluateAll((boxes) => Math.max(0, ...boxes.flatMap((box) => [...box.querySelectorAll("li")].map((row) => Math.abs(row.getBoundingClientRect().left - box.getBoundingClientRect().left)))));

/** Save a picture of a window or a map for a person to look at, in the run's own picture folder. */
export const picture = async (/** @type {Locator} */ at, /** @type {string} */ name) => {
  const dir = path.join(ROOT, "aia-tmp", "e2e-pictures");
  fs.mkdirSync(dir, { recursive: true });
  await shot(at, path.join(dir, `${name}.png`));
};

/** Post the save a critical hit asks of a struck token, as the attack that landed it does: the attack itself is the system's. */
export const criticalHit = (/** @type {Page} */ page, /** @type {string} */ attacker, /** @type {string} */ token) => page.evaluate(async ([by, at]) => {
  const { fromUuid } = /** @type {{ fromUuid: (ref: string) => Promise<never> }} */ (/** @type {unknown} */ (globalThis));
  const { criticalCard } = /** @type {typeof import("../../scripts/equipment/critical-hit.mjs")} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/equipment/critical-hit.mjs")));
  const { postOutcomeCard } = /** @type {{ postOutcomeCard: (card: object | null) => Promise<unknown> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/item-run.mjs")));
  await postOutcomeCard(criticalCard(await fromUuid(by ?? ""), { target: await fromUuid(at ?? "") }, { resolution: { isCritical: true } }));
}, [attacker, token]);

/** The next dice of this seat show these faces, `[face, sides]` each, and every one after them its highest. The test's end puts the dice back. */
export const faces = (/** @type {Page} */ page, /** @type {number[][]} */ next) => page.evaluate((list) => {
  const on = /** @type {{ __acksUniform?: () => number, CONFIG: { Dice: { randomUniform: () => number } } }} */ (/** @type {unknown} */ (globalThis));
  on.__acksUniform ??= on.CONFIG.Dice.randomUniform;
  const left = list.map(([face = 1, sides = 1]) => 1 - (face - 0.5) / sides);
  on.CONFIG.Dice.randomUniform = () => left.shift() ?? 0;
}, next);

/** Reword every row of a table in the world, as its own sheet does. */
export const reword = (/** @type {Page} */ page, /** @type {string} */ uuid, /** @type {string} */ from, /** @type {string} */ to) => page.evaluate(async ([ref, was, now]) => {
  /** @typedef {{ toObject: () => { results: object[] }, updateEmbeddedDocuments: (kind: string, rows: object[]) => Promise<unknown> }} Table */
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<Table> }} */ (/** @type {unknown} */ (globalThis));
  const table = await fromUuid(ref ?? "");
  /** @type {unknown} */
  const rows = JSON.parse(JSON.stringify(table.toObject().results).replaceAll(was ?? "", now ?? ""));
  await table.updateEmbeddedDocuments("TableResult", /** @type {object[]} */ (rows));
}, [uuid, from, to]);

/** What a monster's own sheet holds of how many are met: the wandering and the in-lair dice, on both lines, and the other flags of the module's own `more` names. */
export const numbersMet = (/** @type {string} */ wandering, /** @type {string} */ lair, more = {}) => {
  const side = { wandering: { number: wandering }, lair: { number: lair } };
  return { "acks-extras": { ...more, extras: { encounter: { dungeon: side, wilderness: side } } } };
};

/** The flags of a place that is the lair of a monster by its importer id; `group` names the one an earlier release's roll made. */
export const lairOfMonster = (/** @type {string} */ of, group = "") => ({ "acks-extras": { lair: { of, group, noted: "" } } });

/**
 * One variant of an imported template whose in-lair line gives a number of bodies, and which no import made a creature of
 * its own: the library's creature is used before the template. Stops the test as blocked where there is none.
 * @param {Page} page
 */
export async function importedVariant(page) {
  const found = await page.evaluate(async () => {
    /** @typedef {{ name: string, stamp?: string }} Creature */
    const { loadVariantCreatures } = /** @type {{ loadVariantCreatures: () => Promise<Creature[]> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/template-variants.mjs")));
    const { planLair } = /** @type {{ planLair: (doc: object, context: string) => { ok: boolean } }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/lair-logic.mjs")));
    const { byCookbookIdAsync } = /** @type {{ byCookbookIdAsync: (type: string, id: string, options: object) => Promise<object | null> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/library.mjs")));
    for (const each of await loadVariantCreatures()) {
      const { stamp = "", name } = each;
      if (stamp && planLair(each, "wilderness").ok && !(await byCookbookIdAsync("Actor", stamp, { original: true }))) return { id: stamp, name };
    }
    return null;
  });
  return found ?? blocked("needs import: the creatures of the Monstrous Manual that are variants of a template, and one of them that no book's places name");
}

/** The flags of a scene that is a place's own map. */
export const mapOfPlace = (/** @type {string} */ uuid) => ({ "acks-extras": { location: uuid } });

/** The actors of the world by a name, or that were not there before: what a press of the module's made. */
export const actorsNamed = (/** @type {Page} */ page, /** @type {string} */ name) => page.evaluate((wanted) => {
  const { game } = /** @type {{ game: { actors: { contents: { uuid: string, name: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.actors.contents.filter((one) => one.name === wanted).map(({ uuid }) => uuid);
}, name);

/** @typedef {{ id: string, uuid: string, actorId: string }} Piece */
/** @type {(page: Page, scene: string, actor: string) => Promise<{ fight: string, body: string }>} The fight an actor is in, by uuid, and its token on a map, by id. */
export const fighterOn = (page, scene, actor) => page.evaluate(([map, who]) => {
  const { game } = /** @type {{ game: { scenes: { get: (id: string) => { tokens: { contents: Piece[] } } }, combats: { contents: { uuid: string, combatants: { contents: Piece[] } }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return {
    fight: game.combats.contents.find(({ combatants }) => combatants.contents.some(({ actorId }) => actorId === who))?.uuid ?? "",
    body: game.scenes.get(map).tokens.contents.find(({ actorId }) => actorId === who)?.id ?? "",
  };
}, /** @type {[string, string]} */ ([scene, actor]));

/** The tokens of a scene as anyone may read them: whose, where, and whether players see them. */
export const tokensOn = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  /** @typedef {{ uuid: string, name: string, hidden: boolean, x: number, y: number, actor: { uuid: string, type: string } | null }} Token */
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ tokens: { contents: Token[] } }> }} */ (/** @type {unknown} */ (globalThis));
  return (await fromUuid(ref)).tokens.contents.map(({ uuid: token, name, hidden, x, y, actor }) => ({ uuid: token, name, hidden, x, y, actor: actor?.uuid ?? "", type: actor?.type ?? "" }));
}, uuid);

/** The address of every actor of the world now, so that those a press makes can be told apart and handed to the ledger. */
export const actorIds = (/** @type {Page} */ page) => page.evaluate(() => {
  const { game } = /** @type {{ game: { actors: { contents: { uuid: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.actors.contents.map(({ uuid }) => uuid);
});

/** What each wall of the scene on this seat's canvas is drawn in, with the Walls layer open: `#rrggbb` by the wall's address. */
export const wallInks = (/** @type {Page} */ page) => page.evaluate(() => {
  /** @typedef {{ document: { uuid: string }, _getWallColor: () => { valueOf: () => number } }} Wall */
  const { canvas } = /** @type {{ canvas: { walls: { active: boolean, activate: () => void, placeables: Wall[] } } }} */ (/** @type {unknown} */ (globalThis));
  if (!canvas.walls.active) canvas.walls.activate();
  return Object.fromEntries(canvas.walls.placeables.map((wall) => [wall.document.uuid, `#${wall._getWallColor().valueOf().toString(16).padStart(6, "0")}`]));
});

/** What the Generate Followers macro does for a selected character, on whichever seat presses it. */
export const openFollowers = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  /** @typedef {{ henchmen: { openFollowersDialog: (actor: object) => Promise<unknown> } }} Api */
  const { fromUuid, acksExtras } = /** @type {{ fromUuid: (at: string) => Promise<object>, acksExtras: Api }} */ (/** @type {unknown} */ (globalThis));
  void acksExtras.henchmen.openFollowersDialog(await fromUuid(ref));
}, uuid);

/** A reaction roll from one actor on another, thrown as its page stands when it opens. */
export const reactTo = (/** @type {Page} */ page, /** @type {string} */ from, /** @type {string} */ to) => page.evaluate(async ([by, at]) => {
  /** @typedef {{ influence: { roll: (actor: object, options: { targetActor: object }) => Promise<unknown> } }} Api */
  const { fromUuid, acksExtras } = /** @type {{ fromUuid: (ref: string) => Promise<object>, acksExtras: Api }} */ (/** @type {unknown} */ (globalThis));
  await acksExtras.influence.roll(await fromUuid(by ?? ""), { targetActor: await fromUuid(at ?? "") });
}, [from, to]);

/** What the imported tables of civilized encounters name in a terrain at one face of the die, `at` from 0 up to 1; null where none is imported. */
export const civilizedAt = (/** @type {Page} */ page, /** @type {string} */ terrain, /** @type {number} */ at) => page.evaluate(async ([key, face]) => {
  /** @typedef {{ civilizedDraw: (here: { terrain: string, rng: () => number }) => { ok: boolean, name?: string } }} Encounters */
  const { civilizedDraw } = /** @type {Encounters} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/formation/encounters.mjs")));
  return civilizedDraw({ terrain: key, rng: () => face }).name ?? null;
}, /** @type {[string, number]} */ ([terrain, at]));

/** The rows of an imported rules table that lead to another table, and those whose table is gone. */
export const linksOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  /** @typedef {{ documentName: string, results?: { contents: { documentUuid?: string }[] } }} Doc */
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<Doc | null> }} */ (/** @type {unknown} */ (globalThis));
  const table = await fromUuid(ref);
  const links = (table?.results?.contents ?? []).map((row) => row.documentUuid ?? "").filter(Boolean);
  const found = await Promise.all(links.map(async (at) => (await fromUuid(at).catch(() => null))?.documentName ?? ""));
  return { tables: found.filter((kind) => kind === "RollTable").length, gone: found.filter((kind) => !kind).length };
}, uuid);

/** Say a throw in the chat as an actor: the dice, and the words above them. */
export const sayRoll = (/** @type {Page} */ page, /** @type {string} */ uuid, /** @type {string} */ formula, /** @type {string} */ words) => page.evaluate(async ([ref, dice, flavor]) => {
  /** @typedef {{ evaluate: () => Promise<{ toMessage: (data: object) => Promise<unknown> }> }} Dice */
  /** @typedef {{ fromUuid: (at: string) => Promise<object>, Roll: new (formula: string) => Dice, ChatMessage: { getSpeaker: (of: object) => object } }} Table */
  const { fromUuid, Roll, ChatMessage } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const actor = await fromUuid(ref ?? "");
  await (await new Roll(dice ?? "").evaluate()).toMessage({ flavor, speaker: ChatMessage.getSpeaker({ actor }) });
}, [uuid, formula, words]);

/** Write to a document what a drag or a tool of Foundry's own would, `flags` and `system` paths included. */
const put = (/** @type {Page} */ page, /** @type {string} */ uuid, /** @type {object} */ change) => page.evaluate(async ([ref, data]) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ update: (change: object) => Promise<unknown> }> }} */ (/** @type {unknown} */ (globalThis));
  await (await fromUuid(ref)).update(/** @type {object} */ (data));
}, /** @type {[string, object]} */ ([uuid, change]));

/** Move a place inside another. */
export const reparent = (/** @type {Page} */ page, /** @type {string} */ uuid, /** @type {string} */ into) => put(page, uuid, { "system.parentUuid": into });

/** Draw a Region's one rectangle anew, or set the levels it is on. */
export const reshape = (/** @type {Page} */ page, /** @type {string} */ uuid, /** @type {{ x?: number, y?: number, width?: number, height?: number, levels?: string[] }} */ { levels, ...box }) => put(page, uuid, levels ? { levels } : { shapes: [{ type: "rectangle", rotation: 0, hole: false, ...box }] });

/** Duplicate a scene, as its tab's menu does; the copy's address. */
export const copyScene = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  /** @typedef {{ name: string, clone: (data: object, options: object) => Promise<{ uuid: string }> }} Scene */
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<Scene> }} */ (/** @type {unknown} */ (globalThis));
  const scene = await fromUuid(ref);
  return (await scene.clone({ name: `${scene.name} copy` }, { save: true })).uuid;
}, uuid);

/**
 * The world's maps of a book that stand under the ids the import gives them; a map made by an older version has another.
 * @param {Page} page
 * @param {string} book
 */
export const ownMapsOf = (page, book) => page.evaluate(async (prefix) => {
  /** @typedef {{ id: string, uuid: string, name: string, flags: Record<string, { cookbook?: { id?: string } } | undefined> }} Scene */
  const { isOwnMap } = /** @type {{ isOwnMap: (scene: Scene) => boolean }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/importer/adventure-binding.mjs")));
  const { game } = /** @type {{ game: { scenes: { contents: Scene[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.scenes.contents.filter((scene) => isOwnMap(scene) && scene.flags["acks-extras"]?.cookbook?.id?.startsWith(prefix)).map(({ uuid, name }) => ({ uuid, name }));
}, `${book}.`);

/** The ids of the levels a scene has now. */
export const levelsOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ levels: { contents: { id: string }[] } }> }} */ (/** @type {unknown} */ (globalThis));
  return (await fromUuid(ref)).levels.contents.map(({ id }) => id);
}, uuid);

/** Open the blood sacrifice window of a caster, as the Magic tab's control does. */
export const openSacrificeOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  const { openSacrifice } = /** @type {{ openSacrifice: (actor: object) => Promise<unknown> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/magic/sacrifice-open.mjs")));
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<object> }} */ (/** @type {unknown} */ (globalThis));
  await openSacrifice(await fromUuid(ref));
}, uuid);

/**
 * The books this world keeps on its server with their files, the smallest first.
 * @param {Page} page
 * @returns {Promise<{ id: string, src: string, size: number }[]>}
 */
const serverBooks = (page) => page.evaluate(() => {
  /** @typedef {{ type: string, src: string | null }} Sheet */
  /** @typedef {{ pages: Iterable<Sheet>, flags: Record<string, { shelf?: { book: string, size?: number } } | undefined> }} Journal */
  const { game } = /** @type {{ game: { journal: { contents: Journal[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.journal.contents.flatMap((entry) => {
    const [held, src] = [entry.flags["acks-extras"]?.shelf, [...entry.pages].find((sheet) => sheet.type === "pdf")?.src];
    return held && src ? [{ id: held.book, src, size: held.size ?? 0 }] : [];
  }).toSorted((a, b) => a.size - b.size);
});

/**
 * The two smallest books this world keeps on its server, each as a file on this machine a hand would pick (a book is past what Playwright takes as bytes), named by its title. Stops the test as blocked where it keeps fewer.
 * @param {Page} page
 */
export async function shelfBooks(page) {
  const [own, other] = await serverBooks(page);
  if (!own || !other) return blocked("needs two books added to the server on the Books tab");
  const file = async (/** @type {{ id: string, src: string }} */ { id, src }) => {
    const name = decodeURIComponent(src.split("/").pop() ?? `${id}.pdf`);
    const at = path.join(os.tmpdir(), "acks-extras-e2e-books", id, name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, await (await page.request.get(new URL(src, page.url()).href)).body());
    return { id, file: at };
  };
  return { own: await file(own), other: await file(other) };
}

/** @type {Set<string>} The books `offServer` took off, until `backOnServer`. */
const takenOff = new Set();

/**
 * Remove a book from the server on the Books tab, where the world keeps it there. Its journal and saved text go for every seat, so only
 * a copy of a world is touched: the one whose id E2E_WORLD_COPY gives.
 * @param {Page} page
 * @param {string} id
 */
export async function offServer(page, id) {
  if ((await serverBooks(page)).every((book) => book.id !== id)) return;
  const world = await page.evaluate(() => /** @type {{ game: { world: { id: string } } }} */ (/** @type {unknown} */ (globalThis)).game.world.id);
  if (process.env["E2E_WORLD_COPY"] !== world) blocked("takes a book off the server: needs a copy of a world, its id in E2E_WORLD_COPY");
  await openBooks(page);
  const row = page.locator(`[data-shelf-row="${id}"]`);
  const fold = page.locator("[data-books-panel] details:not([open])").filter({ has: row }).locator("> summary");
  if (await fold.count()) await fold.click();
  takenOff.add(id);
  await row.locator("button[data-unshelve]").click();
  await expect(row).toHaveCount(0, { timeout: 60_000 });
}

/** @type {(page: Page) => Promise<void>} Scan the folder on the Books tab, which puts back every book `offServer` took off. */
export async function backOnServer(page) {
  if (takenOff.size === 0) return;
  await openBooks(page);
  await page.locator("[data-books-panel] [data-shelf-scan]").click();
  await expect.poll(async () => {
    const kept = new Set((await serverBooks(page)).map(({ id }) => id));
    return [...takenOff].filter((id) => !kept.has(id));
  }, { message: "every book taken off is on the server again", timeout: 300_000 }).toEqual([]);
  takenOff.clear();
}

/**
 * The pages of a character's own journal, as this seat may read them; null where it may read none.
 * @param {Page} page
 * @param {string} uuid the character's
 */
export const characterPages = (page, uuid) => page.evaluate((ref) => {
  /** @typedef {{ uuid: string, visible: boolean, flags: Record<string, { characterJournal?: string } | undefined>, pages: { contents: { name: string, text: { content: string } }[] } }} Book */
  const { game } = /** @type {{ game: { journal: { contents: Book[] } } }} */ (/** @type {unknown} */ (globalThis));
  const entry = game.journal.contents.find((one) => one.flags["acks-extras"]?.characterJournal === ref);
  return entry?.visible ? { uuid: entry.uuid, pages: entry.pages.contents.map(({ name, text }) => ({ name, html: text.content })) } : null;
}, uuid);

/** @type {(page: Page) => Promise<void>} Open the importer's window on its Books tab, as the module does for a seat with books waiting. A window already open draws the tab anew, and answers once it has. */
export async function openBooks(page) {
  await page.evaluate(async () => {
    const { acksExtras } = /** @type {{ acksExtras: { importer: { gettingStarted: () => Promise<unknown> } } }} */ (/** @type {unknown} */ (globalThis));
    document.querySelector("[data-books-panel]")?.setAttribute("data-e2e-old", "");
    await acksExtras.importer.gettingStarted();
  });
  await expect(page.locator("[data-books-panel]:not([data-e2e-old])")).toBeVisible({ timeout: 30_000 });
}

/** The values a menu offers. */
export const offers = (/** @type {Locator} */ select) => select.locator("option").evaluateAll((options) => options.map((one) => one.getAttribute("value") ?? ""));

/** @type {(page: Page, way: { from: string, to: string, asks: boolean }) => Promise<void>} Draw a way from a square 1000 across and 800 down one map to the same of another, with the importer's own region data. */
export const wayBetween = (page, way) => page.evaluate(async ({ from, to, asks, rect }) => {
  /** @type {unknown} */
  const held = await import("/modules/acks-extras/scripts/importer/scene-binding.mjs");
  const { linkRegionData } = /** @type {{ linkRegionData: (end: object) => object }} */ (held);
  /** @typedef {{ createEmbeddedDocuments: (kind: string, data: object[]) => Promise<{ uuid: string }[]> }} Map */
  const { game } = /** @type {{ game: { scenes: { get: (id: string) => Map } } }} */ (/** @type {unknown} */ (globalThis));
  const end = { name: "Reed way", rect, mode: "teleport", links: ["reed"], book: "reed" };
  const [far] = await game.scenes.get(to).createEmbeddedDocuments("Region", [linkRegionData({ ...end, end: "reed.b", choice: true })]);
  await game.scenes.get(from).createEmbeddedDocuments("Region", [linkRegionData({ ...end, end: "reed.a", destinations: [far?.uuid ?? ""], choice: asks })]);
}, { ...way, rect: { x: 1000, y: 800, width: 200, height: 200 } });

/** @type {(page: Page, party: string) => Promise<{ scene: string, x: number }[]>} The maps an actor's tokens stand on, and how far along. */
export const standsOn = (page, party) => page.evaluate((id) => {
  const { game } = /** @type {{ game: { scenes: { contents: { id: string, tokens: { contents: { actorId: string, x: number }[] } }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.scenes.contents.flatMap((scene) => scene.tokens.contents.filter(({ actorId }) => actorId === id).map(({ x }) => ({ scene: scene.id, x })));
}, party);

/**
 * A compendium of the world's own that holds these actors, one after the other, on a page that has loaded none of them: it reads their names alone, as after a world's start.
 * @param {Page} page
 * @param {string} title
 * @param {((made: string[]) => object)[]} actors each one's data, from the uuids of those before it
 * @returns {Promise<{ pack: string, uuids: string[] }>}
 */
export async function shelfOf(page, title, actors) {
  const pack = await page.evaluate(async (name) => {
    const { foundry: api } = /** @type {{ foundry: { documents: { collections: { CompendiumCollection: { createCompendium: (data: object) => Promise<{ collection: string }> } } } } }} */ (/** @type {unknown} */ (globalThis));
    return (await api.documents.collections.CompendiumCollection.createCompendium({ type: "Actor", label: name, name: name.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-") })).collection;
  }, title);
  /** @type {string[]} */
  const uuids = [];
  for (const data of actors) uuids.push(await page.evaluate(async ([to, made]) => (await /** @type {{ Actor: { create: (data: object, options: object) => Promise<{ uuid: string }> } }} */ (/** @type {unknown} */ (globalThis)).Actor.create(made, { pack: to })).uuid, /** @type {[string, object]} */ ([pack, data(uuids)])));
  await rejoin(page);
  return { pack, uuids };
}

/** @type {(page: Page, pack: string) => Promise<unknown>} Take a compendium away again. */
export const dropShelf = (page, pack) => page.evaluate((id) => /** @type {{ game: { packs: { get: (id: string) => { deleteCompendium: () => Promise<unknown> } | undefined } } }} */ (/** @type {unknown} */ (globalThis)).game.packs.get(id)?.deleteCompendium().then(() => true), pack);

/** @type {(page: Page, uuid: string) => Promise<boolean>} Whether a page has only a compendium's list entry of a document, and not the document. */
export const onlyListed = (page, uuid) => page.evaluate((ref) => {
  const entry = /** @type {{ fromUuidSync: (uuid: string) => object | null }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(ref);
  return entry !== null && !("documentName" in entry);
}, uuid);

/** @type {(directory: Locator, selector: string) => Promise<Locator>} The entry `selector` names in a directory, with every closed folder that holds it opened, outermost first. */
export async function unfolded(directory, selector) {
  const entry = directory.locator(selector);
  await entry.waitFor({ state: "attached" });
  for (const folder of await directory.locator("[data-folder-id]").filter({ has: directory.page().locator(selector) }).all()) {
    if (!(await entry.isVisible())) await folder.locator('> [data-action="toggleFolder"]').click();
  }
  return entry;
}

/**
 * Bring an entry of a compendium into the world as a Judge does: the Compendium Packs tab, the compendium, and Import Entry on the entry's right-click menu.
 * @param {Page} page
 * @param {string} pack
 * @param {string} name
 * @param {string} [id] the entry's own, where the compendium holds two of the name
 * @returns {Promise<string>} the new actor's uuid
 */
export async function importEntry(page, pack, name, id = "") {
  const had = new Set(await actorsNamed(page, name));
  const made = async () => (await actorsNamed(page, name)).find((uuid) => !had.has(uuid)) ?? "";
  const shelf = await unfolded(await sidebarTab(page, "compendium"), `[data-pack="${pack}"]`);
  const win = await opens(shelf.locator('[data-action="activateEntry"]'));
  await win.getByRole("searchbox").fill(name);
  const entry = id ? win.locator(`[data-entry-id="${id}"]`) : win.locator("[data-entry-id]").filter({ has: page.getByText(name, { exact: true }) });
  await pressMenu(page, entry, await coreLabel(page, "COMPENDIUM.ImportEntry"));
  await expect.poll(made).not.toBe("");
  await shut(win);
  return made();
}

/** @type {(page: Page) => Promise<void>} Answer Repair on the question that comes before anything is deleted. */
export async function agreeRepair(page) {
  const asked = page.locator("dialog[open]").filter({ hasText: label("ACKS-IMPORTER.ui.repairTitle") });
  await expect(asked).toContainText(label("ACKS-IMPORTER.ui.repairKeeps"));
  await asked.locator('[data-action="yes"]').click();
}

/** The territory the viewed scene's Regions give the hex under a point of the screen. */
export const landAt = (/** @type {Page} */ page, /** @type {{ x: number, y: number }} */ at) => page.evaluate((point) => {
  /** @typedef {{ canvas: { scene: object, canvasCoordinatesFromClient: (at: object) => object }, acksExtras: { battlemap: { terrain: { layerValueAt: (scene: object, at: object, layer: string) => string | null } } } }} World */
  const { canvas, acksExtras } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  return acksExtras.battlemap.terrain.layerValueAt(canvas.scene, canvas.canvasCoordinatesFromClient(point), "territory");
}, at);

/** @type {(page: Page) => Promise<{ seen: boolean, holds: string[] }[]>} The areas drawn for open cards on the scene a seat looks at: whether that seat is shown each, and whose tokens Foundry counts in it. */
export const cardAreas = (page) => page.evaluate(() => {
  /** @typedef {{ flags: Record<string, { cardArea?: string } | undefined>, object?: { isVisible: boolean }, tokens: Iterable<{ name: string }> }} Region */
  const { canvas } = /** @type {{ canvas: { scene: { regions: { contents: Region[] } } } }} */ (/** @type {unknown} */ (globalThis));
  return canvas.scene.regions.contents.filter(({ flags }) => flags["acks-extras"]?.cardArea).map(({ object, tokens }) => ({ seen: object?.isVisible === true, holds: [...tokens].map(({ name }) => name).sort((one, two) => one.localeCompare(two)) }));
});
