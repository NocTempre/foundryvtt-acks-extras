// @ts-check
/**
 * What the walks of places and tables read off a page and set up that no sheet
 * makes in a few presses: a changed copy of an imported table, a crew aboard a
 * vessel, a magical work whose days are done. A spec reaches them through
 * `fixtures.mjs` and runs no page code itself.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { tagOf } from "./clients.mjs";
import { blocked, ROOT } from "./env.mjs";
import { openSheet, sidebarTab, tab } from "./helpers.mjs";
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

/** A table's rows in the order of its die, and what the module reads off one. */
const inOrder = (/** @type {TableData} */ data) => data.results.toSorted((a, b) => (a.range[0] ?? 0) - (b.range[0] ?? 0));
const rowOf = (/** @type {Row | undefined} */ result) => result?.flags?.["acks-extras"]?.row ?? {};

/** The words of a row a reader is shown. */
const WORDS = ["name", "text", "first", "second", "third"];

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
  const { data } = own;
  if (how === "marked") {
    for (const result of data.results) {
      const row = rowOf(result);
      for (const word of WORDS) if (typeof row[word] === "string" && row[word]) row[word] = `${row[word]} ${tag}`;
    }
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
  return key ?? id ?? name ?? "";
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
  /** @typedef {{ getFormationForActor: (actor: Flagged) => { id: string }, patchFormation: (id: string, change: (record: { travel?: { weather?: object } }) => void) => Promise<unknown> }} Model */
  /** @type {unknown} */
  const model = await import("/modules/acks-extras/scripts/formation/formation-model.mjs");
  const { getFormationForActor, patchFormation } = /** @type {Model} */ (model);
  const formation = getFormationForActor(await fromUuid(/** @type {string[]} */ (uuids)[0] ?? ""));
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
 * One variant of an imported template whose in-lair line gives a number of bodies. Stops the test as blocked where none was imported.
 * @param {Page} page
 */
export async function importedVariant(page) {
  const found = await page.evaluate(async () => {
    /** @typedef {{ name: string, stamp?: string }} Creature */
    const { loadVariantCreatures } = /** @type {{ loadVariantCreatures: () => Promise<Creature[]> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/template-variants.mjs")));
    const { planLair } = /** @type {{ planLair: (doc: object, context: string) => { ok: boolean } }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/lair-logic.mjs")));
    const one = (await loadVariantCreatures()).find((each) => each.stamp && planLair(each, "wilderness").ok);
    return one ? { id: one.stamp ?? "", name: one.name } : null;
  });
  return found ?? blocked("needs import: the creatures of the Monstrous Manual that are variants of a template");
}

/** The flags of a scene that is a place's own map. */
export const mapOfPlace = (/** @type {string} */ uuid) => ({ "acks-extras": { location: uuid } });

/** The actors of the world by a name, or that were not there before: what a press of the module's made. */
export const actorsNamed = (/** @type {Page} */ page, /** @type {string} */ name) => page.evaluate((wanted) => {
  const { game } = /** @type {{ game: { actors: { contents: { uuid: string, name: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.actors.contents.filter((one) => one.name === wanted).map(({ uuid }) => uuid);
}, name);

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
  /** @typedef {{ document: { uuid: string }, _getWallColor: () => number }} Wall */
  const { canvas } = /** @type {{ canvas: { walls: { active: boolean, activate: () => void, placeables: Wall[] } } }} */ (/** @type {unknown} */ (globalThis));
  if (!canvas.walls.active) canvas.walls.activate();
  return Object.fromEntries(canvas.walls.placeables.map((wall) => [wall.document.uuid, `#${wall._getWallColor().toString(16).padStart(6, "0")}`]));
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

/** The ids of the levels a scene has now. */
export const levelsOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ levels: { contents: { id: string }[] } }> }} */ (/** @type {unknown} */ (globalThis));
  return (await fromUuid(ref)).levels.contents.map(({ id }) => id);
}, uuid);

/** Open the blood sacrifice window of a caster, as the Magic tab's control does. */
export const openSacrificeOf = (/** @type {Page} */ page, /** @type {string} */ uuid) => page.evaluate(async (ref) => {
  const { openSacrifice } = /** @type {{ openSacrifice: (actor: object) => Promise<unknown> }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/magic/sacrifice-record-live.mjs")));
  const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<object> }} */ (/** @type {unknown} */ (globalThis));
  await openSacrifice(await fromUuid(ref));
}, uuid);

/**
 * The two smallest books this world keeps on its server, each as the file a hand would pick, named by its title. Stops the test as blocked where it keeps fewer.
 * @param {Page} page
 */
export async function shelfBooks(page) {
  const found = await page.evaluate(() => {
    /** @typedef {{ type: string, src: string | null }} Sheet */
    /** @typedef {{ pages: Iterable<Sheet>, flags: Record<string, { shelf?: { book: string, size?: number } } | undefined> }} Journal */
    const { game } = /** @type {{ game: { journal: { contents: Journal[] } } }} */ (/** @type {unknown} */ (globalThis));
    return game.journal.contents.flatMap((entry) => {
      const [held, src] = [entry.flags["acks-extras"]?.shelf, [...entry.pages].find((sheet) => sheet.type === "pdf")?.src];
      return held && src ? [{ id: held.book, src, size: held.size ?? 0 }] : [];
    }).toSorted((a, b) => a.size - b.size).slice(0, 2);
  });
  const [own, other] = found;
  if (!own || !other) return blocked("needs two books added to the server on the Books tab");
  const file = async (/** @type {{ id: string, src: string }} */ { id, src }) => ({
    id, file: { name: decodeURIComponent(src.split("/").pop() ?? `${id}.pdf`), mimeType: "application/pdf", buffer: await (await page.request.get(new URL(src, page.url()).href)).body() },
  });
  return { own: await file(own), other: await file(other) };
}

/** Open the importer's window on its Books tab, as the module does for a seat with books waiting. */
export const openBooks = (/** @type {Page} */ page) => page.evaluate(async () => {
  const { acksExtras } = /** @type {{ acksExtras: { importer: { gettingStarted: () => Promise<unknown> } } }} */ (/** @type {unknown} */ (globalThis));
  await acksExtras.importer.gettingStarted();
});

/** The values a menu offers. */
export const offers = (/** @type {Locator} */ select) => select.locator("option").evaluateAll((options) => options.map((one) => one.getAttribute("value") ?? ""));
