// @ts-check
/**
 * One adventure played through from its shelf to its last share of experience,
 * for the specs under `adventures/`. The party walks through every way between
 * two maps, stands in every place, fights whoever is there and whoever comes to
 * help, meets every entry of every wandering table once, sets off every trap, finds and
 * takes everything hidden or held, is paid what it is owed, and divides it all.
 *
 * What there is to do is read from the imported world, by cookbook id, so
 * nothing here names or counts anything of a book. What the world cannot tell
 * (a room the import left out, who comes to a fight late, which key opens what,
 * who talks, who pays) is in a file of the book's own, kept outside this
 * repository (`ADVENTURE_BOOKS`): `bookGaps` holds the world against its lists,
 * and the walk does its `deeds`. A deed no control of the module can do is a
 * fault that says so.
 *
 * A fault in one place is kept and the walk goes on, so one run lists them all.
 *
 * It is played in parts, each from the shelf to a share of experience of its own, so that one can run without the others:
 * `partOf` deals every step to exactly one. A step prints how long it took.
 */
import fs from "node:fs";
import path from "node:path";
import { blocked } from "./env.mjs";
import * as helpers from "./helpers.mjs";
import { expect, test } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc>, track: (uuid: string) => string }} Ledger */
/** @typedef {{ kind: string, uuid?: string | null, count?: number | null }} Hold */
/** @typedef {{ id: string, kind: string, ref: string | null, hidden: boolean, params: { holds?: Hold[], handled?: boolean, use?: { on?: boolean }, lock?: { locked?: boolean, keys?: { name: string }[] } }, state: { state?: string } }} Thing */
/** @typedef {{ uuid: string, cid: string, pack: string | null, parent: string, words: string, folk: number, draws: number, night: boolean, things: Thing[] }} Place */
/** @typedef {{ scene: string, x: number, y: number, level: string | null, elevation: number, first: boolean }} Spot  A corner for the party's token, and whether the place is the closest one there. */
/** @typedef {{ uuid: string, scene: string, kind: string, off: boolean, to: string[], dead: number }} Way */
/** @typedef {{ id: string, uuid: string, actor: string, member: string | null, side: number, hp: number }} Body */
/** @typedef {{ book: string, party: string[], only?: string, peaceful?: string[], maps?: string[] }} Adventure  `party` names its pregenerated characters, `only` the ids it covers where that is not the whole book, `peaceful` the places whose people, and those of every place in them, are met and not fought, `maps` the maps of other books its tables of wandering monsters are for. */
/** @typedef {{ part: number, of: number }} Part  Which part of the adventure is played, from 1, and of how many. */
/** @typedef {{ at: string, weight: number, night?: boolean, key?: string, act: () => Promise<unknown> }} Step  One thing the walk does: `weight` how much of a part it fills, `key` the place it is a visit to. */
/**
 * Something to do in a place beyond its creatures, traps and holds.
 * `arrive`: those of the places in `from` join its fight. `encounter`: a wandering monster is met there. `touch`: something acts when a hand is laid on it.
 * `key`: a key found in `from` opens its door or chest. `parley`: its people are talked to first, and paid `gp` for each member where they ask it.
 * `surrender`: the last of its foes yields. `reward`: people there pay `gp`, or the deed is worth `xp`.
 * @typedef {{ kind: "arrive" | "encounter" | "touch" | "key" | "parley" | "surrender" | "reward", at: string, from?: string[], of?: "door" | "chest", gp?: number, xp?: number }} Deed
 */
/** @typedef {{ foes?: string[], loot?: string[], trapped?: string[] }} Rooms  The places that hold creatures, treasure and traps. */
/** @typedef {Partial<Counts> & Rooms & { ids?: string[], deeds?: Deed[], met?: string[], tables?: Record<string, { rows: number, friendly?: number[], events?: number[] }> }} Book  `met`: the places whose own people are met and not fought. `tables`: each table of wandering monsters, its entries, the numbers whose creatures are met and not fought, and those that bring no creature. */
/** @typedef {{ table: string, number: number }[]} Path  The number each table lands on, from the one a map names down to the entry's own. */
/** @typedef {{ table: string, cid: string, scene: string, region: string | null, street: boolean, entries: { path: Path, beyond: boolean }[] }} Haunt  A table of wandering monsters, by uuid and cookbook id, on a map or a zone of it, `street` where a city or a district of it names it for its streets; an entry is `beyond` the adventure where it leads to a table of another book. */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, not: { toBe: (want: unknown) => Promise<void> }, toBeTruthy: () => Promise<void> }} Asked */

/**
 * A document as the page's own code reads it, of whichever type: only the fields this file asks for.
 * @typedef {object} Held
 * @property {string} id
 * @property {string} uuid
 * @property {string} name
 * @property {string} type
 * @property {string} documentName
 * @property {string | null} pack
 * @property {string | null} actorId
 * @property {boolean} actorLink
 * @property {boolean} disabled
 * @property {Held} parent
 * @property {Held | null} actor
 * @property {Held | null} combatant
 * @property {string} tokenId
 * @property {List} combatants
 * @property {Set<string>} statuses
 * @property {number} round
 * @property {{ x: number, y: number, level?: string | null, elevation?: number, disposition: number }} _source
 * @property {Iterable<string> & Levels} levels  a scene's levels, or the ids of a region's
 * @property {List} regions
 * @property {List} tokens
 * @property {List} behaviors
 * @property {List} items
 * @property {{ contents: { range: [number, number], documentUuid?: string | null }[] }} results
 * @property {List} walls
 * @property {number} door
 * @property {number} ds
 * @property {number[]} c
 * @property {{ x: number, y: number, width: number, height: number }} bounds
 * @property {{ bottom?: number }} elevation
 * @property {{ sizeX: number, sizeY: number }} grid
 * @property {{ hp?: { value: number }, regionUuid?: string, destinations?: Iterable<string>, tableUuid?: string | null, specialTableUuid?: string | null, quantity?: number, coppervalue?: number, details?: { xp: { value: number } } }} system
 * @property {(point: Point & { elevation: number }) => boolean} testPoint
 * @property {(scope: string, key: string) => string} getFlag
 * @property {(change: object) => Promise<unknown>} update
 * @property {() => Promise<unknown>} delete
 * @property {(on: boolean, how: object) => void} setTarget
 * @property {() => { scenes?: { _id: string }[], background?: { src?: string }, levels?: { background?: { src?: string } }[], flags?: Record<string, { cookbook?: { id?: string } }> }} toObject
 */
/** @typedef {{ get: (id: string) => { id: string, elevation?: { bottom?: number } } | undefined }} Levels */
/** @typedef {{ contents: Held[], size: number, get: (id: string) => Held | undefined, filter: (test: (doc: Held) => boolean) => Held[], find: (test: (doc: Held) => boolean) => Held | undefined, map: <T>(as: (doc: Held) => T) => T[], [Symbol.iterator]: () => Iterator<Held> }} List */
/** @typedef {{ collection: string, documentName: string, metadata: { packageType: string }, getIndex: (options: { fields: string[] }) => Promise<Iterable<Held>> }} Pack */
/** @typedef {{ met?: number }} Foe */
/** @typedef {{ filter: (test: (pack: Pack) => boolean) => Pack[], get: (id: string) => Pack }} Packs */
/**
 * What the page's own code reads of Foundry.
 * @typedef {object} Table
 * @property {{ actors: List & { importFromCompendium: (pack: Pack, id: string) => Promise<Held> }, scenes: List, folders: List, messages: List, combats: List, packs: Packs, collections: Map<string, List>, time: { worldTime: number, advance: (by: number) => Promise<number> }, settings: { get: (scope: string, key: string) => Record<string, { sceneId?: string, tokenId?: string, foes?: Foe[] } | undefined> } }} game
 * @property {(uuid: string, options?: { relative: Held }) => Held | null} fromUuidSync
 * @property {(uuid: string) => Promise<Held>} fromUuid
 * @property {{ applications: { instances: Map<string, { hasFrame: boolean, close: (how: object) => Promise<unknown> }> }, utils: { getProperty: (from: object, key: string) => unknown } }} foundry
 * @property {{ tokens: { get: (id: string) => Held }, animatePan: (view: Point & { duration: number }) => Promise<unknown> }} canvas
 * @property {{ Dice: { randomUniform: () => number } }} CONFIG
 * @property {() => number} [__acksUniform]
 */

/**
 * @typedef {object} Helpers
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, key: string) => Promise<string>} coreLabel
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 * @property {(page: Page, text: string) => Locator} dialog
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string, to: object) => Promise<void>} walkToken
 * @property {(page: Page, hour: number) => Promise<void>} advanceToHour
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{ uuid: string, pack: string | null, at: Record<string, unknown> }[]>} actorRows
 */
const { label, coreLabel, openSheet, tab, opens, shut, sidebarTab, settingsMenus, dialog, viewScene, stored, walkToken, advanceToHour, coin, rig, removeDoc, actorRows } = /** @type {Helpers} */ (/** @type {unknown} */ (helpers));

const HOSTILE = -1;
const OBSERVER = 2;
/** The dice a fight is thrown with: 0 is the highest face, just under 1 the lowest, a half the middle. */
const [BEST, WORST, MIDDLE] = [0, 0.999, 0.5];
/** Whole rounds in which nobody is hurt before a fight is called stuck, and the most turns one is given. */
const [STUCK_ROUNDS, MOST_TURNS] = [3, 1500];
const [NOON, NIGHT] = [12, 23];
/** The round of a fight in which those who come late are there. */
const LATE_ROUND = 2;
const COPPER_IN_GOLD = 100;
/** Core's state of a door that is locked. */
const LOCKED = 2;
const SEARCH = '[id^="acks-extras-scene-search-"]:not([id*="-body"])';
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const S = (key, data) => label(`ACKS-LOCATION.sceneSearch.${key}`, data);

/* ---------- what there is to do: plain data ---------- */

/** @type {(adventure: Adventure, cid: string) => boolean} Whether a cookbook id is of this adventure. */
export const covers = ({ book, only }, cid) => cid.startsWith(only ?? `${book}.`);

/** @type {(adventure: Adventure, place: { cid: string, parent: string }, places: Map<string, { cid: string, parent: string }>) => boolean} Whether a place, or one it lies in, is peaceful. */
export function peacefulAt({ peaceful = [] }, place, places) {
  /** @type {Set<string>} */
  const seen = new Set();
  for (let at = /** @type {{ cid: string, parent: string } | undefined} */ (place); at && !seen.has(at.cid); at = places.get(at.parent)) {
    if (peaceful.includes(at.cid)) return true;
    seen.add(at.cid);
  }
  return false;
}

/**
 * The places in the order they are walked: map by map, by day before by night, those with no map last. A place somebody comes
 * to help goes before the one they come from, and a lock after the place its key is found in.
 * @template {{ cid: string, night: boolean }} P
 * @param {P[]} places
 * @param {Map<string, { scene: string }>} spots by cookbook id
 * @param {Deed[]} [deeds]
 * @returns {P[]}
 */
export function route(places, spots, deeds = []) {
  const scenes = [...new Set(places.map(({ cid }) => spots.get(cid)?.scene ?? ""))].filter(Boolean);
  const rank = (/** @type {P} */ { cid, night }) => [night ? 1 : 0, spots.has(cid) ? scenes.indexOf(spots.get(cid)?.scene ?? "") : scenes.length];
  const sorted = [...places].sort((a, b) => {
    const [[na = 0, sa = 0], [nb = 0, sb = 0]] = [rank(a), rank(b)];
    return na - nb || sa - sb || a.cid.localeCompare(b.cid, "en", { numeric: true });
  });
  const byId = new Map(sorted.map((place) => [place.cid, place]));
  /** @type {Set<P>} */
  const out = new Set();
  /** @type {Set<string>} */
  const entered = new Set();
  const walk = (/** @type {string} */ cid) => {
    const place = byId.get(cid);
    if (!place || entered.has(cid)) return;
    entered.add(cid);
    for (const { kind, at, from = [] } of deeds) {
      if (kind === "arrive" && from.includes(cid)) walk(at);
      if (kind === "key" && at === cid) for (const source of from) walk(source);
    }
    out.add(place);
  };
  for (const { cid } of sorted) walk(cid);
  return [...out];
}

/**
 * One part of the walk: the steps whose middle, by weight, falls in its stretch, so that every step is in one part and in no other.
 * A place whose lock is opened with a key found elsewhere has the key's place visited first, in this part too.
 * @param {Step[]} steps
 * @param {Part} part
 * @param {Deed[]} [deeds]
 * @returns {Step[]}
 */
export function partOf(steps, { part, of }, deeds = []) {
  const whole = steps.reduce((n, { weight }) => n + weight, 0);
  let gone = 0;
  const own = steps.filter(({ weight }) => {
    const middle = (gone + weight / 2) / whole;
    gone += weight;
    return middle >= (part - 1) / of && middle < part / of;
  });
  /** @type {Set<Step>} */
  const out = new Set();
  /** @type {Set<Step>} */
  const entered = new Set();
  const add = (/** @type {Step} */ step) => {
    if (entered.has(step)) return;
    entered.add(step);
    const sources = new Set(deeds.filter(({ kind, at }) => kind === "key" && at === step.key).flatMap(({ from = [] }) => from));
    for (const source of steps.filter(({ key }) => key !== undefined && sources.has(key))) add(source);
    out.add(step);
  };
  for (const step of own) add(step);
  return [...out];
}

/** @typedef {{ maps: number, places: number, inhabited: number, traps: number, hidden: number, holds: number, ways: number, pregens: number }} Counts */

/** @type {(world: { places: { folk: number, draws: number, things: Thing[] }[], maps: unknown[], ways: unknown[], pregens: unknown[] }) => Counts} What an adventure comes to, as the book's file counts it. */
export function countsOf({ places, maps, ways, pregens }) {
  const things = places.flatMap((place) => place.things);
  return {
    maps: maps.length, places: places.length, ways: ways.length, pregens: pregens.length,
    inhabited: places.filter((place) => place.folk + place.draws > 0).length,
    traps: things.filter((thing) => thing.kind === "trap").length,
    hidden: things.filter((thing) => thing.hidden).length,
    holds: things.reduce((n, thing) => n + (thing.params.holds?.length ?? 0), 0),
  };
}

/** @type {(places: { cid: string, folk: number, draws: number, things: Thing[] }[]) => Required<Rooms>} Which places hold creatures, treasure and traps. */
export function roomsOf(places) {
  const where = (/** @type {(place: { folk: number, draws: number, things: Thing[] }) => boolean} */ holds) => places.filter((place) => holds(place)).map(({ cid }) => cid);
  return {
    foes: where(({ folk, draws }) => folk + draws > 0),
    loot: where(({ things }) => things.some(({ params }) => (params.holds?.length ?? 0) > 0)),
    trapped: where(({ things }) => things.some(({ kind }) => kind === "trap")),
  };
}

/** @typedef {Counts & Required<Rooms> & { ids: string[], tables: Record<string, number> }} World  `tables`: how many entries each table of wandering monsters on a map has. */

/** What each list of rooms is a list of, in a fault's words. */
const HELD_IN = Object.freeze({ foes: "creatures", loot: "treasure", trapped: "a trap" });

/** A room of a number the book gives to several, which the world holds as `<number>-r` and more. */
const ROOM_OF = /-r[a-z]*\d*$/u;

/** @type {(book: Book, world: World) => string[]} What the book's file lists or counts and the world does not match. A place the world has beyond the list is no fault: a book gives several rooms one number, and what the number holds may be in any of them. */
export function differences({ ids = [], foes = [], loot = [], trapped = [], deeds = [], tables = {}, met: _met, ...counts }, world) {
  const has = new Set(world.ids);
  const lists = { foes, loot, trapped };
  return [
    ...[...ids, ...deeds.flatMap(({ at, from = [] }) => [at, ...from])].filter((id, n, all) => !has.has(id) && all.indexOf(id) === n).map((id) => `the book has ${id} and the world does not`),
    ...Object.entries(HELD_IN).flatMap(([key, what]) => {
      const list = /** @type {keyof Rooms} */ (key);
      const held = new Set(world[list].flatMap((id) => [id, id.replace(ROOM_OF, "")]));
      const empty = lists[list].filter((id) => !held.has(id));
      return empty.length > 0 ? [`the book gives ${what} to ${String(lists[list].length)} places and the world gives none to ${String(empty.length)} of them: ${empty.join(", ")}`] : [];
    }),
    ...Object.entries(tables).filter(([cid, { rows }]) => world.tables[cid] !== rows).map(([cid, { rows }]) => `${cid}: ${String(rows)} entries in the book, ${String(world.tables[cid] ?? 0)} on a map or a zone of the world`),
    ...Object.entries(counts).filter(([key, n]) => world[/** @type {keyof Counts} */ (key)] !== n).map(([key, n]) => `${key}: ${String(n)} in the book, ${String(world[/** @type {keyof Counts} */ (key)])} in the world`),
  ];
}

/** A sum of coin, and a creature's stat line, as a book sets them in a place's words. */
const [COIN_TOLD, FOES_TOLD] = [/\d[\d,]*\s?(?:cp|sp|ep|gp|pp)\b/iu, /\bAC\s?-?\d.{1,60}\bHD\s?\d/iu];

/**
 * What an adventure's words tell of that no place of it holds: an import that brings its rooms with nothing in them would
 * otherwise be played through in peace.
 * @type {(places: { cid: string, words: string, folk: number, draws: number, things: Thing[] }[]) => string[]}
 */
export function untold(places) {
  const plain = places.map((place) => ({ ...place, words: place.words.replaceAll(/<[^>]*>/gu, " ") }));
  const rich = plain.filter(({ words }) => COIN_TOLD.test(words));
  const foes = plain.filter(({ words }) => FOES_TOLD.test(words));
  return [
    ...(rich.length > 0 && places.every(({ things }) => things.every(({ params }) => !params.holds?.length)) ? [`${String(rich.length)} places name coin in their words and none holds any: ${rich.slice(0, 10).map(({ cid }) => cid).join(", ")}`] : []),
    ...(foes.length > 0 && places.every(({ folk, draws }) => folk + draws === 0) ? [`${String(foes.length)} places give a creature's figures in their words and none lists a creature: ${foes.slice(0, 10).map(({ cid }) => cid).join(", ")}`] : []),
  ];
}

/** @type {(adventure: Adventure) => Book} The book's own rooms, counts and deeds, from the folder `ADVENTURE_BOOKS` names; blocks where there is none. */
function readBook({ book }) {
  const file = path.join(process.env["ADVENTURE_BOOKS"] ?? "", `${book}.json`);
  if (!process.env["ADVENTURE_BOOKS"] || !fs.existsSync(file)) blocked(`ADVENTURE_BOOKS names no folder holding ${book}.json, the book's own rooms and deeds`);
  /** @type {unknown} */
  const read = JSON.parse(fs.readFileSync(file, "utf8"));
  return /** @type {Book} */ (read);
}

/* ---------- reading the world ---------- */

/** @type {(page: Page, adventure: Adventure) => Promise<Place[]>} The adventure's places, the world's own before a shelf's. */
async function readPlaces(page, adventure) {
  const rows = await page.evaluate(async () => {
    const { game, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
    const at = (/** @type {object} */ src, /** @type {string} */ key) => api.utils.getProperty(src, key);
    const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
    const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? /** @type {Partial<Thing>[]} */ (value) : []);
    const row = (/** @type {object} */ src, /** @type {string} */ uuid, /** @type {string | null} */ pack) => ({
      uuid, pack, cid: text(at(src, "flags.acks-extras.cookbook.id")), parentUuid: text(at(src, "system.parentUuid")), words: text(at(src, "system.notes")),
      folk: list(at(src, "system.roster")).length, draws: Number(at(src, "system.pool.draws")) || 0, night: at(src, "system.pool.night") === true,
      things: list(at(src, "flags.acks-extras.things")).map((t) => ({ id: t.id ?? "", kind: t.kind ?? "", ref: t.ref ?? null, hidden: t.hidden === true, params: t.params ?? {}, state: t.state ?? {} })),
    });
    const type = "acks-extras.location";
    const found = game.actors.filter((a) => a.type === type).map((a) => row(a._source, a.uuid, null));
    const fields = ["type", "system.parentUuid", "system.notes", "system.roster", "system.pool", "flags.acks-extras.cookbook", "flags.acks-extras.things"];
    for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Actor")) {
      for (const e of await pack.getIndex({ fields })) if (e.type === type) found.push(row(e, e.uuid, pack.collection));
    }
    return found;
  });
  const own = rows.filter((row) => covers(adventure, row.cid));
  /** @type {Map<string, string>} */
  const byUuid = new Map(own.map((row) => [row.uuid, row.cid]));
  /** @type {Map<string, Place>} */
  const places = new Map();
  for (const { parentUuid, ...row } of own) if (!places.has(row.cid) || !row.pack) places.set(row.cid, { ...row, parent: byUuid.get(parentUuid) ?? "" });
  return [...places.values()];
}

/** @type {(page: Page) => Promise<{ id: string, cid: string, pictures: string[] }[]>} The world's maps, with the pictures they draw. */
async function readMaps(page) {
  return page.evaluate(() => {
    const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
    return game.scenes.map((scene) => {
      const { background, levels = [], flags } = scene.toObject();
      const pictures = [background, ...levels.map((level) => level.background)].flatMap((picture) => picture?.src ?? []);
      return { id: scene.id, cid: flags?.["acks-extras"]?.cookbook?.id ?? "", pictures };
    });
  });
}

/** @type {(page: Page, scenes: string[]) => Promise<Way[]>} Every way out of these maps that core carries a token through. */
const readWays = (page, scenes) => page.evaluate((ids) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const regions = game.scenes.filter((scene) => ids.includes(scene.id)).flatMap((scene) => scene.regions.contents);
  return regions.flatMap((region) => region.behaviors.filter((way) => ["teleportToken", "changeLevel"].includes(way.type)).map((way) => {
    const ends = [...(way.system.destinations ?? [])].map((uuid) => fromUuidSync(uuid, { relative: way })?.parent.id ?? "");
    return { uuid: region.uuid, scene: region.parent.id, kind: way.type, off: way.disabled, to: ends.filter(Boolean), dead: ends.filter((end) => end === "").length };
  }));
}, scenes);

/**
 * Where the party's token stands to be in each of these places or regions: a cell of its area whose middle lies in it, the
 * first that no other place claims before it. A place with no Region answers its own token's spot; one with neither, none.
 * @type {(page: Page, uuids: string[]) => Promise<Record<string, Spot>>}
 */
const readSpots = (page, uuids) => page.evaluate((list) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const areaOf = (/** @type {Held} */ place) => fromUuidSync(place.system.regionUuid ?? "");
  const claims = game.actors.filter((actor) => actor.type === "acks-extras.location").flatMap((place) => areaOf(place) ?? []);
  const tokens = game.scenes.contents.flatMap((scene) => scene.tokens.contents);
  // A quarter of a cell at a time, so that a closet narrower than a cell still has a spot.
  const inside = (/** @type {Held} */ region) => {
    const { bounds, parent: scene } = region;
    const { sizeX, sizeY } = scene.grid;
    const level = scene.levels.get([...region.levels][0] ?? "");
    const elevation = Number(level?.elevation?.bottom ?? region.elevation.bottom) || 0;
    const others = claims.filter((other) => other.parent === scene && other !== region);
    /** @type {Spot | null} */
    let spare = null;
    for (let y = bounds.y + sizeY / 8; y < bounds.y + bounds.height; y += sizeY / 4) {
      for (let x = bounds.x + sizeX / 8; x < bounds.x + bounds.width; x += sizeX / 4) {
        const point = { x, y, elevation };
        if (!region.testPoint(point)) continue;
        const first = others.every((other) => !other.testPoint(point));
        const spot = { scene: scene.id, x: Math.round(x - sizeX / 2), y: Math.round(y - sizeY / 2), level: level?.id ?? null, elevation, first };
        if (first) return spot;
        spare ??= spot;
      }
    }
    return spare;
  };
  const pinned = (/** @type {Held} */ place) => {
    const pin = tokens.find((token) => token.actorId === place.id);
    return pin ? { scene: pin.parent.id, x: pin._source.x, y: pin._source.y, level: pin._source.level ?? null, elevation: pin._source.elevation ?? 0, first: true } : null;
  };
  return Object.fromEntries(list.flatMap((uuid) => {
    const doc = fromUuidSync(uuid);
    if (!doc) return [];
    const region = doc.documentName === "Region" ? doc : areaOf(doc);
    const spot = region ? inside(region) : pinned(doc);
    return spot ? [[uuid, spot]] : [];
  }));
}, uuids);

/** @type {(page: Page, scenes: string[], own: string) => Promise<Haunt[]>} Each table of the adventure's wandering monsters that these maps, their zones or their districts name, once, with every entry of it and of the adventure's tables it leads to; `own` begins the adventure's cookbook ids. */
const readHaunts = (page, scenes, own) => page.evaluate(async ({ ids, prefix }) => {
  const { game, foundry: api, fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const read = (/** @type {object} */ from, /** @type {string} */ key) => {
    const value = api.utils.getProperty(from, key);
    return typeof value === "string" ? value : "";
  };
  const idOf = (/** @type {Held} */ doc) => read(doc, "flags.acks-extras.cookbook.id");
  const entriesOf = async (/** @type {Held} */ table, /** @type {Path} */ above) => {
    /** @type {Haunt["entries"]} */
    const out = [];
    for (const { range, documentUuid } of table.results.contents) {
      const steps = [...above, { table: table.uuid, number: range[0] }];
      const next = documentUuid ? await fromUuid(documentUuid) : null;
      const leads = next?.documentName === "RollTable" && above.every((step) => step.table !== next.uuid);
      if (leads && idOf(next).startsWith(prefix)) out.push(...(await entriesOf(next, steps)));
      else out.push({ path: steps, beyond: leads });
    }
    return out;
  };
  const maps = game.scenes.filter((scene) => ids.includes(scene.id));
  const behaviors = maps.flatMap((scene) => scene.regions.contents).flatMap((region) => region.behaviors.contents);
  const zones = behaviors.map(({ type, system, parent: { uuid, parent: scene } }) => ({
    table: (type === "acks-extras.encounterZone" ? system.tableUuid : system.specialTableUuid) ?? "",
    street: type !== "acks-extras.encounterZone", scene: scene.id, region: /** @type {string | null} */ (uuid),
  }));
  const whole = maps.flatMap((scene) => [["encounters", false], ["incidents", true]].map(([key, street]) => ({ table: read(scene, `flags.acks-extras.battlemap.${String(key)}.tableUuid`), street: street === true, scene: scene.id, region: null })));
  const named = [...zones, ...whole].filter(({ table }, n, all) => table !== "" && all.findIndex((other) => other.table === table) === n);
  const haunts = await Promise.all(named.map(async (haunt) => {
    const table = await fromUuid(haunt.table);
    return { ...haunt, cid: idOf(table), entries: await entriesOf(table, []) };
  }));
  return haunts.filter(({ cid }) => cid.startsWith(prefix));
}, { ids: scenes, prefix: own });

/** @type {(page: Page, scene: string) => Promise<{ uuid: string, x: number, y: number, keys: string[] }[]>} The locked doors of a map that name a key: where each stands, and its keys' names. */
const readLocks = (page, scene) => page.evaluate(([id, locked]) => {
  const { game, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return (game.scenes.get(id)?.walls.contents ?? []).filter((wall) => wall.door > 0 && wall.ds === locked).flatMap((wall) => {
    const keys = /** @type {{ name: string }[] | undefined} */ (api.utils.getProperty(wall, "flags.acks-extras.door.keys"));
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = wall.c;
    return keys && keys.length > 0 ? [{ uuid: wall.uuid, x: (x0 + x1) / 2, y: (y0 + y1) / 2, keys: keys.map(({ name }) => name) }] : [];
  });
}, /** @type {const} */ ([scene, LOCKED]));

/** @type {(page: Page, scene: string) => Promise<Body[]>} The bodies on a map: each token with an actor that has hit points, its side and what is left of them. */
const readBodies = (page, scene) => page.evaluate((id) => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return (game.scenes.get(id)?.tokens.contents ?? []).flatMap((token) => {
    const { actor } = token;
    return actor?.system.hp ? [{ id: token.id, uuid: token.uuid, actor: actor.uuid, member: token.actorLink ? token.actorId : null, side: token._source.disposition, hp: actor.system.hp.value }] : [];
  });
}, scene);

/** @type {(page: Page) => Promise<Set<string>>} Everything the world holds. */
const census = async (page) => new Set(await page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return [...game.collections.values(), game.folders].flatMap((collection) => collection.contents.map((doc) => doc.uuid));
}));

/** @type {(page: Page) => Promise<number>} How many cards the chat holds. */
const messages = (page) => page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return game.messages.size;
});

/** @type {(page: Page) => Promise<number>} What the world's clock reads. */
const clockOf = (page) => page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return game.time.worldTime;
});

/** @type {(page: Page, partyUuid: string) => Promise<{ scene: string | null, token: string | null, level: string | null, foes: number }>} Where the party stands, and how many creatures its record counts. */
const standing = (page, partyUuid) => page.evaluate((uuid) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const record = game.settings.get("acks-extras", "formations")[fromUuidSync(uuid)?.getFlag("acks-extras", "formationId") ?? ""];
  const token = game.scenes.get(record?.sceneId ?? "")?.tokens.get(record?.tokenId ?? "") ?? null;
  return { scene: token?.parent.id ?? null, token: token?.uuid ?? null, level: token?._source.level ?? null, foes: (record?.foes ?? []).reduce((n, row) => n + (Number(row.met) || 0), 0) };
}, partyUuid);

/** @type {(page: Page, uuids: string[]) => Promise<Doc[]>} Import documents from their shelf, as **Import** on a compendium's menu does. */
const imported = (page, uuids) => page.evaluate(async (list) => {
  const { game, fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const out = [];
  for (const uuid of list) {
    const doc = await fromUuid(uuid);
    const made = doc.pack ? await game.actors.importFromCompendium(game.packs.get(doc.pack), doc.id) : doc;
    out.push({ id: made.id, uuid: made.uuid, name: made.name });
  }
  return out;
}, uuids);

/* ---------- the walk ---------- */

/** One party's play through one adventure. */
class Playthrough {
  /** @type {string[]} What went wrong, each with the id of the place it went wrong at. */
  wrong = [];
  /** @type {string[]} What the walk leaves out by design, which the run's own record lists. */
  left = [];
  /** @type {Record<string, number>} */
  done = { maps: 0, ways: 0, places: 0, fights: 0, felled: 0, met: 0, traps: 0, found: 0, taken: 0, late: 0, wandering: 0, talks: 0, yielded: 0, unlocked: 0, paid: 0 };
  /** @type {Record<string, number>} How many seconds each step took. */
  pace = {};
  /** @type {Doc[]} */
  members = [];
  /** @type {Doc} */
  party = { id: "", uuid: "", name: "" };
  /** @type {Map<string, Place>} The adventure's places, by cookbook id. */
  places = new Map();
  /** @type {Set<string>} The places whose people came to another's fight. */
  #emptied = new Set();
  /** Experience the book gives for a deed itself, and the coin the party took, in copper. */
  #story = 0;
  #coin = 0;
  #taker = 0;

  /**
   * @param {Page} page the Judge's
   * @param {Ledger} ledger
   * @param {Adventure} adventure
   * @param {Deed[]} deeds
   */
  constructor(page, ledger, adventure, deeds) {
    this.page = page;
    this.ledger = ledger;
    this.adventure = adventure;
    this.deeds = deeds;
  }

  /** The deeds of one kind in a place. */
  due(/** @type {Deed["kind"]} */ kind, /** @type {string} */ cid) {
    return this.deeds.filter((deed) => deed.kind === kind && deed.at === cid);
  }

  /** Count one more thing done. */
  tally(/** @type {string} */ what, by = 1) {
    this.done[what] = (this.done[what] ?? 0) + by;
  }

  /** What the members' coin comes to, in copper. */
  async purses() {
    let sum = 0;
    for (const { uuid } of this.members) sum += await coin(this.page, uuid);
    return sum;
  }

  /** Do one part of the walk; a fault in it is kept, the windows it left are closed, and the walk goes on. */
  async part(/** @type {string} */ at, /** @type {() => Promise<unknown>} */ act) {
    const [began, faults] = [Date.now(), this.wrong.length];
    await test.step(at, async () => {
      try {
        await act();
      } catch (error) {
        const said = error instanceof Error ? error.message : String(error);
        if (said.startsWith("BLOCKED: ")) throw error;
        this.wrong.push(`${at}: ${said.split("\n").slice(0, 6).join(" ")}`);
        await this.clear();
      }
    });
    const seconds = Math.round((Date.now() - began) / 1000);
    this.pace[at] = seconds;
    console.log(`  ${at}: ${String(seconds)} s${this.wrong.length > faults ? ", a fault" : ""}`);
  }

  /** End any fight, close every window and give the seat its true dice back. */
  async clear() {
    await this.page.evaluate(async () => {
      const { game, foundry: api, CONFIG: config, __acksUniform: dice } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      for (const app of [...api.applications.instances.values()].filter((a) => a.hasFrame)) await app.close({ animate: false }).catch(() => null);
      for (const combat of [...game.combats]) await combat.delete();
      if (dice) config.Dice.randomUniform = dice;
    });
  }

  /** Press the tracker's button of this core wording. */
  async press(/** @type {string} */ key) {
    await this.page.locator("#combat").getByRole("button", { name: await coreLabel(this.page, key), exact: true }).click();
  }

  /** Take every map of the book out of its shelf: Manage Imports, Adventures, **Take out all**. */
  async takeOut() {
    const menus = await settingsMenus(this.page);
    const win = await opens(menus.filter({ hasText: label("ACKS-IMPORTER.manager.menuLabel") }));
    await tab(win, "adventures");
    const all = win.locator(`[data-action="adventureTakeAll"][data-book="${this.adventure.book}"]`);
    if ((await all.count()) === 0) blocked(`no map of ${this.adventure.book} waits on its shelf`);
    await all.click();
    await expect(all).toHaveCount(0, { timeout: 600_000 });
    const held = new Set((await readMaps(this.page)).map(({ cid }) => cid));
    for (const cid of (this.adventure.maps ?? []).filter((map) => !held.has(map))) await this.takeOutMap(win, cid);
    await this.clear();
  }

  /** Take one map of another book out of its shelf, by the button of its row. */
  async takeOutMap(/** @type {Locator} */ win, /** @type {string} */ cid) {
    const book = cid.slice(0, cid.indexOf("."));
    const scene = await this.page.evaluate(async (id) => {
      const { game, fromUuid, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Adventure")) {
        for (const { uuid } of await pack.getIndex({ fields: [] })) {
          const { scenes = [] } = (await fromUuid(uuid)).toObject();
          const map = scenes.find((source) => api.utils.getProperty(source, "flags.acks-extras.cookbook.id") === id);
          if (map) return map._id;
        }
      }
      return "";
    }, cid);
    const press = win.locator(`[data-action="adventureTakeOut"][data-book="${book}"][data-scenes="${scene}"]`);
    if (!scene || (await press.count()) === 0) blocked(`${cid}, a map this adventure's encounters are on, is in no world and waits on no shelf`);
    const list = win.locator(`[data-maps-book="${book}"]`);
    if ((await list.getAttribute("open")) === null) await list.locator("summary").click();
    await press.click();
    await expect(press).toHaveCount(0, { timeout: 600_000 });
  }

  /** Import the pregenerated characters and drag each onto a new party's Order tab. */
  async gather(/** @type {string[]} */ shelved) {
    this.members = await imported(this.page, shelved);
    this.party = await this.ledger.create("Actor", { name: `Party of ${this.adventure.book}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
    const sheet = await openSheet(this.page, this.party.uuid);
    await tab(sheet, "order");
    const directory = await sidebarTab(this.page, "actors");
    for (const member of this.members) {
      // An imported character is filed in a folder, which the directory opens as it is searched.
      await directory.locator('input[type="search"]').fill(member.name);
      await directory.locator(`[data-entry-id="${member.id}"]`).dragTo(sheet);
      await expect(sheet.locator(`li[data-actor-id="${member.id}"]`)).toBeVisible();
    }
    await directory.locator('input[type="search"]').fill("");
    await shut(sheet);
  }

  /** Stand the party at a spot: walked there on the same map, taken up and put down on another. */
  async stand(/** @type {Spot} */ { scene, x, y, level, elevation }) {
    const at = { x, y, elevation, ...(level ? { level } : {}) };
    const now = await standing(this.page, this.party.uuid);
    if (now.scene === scene && now.token) {
      await walkToken(this.page, now.token, at);
    } else {
      if (now.token) await removeDoc(this.page, now.token);
      await this.ledger.create("Token", { name: this.party.name, actorId: this.party.id, ...at }, { parent: `Scene.${scene}` });
    }
    await expect.poll(async () => (await standing(this.page, this.party.uuid)).scene).toBe(scene);
    await viewScene(this.page, scene);
  }

  /** Open a map: its pictures are served and its canvas draws. */
  async openMap(/** @type {{ id: string, pictures: string[] }} */ { id, pictures }) {
    expect(pictures.length, "pictures the map draws").toBeGreaterThan(0);
    for (const src of pictures) expect((await this.page.request.get(new URL(src, this.page.url()).href)).ok(), "the map's picture is served").toBe(true);
    await viewScene(this.page, id);
    this.done["maps"] = (this.done["maps"] ?? 0) + 1;
  }

  /** Walk the party through a way and see it come out at the other end. A way the import left switched off, a secret one, is switched on first, as its find does. */
  async goThrough(/** @type {Way} */ way, /** @type {Spot | undefined} */ spot) {
    expect(way.dead, "ends that are gone").toBe(0);
    expect(spot, "a spot inside the way").toBeTruthy();
    if (!spot) return;
    if (way.kind === "teleportToken") expect(way.to.length, "ends it leads to").toBeGreaterThan(0);
    if (way.off) {
      await this.page.evaluate(async ([uuid, type]) => {
        const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const region = await fromUuid(uuid ?? "");
        await region.behaviors.find((behavior) => behavior.type === type)?.update({ disabled: false });
      }, [way.uuid, way.kind]);
    }
    // Set down in the map's corner, so that the walk to the way enters it.
    await this.stand({ ...spot, x: 0, y: 0 });
    const from = await standing(this.page, this.party.uuid);
    if (from.token) await walkToken(this.page, from.token, { x: spot.x, y: spot.y });
    const asks = this.page.locator("dialog[open]");
    const moved = async () => {
      const now = await standing(this.page, this.party.uuid);
      return way.kind === "changeLevel" ? now.level !== from.level : now.scene !== null && way.to.includes(now.scene) && now.token !== from.token;
    };
    await expect.poll(async () => (await asks.count()) > 0 || moved(), { timeout: 30_000 }).toBe(true);
    if ((await asks.count()) > 0) {
      const choice = asks.locator("select");
      if ((await choice.count()) > 0) await helpers.pickFrom(choice, { index: 0 });
      await asks.locator('button[data-action="yes"], button[data-action="ok"], button[type="submit"]').first().click();
    }
    await expect.poll(moved, { message: "the party comes out at the other end", timeout: 30_000 }).toBe(true);
    this.done["ways"] = (this.done["ways"] ?? 0) + 1;
  }

  /** Put everyone of a place on the map from its People tab, and answer the bodies that came; `inView` puts them in the middle of the seat's view and not in the place. */
  async placeOut(/** @type {Place} */ place, /** @type {string} */ scene, /** @type {boolean} */ hostile, inView = false) {
    const before = new Set((await readBodies(this.page, scene)).map(({ id }) => id));
    const sheet = await openSheet(this.page, place.uuid);
    await tab(sheet, "people");
    const win = await opens(sheet.locator('[data-action="openOccupants"]').first());
    await win.locator('[data-field="hidden"]').uncheck();
    if (inView) await win.locator('select[data-field="anchor"]').selectOption("view");
    if (hostile) await win.locator('select[data-field="side"]').selectOption(String(HOSTILE));
    await rig(this.page, MIDDLE);
    for (const row of await win.locator("tr[data-key]").all()) {
      const die = row.locator('[data-action="rollCount"]');
      if ((await die.count()) > 0) await die.click();
      const count = row.locator('input[data-field="count"]');
      // A line that may come to nobody is met once all the same.
      if ((await count.count()) > 0 && (await count.inputValue()) === "0") await count.fill("1");
      const tick = row.locator('input[data-field="tick"]');
      if (await tick.isEnabled()) await tick.check();
    }
    await win.locator('[data-action="placeOut"]').click();
    const came = async () => (await readBodies(this.page, scene)).filter(({ id }) => !before.has(id));
    await expect.poll(async () => (await came()).length, { message: "bodies on the map" }).toBeGreaterThan(0);
    await shut(win);
    await shut(sheet);
    return came();
  }

  /** Take the living back into their place. */
  async recall(/** @type {Place} */ place) {
    const sheet = await openSheet(this.page, place.uuid);
    await tab(sheet, "people");
    await sheet.locator('[data-action="recallOccupants"]').first().click();
    await shut(sheet);
  }

  /** An actor's own sheet, on the tab its throws are on: a character's Rolls, a creature's Statblock. */
  async rollsOf(/** @type {string} */ actor) {
    let sheet = await openSheet(this.page, actor);
    // A creature opens as its small card, whose first button opens the full sheet.
    const full = sheet.locator('[data-action="fcOpenFull"]').first();
    if ((await full.count()) > 0) sheet = await opens(full);
    await tab(sheet, (await sheet.locator('.tab[data-tab="rolls"]').count()) > 0 ? "rolls" : "statblock");
    return sheet;
  }

  /** One attack from an actor's own sheet at the token targeted, and the damage applied from its card. Answers whether a hit was offered. */
  async attack(/** @type {string} */ actor, /** @type {string} */ target, /** @type {number} */ dice) {
    await this.page.evaluate((id) => {
      const { canvas } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      canvas.tokens.get(id).setTarget(true, { releaseOthers: true });
    }, target);
    const sheet = await this.rollsOf(actor);
    const row = sheet.locator('[data-action="roll"][data-roll*="atk:"]').first();
    await expect(row, "an attack to press").toBeVisible();
    const before = await messages(this.page);
    await rig(this.page, dice);
    const asks = await opens(row);
    await asks.locator('button[type="submit"]').first().click();
    await expect.poll(() => messages(this.page), { message: "the attack's card" }).toBeGreaterThan(before);
    await shut(sheet);
    await sidebarTab(this.page, "chat");
    const apply = this.page.locator("#chat [data-message-id]").last().locator(".acks-extras-attack-apply button").first();
    if ((await apply.count()) === 0) return false;
    await apply.click();
    return true;
  }

  /**
   * Fight what stands on the map until none of it stands, turn by turn: each member attacks on its turn, and each foe once.
   * Answers how many fought.
   * @param {string} scene
   * @param {Body[]} first those there from the start
   * @param {{ late?: () => Promise<Body[]>, yields?: boolean }} [how] `late` brings those who come to help; `yields`: the last foe gives up at half its hit points
   */
  async fight(scene, first, { late, yields = false } = {}) {
    const { page } = this;
    const foes = [...first];
    /** @type {(() => Promise<Body[]>)[]} */
    const coming = late ? [late] : [];
    const now = await standing(page, this.party.uuid);
    const ids = new Set(foes.map(({ id }) => id));
    const combat = await this.ledger.create("Combat", { scene, active: true });
    const join = (/** @type {string} */ tokenId, /** @type {string} */ actorId) => this.ledger.create("Combatant", { tokenId, sceneId: scene, actorId }, { parent: combat.uuid });
    for (const foe of foes) await join(foe.id, foe.actor.split(".").at(-1) ?? "");
    await join(now.token?.split(".").at(-1) ?? "", this.party.id);
    const up = async () => (await readBodies(page, scene)).filter(({ id, hp }) => ids.has(id) && hp > 0);
    const fielded = async () => (await readBodies(page, scene)).filter(({ member }) => this.members.some(({ id }) => id === member));
    await expect.poll(async () => (await fielded()).length, { message: "the party deploys" }).toBe(this.members.length);

    await sidebarTab(page, "combat");
    const pick = page.locator(`#combat [data-action="cycleCombat"][data-combat-id="${combat.id}"]`);
    if ((await pick.count()) > 0) await pick.click();
    await this.press("COMBAT.Begin");
    await page.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
    await page.locator('button[data-action="yes"]').click();
    await stored(page, combat.uuid, "round").toBe(1);

    /** @type {Set<string>} */
    const struck = new Set();
    let [quiet, round, standingNow] = [0, 1, await up()];
    const reinforce = async () => {
      const came = (await coming.pop()?.()) ?? [];
      for (const foe of came) {
        ids.add(foe.id);
        foes.push(foe);
        await join(foe.id, foe.actor.split(".").at(-1) ?? "");
      }
      this.tally("late", came.length);
      return up();
    };
    const spent = (/** @type {Body[]} */ left) => yields && coming.length === 0 && left.length === 1 && left.every(({ id, hp }) => hp <= (foes.find((foe) => foe.id === id)?.hp ?? 0) / 2);
    for (let turn = 0; (standingNow.length > 0 || coming.length > 0) && !spent(standingNow) && turn < MOST_TURNS; turn++) {
      if (coming.length > 0 && (standingNow.length === 0 || round >= LATE_ROUND)) standingNow = await reinforce();
      const at = await page.evaluate((uuid) => {
        const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const held = fromUuidSync(uuid);
        return { token: held?.combatant?.tokenId ?? "", round: held?.round ?? 0 };
      }, combat.uuid);
      if (at.round !== round) [round, quiet] = [at.round, quiet + 1];
      if (quiet > STUCK_ROUNDS) throw new Error(`${String(standingNow.length)} of ${String(foes.length)} foes stand after ${String(STUCK_ROUNDS)} rounds in which nobody could hurt them`);
      const member = (await fielded()).find(({ id }) => id === at.token);
      const [foe] = standingNow;
      if (member && foe) {
        const was = standingNow.reduce((n, { hp }) => n + hp, 0);
        await this.attack(member.actor, foe.id, BEST);
        standingNow = await up();
        if (standingNow.reduce((n, { hp }) => n + hp, 0) < was) quiet = 0;
      } else if (standingNow.some(({ id }) => id === at.token) && !struck.has(at.token)) {
        struck.add(at.token);
        const target = (await fielded())[0];
        const one = standingNow.find(({ id }) => id === at.token);
        // Its worst throw: the attack is made and carded, and the party lives to the next room.
        if (one && target) await this.attack(one.actor, target.id, WORST);
      }
      if ((standingNow.length === 0 && coming.length === 0) || spent(standingNow)) break;
      await sidebarTab(page, "combat");
      await this.press("COMBAT.TurnNext");
    }
    const [last] = standingNow;
    if (last && spent(standingNow)) {
      await this.yieldUp(last);
    } else {
      expect(standingNow.length, "foes still standing").toBe(0);
      if (yields) this.wrong.push("a foe that would yield at half its hit points was felled by one blow before it could");
    }

    await sidebarTab(page, "combat");
    await this.press("COMBAT.End");
    await page.locator('button[data-action="yes"]').click();
    await stored(page, combat.uuid, "round").toBe(null);
    await expect.poll(async () => (await standing(page, this.party.uuid)).foes, { message: "the fallen are counted on the party's record" }).toBeGreaterThanOrEqual(now.foes + foes.length);
    await expect.poll(async () => (await fielded()).length, { message: "the party gathers" }).toBe(0);
    this.tally("fights");
    this.tally("felled", foes.length - standingNow.length);
    return foes.length;
  }

  /** Throw the morale of a foe that gives up, from its own sheet, and mark it surrendered from the combat tracker's menu. */
  async yieldUp(/** @type {Body} */ foe) {
    const sheet = await this.rollsOf(foe.actor);
    const before = await messages(this.page);
    await rig(this.page, WORST);
    const asks = this.page.locator("dialog[open]");
    await sheet.locator('[data-action="roll"][data-roll="morale"]').first().click();
    await expect.poll(async () => (await asks.count()) > 0 || (await messages(this.page)) > before, { message: "the morale throw answers" }).toBe(true);
    if ((await asks.count()) > 0) await asks.locator('button[type="submit"], button[data-action="ok"]').first().click();
    await expect.poll(() => messages(this.page), { message: "the morale throw's card" }).toBeGreaterThan(before);
    await shut(sheet);
    await sidebarTab(this.page, "combat");
    const combatant = await this.page.evaluate((id) => {
      const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return game.combats.contents.flatMap(({ combatants }) => combatants.contents).find(({ tokenId }) => tokenId === id)?.id ?? "";
    }, foe.id);
    await this.page.locator(`#combat [data-combatant-id="${combatant}"]`).click({ button: "right" });
    await this.page.locator("#context-menu").getByText(label("ACKS-LIB.condition.surrendered"), { exact: true }).click();
    await expect.poll(() => this.page.evaluate((id) => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(id)?.statuses.has("surrendered") ?? false, foe.actor), { message: "the foe is marked surrendered" }).toBe(true);
    this.tally("yielded");
  }

  /** Bring those of other places to a fight under way, in the seat's view, which is moved to the party. */
  async arrivals(/** @type {string[]} */ from, /** @type {Spot} */ { scene, x, y }) {
    await this.page.evaluate((view) => {
      const { canvas } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return canvas.animatePan({ ...view, duration: 0 });
    }, { x, y });
    /** @type {Body[]} */
    const came = [];
    for (const cid of from) {
      const place = this.places.get(cid);
      if (!place?.folk) {
        this.wrong.push(`${cid}: nobody is there to come to another place's fight`);
        continue;
      }
      if (this.#emptied.has(cid)) continue;
      came.push(...(await this.placeOut(place, scene, true, true)));
      this.#emptied.add(cid);
    }
    return came;
  }

  /** Set the tables an encounter board reads to land on one entry, each in the window its rows open. */
  async force(/** @type {Locator} */ open, /** @type {Path} */ [step, ...rest]) {
    if (!step) return;
    const rows = await opens(open);
    await rows.locator('select[name="by"]').selectOption("fixed");
    await rows.locator('input[name="fixed"]').fill(String(step.number));
    await rows.locator('input[name="fixed"]').press("Tab");
    const [next] = rest;
    if (next) await this.force(rows.locator(`[data-lead="${next.table}"]`).first(), rest);
    await rows.locator('button[data-action="ok"]').click();
    await expect(rows).toHaveCount(0);
  }

  /**
   * Meet a wandering monster where the party stands, from the party sheet's Dungeon tab, put it on the map from its card, and fight it or, a friendly one, talk to it.
   * @param {string} scene
   * @param {{ path?: Path, friendly?: boolean, event?: boolean, table?: string }} [how] `path` picks the table's entry by hand, and without one the table is thrown on; `event`: the entry brings no creature; `table` is put in the board's socket first, for one a street throws on
   */
  async meet(scene, { path: entry = [], friendly = false, event = false, table = "" } = {}) {
    const { page } = this;
    const before = new Set((await readBodies(page, scene)).map(({ id }) => id));
    const said = await messages(page);
    await rig(page, MIDDLE);
    const sheet = await openSheet(page, this.party.uuid);
    await tab(sheet, "mode");
    const board = await opens(sheet.locator('[data-action="encounterNow"], [data-action="travelEncounterThrow"]').first(), "right");
    if (table) await helpers.fillSocket(board.locator('[data-bucket="tableChoice"]'), table);
    if (entry.length > 0) await this.force(board.locator("[data-table-rows]").first(), entry);
    const met = board.locator('select[name="met"]');
    // A journey's board has no such choice: its throw is made with the highest dice.
    if ((await met.count()) > 0) await met.selectOption("1");
    else await rig(page, BEST);
    await board.locator('button[data-action="once"]').click();
    await expect.poll(() => messages(page), { message: "the encounter's card" }).toBeGreaterThan(said);
    await shut(sheet);
    if (event) {
      this.tally("events");
      return;
    }
    await sidebarTab(page, "chat");
    const place = page.locator("#chat [data-message-id]").last().locator('[data-action="acks-extras-met-place"]');
    await expect(place, "the encounter names a creature to put on the map").toBeVisible();
    await place.click();
    const came = async () => (await readBodies(page, scene)).filter(({ id }) => !before.has(id));
    await expect.poll(async () => (await came()).length, { message: "bodies on the map" }).toBeGreaterThan(0);
    const bodies = await came();
    const [speaker] = bodies;
    if (friendly && speaker) {
      this.tally("met", bodies.length);
      await this.parley(speaker, 0);
    } else {
      await this.fight(scene, bodies);
      await this.clear();
    }
    this.tally("wandering");
  }

  /** Meet one entry of a table of wandering monsters, picked by hand and never left to the dice. */
  async haunt(/** @type {Haunt} */ { scene, table, street }, /** @type {Path} */ entry, /** @type {Spot | undefined} */ spot, /** @type {{ friendly?: number[], events?: number[] }} */ { friendly = [], events = [] }) {
    if (!spot) throw new Error("the party has nowhere to stand in its zone");
    const number = entry[0]?.number ?? 0;
    await this.stand(spot);
    await this.meet(scene, { path: entry, friendly: friendly.includes(number), event: events.includes(number), table: street ? table : "" });
  }

  /** Talk to one of a place's people: the reaction on its sheet, opened by a right click as the Influence window, with a bribe of so much from the member with the most coin where one is asked. */
  async parley(/** @type {Body} */ body, /** @type {number} */ gp) {
    const { page } = this;
    const sheet = await this.rollsOf(body.actor);
    const win = await opens(sheet.locator('[data-action="roll"][data-roll="reaction"]').first(), "right");
    await win.locator('select[name="tone"]').selectOption("diplomacy");
    /** @type {{ uuid: string, id: string, name: string, cp: number }[]} */
    const rich = [];
    for (const member of this.members) rich.push({ ...member, cp: await coin(page, member.uuid) });
    const [payer] = rich.toSorted((a, b) => b.cp - a.cp);
    const fee = Math.min(gp, Math.floor((payer?.cp ?? 0) / COPPER_IN_GOLD));
    if (gp > 0) {
      expect(fee, "coin in hand for the bribe").toBeGreaterThan(0);
      const directory = await sidebarTab(page, "actors");
      await directory.locator('input[type="search"]').fill(payer?.name ?? "");
      await directory.locator(`[data-entry-id="${payer?.id ?? ""}"]`).dragTo(win.locator('[data-side="influencer"]'));
      await expect(win.locator('[data-side="influencer"]')).toContainText(payer?.name ?? "");
      await directory.locator('input[type="search"]').fill("");
      await win.locator('select[name="mod.bribe"]').selectOption({ index: 1 });
      await win.locator('input[name="mod.bribeFee"]').fill(String(fee));
      await win.locator('input[name="mod.bribeFee"]').press("Tab");
    }
    const [before, had] = [await messages(page), await this.purses()];
    await win.locator('[data-action="roll"]').click();
    await expect.poll(() => messages(page), { message: "the reaction's card" }).toBeGreaterThan(before);
    await expect.poll(() => this.purses(), { message: "the bribe has left the party's purses" }).toBe(had - fee * COPPER_IN_GOLD);
    await this.clear();
    this.tally("talks");
  }

  /** Open a place's lock with the key found elsewhere: a member who carries it tries it from the party sheet's turn plan. */
  async unlock(/** @type {Deed} */ { of }, /** @type {Spot} */ spot, /** @type {Place} */ place) {
    const { page } = this;
    if (of === "chest") {
      const chest = place.things.find(({ params: { lock } }) => lock?.locked === true && (lock.keys ?? []).length > 0);
      if (!chest) throw new Error("no locked chest of the place names a key");
      await this.stand(spot);
      await this.turnKey(`${place.uuid}::${chest.id}`, (chest.params.lock?.keys ?? []).map(({ name }) => name), () => page.evaluate(([uuid, id]) => {
        const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const things = /** @type {{ id: string, state?: { lock?: { open?: boolean } } }[] | undefined} */ (/** @type {unknown} */ (fromUuidSync(uuid)?.getFlag("acks-extras", "things")));
        return things?.find((thing) => thing.id === id)?.state?.lock?.open === true;
      }, /** @type {const} */ ([place.uuid, chest.id])));
      return;
    }
    // The nearest first: a map can hold several.
    const locks = await readLocks(page, spot.scene);
    const [door] = locks.toSorted((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y));
    if (!door) throw new Error("no locked door of its map names a key");
    await this.stand({ ...spot, x: Math.round(door.x), y: Math.round(door.y) });
    await this.turnKey(door.uuid, door.keys, () => page.evaluate(([uuid, locked]) => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(uuid)?.ds !== locked, /** @type {const} */ ([door.uuid, LOCKED])));
  }

  /** Have the member who carries a lock's key try it from the party sheet's turn plan, until the lock reads as open. */
  async turnKey(/** @type {string} */ lock, /** @type {string[]} */ keys, /** @type {() => Promise<boolean>} */ opened) {
    const { page } = this;
    const holder = await page.evaluate(([actors, names]) => {
      const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return actors?.find((id) => game.actors.get(id)?.items.find((item) => names?.includes(item.name) === true)) ?? "";
    }, [this.members.map(({ id }) => id), keys]);
    expect(holder, "a member who carries the key").not.toBe("");
    const sheet = await openSheet(page, this.party.uuid);
    await tab(sheet, "plan");
    const row = sheet.locator(`[data-plan-actor="${holder}"]`);
    await row.locator("[data-pick]").selectOption(`doorKey|${lock}`);
    await row.locator('[data-action="planLock"]').click();
    await sheet.locator('[data-tab="plan"] [data-action="advanceRound"]').click();
    await expect.poll(opened, { message: "the lock is open" }).toBe(true);
    await shut(sheet);
    this.tally("unlocked");
  }

  /** Be paid by a place's people: the Judge drags the coin onto a treasure pot of the scene control's, opens it, and the members take it. */
  async paid(/** @type {Spot} */ spot, /** @type {number} */ gp) {
    const { page } = this;
    await this.stand(spot);
    const purse = await this.ledger.create("Item", { name: `Reward of ${String(gp)} for ${this.party.name}`, type: "money", system: { coppervalue: COPPER_IN_GOLD, quantity: gp } });
    const directory = await sidebarTab(page, "items");
    await directory.locator('input[type="search"]').fill(purse.name);
    const tool = page.locator('button[data-tool="acksTreasure"]');
    if (!(await tool.isVisible())) await page.locator('button[data-action="control"][data-control="tokens"]').click();
    const pot = await opens(tool);
    await directory.locator(`[data-entry-id="${purse.id}"]`).dragTo(pot.locator('[data-accept-drop="pot"]'));
    await expect(pot.locator("li[data-card-id]")).toHaveCount(1);
    await directory.locator('input[type="search"]').fill("");
    await pot.locator('[data-action="openTable"]').click();
    const before = await this.purses();
    await pot.locator('li[data-card-id] [data-action="flip"]').first().click();
    await pot.locator('li[data-card-id] [data-action="take"]').first().click();
    const ask = dialog(page, label("ACKS-TREASURE.take.title"));
    await helpers.pickFrom(ask.locator('select[name="actor"]'), this.members[this.#taker++ % this.members.length]?.uuid ?? "");
    await ask.locator('[data-action="ok"]').click();
    await expect.poll(() => this.purses(), { message: "the reward is in the party's purses" }).toBe(before + gp * COPPER_IN_GOLD);
    await shut(pot);
    this.tally("paid");
  }

  /** Set off a place's traps that wait for a hand, each on the next member, from its Things tab. */
  async spring(/** @type {Place} */ place, /** @type {Thing[]} */ traps) {
    const sheet = await openSheet(this.page, place.uuid);
    await tab(sheet, "things");
    for (const [n, trap] of traps.entries()) {
      const row = sheet.locator(`[data-action="keyingOpen"][data-key="thing:${trap.id}"]`);
      if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
      const press = sheet.locator(`[data-thing-id="${trap.id}"] [data-action="keySpring"]`);
      await expect(press, "the trap can be set off").toBeEnabled();
      const before = await messages(this.page);
      await press.click();
      const ask = dialog(this.page, S("keying.spring.title"));
      await helpers.pickFrom(ask.locator("select"), { index: n % this.members.length });
      await ask.locator('button[data-action="ok"]').click();
      await expect.poll(() => messages(this.page), { message: "the trap's card" }).toBeGreaterThan(before);
      await expect(ask).toHaveCount(0);
      this.done["traps"] = (this.done["traps"] ?? 0) + 1;
    }
    await shut(sheet);
  }

  /** Use every fixture of a place that does something, by the Judge's hand on its Things tab, a member after another. */
  async use(/** @type {Place} */ place, /** @type {Thing[]} */ fixtures) {
    const sheet = await openSheet(this.page, place.uuid);
    await tab(sheet, "things");
    for (const [n, fixture] of fixtures.entries()) {
      const row = sheet.locator(`[data-action="keyingOpen"][data-key="thing:${fixture.id}"]`);
      if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
      const before = await messages(this.page);
      await sheet.locator(`[data-thing-id="${fixture.id}"] [data-action="keyUse"]`).click();
      const ask = dialog(this.page, S("keying.use.title"));
      await helpers.pickFrom(ask.locator("select"), { index: n % this.members.length });
      await ask.locator('button[data-action="ok"]').click();
      // The table's card, then the Judges'.
      await expect.poll(() => messages(this.page), { message: "the use's cards" }).toBeGreaterThanOrEqual(before + 2);
      await expect(ask).toHaveCount(0);
      this.tally("used");
    }
    await shut(sheet);
  }

  /** Open the search, from the fight's card where one asks and else from the party sheet, and answer its screen. */
  async openSearch(/** @type {Place} */ place, /** @type {number} */ since) {
    const { page } = this;
    await sidebarTab(page, "chat");
    const card = page.locator("#chat [data-message-id]").last().locator('[data-action="searchScene"]');
    if (since > 0 && (await card.count()) > 0) {
      await card.click();
    } else {
      const sheet = await openSheet(page, this.party.uuid);
      await tab(sheet, "plan");
      await sheet.locator('[data-action="searchHere"]').click();
    }
    const win = page.locator(SEARCH);
    const choose = dialog(page, S("choose.title"));
    await expect(win.or(choose).first()).toBeVisible({ timeout: 60_000 });
    if ((await choose.count()) > 0) {
      await helpers.pickFrom(choose.locator("select"), place.uuid);
      await choose.locator('button[data-action="ok"]').click();
      await expect(win).toBeVisible({ timeout: 60_000 });
    }
    await stored(page, this.party.uuid, "flags.acks-extras.sceneSearch.placeUuid").toBe(place.uuid);
    return win;
  }

  /** Find everything a place hides or holds, take it all, and end the search. */
  async search(/** @type {Place} */ place, /** @type {number} */ since) {
    const { page } = this;
    const win = await this.openSearch(place, since);
    await win.locator('[data-action="show"]').click();
    // Pressed one at a time: a find shows what was hidden behind it, and an entry looked through leaves the list.
    const find = win.locator('[data-action="setState"][data-to="found"][aria-pressed="false"]');
    for (let left = await find.count(), n = 0; left > 0 && n < 400; n++) {
      const [key, layer] = await Promise.all([find.first().getAttribute("data-key"), find.first().getAttribute("data-layer")]);
      await find.first().click();
      await expect(win.locator(`[data-action="setState"][data-to="found"][aria-pressed="false"][data-key="${String(key)}"][data-layer="${String(layer)}"]`)).toHaveCount(0);
      left = await find.count();
      this.done["found"] = (this.done["found"] ?? 0) + 1;
    }
    const hidden = win.locator('[data-action="reveal"]');
    await expect(hidden, "things still hidden").toHaveCount(0);
    await this.takeAll(place, win);
    await win.locator('[data-action="end"]').click();
    await dialog(page, S("screen.end.confirmTitle")).locator('button[data-action="yes"]').click();
    await expect(win).toHaveCount(0);
  }

  /** Turn and take every card of the scene's pot, each for the next member, and check that the coin the place states arrived. */
  async takeAll(/** @type {Place} */ place, /** @type {Locator} */ win) {
    const { page } = this;
    const stated = place.things.flatMap((thing) => thing.params.holds ?? []);
    const open = win.locator('[data-action="openPot"]');
    if ((await open.count()) === 0) {
      expect(stated.length, "what the place holds was dealt").toBe(0);
      return;
    }
    const due = await page.evaluate(async (holds) => {
      const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      let sum = 0;
      for (const { uuid, count } of holds) {
        const item = await fromUuid(uuid ?? "");
        if (item.type === "money") sum += (Number(count) || Number(item.system.quantity) || 1) * Number(item.system.coppervalue);
      }
      return sum;
    }, stated.filter((hold) => hold.kind === "item" && hold.uuid));
    const before = await this.purses();
    await tab(win, "found");
    const pot = await opens(open);
    await expect(pot.locator("li.is-unfound"), "cards nobody found").toHaveCount(0);
    for (const act of ["flip", "take"]) {
      const next = pot.locator(`li[data-card-id] [data-action="${act}"]`);
      for (let left = await next.count(); left > 0; left = await next.count()) {
        const id = await next.first().getAttribute("data-card-id");
        if (act === "take") {
          const member = this.members[this.#taker++ % this.members.length];
          const who = pot.locator(`[data-action="pickTaker"][data-actor-uuid="${member?.uuid ?? ""}"]`);
          if ((await who.getAttribute("aria-current")) !== "true") await who.click();
          await expect(who).toHaveAttribute("aria-current", "true");
        }
        await next.first().click();
        await expect(pot.locator(`li[data-card-id="${String(id)}"] [data-action="${act}"]`)).toHaveCount(0);
        if (act === "take") this.done["taken"] = (this.done["taken"] ?? 0) + 1;
      }
    }
    await expect(pot.locator("li[data-card-id]:not(:has(.is-claimed)):not(.is-claimed)"), "cards nobody holds").toHaveCount(0);
    await expect.poll(() => this.purses(), { message: "the coin the place states is in the party's purses" }).toBeGreaterThanOrEqual(before + due);
    this.#coin += due;
    await shut(pot);
  }

  /** Go to one place and do all there is to do in it. */
  async visit(/** @type {Place} */ place, /** @type {Spot | undefined} */ spot, /** @type {boolean} */ peaceful) {
    const { page } = this;
    expect(place.words, "the place's words").not.toBe("");
    if (!spot) throw new Error("the party has nowhere to stand in it");
    const unlock = (/** @type {Deed[]} */ locks) => locks.reduce((done, lock) => done.then(() => this.part(`${place.cid}, a key to its ${lock.of ?? "door"}`, () => this.unlock(lock, spot, place))), Promise.resolve());
    const { true: own = [], false: brought = [] } = Object.groupBy(this.due("key", place.cid), ({ from = [] }) => String(from.every((cid) => cid === place.cid)));
    await unlock(brought);
    await this.stand(spot);
    if (place.draws > 0) await stored(page, place.uuid, "system.pool.entered").toBe(true);
    this.done["places"] = (this.done["places"] ?? 0) + 1;
    const here = (await readPlaces(page, { ...this.adventure, only: place.cid })).find(({ cid }) => cid === place.cid);
    if (!here) throw new Error("the place is gone from the world");
    // A place whose every spot lies in a room of its own is searched room by room.
    if (!spot.first) return;
    let since = 0;
    if (!this.#emptied.has(place.cid)) since = await this.engage(here, spot, peaceful);
    const traps = here.things.filter((thing) => thing.kind === "trap");
    // Walking in set the others off, which their state says.
    const waiting = traps.filter((trap) => trap.params.handled === true || trap.state.state === undefined || trap.state.state === "armed");
    this.done["traps"] = (this.done["traps"] ?? 0) + traps.length - waiting.length;
    if (waiting.length > 0) await this.spring(here, waiting);
    const working = here.things.filter(({ kind, params }) => kind === "fixture" && params.use?.on === true);
    if (working.length > 0) await this.use(here, working);
    await this.search(here, since);
    await this.clear();
    // A lock whose key is in the place itself is tried once the key is found.
    await unlock(own);
    const acts = this.due("touch", place.cid).length;
    const answering = traps.filter((trap) => trap.params.handled === true).length + working.length;
    if (answering < acts) this.wrong.push(`${place.cid}: ${String(acts)} things act when they are touched, worked or drunk, and ${String(answering)} can be set off or used by hand`);
    if (this.due("encounter", place.cid).length > 0) await this.part(`${place.cid}, a wandering monster`, () => this.meet(spot.scene));
  }

  /** Meet a place's people: talk where they would, then fight them and those who come to help, or take them back where the place is peaceful. Answers how many were fought. */
  async engage(/** @type {Place} */ here, /** @type {Spot} */ spot, /** @type {boolean} */ peaceful) {
    const allies = this.due("arrive", here.cid).flatMap(({ from = [] }) => from);
    const bodies = here.folk > 0 ? await this.placeOut(here, spot.scene, !peaceful) : [];
    const [talk] = this.due("parley", here.cid);
    if (talk) {
      await this.part(`${here.cid}, talk`, async () => {
        const [speaker] = bodies;
        if (!speaker) throw new Error("nobody is there to talk to");
        await this.parley(speaker, (talk.gp ?? 0) * this.members.length);
      });
    }
    if (peaceful) {
      this.tally("met", bodies.length);
      if (bodies.length > 0) await this.recall(here);
      // Its own people are no foes; those who come in are.
      const callers = await this.arrivals(allies, spot);
      return callers.length > 0 ? this.fight(spot.scene, callers) : 0;
    }
    const yields = this.due("surrender", here.cid).length > 0;
    if (bodies.length > 0) return this.fight(spot.scene, bodies, { yields, ...(allies.length > 0 ? { late: () => this.arrivals(allies, spot) } : {}) });
    const came = allies.length > 0 ? await this.arrivals(allies, spot) : [];
    return came.length > 0 ? this.fight(spot.scene, came, { yields }) : 0;
  }

  /** Be paid for a deed, or keep the experience the book gives for it, until the shares are dealt. */
  async collect(/** @type {Deed} */ { gp = 0, xp = 0 }, /** @type {Spot | undefined} */ spot) {
    this.#story += xp;
    if (gp === 0) return;
    if (!spot) throw new Error("the party has nowhere to stand to be paid");
    await this.paid(spot, gp);
  }

  /** Whether this part brought the party anything to divide. */
  get earned() {
    return this.#coin > 0 || this.#story > 0 || (this.done["felled"] ?? 0) + (this.done["yielded"] ?? 0) > 0;
  }

  /** Divide the experience of everything felled and recovered from the Rewards window, and see each member gain. */
  async reward() {
    const { page } = this;
    const sheet = await openSheet(page, this.party.uuid);
    const win = await opens(sheet.locator('[data-action="dealXp"]').first());
    const field = (/** @type {string} */ name) => win.locator(`input[data-field="${name}"]`);
    if (this.#coin > 0) await expect(field("treasureXp"), "experience from treasure").not.toHaveAttribute("placeholder", /^0?$/u);
    if ((this.done["felled"] ?? 0) > 0) await expect(win.locator('[data-bucket^="foe-"]').first(), "the fallen are listed").toBeVisible();
    if ((this.done["yielded"] ?? 0) > 0) {
      const met = (await standing(page, this.party.uuid)).foes;
      const counts = win.locator('input[data-field="foeCount"]');
      const values = async () => (await counts.evaluateAll((all) => all.map((input) => Number(/** @type {HTMLInputElement} */ (input).value)))).reduce((n, value) => n + value, 0);
      await expect.poll(values, { message: "those who yielded are counted" }).toBe(met);
    }
    if (this.#story > 0) {
      await field("other").fill(String(this.#story));
      await field("other").press("Tab");
      await expect(field("other")).toHaveValue(String(this.#story));
    }
    const xp = () => page.evaluate((list) => {
      const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return list.map((uuid) => Number(fromUuidSync(uuid)?.system.details?.xp.value));
    }, this.members.map(({ uuid }) => uuid));
    const before = await xp();
    const deal = win.locator('[data-action="dealExperience"]');
    await expect(deal).toBeEnabled();
    await deal.click();
    await expect.poll(async () => (await xp()).filter((n, i) => n <= (before[i] ?? 0)).length, { message: "members who gained nothing" }).toBe(0);
    await shut(win);
    await shut(sheet);
  }
}

/**
 * What there is to do in the whole adventure, in order: map by map, its picture, the ways out of it, its places and its
 * wandering monsters, then what the party is paid.
 * @param {Playthrough} walk
 * @param {{ places: Place[], maps: { id: string, cid: string, pictures: string[] }[], ways: Way[], haunts: Haunt[], book: Book, spots: Map<string, Spot>, found: Record<string, Spot> }} world  `spots` by cookbook id, `found` by uuid
 * @returns {Step[]}
 */
function stepsOf(walk, { places, maps, ways, haunts, book, spots, found }) {
  const { deeds = [], tables = {}, met = [] } = book;
  const byId = new Map(places.map((place) => [place.cid, place]));
  const calm = (/** @type {Place} */ place) => peacefulAt(walk.adventure, place, byId) || met.includes(place.cid) || met.includes(place.cid.replace(ROOM_OF, ""));
  const opening = (/** @type {string} */ scene) => maps.filter(({ id }) => id === scene).flatMap((map) => [
    { at: map.cid, weight: 1, act: () => walk.openMap(map) },
    ...ways.filter((way) => way.scene === scene).map((way, n) => ({ at: `way ${String(n + 1)} of ${map.cid}`, weight: 1, act: () => walk.goThrough(way, found[way.uuid]) })),
  ]);
  const wandering = (/** @type {string} */ scene) => haunts.filter((haunt) => haunt.scene === scene).flatMap((haunt) => {
    const spot = haunt.region ? found[haunt.region] : [...spots.values()].find((other) => other.scene === scene);
    return haunt.entries.flatMap(({ path: entry, beyond }) => {
      const at = `${haunt.cid}, ${entry.map((step) => String(step.number)).join(", ")}`;
      if (!beyond) return [{ at, weight: 2, act: () => walk.haunt(haunt, entry, spot, tables[haunt.cid] ?? {}) }];
      walk.left.push(`${at}: leads to a table of another book`);
      return [];
    });
  });
  const visits = route(places, spots, deeds).map((place) => {
    const spot = spots.get(place.cid);
    const step = { at: place.cid, key: place.cid, weight: place.folk + place.draws > 0 ? 2 : 1, night: place.night, act: () => walk.visit(place, spot, calm(place)) };
    return { scene: spot?.scene ?? "", step };
  });
  const last = new Map(visits.map(({ scene }, n) => [scene, n]));
  /** @type {Set<string>} */
  const opened = new Set();
  const walked = visits.flatMap(({ scene, step }, n) => {
    const first = !opened.has(scene);
    opened.add(scene);
    return [...(first ? opening(scene) : []), step, ...(last.get(scene) === n ? wandering(scene) : [])];
  });
  const empty = [...new Set([...maps.map(({ id }) => id), ...haunts.map(({ scene }) => scene)])].filter((scene) => !opened.has(scene));
  const paid = deeds.filter(({ kind }) => kind === "reward").map((deed) => ({ at: `${deed.at}, a reward`, weight: 1, act: () => walk.collect(deed, spots.get(deed.at)) }));
  return [...walked, ...empty.flatMap((scene) => [...opening(scene), ...wandering(scene)]), ...paid];
}

/** @type {(seats: { judge: Page, ledger: Ledger }, book: string, places: Place[]) => Promise<Map<string, Spot>>} A blank map with a token for each of these places, and where the party stands for each. */
async function offTheMap({ ledger }, book, places) {
  /** @type {Map<string, Spot>} */
  const spots = new Map();
  if (places.length === 0) return spots;
  const blank = await ledger.create("Scene", { name: `Off the map, ${book}`, width: 200 * places.length + 400, height: 1200, grid: { size: 100 }, tokenVision: false });
  for (const [n, place] of places.entries()) {
    const at = { x: 200 + 200 * n, y: 600 };
    await ledger.create("Token", { name: place.cid, actorId: place.uuid.split(".").at(-1), ...at }, { parent: blank.uuid });
    spots.set(place.cid, { scene: blank.id, ...at, level: null, elevation: 0, first: true });
  }
  return spots;
}

/**
 * Play an adventure, or a part of it, through. It wants a world that holds the book's import and has none of its maps or places out, since what
 * a first party found is gone for a second; everything the walk brought into the world goes at its end, and the clock is put back.
 * @param {{ judge: Page, ledger: Ledger }} seats
 * @param {Adventure} adventure
 * @param {Part} part
 * @param {(world: World) => void} [compare] what else to ask of the world once its maps are out
 * @returns {Promise<Playthrough>}
 */
async function played({ judge, ledger }, adventure, part, compare) {
  const { book: name } = adventure;
  const book = readBook(adventure);
  const { deeds = [], tables = {} } = book;
  const shelf = await readPlaces(judge, adventure);
  if (shelf.length === 0) blocked(`the world holds no import of ${name}`);
  if (shelf.some(({ pack }) => !pack)) blocked(`places of ${name} are in the world already: the walk plays the adventure from its shelf`);
  const pregens = await actorRows(judge, "character", ["flags.acks-extras.cookbook.id"]);
  const cast = adventure.party.map((cid) => pregens.find((row) => row.at["flags.acks-extras.cookbook.id"] === cid && row.pack)?.uuid ?? blocked(`${cid} is on no shelf`));

  const [before, clock] = [await census(judge), await clockOf(judge)];
  // Folders last, so that nothing is filed at the root as its folder goes. Told to the ledger as they come, so that the log of a run cut short names them.
  const claim = async () => {
    const made = [...(await census(judge))].filter((id) => !before.has(id));
    for (const uuid of made.sort((a, b) => Number(b.startsWith("Folder.")) - Number(a.startsWith("Folder.")))) ledger.track(uuid);
  };
  const walk = new Playthrough(judge, ledger, adventure, deeds);
  try {
    await walk.takeOut();
    // A place no map shows is brought in by hand, and stood on a blank map of its own below.
    const waiting = (await readPlaces(judge, adventure)).filter(({ pack }) => pack);
    await imported(judge, waiting.map(({ uuid }) => uuid));
    await claim();
    const [places, all] = [await readPlaces(judge, adventure), await readMaps(judge)];
    const maps = all.filter(({ cid }) => covers(adventure, cid));
    const ways = await readWays(judge, maps.map(({ id }) => id));
    const haunts = await readHaunts(judge, all.filter((map) => maps.includes(map) || adventure.maps?.includes(map.cid) === true).map(({ id }) => id), adventure.only ?? `${name}.`);
    if (compare) {
      const own = pregens.filter((row) => String(row.at["flags.acks-extras.cookbook.id"]).startsWith(`${name}.`));
      compare({ ...countsOf({ places, maps, ways, pregens: own }), ...roomsOf(places), tables: Object.fromEntries(haunts.map(({ cid, entries }) => [cid, entries.length])), ids: places.map(({ cid }) => cid) });
      return walk;
    }

    if (part.part === 1) {
      walk.wrong.push(...untold(places));
      walk.wrong.push(...Object.keys(tables).filter((cid) => haunts.every((haunt) => haunt.cid !== cid)).map((cid) => `${cid}: no map or zone names it, so none of its entries can be met`));
    }
    await walk.gather(cast);
    const found = await readSpots(judge, [...places.map(({ uuid }) => uuid), ...ways.map(({ uuid }) => uuid), ...haunts.flatMap(({ region }) => region ?? [])]);
    /** @type {Map<string, Spot>} */
    const spots = new Map(places.flatMap(({ cid, uuid }) => (found[uuid] ? [[cid, found[uuid]]] : [])));
    const unmapped = await offTheMap({ judge, ledger }, name, places.filter(({ cid }) => !spots.has(cid)));
    for (const [cid, spot] of unmapped) spots.set(cid, spot);
    walk.places = new Map(places.map((place) => [place.cid, place]));

    let dark = false;
    await advanceToHour(judge, NOON);
    for (const { at, night = false, act } of partOf(stepsOf(walk, { places, maps, ways, haunts, book, spots, found }), part, deeds)) {
      if (night !== dark) {
        dark = night;
        await advanceToHour(judge, dark ? NIGHT : NOON);
      }
      await walk.part(at, act);
    }
    if (walk.earned) await walk.part("rewards", () => walk.reward());
    else walk.left.push("nothing was earned in this part, so no experience was dealt");
  } finally {
    await walk.clear();
    await judge.evaluate((was) => {
      const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return game.time.advance(was - game.time.worldTime);
    }, clock);
    await claim();
  }
  return walk;
}

/** @type {(seats: { judge: Page, ledger: Ledger }, adventure: Adventure, part: Part) => Promise<string[]>} Every fault one part of the playthrough met, none when all of it played. */
export async function playAdventure(seats, adventure, part) {
  const walk = await played(seats, adventure, part);
  await test.info().attach("played", { body: JSON.stringify({ ...walk.done, left: walk.left, seconds: walk.pace }, null, 2), contentType: "application/json" });
  return walk.wrong;
}

/** @type {(seats: { judge: Page, ledger: Ledger }, adventure: Adventure) => Promise<string[]>} Where the adventure as imported differs from the book's own rooms and counts. */
export async function bookGaps(seats, adventure) {
  const book = readBook(adventure);
  /** @type {string[]} */
  const gaps = [];
  await played(seats, adventure, { part: 1, of: 1 }, (world) => {
    gaps.push(...differences(book, world));
  });
  return gaps;
}
