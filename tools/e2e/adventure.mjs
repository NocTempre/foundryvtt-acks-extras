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
import { bring, rightsByHand } from "./by-hand.mjs";
import { Steps } from "./carry-on.mjs";
import { rejoin, reset } from "./clients.mjs";
import { plainFaults } from "./plain-faults.mjs";
import * as helpers from "./helpers.mjs";
import { expect, test } from "@playwright/test";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc>, track: (uuid: string) => string }} Ledger */
/** @typedef {{ tokens: string[], members: { uuid: string, hp: number, effects: string[] }[] }} Stood */
/** @typedef {{ kind: string, uuid?: string | null, count?: number | null }} Hold */
/** @typedef {{ id: string, kind: string, ref: string | null, hidden: boolean, params: { holds?: Hold[], handled?: boolean, use?: { on?: boolean, sets?: unknown[], reveal?: string[], doors?: string[] }, lock?: { locked?: boolean, keys?: { name: string, uuid?: string }[] } }, state: { state?: string } }} Thing */
/** @typedef {{ uuid: string, cid: string, pack: string | null, parent: string, words: string, folk: number, who: string[], draws: number, night: boolean, things: Thing[] }} Place  `words`: its notes and the Judge's own, where a place players open keeps its page; `who`: the actors its roster names, by uuid. */
/** @typedef {{ id: string, uuid: string, cid: string, name: string }} Person  An actor somebody talks to: its id in the world, "" while it is on its shelf alone, and its cookbook id. */
/** @typedef {{ scene: string, x: number, y: number, level: string | null, elevation: number, first: boolean, doors?: Spot }} Spot  A corner for the party's token, and whether the place is the closest one there; `doors`: where its doors are, for a place no map shows but by its rooms. */
/** @typedef {{ uuid: string, scene: string, kind: string, off: boolean, to: string[], ends: string[], floors: string[], dead: number, links: string[], lands?: boolean }} Way  `to`: the maps it leads to, `ends` its Regions there and `floors` the levels those stand on; `links`: the book's links it serves; `lands`: it is only where one-way links come out. */
/** @typedef {{ id: string, uuid: string, actor: string, member: string | null, side: number, hp: number }} Body */
/** @typedef {{ book: string, party: string[], only?: string, peaceful?: string[], maps?: string[], crowd?: number, few?: Book["few"] }} Adventure  `party` names its pregenerated characters, `only` how the ids it covers begin where that is not the whole book, `crowd` the most bodies one place is fought with where the book houses hundreds, `few` the book's own word on it (`Book`), `peaceful` the places whose people, and those of every place in them, are met and not fought, `maps` the maps of other books its tables of wandering monsters are for. */
/** @typedef {{ part: number, of: number }} Part  Which part of the adventure is played, from 1, and of how many. */
/** @typedef {import("./carry-on.mjs").Step & { weight: number, night?: boolean, key?: string }} Step  One thing the walk does: `weight` how much of a part it fills, `key` the place it is a visit to. */
/**
 * Something to do in a place beyond its creatures, traps and holds.
 * `arrive`: those of the places in `from` join its fight. `encounter`: a wandering monster is met there. `touch`: something acts when a hand is laid on it.
 * `key`: a key found in `from` opens its door or chest. `parley`: its people are talked to first, and paid `gp` for each member where they ask it.
 * `surrender`: the last of its foes yields. `reward`: people there pay `gp`, or the deed is worth `xp`.
 * @typedef {{ kind: "arrive" | "encounter" | "touch" | "key" | "parley" | "surrender" | "reward", at: string, from?: string[], of?: "door" | "chest", gp?: number, xp?: number }} Deed
 */
/** @typedef {{ foes?: string[], loot?: string[], trapped?: string[] }} Rooms  The places that hold creatures, treasure and traps. */
/** @typedef {Partial<Counts> & Rooms & { ids?: string[], deeds?: Deed[], met?: string[], harmless?: string[], burns?: string[], wordless?: string[], figureless?: Record<string, string>, tables?: Record<string, { rows: number, friendly?: number[], events?: number[], throws?: Record<string, [number, number]>, elsewhere?: Record<string, string>, on?: string | null }>, few?: Record<string, number> }} Book  `met`: the places whose own people are met and not fought. `harmless`: the creatures whose attack the page prints no damage for. `burns`: the creatures no weapon hurts and the party fights with torches, for the fire or to ward them off. `wordless`: the places the book draws and has no words for. `figureless`: the people the book names and gives no fixed figures, whose sheets hold no attack, each with what the page says instead. `few`: the most of any one line of a place's people that come, where the book says how many of those housed there the party meets. `tables`: each table of wandering monsters, its entries, the numbers whose creatures are met and not fought, and those that bring no creature, `throws` for the entries whose own second die brings somebody on some faces alone, each with a face that does and the die's faces, `elsewhere` for the entries whose creature the import has no figures for, each with the reason, with `on` for a table the Judge sockets by hand where no map names it: the map the book throws it on, or null where it prints none. */
/** @typedef {{ table: string, number: number }[]} Path  The number each table lands on, from the one a map names down to the entry's own. */
/** @typedef {{ table: string, cid: string, scene: string, region: string | null, street: boolean, loose?: boolean, entries: { path: Path, beyond: boolean }[] }} Haunt  A table of wandering monsters, by uuid and cookbook id, on a map or a zone of it, `street` where it goes in the board's socket by hand: a city or a district of it names it for its streets, or, `loose`, nothing names it; an entry is `beyond` the adventure where it leads to a table of another book. */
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
 * @property {{ x: number, y: number, level?: string | null, elevation?: number, disposition: number, width: number, height: number }} _source
 * @property {Iterable<string> & Levels} levels  a scene's levels, or the ids of a region's
 * @property {List} regions
 * @property {List} tokens
 * @property {List} behaviors
 * @property {List} items
 * @property {List} effects
 * @property {{ contents: { range: [number, number], documentUuid?: string | null }[] }} results
 * @property {List} walls
 * @property {number} door
 * @property {number} ds
 * @property {number} move
 * @property {number[]} c
 * @property {{ x: number, y: number, width: number, height: number }} bounds
 * @property {{ bottom?: number }} elevation
 * @property {{ size: number, sizeX: number, sizeY: number, distance: number }} grid
 * @property {{ sceneX: number, sceneY: number, sceneWidth: number, sceneHeight: number }} dimensions
 * @property {{ hp?: { value: number }, regionUuid?: string, destinations?: Iterable<string>, tableUuid?: string | null, specialTableUuid?: string | null, quantity?: number, coppervalue?: number, details?: { xp: { value: number } } }} system
 * @property {(point: Point & { elevation: number }) => boolean} testPoint
 * @property {(scope: string, key: string) => string} getFlag
 * @property {(change: object, how?: object) => Promise<unknown>} update
 * @property {() => Promise<unknown>} delete
 * @property {(kind: string, ids: string[]) => Promise<unknown>} deleteEmbeddedDocuments
 * @property {(on: boolean, how: object) => void} setTarget
 * @property {() => { tiles?: { flags?: Record<string, { cover?: string }> }[], scenes?: { _id: string }[], background?: { src?: string }, levels?: { background?: { src?: string } }[], flags?: Record<string, { cookbook?: { id?: string } }> }} toObject
 */
/** @typedef {{ get: (id: string) => { id: string, elevation?: { bottom?: number } } | undefined }} Levels */
/** @typedef {{ contents: Held[], size: number, get: (id: string) => Held | undefined, filter: (test: (doc: Held) => boolean) => Held[], find: (test: (doc: Held) => boolean) => Held | undefined, map: <T>(as: (doc: Held) => T) => T[], [Symbol.iterator]: () => Iterator<Held> }} List */
/** @typedef {{ collection: string, documentName: string, metadata: { packageType: string }, getIndex: (options: { fields: string[] }) => Promise<Iterable<Held>> }} Pack */
/** @typedef {{ met?: number }} Foe */
/** @typedef {{ filter: (test: (pack: Pack) => boolean) => Pack[], get: (id: string) => Pack }} Packs */
/**
 * What the page's own code reads of Foundry.
 * @typedef {object} Table
 * @property {{ actors: List & { importFromCompendium: (pack: Pack, id: string) => Promise<Held> }, scenes: List, folders: List, messages: List, combats: List, packs: Packs, collections: Map<string, List>, time: { worldTime: number, advance: (by: number) => Promise<number> }, settings: { get: (scope: string, key: string) => Record<string, { sceneId?: string, tokenId?: string, foes?: Foe[], combat?: { active?: boolean } } | undefined> } }} game
 * @property {(uuid: string, options?: { relative: Held }) => Held | null} fromUuidSync
 * @property {(uuid: string) => Promise<Held>} fromUuid
 * @property {{ applications: { instances: Map<string, { hasFrame: boolean, close: (how: object) => Promise<unknown> }> }, canvas: { getTexture: (src: string) => object | null }, utils: { getProperty: (from: object, key: string) => unknown } }} foundry
 * @property {{ scene: Held | null, level?: { id: string } | null, tokens: { active: boolean, controlled: unknown[], get: (id: string) => (Held & { visible?: boolean }) | undefined }, animatePan: (view: Point & { duration: number }) => Promise<unknown> }} canvas
 * @property {{ Dice: { randomUniform: () => number } }} CONFIG
 * @property {(name: string) => { deleteDocuments: (ids: string[]) => Promise<unknown> }} getDocumentClass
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
 * @property {(page: Page, act: () => Promise<unknown>) => Promise<void>} redrawn
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string, to: object) => Promise<void>} walkToken
 * @property {(page: Page, hour: number) => Promise<void>} advanceToHour
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{ uuid: string, pack: string | null, at: Record<string, unknown> }[]>} actorRows
 * @property {(page: Page) => Promise<unknown>} quiet
 * @property {(page: Page, id: string) => Promise<Locator>} openRegion
 * @property {(page: Page) => Promise<string[]>} shutByHand
 * @property {(page: Page) => Promise<number>} readNotices
 * @property {(page: Page, tokenId: string) => Promise<boolean>} joinFight
 * @property {(page: Page, tokenId: string, to: Point) => Promise<boolean>} wayIsClear
 * @property {(page: Page, tokenId: string, to: Point) => Promise<void>} dragToken
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(source: Locator, target: Locator) => Promise<void>} dragByHand
 */
const { label, coreLabel, openSheet, tab, opens, shut, sidebarTab, settingsMenus, dialog, viewScene, redrawn, stored, walkToken, advanceToHour, coin, rig, removeDoc, actorRows, quiet, shutByHand, readNotices, joinFight, wayIsClear, dragToken, dragByHand, openRegion, putSetting } = /** @type {Helpers} */ (/** @type {unknown} */ (helpers));

const HOSTILE = -1;
const [OBSERVER, OWNER] = [2, 3];
/** The dice a fight is thrown with: 0 is the highest face, just under 1 the lowest, a half the middle. */
const [BEST, WORST, MIDDLE] = [0, 0.999, 0.5];
/** The dice thrown at a foe that is to be hurt and not felled, one after another until one hits. */
const SPARING = [MIDDLE, 0.35, 0.2, 0.1];
/** Whole rounds in which nobody is hurt before a fight is called stuck, and the most turns one is given. */
const [STUCK_ROUNDS, MOST_TURNS] = [3, 1500];
const [NOON, NIGHT] = [12, 23];
/** The round of a fight in which those who come late are there. */
const LATE_ROUND = 2;
const COPPER_IN_GOLD = 100;
/** How many squares off the next place may lie for the party to walk on to it. */
const NEAR = 12;
/** The cookbook id of somebody the book names. */
const PERSON = /\.npc\d+$/u;
/** Core's state of a door that is locked. */
const LOCKED = 2;
/** The button of an encounter's card that puts its creatures on the map. */
const MET = '[data-action="acks-extras-met-place"]';
/** The button of an attack's card that takes its damage off the target. */
const APPLY = '[data-action="libAttackApply"]';
const SEARCH = '[id^="acks-extras-scene-search-"]:has(> header)';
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

/** @typedef {Counts & Required<Rooms> & { ids: string[], tables: Record<string, number>, loose?: string[], bare?: string[] }} World  `tables`: how many entries each table of wandering monsters has; `loose`: those no map names; `bare`: the maps with the Judge's marks left in players' sight. */

/** What each list of rooms is a list of, in a fault's words. */
const HELD_IN = Object.freeze({ foes: "creatures", loot: "treasure", trapped: "a trap" });

/** A room of a number the book gives to several, which the world holds as `<number>-r` and more. */
const ROOM_OF = /-r[a-z]*\d*$/u;

/** What stands before the actor in the key of a roster's line in the Occupants window. */
const LINE_OF = /^r:\d+:/u;

/** @type {(book: Book, world: World) => string[]} What the book's file lists or counts and the world does not match. A place the world has beyond the list is no fault: a book gives several rooms one number, and what the number holds may be in any of them. */
export function differences({ ids = [], foes = [], loot = [], trapped = [], deeds = [], tables = {}, met: _met, few: _few, harmless: _harmless, burns: _burns, wordless: _wordless, figureless: _figureless, ...counts }, world) {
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
    ...Object.entries(tables).filter(([cid, { on }]) => on && world.loose?.includes(cid)).map(([cid, { on }]) => `${cid}: the book throws it on ${String(on)}, and no map or zone of the world names it`),
    ...(world.bare ?? []).map((cid) => `${cid}: the Judge's marks on its picture are not covered from players`),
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
function readBook(adventure) {
  const { book, only } = adventure;
  const file = path.join(process.env["ADVENTURE_BOOKS"] ?? "", `${book}.json`);
  if (!process.env["ADVENTURE_BOOKS"] || !fs.existsSync(file)) blocked(`ADVENTURE_BOOKS names no folder holding ${book}.json, the book's own rooms and deeds`);
  /** @type {unknown} */
  const read = JSON.parse(fs.readFileSync(file, "utf8"));
  const whole = /** @type {Book} */ (read);
  if (!only) return whole;
  const own = (/** @type {string[] | undefined} */ ids = []) => ids.filter((cid) => covers(adventure, cid));
  return {
    ...(whole.few ? { few: whole.few } : {}),
    ids: own(whole.ids), foes: own(whole.foes), loot: own(whole.loot), trapped: own(whole.trapped), met: own(whole.met), harmless: whole.harmless ?? [], burns: whole.burns ?? [], wordless: own(whole.wordless), figureless: whole.figureless ?? {},
    deeds: (whole.deeds ?? []).filter(({ at }) => covers(adventure, at)),
    tables: Object.fromEntries(Object.entries(whole.tables ?? {}).filter(([cid]) => covers(adventure, cid))),
  };
}

/* ---------- reading the world ---------- */

/** @type {(page: Page, adventure: Adventure, shelves?: boolean) => Promise<Place[]>} The adventure's places, the world's own before a shelf's; the world's alone without `shelves`. */
async function readPlaces(page, adventure, shelves = true) {
  const rows = await page.evaluate(async (packs) => {
    const { game, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
    const at = (/** @type {object} */ src, /** @type {string} */ key) => api.utils.getProperty(src, key);
    const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
    const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? /** @type {Partial<Thing>[]} */ (value) : []);
    const row = (/** @type {object} */ src, /** @type {string} */ uuid, /** @type {string | null} */ pack) => ({
      uuid, pack, cids: /** @type {string[]} */ ([at(src, "flags.acks-extras.cookbook.id"), at(src, "flags.acks-extras.cookbook.merged")].flat().map(text).filter(Boolean)), parentUuid: text(at(src, "system.parentUuid")), words: [text(at(src, "system.notes")), text(at(src, "system.gmNotes"))].filter(Boolean).join("\n"),
      folk: list(at(src, "system.roster")).length, who: list(at(src, "system.roster")).map((line) => text(at(line, "uuid"))).filter(Boolean), draws: Number(at(src, "system.pool.draws")) || 0, night: at(src, "system.pool.night") === true,
      things: list(at(src, "flags.acks-extras.things")).map((t) => ({ id: t.id ?? "", kind: t.kind ?? "", ref: t.ref ?? null, hidden: t.hidden === true, params: t.params ?? {}, state: t.state ?? {} })),
    });
    const type = "acks-extras.location";
    const found = game.actors.filter((a) => a.type === type).map((a) => row(a._source, a.uuid, null));
    const fields = ["type", "system.parentUuid", "system.notes", "system.gmNotes", "system.roster", "system.pool", "flags.acks-extras.cookbook", "flags.acks-extras.things"];
    for (const pack of game.packs.filter((p) => packs && p.metadata.packageType === "world" && p.documentName === "Actor")) {
      for (const e of await pack.getIndex({ fields })) if (e.type === type) found.push(row(e, e.uuid, pack.collection));
    }
    return found;
  }, shelves);
  // A place two books print answers to the ids of both, and is walked under this book's.
  const own = rows.flatMap(({ cids, ...row }) => cids.filter((cid) => covers(adventure, cid)).slice(0, 1).map((cid) => ({ ...row, cid })));
  /** @type {Map<string, string>} */
  const byUuid = new Map(own.map((row) => [row.uuid, row.cid]));
  /** @type {Map<string, Place>} */
  const places = new Map();
  for (const { parentUuid, ...row } of own) if (!places.has(row.cid) || !row.pack) places.set(row.cid, { ...row, parent: byUuid.get(parentUuid) ?? "" });
  return [...places.values()];
}

/** @type {(page: Page) => Promise<{ id: string, cid: string, pictures: string[], covers: number }[]>} The world's maps, with the pictures they draw and how many covers lie on them. */
export async function readMaps(page) {
  return page.evaluate(() => {
    const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
    return game.scenes.map((scene) => {
      const { background, levels = [], flags, tiles = [] } = scene.toObject();
      const pictures = [background, ...levels.map((level) => level.background)].flatMap((picture) => picture?.src ?? []);
      return { id: scene.id, cid: flags?.["acks-extras"]?.cookbook?.id ?? "", pictures, covers: tiles.filter((tile) => tile.flags?.["acks-extras"]?.cover).length };
    });
  });
}

/** @type {(page: Page, maps: { id: string, pictures: string[] }[]) => Promise<string[]>} The pictures of maps nobody here is viewing that the canvas still holds, each at its full size. */
const keptPictures = (page, maps) => page.evaluate((list) => {
  const { canvas, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const viewed = new Set(list.filter(({ id }) => id === canvas.scene?.id).flatMap(({ pictures }) => pictures));
  // A map of one storey names its picture twice, on itself and on its level.
  return [...new Set(list.flatMap(({ pictures }) => pictures))].filter((src) => !viewed.has(src) && api.canvas.getTexture(src) !== null);
}, maps);

/** @type {(book: string, maps: { cid: string, covers: number }[]) => string[]} The maps the module states covers for that hold none. */
function bareMaps(book, maps) {
  /** @type {unknown} */
  const read = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../cookbook", `${book}.json`), "utf8"));
  const { scenes } = /** @type {{ scenes: Record<string, { scene?: { covers?: unknown[] } }> }} */ (read);
  return maps.filter(({ cid, covers: laid }) => scenes[cid]?.scene?.covers?.length && !laid).map(({ cid }) => cid);
}

/** @type {(book: string, maps: { id: string, cid: string }[], ways: Way[]) => Way[]} These ways, those marked that lead nowhere because every link they serve is one way and comes out on their map. */
function landings(book, maps, ways) {
  /** @type {unknown} */
  const read = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../cookbook", `${book}.json`), "utf8"));
  const { scenes } = /** @type {{ scenes: Record<string, { link?: { both?: boolean, ends: { scene: string }[] } }> }} */ (read);
  return ways.map((way) => {
    const on = maps.find(({ id }) => id === way.scene)?.cid ?? "";
    return { ...way, lands: way.links.length > 0 && way.links.every((id) => scenes[id]?.link?.both === false && scenes[id].link.ends[0]?.scene !== on && scenes[id].link.ends.at(-1)?.scene === on) };
  });
}

/** What a fault says, on one line: the check's own words with what it expected and received. */
const toldOf = (/** @type {string} */ said) => {
  const lines = said.split("\n").map((line) => line.trim()).filter(Boolean);
  // Why a press was refused stands far down the runner's log.
  const why = lines.slice(8).findLast((line) => /element is |intercepts pointer events/u.test(line));
  return [...lines.slice(0, 8), ...(why ? [why] : [])].join(" ");
};

/** @type {(page: Page, scenes: string[]) => Promise<Way[]>} Every way out of these maps that core carries a token through. */
const readWays = (page, scenes) => page.evaluate((ids) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const regions = game.scenes.filter((scene) => ids.includes(scene.id)).flatMap((scene) => scene.regions.contents);
  return regions.flatMap((region) => region.behaviors.filter((way) => ["teleportToken", "changeLevel"].includes(way.type)).map((way) => {
    const named = [...(way.system.destinations ?? [])].map((uuid) => fromUuidSync(uuid, { relative: way }));
    const ends = named.flatMap((end) => end ?? []);
    const served = /** @type {{ links?: string[] } | undefined} */ (/** @type {unknown} */ (region.getFlag("acks-extras", "cookbook")));
    return { uuid: region.uuid, scene: region.parent.id, kind: way.type, off: way.disabled, to: ends.map((end) => end.parent.id), ends: ends.map((end) => end.uuid), floors: ends.flatMap((end) => [...end.levels]), dead: named.length - ends.length, links: served?.links ?? [] };
  }));
}, scenes);

/**
 * Where the party's token stands to be in each of these places or regions: a cell of its area whose middle lies in it, the
 * first that no other place claims before it, further inside than `stand` may miss it by where one is, that is on no way out and out of reach of the pins of places with no Region, which a
 * search takes first. Such a place answers the corner that lays the party's middle on its pin's; one with neither, none.
 * @type {(page: Page, uuids: string[], scenes: string[]) => Promise<Record<string, Spot>>}
 */
const readSpots = (page, uuids, scenes) => page.evaluate(([list, ids]) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const areaOf = (/** @type {Held} */ place) => fromUuidSync(place.system.regionUuid ?? "");
  const claims = game.actors.filter((actor) => actor.type === "acks-extras.location").flatMap((place) => areaOf(place) ?? []);
  const tokens = game.scenes.filter(({ id }) => ids.includes(id)).flatMap((scene) => scene.tokens.contents);
  const isWay = (/** @type {Held} */ region) => region.behaviors.contents.some(({ type }) => ["teleportToken", "changeLevel"].includes(type));
  const bare = new Set(game.actors.filter((actor) => actor.type === "acks-extras.location" && !areaOf(actor)).map(({ id }) => id));
  const pins = game.scenes.contents.flatMap((scene) => scene.tokens.contents).filter(({ actorId }) => bare.has(actorId ?? ""));
  // The reach of `scripts/location/here.mjs`: the pin's own footprint and a square around it.
  const reaches = (/** @type {Held} */ pin, /** @type {Point} */ { x, y }) => {
    const { grid: { size, sizeX, sizeY } } = pin.parent;
    const { x: left, y: top, width, height } = pin._source;
    return x >= left - size && x <= left + width * sizeX + size && y >= top - size && y <= top + height * sizeY + size;
  };
  // A quarter of a cell at a time, so that a closet narrower than a cell still has a spot.
  const inside = (/** @type {Held} */ region) => {
    const { bounds, parent: scene } = region;
    const { sizeX, sizeY } = scene.grid;
    const level = scene.levels.get([...region.levels][0] ?? "");
    // A level or an area with no floor stated has an endless one.
    const elevation = [level?.elevation?.bottom, region.elevation.bottom].map((bottom) => bottom ?? Number.NaN).find((bottom) => Number.isFinite(bottom)) ?? 0;
    const doors = isWay(region) ? [] : scene.regions.filter((other) => other !== region && isWay(other));
    const others = claims.filter((other) => other.parent === scene && other !== region);
    const near = pins.filter((pin) => pin.parent === scene && Math.abs((pin._source.elevation ?? 0) - elevation) <= (scene.grid.distance || 0));
    /** @type {Spot | null} */
    let spare = null;
    /** @type {Spot | null} */
    let edge = null;
    /** @type {Spot | null} */
    let onWay = null;
    /** @type {Spot | null} */
    let byPin = null;
    for (let y = bounds.y + sizeY / 8; y < bounds.y + bounds.height; y += sizeY / 4) {
      for (let x = bounds.x + sizeX / 8; x < bounds.x + bounds.width; x += sizeX / 4) {
        const point = { x, y, elevation };
        if (!region.testPoint(point)) continue;
        const first = others.every((other) => !other.testPoint(point));
        const spot = { scene: scene.id, x: Math.round(x - sizeX / 2), y: Math.round(y - sizeY / 2), level: level?.id ?? null, elevation, first };
        const off = doors.every((door) => !door.testPoint(point));
        if (first && off && near.every((pin) => !reaches(pin, point))) {
          if ([[-4, -4], [4, -4], [-4, 4], [4, 4]].every(([dx = 0, dy = 0]) => region.testPoint({ x: x + dx, y: y + dy, elevation }))) return spot;
          edge ??= spot;
        }
        if (first && off) byPin ??= spot;
        if (first) onWay ??= spot;
        spare ??= spot;
      }
    }
    return edge ?? byPin ?? onWay ?? spare;
  };
  const pinned = (/** @type {Held} */ place) => {
    const pin = tokens.find((token) => token.actorId === place.id);
    if (!pin) return null;
    const { parent: { id, grid: { sizeX, sizeY } }, _source: { x, y, width, height, level, elevation } } = pin;
    return { scene: id, x: Math.round(x + ((width - 1) * sizeX) / 2), y: Math.round(y + ((height - 1) * sizeY) / 2), level: level ?? null, elevation: elevation ?? 0, first: true };
  };
  return Object.fromEntries(list.flatMap((uuid) => {
    const doc = fromUuidSync(uuid);
    if (!doc) return [];
    const region = doc.documentName === "Region" ? doc : areaOf(doc);
    const spot = region ? inside(region) : pinned(doc);
    return spot ? [[uuid, spot]] : [];
  }));
}, /** @type {const} */ ([uuids, scenes]));

/** @type {(page: Page, scenes: string[], own: string, loose?: Record<string, string>) => Promise<Haunt[]>} Each table of the adventure's wandering monsters that these maps, their zones or their districts name, once, with every entry of it and of the adventure's tables it leads to; `own` begins the adventure's cookbook ids, and `loose` gives the map each further table is met on where none names it. */
const readHaunts = (page, scenes, own, loose = {}) => page.evaluate(async ({ ids, prefix, others }) => {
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
  /** @type {Haunt[]} */
  const mapped = haunts.filter(({ cid }) => cid.startsWith(prefix));
  const shelves = game.packs.filter((pack) => pack.metadata.packageType === "world" && pack.documentName === "RollTable");
  const shelved = await Promise.all(shelves.map(async (pack) => [...(await pack.getIndex({ fields: ["flags.acks-extras.cookbook.id"] }))]));
  const all = [...(game.collections.get("RollTable") ?? []), ...shelved.flat()];
  for (const [cid, scene] of Object.entries(others).filter(([id]) => mapped.every((haunt) => haunt.cid !== id))) {
    const row = all.find((doc) => idOf(doc) === cid);
    if (row) mapped.push({ table: row.uuid, cid, scene, region: null, street: true, loose: true, entries: await entriesOf(await fromUuid(row.uuid), []) });
  }
  return mapped;
}, { ids: scenes, prefix: own, others: loose });

/** @type {(page: Page, uuids: string[]) => Promise<Record<string, { scene: string } & Point>>} The middle of the map drawn of each of these places, where nothing on that map is a place of its own. */
const readOwnMaps = (page, uuids) => page.evaluate((list) => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const linkOf = (/** @type {Held} */ doc) => doc.getFlag("acks-extras", "location");
  const bare = game.scenes.filter((scene) => list.includes(linkOf(scene)) && !scene.getFlag("acks-extras", "scenePart")
    && scene.regions.contents.every((region) => !linkOf(region)) && scene.tokens.contents.every(({ actor }) => actor?.type !== "acks-extras.location"));
  return Object.fromEntries(bare.map((scene) => {
    const { dimensions: { sceneX, sceneY, sceneWidth, sceneHeight }, grid: { sizeX, sizeY } } = scene;
    const middle = (/** @type {number} */ from, /** @type {number} */ long, /** @type {number} */ cell) => Math.round((from + long / 2) / cell) * cell;
    return [linkOf(scene), { scene: scene.id, x: middle(sceneX, sceneWidth, sizeX), y: middle(sceneY, sceneHeight, sizeY) }];
  }));
}, uuids);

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
    return actor?.system.hp && actor.type !== "acks-extras.group" ? [{ id: token.id, uuid: token.uuid, actor: actor.uuid, member: token.actorLink ? token.actorId : null, side: token._source.disposition, hp: actor.system.hp.value }] : [];
  });
}, scene);

/** @type {(page: Page, uuid: string) => Promise<{ torch: string, stack: string, stowed: boolean, drawn: string[] }>} A member's torch ready to swing, else the stack to take one from and whether it lies in a bag, and the weapons in hand. */
const readArms = (page, uuid) => page.evaluate(async (at) => {
  const { fromUuid } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const { lightTypeOf } = /** @type {{ lightTypeOf: (item: unknown) => string | null }} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/light.mjs")));
  const items = (await fromUuid(at)).items.contents;
  const torches = items.filter((item) => lightTypeOf(item) === "torch");
  const stack = torches.find(({ type }) => type === "item");
  const inHand = (/** @type {Held} */ item) => item.type === "weapon" && /** @type {{ equipped?: boolean }} */ (item.system).equipped === true;
  return { torch: torches.find(({ type }) => type === "weapon")?.id ?? "", stack: stack?.id ?? "", stowed: Boolean(stack?.getFlag("acks-extras", "containedIn")), drawn: items.filter((item) => inHand(item)).map(({ id }) => id) };
}, uuid);

/** @type {(page: Page, uuids: string[]) => Promise<Person[]>} The people and creatures behind these uuids, once each; one on a shelf whose copy is in the world is that copy. */
const whoAre = (page, uuids) => page.evaluate(async (list) => {
  const { game, fromUuid, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const mark = (/** @type {Held} */ actor) => /** @type {string | undefined} */ (api.utils.getProperty(actor, "flags.acks-extras.cookbook.id")) ?? "";
  /** @type {Map<string, Person>} */
  const out = new Map();
  for (const uuid of list) {
    const doc = /** @type {Held | null} */ (await fromUuid(uuid));
    if (!doc || !["character", "monster"].includes(doc.type)) continue;
    const cid = mark(doc);
    const here = doc.pack ? game.actors.find((actor) => cid !== "" && mark(actor) === cid) : doc;
    const { id, uuid: own, name } = here ?? { id: "", uuid, name: doc.name };
    out.set(own, { id, uuid: own, cid, name });
  }
  return [...out.values()];
}, uuids);

/** @type {(page: Page, scene: string) => Promise<{ id: string, actor: string }[]>} The groups on a map that stand there as one token, as creatures met on a journey do. */
const readGangs = (page, scene) => page.evaluate((id) => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return (game.scenes.get(id)?.tokens.contents ?? []).flatMap(({ id: token, actor }) => (actor?.type === "acks-extras.group" ? [{ id: token, actor: actor.id }] : []));
}, scene);

/** @type {(page: Page, id: string) => Promise<string[]>} The creatures an encounter's card names, by uuid. */
const metBy = (page, id) => page.evaluate((card) => {
  const { game, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const met = /** @type {{ lines?: { uuid: string }[] } | undefined} */ (Object.values(/** @type {Record<string, object>} */ (api.utils.getProperty(game.messages.get(card) ?? {}, "flags.acks-extras") ?? {})).find((flag) => Array.isArray(api.utils.getProperty(flag, "lines"))));
  return (met?.lines ?? []).map(({ uuid }) => uuid);
}, id);

/** @type {(page: Page) => Promise<Set<string>>} Everything the world holds. */
const census = async (page) => new Set(await page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return [...game.collections.values(), game.folders].flatMap((collection) => collection.contents.map((doc) => doc.uuid));
}));

/** @type {(page: Page) => Promise<number>} How many cards the chat holds. */
export const messages = (page) => page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return game.messages.size;
});

/** @type {(page: Page, known: string[]) => Promise<string[]>} The cards of the chat that are not among these, oldest first. */
const cardsSince = (page, known) => page.evaluate((ids) => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return game.messages.map(({ id }) => id).filter((id) => !ids.includes(id));
}, known);

/** @type {(page: Page, id: string) => Locator} One card of the chat. */
const cardOf = (page, id) => page.locator(`#chat [data-message-id="${id}"]`).last();

/** @type {(control: Locator, act: () => Promise<unknown>) => Promise<void>} Do what draws a window's page again, and wait until this control of it is the new one. */
export async function drawnAnew(control, act) {
  await control.evaluate((el) => {
    el.dataset["e2eOld"] = "";
  });
  await act();
  await expect.poll(() => control.evaluateAll((all) => all.length > 0 && all.every((el) => el.dataset["e2eOld"] === undefined)), { message: "the window draws again" }).toBe(true);
}

/** @type {(page: Page) => Promise<number>} What the world's clock reads. */
const clockOf = (page) => page.evaluate(() => {
  const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  return game.time.worldTime;
});

/** @type {(page: Page, partyUuid: string) => Promise<{ scene: string | null, token: string | null, level: string | null, areas: string[], foes: number }>} Where the party stands, the Regions its token lies in, and how many creatures its record counts. */
export const standing = (page, partyUuid) => page.evaluate((uuid) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const record = game.settings.get("acks-extras", "formations")[fromUuidSync(uuid)?.getFlag("acks-extras", "formationId") ?? ""];
  const token = game.scenes.get(record?.sceneId ?? "")?.tokens.get(record?.tokenId ?? "") ?? null;
  return { scene: token?.parent.id ?? null, token: token?.uuid ?? null, level: token?._source.level ?? null, areas: [...(token?.regions ?? [])].map(({ uuid: area }) => area), foes: (record?.foes ?? []).reduce((n, row) => n + (Number(row.met) || 0), 0) };
}, partyUuid);

/**
 * How the party comes to a spot on foot: how many ways out the spot itself lies on; the nearest corner outside its areas, or off
 * every way for a spot on one, from which a straight step reaches it over no other way, null where there is none; whether that step
 * is `clear` of walls and shut doors, which stop a token short, one that is not being given only where no clear one is; and whether
 * it is `near`: the token `from` stands within a few squares, outside the spot's own area, and its straight step meets no wall and
 * crosses no area but the one it leaves and the one it enters.
 * @type {(page: Page, spot: Spot, from?: string | null) => Promise<{ ways: number, beside: Point | null, clear: boolean, near: boolean }>}
 */
const approach = (page, spot, from = null) => page.evaluate(([{ scene: id, x, y, level, elevation }, token, reach]) => {
  const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
  const scene = game.scenes.get(id);
  if (!scene) throw new Error("the spot's map is gone");
  const { sizeX, sizeY } = scene.grid;
  const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.dimensions;
  const at = (/** @type {Point} */ corner) => ({ x: corner.x + sizeX / 2, y: corner.y + sizeY / 2, elevation });
  const goal = at({ x, y });
  const holds = (/** @type {Held} */ region) => region.testPoint(goal);
  const isWay = (/** @type {Held} */ region) => region.behaviors.contents.some((/** @type {Held} */ way) => !way.disabled && ["teleportToken", "changeLevel"].includes(way.type));
  const ways = scene.regions.filter(isWay);
  const own = scene.regions.filter(holds);
  const others = ways.filter((way) => !holds(way));
  // Read from the map's own walls: core's collision test answers for the viewed map alone.
  const barriers = scene.walls.contents.filter((wall) => wall.move !== 0 && !(wall.door > 0 && wall.ds === 1))
    .filter(({ levels }) => level === null || [...levels].length === 0 || [...levels].includes(level)).map(({ c }) => c);
  const side = (/** @type {Point} */ a, /** @type {Point} */ b, /** @type {Point} */ c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const open = (/** @type {Point} */ a, /** @type {Point} */ b) => barriers.every(([x0 = 0, y0 = 0, x1 = 0, y1 = 0]) => {
    const [c, d] = [{ x: x0, y: y0 }, { x: x1, y: y1 }];
    return side(a, b, c) * side(a, b, d) > 0 || side(c, d, a) * side(c, d, b) > 0;
  });
  const stands = token ? fromUuidSync(token) : null;
  const walks = () => {
    if (stands?.parent.id !== id || (stands._source.level ?? null) !== level || (stands._source.elevation ?? 0) !== elevation) return false;
    const [dx, dy] = [x - stands._source.x, y - stands._source.y];
    const squares = Math.hypot(dx / sizeX, dy / sizeY);
    const start = at(stands._source);
    const left = new Set(scene.regions.filter((region) => region.testPoint(start)));
    if (squares === 0 || squares > reach || own.every((region) => left.has(region)) || !open(start, goal)) return false;
    const count = Math.ceil(squares * 4);
    const steps = Array.from({ length: count + 1 }, (_, n) => at({ x: x - dx + (dx * n) / count, y: y - dy + (dy * n) / count }));
    return scene.regions.contents.every((region) => (!isWay(region) && (own.includes(region) || left.has(region))) || steps.every((point) => !region.testPoint(point)));
  };
  const straight = walks();
  const crossed = ways.length - others.length;
  /** @type {Point | null} */
  let walled = null;
  /** @type {Point | null} */
  let within = null;
  for (let ring = 1; ring <= 80; ring++) {
    for (let turn = 0; turn < 16; turn++) {
      const [dx, dy] = [Math.cos((turn * Math.PI) / 8) * ring * sizeX / 2, Math.sin((turn * Math.PI) / 8) * ring * sizeY / 2];
      const corner = { x: Math.round(x + dx), y: Math.round(y + dy) };
      if (corner.x < sceneX || corner.y < sceneY || corner.x + sizeX > sceneX + sceneWidth || corner.y + sizeY > sceneY + sceneHeight) continue;
      const clear = open(at(corner), goal);
      // Off the way is enough for a spot on one; its place may be the whole map, or the closet it lies in.
      const outside = crossed > 0 ? ways.every((way) => !way.testPoint(at(corner))) : own.every((region) => !region.testPoint(at(corner)));
      if ((!clear && walled) || (!outside && within)) continue;
      const steps = Array.from({ length: ring * 4 + 1 }, (_, n) => at({ x: x + (dx * n) / (ring * 4), y: y + (dy * n) / (ring * 4) }));
      if (others.some((way) => steps.some((point) => way.testPoint(point)))) continue;
      if (outside && clear) return { ways: crossed, beside: corner, clear, near: straight };
      if (outside) walled ??= corner;
      else if (clear && ways.every((way) => !way.testPoint(at(corner)))) within ??= corner;
    }
  }
  return { ways: crossed, beside: walled ?? within, clear: !walled, near: straight };
}, /** @type {const} */ ([spot, from, NEAR]));

/**
 * What makes a playthrough one leg of a longer journey: its party comes from before and goes on after, and the world is left as it stands.
 * @typedef {object} Trip
 * @property {(walk: Playthrough, cast: string[]) => Promise<void>} gather bring the party, or make it from these characters
 * @property {(at: string) => boolean} played whether a step was done on an earlier day
 * @property {(walk: Playthrough, at: string) => Promise<void>} mark write a step down as done
 * @property {(walk: Playthrough, whole: { steps: Step[], people: string[] }) => Promise<void>} close what follows a part: the shares, the market, the rest
 */

/** @type {(page: Page, uuids: string[]) => Promise<Doc[]>} Import documents from their shelf, as **Import** on a compendium's menu does. */
export const imported = (page, uuids) => page.evaluate(async (list) => {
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
export class Playthrough {
  /** @type {string[]} What the walk leaves out by design, which the run's own record lists. */
  left = [];
  /** @type {Record<string, number>} */
  done = { maps: 0, ways: 0, places: 0, fights: 0, felled: 0, met: 0, traps: 0, found: 0, taken: 0, late: 0, wandering: 0, talks: 0, yielded: 0, unlocked: 0, paid: 0 };
  /** @type {Record<string, number>} How many seconds each step took. */
  pace = {};
  /** The stage under way, "" between two. */
  now = "";
  /** The row of the sheet the last attack was thrown with. */
  thrown = "";
  /** @type {{ part?: Part, step?: number, steps?: number }} Which part is played, and which of its steps it is at. */
  stretch = {};
  /** Whether the token was dragged by hand into a place, and through a way that asks. */
  hand = { place: false, way: false };
  /** Where the count is kept. */
  count = test.info().outputPath("played.json");
  /** @type {Doc[]} */
  members = [];
  /** @type {Doc} */
  party = { id: "", uuid: "", name: "" };
  /** @type {Map<string, Place>} The adventure's places, by cookbook id. */
  places = new Map();
  /** @type {Set<string>} Who was talked to, by cookbook id, or by uuid where it has none. */
  spoken = new Set();
  /** @type {Set<string>} The places whose people came to another's fight, or fought in their own. */
  #emptied = new Set();

  /** @type {Locator | null} The small card a creature's full sheet was opened from. */
  #card = null;
  /** Experience the book gives for a deed itself, and the coin the party took, in copper. */
  #story = 0;
  #coin = 0;
  #taker = 0;
  /** Whether the party was last set straight down in its spot, with no step into it. */
  straight = false;
  /** @type {Set<string>} The treasure pots its finds were dealt from. */
  pots = new Set();
  /** @type {{ uuid: string, share: number, bonus: number, gain: number, held: boolean }[]} What the last deal of experience gave each member. */
  shares = [];

  /**
   * @param {Page} page the Judge's
   * @param {Ledger} ledger
   * @param {Adventure} adventure
   * @param {Deed[]} deeds
   * @param {Pick<Book, "harmless" | "burns" | "wordless" | "figureless">} [book] what the pages say of its creatures' damage, and what they have no words or figures for
   */
  constructor(page, ledger, adventure, deeds, book = {}) {
    this.page = page;
    this.ledger = ledger;
    this.adventure = adventure;
    this.deeds = deeds;
    this.harmless = book.harmless ?? [];
    this.burns = book.burns ?? [];
    this.wordless = book.wordless ?? [];
    this.figureless = book.figureless ?? {};
    /** The steps as they are played, and what became of each. */
    this.steps = new Steps([page], {
      before: () => this.party.uuid ? this.stood() : Promise.resolve(null),
      mend: [() => this.clear().then(() => []), () => this.endSearch().then(() => []), (stood) => this.restore(/** @type {Stood | null} */ (stood))],
      gave: () => this.#coin + this.#story + (this.done["felled"] ?? 0) + (this.done["yielded"] ?? 0),
      around: (at, run) => this.timed(at, run),
    });
  }

  /** What went wrong, each with the id of the place it went wrong at. */
  get wrong() {
    return this.steps.wrong;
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

  /** Write what is played so far to a file of the run's own folder, which is kept with its pictures, so that a walk stopped short keeps its count and says where it was. */
  keep() {
    fs.mkdirSync(path.dirname(this.count), { recursive: true });
    fs.writeFileSync(this.count, JSON.stringify({ ...this.stretch, now: this.now, ...this.done, wrong: this.wrong, left: this.left, seconds: this.pace }, null, 2));
  }

  /**
   * Do one stage of the walk under its name, which the log and the kept count show as it begins, with its seconds once it ends.
   * @template T
   * @param {string} at
   * @param {() => Promise<T>} act
   * @returns {Promise<T>}
   */
  async timed(at, act) {
    const [began, faults, outer] = [Date.now(), this.wrong.length, this.now];
    this.now = at;
    this.keep();
    console.log(`  ${new Date(began).toISOString().slice(11, 19)} ${at}`);
    try {
      return await test.step(at, act);
    } finally {
      const seconds = Math.round((Date.now() - began) / 1000);
      this.pace[at] = (this.pace[at] ?? 0) + seconds;
      console.log(`  ${at}: ${String(seconds)} s${this.wrong.length > faults ? ", a fault" : ""}`);
      this.now = outer;
      this.keep();
    }
  }

  /** Do one part of the walk; a fault in it is kept, the world is put right, and the walk goes on. Answers whether it went well. */
  async part(/** @type {string} */ at, /** @type {() => Promise<unknown>} */ act) {
    if (this.steps.busy) return (await this.steps.attempt(at, act, toldOf)).went;
    const faults = this.wrong.length;
    await this.steps.close(at, act, toldOf);
    return this.wrong.length === faults;
  }

  /** Do one stage of a visit. After a fault the party is stood at the place again, so that what is left to do there is still tried. */
  async stage(/** @type {string} */ at, /** @type {Spot} */ spot, /** @type {() => Promise<unknown>} */ act) {
    if (await this.part(at, act)) return true;
    const { scene } = await standing(this.page, this.party.uuid);
    if (scene !== spot.scene || (await this.short(spot)) > 3) await this.setDown(spot);
    await this.look();
    return false;
  }

  /** @returns {Promise<Stood>} What a fault may leave otherwise: the tokens on every map, and the members' hit points and conditions. */
  stood() {
    return this.page.evaluate((uuids) => {
      const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return {
        tokens: game.scenes.contents.flatMap((scene) => scene.tokens.contents.map(({ uuid }) => uuid)),
        members: uuids.flatMap((uuid) => {
          const actor = fromUuidSync(uuid);
          return actor ? [{ uuid, hp: actor.system.hp?.value ?? 0, effects: actor.effects.contents.map(({ id }) => id) }] : [];
        }),
      };
    }, this.members.map(({ uuid }) => uuid));
  }

  /** Put the maps and the members back as they stood before a step that failed, once the party has gathered of itself. Answers what is still not so. */
  async restore(/** @type {Stood | null} */ stood) {
    if (!stood) return [];
    const { page } = this;
    const apart = () => page.evaluate((uuid) => {
      const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return game.settings.get("acks-extras", "formations")[String(fromUuidSync(uuid)?.getFlag("acks-extras", "formationId"))]?.combat?.active === true;
    }, this.party.uuid);
    // The fight's end gathers the party in several writes; taking its tokens away meanwhile would cut them short.
    await expect.poll(apart, { timeout: 20_000 }).toBe(false).catch(() => null);
    await page.evaluate(async ([{ tokens, members }, party]) => {
      const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      for (const scene of game.scenes.contents) {
        const extra = scene.tokens.contents.filter(({ uuid, actorId }) => !tokens.includes(uuid) && actorId !== party).map(({ id }) => id);
        if (extra.length > 0) await scene.deleteEmbeddedDocuments("Token", extra);
      }
      for (const { uuid, hp, effects } of members) {
        const actor = fromUuidSync(uuid);
        const extra = actor?.effects.contents.map(({ id }) => id).filter((id) => !effects.includes(id)) ?? [];
        if (extra.length > 0) await actor?.deleteEmbeddedDocuments("ActiveEffect", extra);
        if (actor && actor.system.hp?.value !== hp) await actor.update({ "system.hp.value": hp });
      }
    }, /** @type {const} */ ([stood, this.party.id]));
    await quiet(page);
    const open = await page.evaluate(() => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).game.combats.contents.length);
    return [...(await apart() ? ["the party is still apart on the map"] : []), ...(open > 0 ? ["a fight is still under way"] : [])];
  }

  /** Close every window as a person does. One that neither Escape nor its own cross closes is a fault, and is closed through code so that the walk can go on. */
  async shutAll() {
    this.wrong.push(...(await shutByHand(this.page)).map((title) => `${this.now}: neither Escape nor its cross closes the window ${title}`));
    await this.page.evaluate(async () => {
      const { foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      for (const app of [...api.applications.instances.values()].filter((a) => a.hasFrame)) await app.close({ animate: false }).catch(() => null);
    });
  }

  /** End any fight, close every window and give the seat its true dice back. */
  async clear() {
    await this.shutAll();
    await this.page.evaluate(async () => {
      const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      for (const combat of [...game.combats]) await combat.delete();
    });
    await this.trueDice();
    await quiet(this.page);
  }

  /** End the scene search a fault left open: it belongs to the party, and every later place would be answered with it. */
  async endSearch() {
    if (!this.party.uuid) return;
    await this.page.evaluate(async (uuid) => {
      const { acksExtras, fromUuidSync } = /** @type {{ acksExtras: { sceneSearch: { end: (id: string) => Promise<unknown> } }, fromUuidSync: Table["fromUuidSync"] }} */ (/** @type {unknown} */ (globalThis));
      const id = fromUuidSync(uuid)?.getFlag("acks-extras", "formationId");
      if (typeof id === "string") await acksExtras.sceneSearch.end(id);
    }, this.party.uuid);
  }

  /** Give the seat its true dice back. */
  trueDice() {
    return this.page.evaluate(() => {
      const { CONFIG: config, __acksUniform: dice } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      if (dice) config.Dice.randomUniform = dice;
    });
  }

  /** Press the tracker's button of this core wording. */
  async press(/** @type {string} */ key) {
    await this.page.locator("#combat").getByRole("button", { name: await coreLabel(this.page, key), exact: true }).click();
  }

  /** Take every map of the book out of its shelf: Manage Imports, Adventures, **Take out all**. */
  async takeOut() {
    // The seat is shared by the tests of a run, and the canvas still holds the pictures of the maps an earlier one viewed.
    await rejoin(this.page);
    await quiet(this.page);
    await reset(this.page);
    const menus = await settingsMenus(this.page);
    const win = await opens(menus.filter({ hasText: label("ACKS-IMPORTER.manager.menuLabel") }));
    await tab(win, "adventures");
    const all = win.locator(`[data-action="adventureTakeAll"][data-book="${this.adventure.book}"]`);
    if ((await all.count()) === 0) blocked(`no map of ${this.adventure.book} waits on its shelf`);
    const held = new Set((await readMaps(this.page)).map(({ cid }) => cid));
    if (this.adventure.only) {
      // An adventure that is a part of its book brings its own maps and none of the others.
      for (const cid of (await this.shelvedMaps()).filter((map) => covers(this.adventure, map) && !held.has(map))) await this.takeOutMap(win, cid);
    } else {
      await all.click();
      await expect(all).toHaveCount(0, { timeout: 600_000 });
    }
    // A map several books share comes out with this book's own.
    const out = new Set((await readMaps(this.page)).map(({ cid }) => cid));
    for (const cid of (this.adventure.maps ?? []).filter((map) => !out.has(map))) await this.takeOutMap(win, cid);
    this.wrong.push(...(await keptPictures(this.page, (await readMaps(this.page)).filter(({ cid }) => !held.has(cid)))).map((src) => `${src}: still in the browser's memory after its map was taken out`));
    await this.clear();
  }

  /** Every map the world's Adventures hold, by cookbook id. */
  async shelvedMaps() {
    return this.page.evaluate(async () => {
      const { game, fromUuid, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      /** @type {string[]} */
      const out = [];
      for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Adventure")) {
        for (const { uuid } of await pack.getIndex({ fields: [] })) {
          for (const source of (await fromUuid(uuid)).toObject().scenes ?? []) out.push(/** @type {string | undefined} */ (api.utils.getProperty(source, "flags.acks-extras.cookbook.id")) ?? "");
        }
      }
      return out;
    });
  }

  /** Take one map out of whichever adventure on the shelf holds it: a map several books share stands under each of them, and under its own book only where that is imported. */
  async takeOutMap(/** @type {Locator} */ win, /** @type {string} */ cid) {
    const ids = await this.page.evaluate(async (id) => {
      const { game, fromUuid, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      /** @type {string[]} */
      const found = [];
      for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Adventure")) {
        for (const { uuid } of await pack.getIndex({ fields: [] })) {
          const { scenes = [] } = (await fromUuid(uuid)).toObject();
          const map = scenes.find((source) => api.utils.getProperty(source, "flags.acks-extras.cookbook.id") === id);
          if (map) found.push(map._id);
        }
      }
      return found;
    }, cid);
    if (ids.length === 0) {
      this.wrong.push(`${cid}: a map of this adventure is in no world and in no adventure on the shelf`);
      return;
    }
    const offers = win.locator(ids.map((id) => `[data-action="adventureTakeOut"][data-scenes="${id}"]`).join(", "));
    const book = (await offers.count()) > 0 ? await offers.first().getAttribute("data-book") : null;
    if (!book) {
      this.wrong.push(`${cid}: an adventure on the shelf holds this map, and no button takes it out`);
      return;
    }
    const press = win.locator(ids.map((id) => `[data-action="adventureTakeOut"][data-book="${book}"][data-scenes="${id}"]`).join(", "));
    const list = win.locator(`[data-maps-book="${book}"]`);
    if ((await list.getAttribute("open")) === null) await list.locator("summary").click();
    await press.click();
    await expect(press).toHaveCount(0, { timeout: 600_000 });
  }

  /** Import the pregenerated characters, give each to the players and drag it onto a new party's Order tab. */
  async gather(/** @type {string[]} */ shelved) {
    this.members = await imported(this.page, shelved);
    // A character no player owns is an NPC, who takes no share of what the party earns.
    const search = (await sidebarTab(this.page, "actors")).locator('input[type="search"]');
    for (const { uuid, name } of this.members) {
      await search.fill(name);
      await rightsByHand(this.page, uuid, OWNER);
    }
    await search.fill("");
    this.party = await this.ledger.create("Actor", { name: `Party of ${this.adventure.book}`, type: "acks-extras.party", ownership: { default: OBSERVER } });
    // The new party's record is written after it, and each write draws the sheet and the directory again: a drag begun meanwhile loses the row under it.
    await stored(this.page, this.party.uuid, "flags.acks-extras.formationId").toBeTruthy();
    await quiet(this.page);
    await this.enrol(this.members);
  }

  /** Drag each of these from the Actors directory onto the party's Order tab. */
  async enrol(/** @type {Doc[]} */ people) {
    const sheet = await openSheet(this.page, this.party.uuid);
    await tab(sheet, "order");
    const directory = await sidebarTab(this.page, "actors");
    for (const member of people) {
      // An imported character is filed in a folder, which the directory opens as it is searched.
      await directory.locator('input[type="search"]').fill(member.name);
      await dragByHand(directory.locator(`[data-entry-id="${member.id}"]`), sheet);
      await expect(sheet.locator(`li[data-actor-id="${member.id}"]`), `${member.name}, dropped on the party, is in its order`).toBeVisible();
    }
    await directory.locator('input[type="search"]').fill("");
    await shut(sheet);
  }

  /** Stand the party at a spot: set down beside it and walked in, or set down on it where it lies on a way out and a step would take the way. `drag` has the step made by hand where no wall is in it. */
  async stand(/** @type {Spot} */ spot, drag = false) {
    const { token } = await standing(this.page, this.party.uuid);
    const { ways, beside, clear, near } = await approach(this.page, spot, token);
    this.straight = false;
    if (ways === 0 && near && !drag) {
      await this.step(spot);
      this.tally("walkedOn");
    } else if (ways === 0 && beside) {
      await this.setDown({ ...spot, ...beside });
      if (drag && (await this.canDrag(spot))) {
        this.hand.place = true;
        await this.dragIn(spot);
      } else await this.step(spot, !clear);
    } else {
      await this.setDown(spot);
      this.straight = true;
    }
    await expect.poll(async () => (await standing(this.page, this.party.uuid)).scene).toBe(spot.scene);
    await expect.poll(() => this.short(spot), { message: "how far from its spot the party stands" }).toBeLessThanOrEqual(3);
    await this.look();
  }

  /** Bring the party's map into the seat's view on the level its token stands on. Core draws the tokens of the level in view alone, and a way between two levels leaves the view on the one it came out on. */
  async look() {
    const { scene, level } = await standing(this.page, this.party.uuid);
    if (!scene) throw new Error("the party stands on no map");
    await this.lookAt(scene, level);
  }

  /** Bring a map into the seat's view, on one of its levels where one is named. */
  async lookAt(/** @type {string} */ scene, /** @type {string | null} */ level) {
    const { page } = this;
    await viewScene(page, scene);
    const inView = () => page.evaluate(() => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).canvas.level?.id ?? null);
    const shown = await inView();
    if (level === null || shown === null || shown === level) return;
    const row = `#scene-navigation-levels [data-level-id="${level}"]`;
    await redrawn(page, () => page.locator(`${row}[data-action="viewLevel"], ${row} [data-action="viewLevel"]`).first().click());
    await expect.poll(inView, { message: "the level is in view" }).toBe(level);
    // A fresh level draws its first frames slowly, and core takes a press that begins in one for a ping: a hand waits until the map runs smoothly.
    await page.evaluate(async () => {
      const until = performance.now() + 5000;
      let last = performance.now();
      for (let smooth = 0; smooth < 8 && last < until;) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        smooth = now - last < 150 ? smooth + 1 : 0;
        last = now;
      }
    });
  }

  /** Take the party's token up and put it down here: dragged across a map, it would take every way out on its line and spend hours of its day. */
  async setDown(/** @type {Spot} */ { scene, x, y, level, elevation }) {
    const { token } = await standing(this.page, this.party.uuid);
    if (token) await removeDoc(this.page, token);
    await this.ledger.create("Token", { name: this.party.name, actorId: this.party.id, x, y, elevation, ...(level ? { level } : {}) }, { parent: `Scene.${scene}` });
    await expect.poll(async () => (await standing(this.page, this.party.uuid)).token, { message: "the party stands on the map" }).not.toBe(null);
  }

  /** Whether the party's token can be dragged by hand from where it stands to this spot. */
  async canDrag(/** @type {Spot} */ spot) {
    await this.look();
    const { token } = await standing(this.page, this.party.uuid);
    return token !== null && wayIsClear(this.page, token.split(".").at(-1) ?? "", spot);
  }

  /** Drag the party's token by hand to a spot, and see it lie there. */
  async dragIn(/** @type {Spot} */ { x, y }) {
    const { token } = await standing(this.page, this.party.uuid);
    if (!token) throw new Error("the party stands on no map");
    // After a quiet place the party's sheet is still open, and lies over the token.
    await this.shutAll();
    // Asked nothing: a road has more ways than a walk can wait the hours of, and formation/travel-together.spec.mjs waits them.
    const asks = await putSetting(this.page, "acks-extras", "automateTableTime", false);
    try {
      await dragToken(this.page, token.split(".").at(-1) ?? "", { x, y });
      await expect.poll(() => this.short({ x, y }), { message: "how far from the spot the dragged token lies" }).toBeLessThanOrEqual(3);
    } finally {
      await putSetting(this.page, "acks-extras", "automateTableTime", asks);
    }
    this.tally("dragged");
  }

  /** How far from a spot of its map the party's token lies, in pixels; endless where it is on no map. */
  async short(/** @type {Point} */ { x, y }) {
    const { token } = await standing(this.page, this.party.uuid);
    return this.page.evaluate(([uuid, to]) => {
      const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const at = fromUuidSync(uuid)?._source;
      return at ? Math.round(Math.hypot(at.x - to.x, at.y - to.y)) : Number.MAX_SAFE_INTEGER;
    }, /** @type {const} */ ([token ?? "", { x, y }]));
  }

  /** Walk the party's token to a spot of the map it stands on; `past` walls and shut doors, as a Judge moves a token with core's unconstrained movement on. */
  async step(/** @type {Point} */ { x, y }, past = false) {
    const { token } = await standing(this.page, this.party.uuid);
    if (!token) throw new Error("the party stands on no map");
    if (!past) {
      await walkToken(this.page, token, { x, y });
      return;
    }
    await this.page.evaluate(async ([uuid, to]) => {
      const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const held = fromUuidSync(uuid);
      await held?.update(to, { movement: { [held.id]: { method: "api", constrainOptions: { ignoreWalls: true, ignoreCost: true } } } });
    }, /** @type {const} */ ([token, { x, y }]));
    this.tally("pastWalls");
  }

  /** Open a map: its pictures are served and its canvas draws. */
  async openMap(/** @type {{ id: string, pictures: string[] }} */ { id, pictures }) {
    expect(pictures.length, "pictures the map draws").toBeGreaterThan(0);
    for (const src of pictures) expect((await this.page.request.get(new URL(src, this.page.url()).href)).ok(), "the map's picture is served").toBe(true);
    await viewScene(this.page, id);
    this.done["maps"] = (this.done["maps"] ?? 0) + 1;
  }

  /** Switch a secret way on by the switch beside it on its Region's Behaviors tab. */
  async openWay(/** @type {Way} */ { uuid, scene, kind }) {
    const own = await this.page.evaluate(([ref, type]) => {
      const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const region = fromUuidSync(ref ?? "");
      const rows = region?.behaviors.contents ?? [];
      const at = rows.findIndex((behavior) => behavior.type === type);
      return { at, uuid: rows[at]?.uuid ?? "", level: [...(region?.levels ?? [])][0] ?? null };
    }, [uuid, kind]);
    // The sidebar lists the Regions of the level in view alone.
    await this.lookAt(scene, own.level);
    const sheet = await openRegion(this.page, uuid.split(".").at(-1) ?? "");
    await tab(sheet, "behaviors");
    await sheet.locator('[data-action="behaviorToggle"]').nth(own.at).click();
    await stored(this.page, own.uuid, "disabled").toBe(false);
    await shut(sheet);
  }

  /** Walk the party through a way and see it come out at the other end. A way the import left switched off, a secret one, is switched on first. */
  async goThrough(/** @type {Way} */ way, /** @type {Spot | undefined} */ spot) {
    expect(way.dead, "ends that are gone").toBe(0);
    expect(spot, "a spot inside the way").toBeTruthy();
    if (!spot) return;
    if (way.lands) {
      expect(way.to, "a landing leads nowhere").toEqual([]);
      this.tally("landings");
      return;
    }
    if (way.kind === "teleportToken") expect(way.to.length, "ends it leads to").toBeGreaterThan(0);
    if (way.off) await this.openWay(way);
    // Set down next to it, so that one step enters this way and no other.
    const { beside, clear } = await approach(this.page, spot);
    if (!beside) throw new Error("no spot beside the way that lies on no other way");
    await this.setDown({ ...spot, ...beside });
    await this.look();
    const from = await standing(this.page, this.party.uuid);
    // By hand until one that asks has been taken so.
    const drag = !this.hand.way && (await this.canDrag(spot));
    if (drag) {
      this.hand.way = true;
      const { token } = from;
      // The search of a quiet place before this way leaves the party's sheet open, which may lie over the token.
      await this.shutAll();
      await dragToken(this.page, token?.split(".").at(-1) ?? "", spot);
      this.tally("dragged");
    } else await this.step(spot, !clear);
    const asks = this.page.locator("dialog[open]");
    const moved = async () => {
      const now = await standing(this.page, this.party.uuid);
      if (way.kind === "changeLevel") return now.level !== from.level;
      if (now.token !== from.token) return now.scene !== null && way.to.includes(now.scene);
      // Within one map core moves the same token, to another level or into the area it leads to.
      return now.level === from.level ? way.ends.some((end) => now.areas.includes(end) && !from.areas.includes(end)) : way.floors.includes(now.level ?? "");
    };
    await expect.poll(async () => (await asks.count()) > 0 || moved(), { message: `the way takes the party on or asks; before the step it stood at ${JSON.stringify(beside)} for ${JSON.stringify({ x: spot.x, y: spot.y })}, ${clear ? "nothing" : "a wall"} between`, timeout: 30_000 }).toBe(true);
    const asked = (await asks.count()) > 0;
    if (drag) this.hand.way = asked;
    if (asked) {
      // A stair between two storeys has nothing to choose: core shows its storey and its act as fixed fields. One to several asks for the storey, and beside it for the way of moving.
      const choice = asks.locator('select:not([disabled]):not([name="action"])');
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
    const anchor = win.locator('select[data-field="anchor"]');
    if (inView && (await anchor.inputValue()) !== "view") await drawnAnew(anchor, () => anchor.selectOption("view"));
    if (hostile) await win.locator('select[data-field="side"]').selectOption(String(HOSTILE));
    await rig(this.page, MIDDLE);
    const lines = await win.locator("tr[data-key]").all();
    const few = this.adventure.few?.[place.cid] ?? Infinity;
    /** @type {number[]} */
    const told = [];
    for (const row of lines) {
      const die = row.locator('[data-action="rollCount"]');
      const count = row.locator('input[data-field="count"]');
      if ((await die.count()) > 0) await drawnAnew(count, () => die.click());
      told.push((await count.count()) > 0 ? Number(await count.inputValue()) : 1);
    }
    // A place of hundreds is met as a crowd of so many, some of every line; the rest stay in it. Fewer than that all come.
    const { crowd = Infinity } = this.adventure;
    const all = told.reduce((sum, there) => sum + Math.min(there, few), 0);
    const most = Math.min(few, all > crowd ? Math.max(1, Math.floor(crowd / lines.length)) : Infinity);
    let due = 0;
    /** @type {Set<string>} Those who are one body each, however many lines name them. */
    const people = new Set();
    for (const [n, row] of lines.entries()) {
      const count = row.locator('input[data-field="count"]');
      const tick = row.locator('input[data-field="tick"]');
      // Somebody already on a map, met in another room, is not put out twice: the window leaves the line unticked and says where they are.
      if ((await count.count()) === 0 && (await tick.isEnabled()) && !(await tick.isChecked())) {
        this.left.push(`${place.cid}, line ${String(n + 1)}: stands on a map already`);
        continue;
      }
      if (!(await tick.isEnabled())) {
        await this.steps.noted(`${place.cid}, line ${String(n + 1)}: cannot be put on the map`);
        continue;
      }
      // The window reads a number again, and its button with it, once the hand leaves the field.
      const type = async (/** @type {number} */ many) => {
        await count.fill(String(many));
        await drawnAnew(win.locator('[data-action="placeOut"]'), () => count.press("Tab"));
      };
      // A line that may come to nobody is met once all the same.
      if ((await count.count()) > 0 && (await count.inputValue()) === "0") await type(1);
      const there = (await count.count()) > 0 ? Number(await count.inputValue()) : 1;
      if (there > most) {
        await type(most);
        this.left.push(`${place.cid}, line ${String(n + 1)}: ${String(most)} of ${String(there)} brought onto the map`);
      }
      await tick.check();
      if ((await count.count()) > 0) due += Number(await count.inputValue());
      else people.add(((await row.getAttribute("data-key")) ?? "").replace(LINE_OF, ""));
    }
    due += people.size;
    const came = async () => (await readBodies(this.page, scene)).filter(({ id }) => !before.has(id));
    if (due > 0) {
      await win.locator('[data-action="placeOut"]').click();
      // They come line by line.
      await expect.poll(async () => (await came()).length, { message: "bodies on the map", timeout: 120_000 }).toBe(due);
      await quiet(this.page);
    }
    await shut(win);
    await shut(sheet);
    return came();
  }

  /** Take the living back into their place. */
  async recall(/** @type {Place} */ place, /** @type {string} */ scene, /** @type {Body[]} */ bodies) {
    const sheet = await openSheet(this.page, place.uuid);
    await tab(sheet, "people");
    await sheet.locator('[data-action="recallOccupants"]').first().click();
    const out = new Set(bodies.filter(({ hp }) => hp > 0).map(({ id }) => id));
    await expect.poll(async () => (await readBodies(this.page, scene)).filter(({ id }) => out.has(id)).length, { message: "the living go back into the place" }).toBe(0);
    await quiet(this.page);
    await shut(sheet);
  }

  /** An actor's own sheet, on the tab its throws are on: a character's Rolls, a creature's Statblock. */
  async rollsOf(/** @type {string} */ actor) {
    let sheet = await openSheet(this.page, actor);
    // A creature opens as its small card, whose last button opens the full sheet; its title bar has one that may be hidden.
    const full = sheet.locator('[data-action="fcOpenFull"]').last();
    this.#card = (await full.count()) > 0 ? sheet : null;
    if (this.#card) sheet = await opens(full);
    await tab(sheet, (await sheet.locator('.tab[data-tab="rolls"]').count()) > 0 ? "rolls" : "statblock");
    return sheet;
  }

  /** Close a sheet `rollsOf` opened, and the small card behind it, which would stay open for every foe of a fight. */
  async shutRolls(/** @type {Locator} */ sheet) {
    await shut(sheet);
    if (this.#card && (await this.#card.count()) > 0) await shut(this.#card);
    this.#card = null;
  }

  /** Put these weapons into a member's hands or out of them, from its gear. */
  async swap(/** @type {Locator} */ sheet, /** @type {string} */ actor, /** @type {string[]} */ weapons) {
    for (const id of weapons) {
      const held = (await readArms(this.page, actor)).drawn.includes(id);
      await sheet.locator(`[data-item-id="${id}"] [data-action="toggleEquip"]`).first().click();
      await expect.poll(async () => (await readArms(this.page, actor)).drawn.includes(id), { message: "the weapon is drawn or put away" }).toBe(!held);
    }
  }

  /** Have a member take a torch in hand for what only fire hurts, in place of its weapons. Answers the torch and the weapons put away; no torch where it carries none. */
  async kindle(/** @type {string} */ actor) {
    const had = await readArms(this.page, actor);
    if (!had.torch && !had.stack) return { torch: "", away: [] };
    const sheet = await openSheet(this.page, actor);
    await tab(sheet, "equipment");
    const press = (/** @type {string} */ action) => sheet.locator(`[data-item-id="${had.stack}"] [data-action="${action}"]`).first().click();
    if (!had.torch) {
      // A torch in a bag is taken out before one is made ready.
      if (had.stowed) {
        await press("takeOut");
        await expect.poll(async () => (await readArms(this.page, actor)).stowed, { message: "the torches are out of the bag" }).toBe(false);
      }
      await press("readyTorch");
      await expect.poll(async () => (await readArms(this.page, actor)).torch, { message: "a torch is ready" }).not.toBe("");
    }
    const { torch, drawn } = await readArms(this.page, actor);
    const away = drawn.filter((id) => id !== torch);
    await this.swap(sheet, actor, drawn.includes(torch) ? away : [...away, torch]);
    await shut(sheet);
    this.tally("torches");
    return { torch, away };
  }

  /** Have each who took a torch put it away and take its weapons again. */
  async quench(/** @type {Map<string, { torch: string, away: string[] }>} */ lit) {
    for (const [actor, { torch, away }] of lit) {
      if (!torch) continue;
      const sheet = await openSheet(this.page, actor);
      await tab(sheet, "equipment");
      await this.swap(sheet, actor, [torch, ...away]);
      await shut(sheet);
    }
  }

  /** One attack from an actor's own sheet at the token targeted, with the weapon named where one is, and the damage applied from its card. Answers whether a hit was offered. */
  async attack(/** @type {string} */ actor, /** @type {string} */ target, /** @type {number} */ dice, weapon = "") {
    const drawn = await this.page.evaluate((id) => {
      const { canvas } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const token = /** @type {Held | undefined} */ (canvas.tokens.get(id));
      token?.setTarget(true, { releaseOthers: true });
      return Boolean(token);
    }, target);
    expect(drawn, "the foe stands on the map in view").toBe(true);
    const sheet = await this.rollsOf(actor);
    // A character strikes with a weapon it holds, first of its rows, or unarmed; the bare Melee and Missile throws above them carry no damage. A monster's rows are its attacks.
    const ways = weapon ? [`[data-roll="wpn:${weapon}:atk:melee"]`] : ['[data-roll^="wpn:"][data-roll$=":atk:melee"]', '[data-roll^="wpn:"][data-roll*=":atk:"]', '[data-roll="unarmed"]', '[data-roll*="atk:"]'];
    const rows = ways.map((which) => sheet.locator(`[data-action="roll"]${which}`).filter({ visible: true }).first());
    await expect(rows.slice(1).reduce((any, one) => any.or(one), rows[0] ?? sheet).first(), "an attack to press").toBeVisible();
    const held = await Promise.all(rows.map((one) => one.count()));
    const row = rows[held.findIndex((n) => n > 0)] ?? sheet;
    this.thrown = (await row.getAttribute("data-roll")) ?? "";
    const known = await cardsSince(this.page, []);
    await rig(this.page, dice);
    let asks = await opens(row);
    // A creature armed "by weapon" is asked first what it wields, and its fellows with it: the first weapon of the list.
    const wields = asks.locator('[data-bucket="wielded"]');
    if ((await asks.locator("[data-wielded]").count()) > 0) {
      await expect(wields).toBeVisible();
      const list = await opens(wields.locator('[data-action="socketList"]'));
      await list.locator('input[name="choice"]').first().check();
      await list.locator('[data-action="ok"]').click();
      await expect(asks.locator('input[name="formula"]'), "the weapon's own damage").not.toHaveValue("");
      asks = await opens(asks.locator('button[data-action="once"]'));
    }
    await asks.locator('button[type="submit"]').first().click();
    const carded = async () => (await cardsSince(this.page, known)).length > 0;
    // An attack with no damage asks for it before it is thrown.
    const bare = this.page.locator(".application").filter({ has: this.page.locator('input[name="formula"]') });
    await expect.poll(async () => await carded() || await bare.count() > 0, { message: "the attack's card" }).toBe(true);
    if (!(await carded()) && await bare.count() > 0) await this.unharming(actor, bare);
    await expect.poll(carded, { message: "the attack's card" }).toBe(true);
    await this.shutRolls(sheet);
    await sidebarTab(this.page, "chat");
    // The attack's card may have others after it, and is drawn a moment after it is made.
    const offered = async () => {
      for (const id of await cardsSince(this.page, known)) if ((await cardOf(this.page, id).locator(APPLY).count()) > 0) return id;
      return "";
    };
    const hit = await expect.poll(offered, { timeout: dice === WORST ? 500 : 3000 }).not.toBe("").then(() => true, () => false);
    if (!hit) return false;
    const apply = cardOf(this.page, await offered()).locator(APPLY);
    await apply.click();
    // The card offers to take it back once the hit points are written.
    await expect(apply, "the damage is applied").toHaveCount(0);
    return true;
  }

  /** A foe's attack at its worst throw. Somebody the book gives no fixed figures has none to press, and a sheet that holds one all the same is a fault. */
  async strike(/** @type {string} */ actor, /** @type {string} */ target) {
    const [who] = await whoAre(this.page, [actor]);
    const why = this.figureless[who?.cid ?? ""];
    if (!who || !why) {
      await this.attack(actor, target, WORST);
      return;
    }
    const sheet = await this.rollsOf(actor);
    await quiet(this.page);
    const held = await sheet.locator('[data-action="roll"][data-roll*="atk:"], [data-action="roll"][data-roll="unarmed"]').filter({ visible: true }).count();
    if (held > 0) this.wrong.push(`${this.now}: ${who.name} has an attack, and the book is said to give it none: ${why}`);
    else this.left.push(`${this.now}: ${who.name} did not attack: ${why}`);
    await this.shutRolls(sheet);
  }

  /** Answer an attack that asks for its damage with none, as a Judge does for a creature whose touch only holds or grabs; one the book prints a damage for is a fault. */
  async unharming(/** @type {string} */ actor, /** @type {Locator} */ ask) {
    const [who] = await whoAre(this.page, [actor]);
    if (!this.harmless.includes(who?.cid ?? "")) this.wrong.push(`${this.now}: the attack of ${who?.name ?? actor} has no damage, and the book prints one`);
    await ask.locator('input[name="formula"]').fill("0");
    await ask.locator('button[type="submit"]').click();
    await expect(ask).toHaveCount(0);
  }

  /** What the newest card says, for a fault's own words. */
  async lastCard() {
    await sidebarTab(this.page, "chat");
    return ((await this.page.locator("#chat [data-message-id]").last().textContent()) ?? "").replaceAll(/\s+/gu, " ").trim().slice(0, 300);
  }

  /** A fight, as a stage of its own of the one under way. */
  battle(/** @type {Parameters<Playthrough["fight"]>} */ ...how) {
    return this.timed(`${this.now}, the fight`, () => this.fight(...how));
  }

  /**
   * Fight what stands on the map until none of it stands, turn by turn: each member attacks on its turn, and each foe once.
   * Answers how many fought.
   * @param {string} scene
   * @param {Body[]} first those there from the start
   * @param {{ late?: () => Promise<Body[]>, yields?: boolean, gangs?: { id: string, actor: string }[] }} [how] `late` brings those who come to help; `gangs`: groups that stand as one token and come out of it as they join; `yields`: the last foe gives up at half its hit points
   */
  async fight(scene, first, { late, yields = false, gangs = [] } = {}) {
    const { page } = this;
    const foes = [...first];
    /** @type {(() => Promise<Body[]>)[]} */
    const coming = late ? [late] : [];
    const now = await standing(page, this.party.uuid);
    const ids = new Set(foes.map(({ id }) => id));
    const combat = await this.muster(scene, foes);
    const join = (/** @type {string} */ tokenId, /** @type {string} */ actorId) => this.enlist(combat, scene, tokenId, actorId);
    const stood = new Set((await readBodies(page, scene)).map(({ id }) => id));
    for (const gang of gangs) await join(gang.id, gang.actor);
    await join(now.token?.split(".").at(-1) ?? "", this.party.id);
    const up = async () => (await readBodies(page, scene)).filter(({ id, hp }) => ids.has(id) && hp > 0);
    const fielded = async () => (await readBodies(page, scene)).filter(({ member }) => this.members.some(({ id }) => id === member));
    await expect.poll(async () => (await fielded()).length, { message: "the party deploys" }).toBe(this.members.length);
    if (gangs.length > 0) {
      const out = async () => (await readBodies(page, scene)).filter(({ id, member }) => !stood.has(id) && this.members.every((one) => one.id !== member));
      await expect.poll(async () => (await out()).length, { message: "the creatures come out of their group" }).toBeGreaterThan(0);
      await quiet(page);
      for (const foe of await out()) {
        ids.add(foe.id);
        foes.push(foe);
      }
    }

    await sidebarTab(page, "combat");
    const pick = page.locator(`#combat [data-action="cycleCombat"][data-combat-id="${combat.id}"]`);
    if ((await pick.count()) > 0) await pick.click();
    await this.press("COMBAT.Begin");
    await page.locator('[data-action="rollSurprise"][data-adventurer-status="fore"][data-monster-status="fore"]').click();
    await page.locator('button[data-action="yes"]').click();
    await stored(page, combat.uuid, "round").toBe(1);

    /** @type {Set<string>} */
    const struck = new Set();
    let [idle, round, standingNow] = [0, 1, await up()];
    // One that is to yield is struck at with middling dice, better ones with each attack: the best would fell it.
    let spare = 0;
    /** @type {Map<string, boolean>} */
    const burning = new Map();
    /** @type {Map<string, { torch: string, away: string[] }>} */
    const lit = new Map();
    /** @type {(actor: string, left: Body[]) => Promise<{ foe?: Body | undefined, torch: string }>} Whom a member strikes: the first who stands, and what only fire hurts with a torch alone. */
    const aim = async (actor, left) => {
      if (!actor || this.burns.length === 0) return { foe: left[0], torch: "" };
      for (const { id, actor: one } of left) if (!burning.has(id)) burning.set(id, this.burns.includes((await whoAre(page, [one]))[0]?.cid ?? ""));
      const plain = left.find(({ id }) => burning.get(id) !== true);
      if (plain || left.length === 0) return { foe: plain, torch: "" };
      const arms = lit.get(actor) ?? await this.kindle(actor);
      lit.set(actor, arms);
      return { foe: arms.torch ? left[0] : undefined, torch: arms.torch };
    };
    const reinforce = async () => {
      const came = (await coming.pop()?.()) ?? [];
      for (const foe of came) {
        ids.add(foe.id);
        foes.push(foe);
        await join(foe.id, foe.actor);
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
      if (at.round !== round) [round, idle] = [at.round, idle + 1];
      if (idle > STUCK_ROUNDS) throw new Error(`${String(standingNow.length)} of ${String(foes.length)} foes stand after ${String(STUCK_ROUNDS)} rounds in which nobody could hurt them; the last throw was ${this.thrown}, and its card says: ${await this.lastCard()}`);
      const member = (await fielded()).find(({ id }) => id === at.token);
      const { foe, torch } = await aim(member?.actor ?? "", standingNow);
      if (member && foe) {
        const was = standingNow.reduce((n, { hp }) => n + hp, 0);
        const sparing = yields && coming.length === 0 && standingNow.length === 1;
        await this.attack(member.actor, foe.id, sparing ? SPARING[spare++] ?? BEST : BEST, torch);
        standingNow = await up();
        if (standingNow.reduce((n, { hp }) => n + hp, 0) < was) idle = 0;
      } else if (standingNow.some(({ id }) => id === at.token) && !struck.has(at.token)) {
        struck.add(at.token);
        const target = (await fielded())[0];
        const one = standingNow.find(({ id }) => id === at.token);
        // Its worst throw: the attack is made and carded, and the party lives to the next room.
        if (one && target) await this.strike(one.actor, target.id).catch((/** @type {unknown} */ error) => this.lame(one, error));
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
    await this.quench(lit);
    this.tally("fights");
    this.tally("felled", foes.length - standingNow.length);
    return foes.length;
  }

  /** Begin a fight with these creatures, by the combat button on each one's token, the first of which makes the fight. */
  async muster(/** @type {string} */ scene, /** @type {Body[]} */ foes) {
    /** @type {{ id: string, uuid: string }} */
    const combat = { id: "", uuid: "" };
    // The party's own sheet, still open from the last act, would lie over the tokens.
    await this.shutAll();
    for (const foe of foes) await this.enlist(combat, scene, foe.id, foe.actor);
    return combat;
  }

  /** Let go of the token in hand with Escape, as a person does: a Judge who holds one sees no more than it does, which in the dark is nothing. */
  async letGo() {
    const held = () => this.page.evaluate(() => {
      const { tokens } = /** @type {Table} */ (/** @type {unknown} */ (globalThis)).canvas;
      return tokens.active ? tokens.controlled.length : 0;
    });
    if (await held() === 0) return;
    await this.page.keyboard.press("Escape");
    await expect.poll(held, { message: "Escape lets go of the token in hand" }).toBe(0);
  }

  /** Add one token to a fight, by the combat button on it; one that others cover whole, which a hand cannot reach, joins through code and is listed, and one out of the Judge's sight is a fault. */
  async enlist(/** @type {{ id: string, uuid: string }} */ combat, /** @type {string} */ scene, /** @type {string} */ tokenId, /** @type {string} */ actor) {
    const { page } = this;
    await this.letGo();
    if (await joinFight(page, tokenId)) {
      if (!combat.id) {
        const running = () => page.evaluate(() => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).game.combats.contents[0]?.id ?? "");
        await expect.poll(running, { message: "the first token's button makes the fight" }).not.toBe("");
        combat.id = await running();
        combat.uuid = `Combat.${combat.id}`;
        this.ledger.track(combat.uuid);
      }
      // A party or a group leaves the fight again as its members come out, so that it counts as in once it was hidden, gone or listed.
      const inIt = () => page.evaluate(([map, id]) => {
        const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const token = game.scenes.get(map ?? "")?.tokens.get(id ?? "");
        return !token || ["acks-extras.party", "acks-extras.group"].includes(token.actor?.type ?? "") || game.combats.contents.some(({ combatants }) => combatants.contents.some((one) => one.tokenId === id));
      }, [scene, tokenId]);
      await expect.poll(inIt, { message: "the token joins the fight" }).toBe(true);
      this.tally("enlisted");
      return;
    }
    const seen = await page.evaluate((id) => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.get(id)?.visible === true, tokenId);
    if (seen) this.left.push(`${this.now}: ${actor} lies wholly under other tokens and joined the fight through code`);
    else this.wrong.push(`${this.now}: the Judge does not see ${actor} on the map in view, and it joined the fight through code`);
    if (!combat.id) Object.assign(combat, await this.ledger.create("Combat", { scene, active: true }));
    await this.ledger.create("Combatant", { tokenId, sceneId: scene, actorId: actor.split(".").at(-1) }, { parent: combat.uuid });
  }

  /** Keep a foe that could not attack as a fault, close what it left open, and let the fight go on. */
  async lame(/** @type {Body} */ { actor }, /** @type {unknown} */ error) {
    const said = error instanceof Error ? error.message : String(error);
    const name = await this.page.evaluate((uuid) => /** @type {Table} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(uuid)?.name ?? uuid, actor);
    await this.steps.noted(`${this.now}, the attack of ${name}: ${toldOf(said)}`);
    await this.shutAll();
  }

  /** Throw the morale of a foe that gives up, from its own sheet, and mark it surrendered from the combat tracker's menu. */
  async yieldUp(/** @type {Body} */ foe) {
    const sheet = await this.rollsOf(foe.actor);
    const before = await messages(this.page);
    await rig(this.page, WORST);
    // The Combat Morale page, or the system's own question where that page is switched off.
    const board = this.page.locator(".acks-influence-dialog");
    const asks = this.page.locator("dialog[open]").or(board);
    await sheet.locator('[data-action="roll"][data-roll="morale"]').first().click();
    await expect.poll(async () => (await asks.count()) > 0 || (await messages(this.page)) > before, { message: "the morale throw answers" }).toBe(true);
    if ((await asks.count()) > 0) await asks.locator('button[type="submit"], button[data-action="ok"], button[data-action="roll"]').first().click();
    await expect.poll(() => messages(this.page), { message: "the morale throw's card" }).toBeGreaterThan(before);
    if ((await board.count()) > 0) await shut(board);
    await this.shutRolls(sheet);
    await sidebarTab(this.page, "combat");
    const combatant = await this.page.evaluate((id) => {
      const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return game.combats.contents.flatMap(({ combatants }) => combatants.contents).find(({ tokenId }) => tokenId === id)?.id ?? "";
    }, foe.id);
    await helpers.pressMenu(this.page, this.page.locator(`#combat [data-combatant-id="${combatant}"]`), label("ACKS-LIB.condition.surrendered"));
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
        await this.steps.noted(`${cid}: nobody is there to come to another place's fight`);
        continue;
      }
      if (this.#emptied.has(cid)) {
        this.left.push(`${cid}: its people had been met already, so none came to another place's fight`);
        continue;
      }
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
   * @param {{ path?: Path, friendly?: boolean, event?: boolean, table?: string, second?: [number, number] | undefined }} [how] `path` picks the table's entry by hand, and without one the table is thrown on; `event`: the entry brings no creature; `table` is put in the board's socket first, for one a street throws on; `second`: the face, and of how many, a second die of the entry shows, where it brings somebody on some faces alone
   */
  async meet(scene, { path: entry = [], friendly = false, event = false, table = "", second } = {}) {
    const { page } = this;
    const before = new Set((await readBodies(page, scene)).map(({ id }) => id));
    const gathered = new Set((await readGangs(page, scene)).map(({ id }) => id));
    const known = await cardsSince(page, []);
    await rig(page, MIDDLE);
    const sheet = await openSheet(page, this.party.uuid);
    await tab(sheet, "mode");
    const board = await opens(sheet.locator('[data-action="encounterNow"], [data-action="travelEncounterThrow"]').first(), "right");
    // A table still on its shelf is in no list of the socket, and is dropped on it as from its compendium.
    const socket = board.locator('[data-bucket="tableChoice"]');
    if (table.startsWith("Compendium.")) await bring(page, table, socket);
    else if (table) await helpers.fillSocket(socket, table);
    if (entry.length > 0) await this.force(board.locator("[data-table-rows]").first(), entry);
    const sure = board.locator('select[name="met"]');
    // A journey's board has no such choice. Its throw is the module's own die, which counts up from 0 where Foundry's counts down.
    if ((await sure.count()) > 0) await sure.selectOption("1");
    else await rig(page, WORST);
    // Foundry's own die counts down from its highest face.
    if (second) await rig(page, 1 - (second[0] - 0.5) / second[1]);
    await board.locator('button[data-action="once"]').click();
    await expect.poll(async () => (await cardsSince(page, known)).length, { message: "the encounter's card" }).toBeGreaterThan(0);
    await shut(sheet);
    if (event) {
      this.tally("events");
      return;
    }
    await sidebarTab(page, "chat");
    // The throw's own card may come first, and what was met on one of its own.
    const met = async () => {
      for (const id of await cardsSince(page, known)) if ((await cardOf(page, id).locator(MET).count()) > 0) return id;
      return "";
    };
    if (!(await expect.poll(met).not.toBe("").then(() => true, () => false))) throw new Error(`the encounter names no creature to put on the map; its card says: ${await this.lastCard()}`);
    const named = await met();
    const [place, who] = [cardOf(page, named).locator(MET), await metBy(page, named)];
    await place.click();
    // The card says where they went once all of them stand there.
    await expect(place, "the creatures are put on the map").toHaveCount(0, { timeout: 60_000 });
    // A person met before may stand there still, and is not put out twice.
    const people = new Set((await whoAre(page, who)).map(({ id }) => id));
    const there = await readBodies(page, scene);
    const again = there.filter(({ id, member }) => before.has(id) && member !== null && people.has(member));
    const fresh = there.filter(({ id }) => !before.has(id));
    const bodies = [...fresh, ...again];
    // On a journey's map they stand as one token, and come out of it as the fight begins.
    const gangs = (await readGangs(page, scene)).filter(({ id }) => !gathered.has(id));
    if (who.length === 0 || new Set(again.map(({ member }) => member)).size < who.length) expect(fresh.length + gangs.length, "bodies on the map").toBeGreaterThan(0);
    if (friendly) {
      this.tally("met", Math.max(bodies.length, 1));
      await this.parley({ actor: bodies[0]?.actor ?? who[0] ?? "" }, 0);
    } else {
      await this.battle(scene, bodies, bodies.length > 0 ? {} : { gangs });
      await this.clear();
    }
    this.tally("wandering");
  }

  /** Meet one entry of a table of wandering monsters, picked by hand and never left to the dice. */
  async haunt(/** @type {Haunt} */ { scene, table, street }, /** @type {Path} */ entry, /** @type {Spot | undefined} */ spot, /** @type {{ friendly?: number[], events?: number[], throws?: Record<string, [number, number]>, elsewhere?: Record<string, string> }} */ { friendly = [], events = [], throws = {}, elsewhere = {} }) {
    if (!spot) throw new Error("the party has nowhere to stand in its zone");
    const number = entry[0]?.number ?? 0;
    await this.stand(spot);
    await this.meet(scene, { path: entry, friendly: friendly.includes(number), event: events.includes(number) || String(number) in elsewhere, table: street ? table : "", second: throws[String(number)] });
  }

  /** The Influence window of the member who speaks for the party, from the talk button of its own sheet. That sheet stays open behind it, its cross covered, until the talk is over. */
  async address() {
    const [speaker] = this.members;
    const sheet = await openSheet(this.page, speaker?.uuid ?? "");
    const win = await opens(sheet.locator('[data-action="influence"]').first());
    await expect(win.locator('[data-side="influencer"]')).toContainText(speaker?.name ?? "");
    return win;
  }

  /** The world's own actor behind an actor or the body of one on a map. */
  async known(/** @type {string} */ actor) {
    const [who] = await whoAre(this.page, [`Actor.${actor.split(".").at(-1) ?? ""}`]);
    if (!who) throw new Error(`${actor}: nobody of the Actors directory`);
    return who;
  }

  /** Drag somebody from the Actors directory onto the target's side of an Influence window. */
  async turnTo(/** @type {Locator} */ win, /** @type {Person} */ { id, name }) {
    const directory = await sidebarTab(this.page, "actors");
    const search = directory.locator('input[type="search"]');
    await search.fill(name);
    await dragByHand(directory.locator(`[data-entry-id="${id}"]`), win.locator('[data-side="target"]'));
    await expect(win.locator('[data-side="target"]')).toContainText(name);
    await search.fill("");
    return win;
  }

  /** Talk once to each of these who was not talked to before, one after another in one Influence window; one who cannot be is a fault, and the talk goes on with the next. */
  async greet(/** @type {Person[]} */ people) {
    const { page } = this;
    /** @type {Locator | null} */
    let win = null;
    for (const one of people) {
      if (this.spoken.has(one.cid || one.uuid)) continue;
      this.spoken.add(one.cid || one.uuid);
      try {
        // One who stands in no place yet is on the shelf alone.
        const [brought] = one.id ? [one] : await imported(page, [one.uuid]);
        win ??= await this.address();
        await this.turnTo(win, { ...one, ...brought });
        const before = await messages(page);
        await win.locator('[data-action="roll"]').click();
        await expect.poll(() => messages(page), { message: "the reaction's card" }).toBeGreaterThan(before);
        this.tally("talks");
      } catch (error) {
        const said = error instanceof Error ? error.message : String(error);
        await this.steps.noted(`${one.cid || one.uuid}, talk: ${toldOf(said)}`);
        await this.shutAll();
        win = null;
      }
    }
    if (win) await this.shutAll();
  }

  /** Talk to one of a place's people: the reaction on its sheet, opened by a right click as the Influence window, with a bribe of so much from the member with the most coin where one is asked. */
  async parley(/** @type {{ actor: string }} */ body, /** @type {number} */ gp) {
    const { page } = this;
    const sheet = await this.rollsOf(body.actor);
    const row = sheet.locator('[data-action="roll"][data-roll="reaction"]').first();
    // A character's sheet has no such throw: a member speaks to it from its own.
    const win = (await row.count()) > 0 ? await opens(row, "right") : await this.turnTo(await this.address(), await this.known(body.actor));
    const tone = win.locator('select[name="tone"]');
    if ((await tone.inputValue()) !== "diplomacy") await tone.selectOption("diplomacy");
    /** @type {{ uuid: string, id: string, name: string, cp: number }[]} */
    const rich = [];
    for (const member of this.members) rich.push({ ...member, cp: await coin(page, member.uuid) });
    const [payer] = rich.toSorted((a, b) => b.cp - a.cp);
    const fee = Math.min(gp, Math.floor((payer?.cp ?? 0) / COPPER_IN_GOLD));
    if (gp > 0) {
      expect(fee, "coin in hand for the bribe").toBeGreaterThan(0);
      const directory = await sidebarTab(page, "actors");
      await directory.locator('input[type="search"]').fill(payer?.name ?? "");
      await dragByHand(directory.locator(`[data-entry-id="${payer?.id ?? ""}"]`), win.locator('[data-side="influencer"]'));
      await expect(win.locator('[data-side="influencer"]')).toContainText(payer?.name ?? "");
      await directory.locator('input[type="search"]').fill("");
      const [bribe, sum] = [win.locator('select[name="mod.bribe"]'), win.locator('input[name="mod.bribeFee"]')];
      // No hand types a fee before the window has answered the choice.
      await drawnAnew(bribe, () => bribe.selectOption({ index: 1 }));
      await sum.fill(String(fee));
      await sum.press("Tab");
      await expect(sum).toHaveValue(String(fee));
    }
    const [before, had] = [await messages(page), await this.purses()];
    await win.locator('[data-action="roll"]').click();
    await expect.poll(() => messages(page), { message: "the reaction's card" }).toBeGreaterThan(before);
    await expect.poll(() => this.purses(), { message: "the bribe has left the party's purses" }).toBe(had - fee * COPPER_IN_GOLD);
    await this.clear();
    this.tally("talks");
  }

  /** Open a place's lock with the key found elsewhere: a member who carries it tries it from the party sheet's turn plan. */
  async unlock(/** @type {Deed} */ { of, from = [] }, /** @type {Spot} */ spot, /** @type {Place} */ place) {
    const { page } = this;
    if (of === "chest") {
      // A place may hold several, each with a key of its own: the one meant is opened by what lies where this key was found.
      const found = new Set(from.flatMap((cid) => this.places.get(cid)?.things ?? []).flatMap(({ params }) => params.holds ?? []).map(({ uuid }) => uuid));
      const locked = place.things.filter(({ params: { lock } }) => lock?.locked === true && (lock.keys ?? []).length > 0);
      const chest = locked.find(({ params: { lock } }) => lock?.keys?.some(({ uuid }) => uuid && found.has(uuid))) ?? (locked.length === 1 ? locked[0] : undefined);
      if (!chest) throw new Error(`none of the place's ${String(locked.length)} locked chests names a key that lies in ${from.join(", ")}`);
      await this.stand(spot);
      await this.turnKey(`${place.uuid}::${chest.id}`, (chest.params.lock?.keys ?? []).map(({ name }) => name), () => page.evaluate(([uuid, id]) => {
        const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const things = /** @type {{ id: string, state?: { lock?: { open?: boolean } } }[] | undefined} */ (/** @type {unknown} */ (fromUuidSync(uuid)?.getFlag("acks-extras", "things")));
        return things?.find((thing) => thing.id === id)?.state?.lock?.open === true;
      }, /** @type {const} */ ([place.uuid, chest.id])));
      return;
    }
    // The nearest first: a map can hold several.
    const by = spot.doors ?? spot;
    const locks = await readLocks(page, by.scene);
    const [door] = locks.toSorted((a, b) => Math.hypot(a.x - by.x, a.y - by.y) - Math.hypot(b.x - by.x, b.y - by.y));
    if (!door) throw new Error("no locked door of its map names a key");
    await this.stand({ ...by, x: Math.round(door.x), y: Math.round(door.y) });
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
    await expect(row.locator('[data-action="planUnlock"]'), "the key is planned").toBeVisible();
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
    await dragByHand(directory.locator(`[data-entry-id="${purse.id}"]`), pot.locator('[data-accept-drop="pot"]'));
    await expect(pot.locator("li[data-card-id]")).toHaveCount(1);
    await directory.locator('input[type="search"]').fill("");
    await pot.locator('[data-action="openTable"]').click();
    // A reward is treasure too (RR p. 310), and its pot is dealt like the finds'.
    this.pots.add(`Cards.${(await pot.getAttribute("id"))?.split("-").at(-1) ?? ""}`);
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
      // One the party trod on coming in may go off only while its sheet opens.
      const gone = async () => (await readPlaces(this.page, { ...this.adventure, only: place.cid }, false)).flatMap(({ things }) => things).find(({ id }) => id === trap.id)?.state.state;
      if (trap.params.handled !== true && (await press.isDisabled()) && (await gone()) === "discharged") {
        this.done["traps"] = (this.done["traps"] ?? 0) + 1;
        continue;
      }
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
      // The table's card, then the Judges' where the use sets off, shows or opens anything.
      const { sets = [], reveal = [], doors = [] } = fixture.params.use ?? {};
      const cards = [sets, reveal, doors].some((list) => list.length > 0) ? 2 : 1;
      await expect.poll(() => messages(this.page), { message: "the use's cards" }).toBeGreaterThanOrEqual(before + cards);
      await expect(ask).toHaveCount(0);
      this.tally("used");
    }
    await shut(sheet);
  }

  /** Open the search, from the fight's card where one asks and else from the party sheet, and answer its screen. */
  async openSearch(/** @type {Place} */ place, /** @type {number} */ since, /** @type {Spot} */ spot) {
    const { page } = this;
    await sidebarTab(page, "chat");
    const card = page.locator("#chat [data-message-id]").last().locator('[data-action="searchScene"]');
    if (since > 0 && (await card.count()) > 0) {
      await card.click();
    } else {
      // A fight whose fallen held nothing posts no card, and leaves the party where its first member stood: it goes back into the room.
      if (since > 0) await this.stand(spot);
      const sheet = await openSheet(page, this.party.uuid);
      // On a dungeon's Turn plan, and on the Streets where the map is a city's.
      await tab(sheet, (await helpers.pagesOffered(sheet)).includes("plan") ? "plan" : "streets");
      await sheet.locator('[data-action="searchHere"]').click();
    }
    const win = page.locator(SEARCH);
    const choose = dialog(page, S("choose.title"));
    // A refusal is a notice that is gone again long before the wait is over.
    const notice = page.locator("#notifications .notification").last();
    await expect(win.or(choose).or(notice).first()).toBeVisible({ timeout: 60_000 });
    const said = (await win.or(choose).count()) > 0 ? "" : ((await notice.textContent({ timeout: 1000 }).catch(() => "")) ?? "").trim();
    await expect(win.or(choose).first(), `the search opens; the table was told: ${said}`).toBeVisible({ timeout: 60_000 });
    if ((await choose.count()) > 0) {
      await helpers.pickFrom(choose.locator("select"), place.uuid);
      await choose.locator('button[data-action="ok"]').click();
      await expect(win).toBeVisible({ timeout: 60_000 });
    }
    const searched = () => page.evaluate((id) => {
      const party = /** @type {{ flags?: Record<string, { sceneSearch?: { placeUuid?: string } }> } | null} */ (/** @type {unknown} */ (/** @type {Table} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(id)));
      return party?.flags?.["acks-extras"]?.sceneSearch?.placeUuid ?? "";
    }, this.party.uuid);
    await expect.poll(searched, { message: "the search that opened is this place's own, not another's" }).toBe(place.uuid);
    return win;
  }

  /** Find everything a place hides or holds, take it all, and end the search. */
  async search(/** @type {Place} */ place, /** @type {number} */ since, /** @type {Spot} */ spot) {
    const { page } = this;
    const win = await this.openSearch(place, since, spot);
    await tab(win, "search");
    const show = win.locator('[data-action="show"]');
    if ((await show.getAttribute("aria-pressed")) !== "true") await show.click();
    await expect(show).toHaveAttribute("aria-pressed", "true");
    // Pressed one at a time: a find shows what was hidden behind it, and an entry looked through leaves the list.
    const find = win.locator('[data-action="setState"][data-to="found"][aria-pressed="false"]');
    // A find may draw the window more than once, and a list read in between names an entry that is already gone.
    const toFind = async () => {
      await helpers.drawnOut(win);
      return find.count();
    };
    let slowest = 0;
    for (let left = await toFind(), n = 0; left > 0 && n < 400; n++) {
      const pressed = Date.now();
      const [key, layer] = await Promise.all([find.first().getAttribute("data-key"), find.first().getAttribute("data-layer")]);
      await helpers.pressIt(find.first());
      await expect(win.locator(`[data-action="setState"][data-to="found"][aria-pressed="false"][data-key="${String(key)}"][data-layer="${String(layer)}"]`)).toHaveCount(0, { timeout: 60_000 });
      slowest = Math.max(slowest, Date.now() - pressed);
      left = await toFind();
      this.done["found"] = (this.done["found"] ?? 0) + 1;
    }
    if (slowest > 15_000) this.wrong.push(`${place.cid}: a find took ${String(Math.round(slowest / 1000))} seconds to be drawn`);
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
    const held = await page.evaluate((uuid) => {
      const { fromUuidSync, foundry: api } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const party = fromUuidSync(uuid);
      return party ? api.utils.getProperty(party, "flags.acks-extras.sceneSearch.potUuid") : null;
    }, this.party.uuid);
    if (typeof held === "string") this.pots.add(held);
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

  /** See that a place has its words. The adventure itself is a place too, which holds the others and has none of its own; so has a region the book prints no words for. */
  worded(/** @type {Place} */ { cid, words }) {
    if (!cid.endsWith(".adventure") && !this.wordless.includes(cid)) expect(words, "the place's words").not.toBe("");
  }

  /** Set the party down in a place, and see that the place has its words and that its window opens and shuts. */
  async glance(/** @type {Place} */ place, /** @type {Spot | undefined} */ spot) {
    this.worded(place);
    if (!spot) throw new Error("the party has nowhere to stand in it");
    await this.setDown(spot);
    await this.look();
    await expect.poll(() => this.short(spot), { message: "how far from its spot the party stands" }).toBeLessThanOrEqual(3);
    const sheet = await openSheet(this.page, place.uuid);
    // Each map the party comes to and leaves tells the table so, over the crosses of the windows.
    this.tally("notices", await readNotices(this.page));
    await shut(sheet);
    this.done["places"] = (this.done["places"] ?? 0) + 1;
  }

  /** See that a place counts the party as come in, which is what draws those it holds by chance; where it does not, say when it was and what the party stood on. */
  async entered(/** @type {Place} */ place) {
    try {
      await stored(this.page, place.uuid, "system.pool.entered").toBe(true);
    } catch (error) {
      const { token, scene } = await standing(this.page, this.party.uuid);
      const seen = await this.page.evaluate(([party, at]) => {
        const { game, fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        const [doc, own] = [fromUuidSync(at), fromUuidSync(party)];
        const regions = game.scenes.get(doc?.parent.id ?? "")?.regions.contents.filter((region) => doc && [...region.tokens].includes(doc)).map(({ id }) => id);
        return JSON.stringify({ hour: (game.time.worldTime / 3600) % 24, x: doc?._source.x, y: doc?._source.y, regions, under: own?.getFlag("acks-extras", "placesUnder") });
      }, /** @type {const} */ ([this.party.uuid, token ?? ""]));
      throw new Error(`the place does not count the party as come in (${this.straight ? "set down in it" : "stepped into it"}, ${String(scene)}, ${seen})`, { cause: error });
    }
  }

  /** Go to one place and do all there is to do in it. */
  async visit(/** @type {Place} */ place, /** @type {Spot | undefined} */ spot, /** @type {boolean} */ peaceful) {
    const { page } = this;
    this.worded(place);
    if (!spot) throw new Error("the party has nowhere to stand in it");
    const unlock = (/** @type {Deed[]} */ locks) => locks.reduce((done, lock) => done.then(() => this.stage(`${place.cid}, a key to its ${lock.of ?? "door"}`, spot, () => this.unlock(lock, spot, place)).then(() => undefined)), Promise.resolve());
    const { true: own = [], false: brought = [] } = Object.groupBy(this.due("key", place.cid), ({ from = [] }) => String(from.every((cid) => cid === place.cid)));
    // Each map the party came through told the table what changed there.
    this.tally("notices", await readNotices(page));
    await unlock(brought);
    await this.timed(`${place.cid}, the way in`, () => this.stand(spot, !this.hand.place && place.things.every(({ kind }) => kind !== "trap")));
    if (place.draws > 0) await this.entered(place);
    this.done["places"] = (this.done["places"] ?? 0) + 1;
    const here = (await readPlaces(page, { ...this.adventure, only: place.cid }, false)).find(({ cid }) => cid === place.cid);
    if (!here) throw new Error("the place is gone from the world");
    // A place whose every spot lies in a room of its own is searched room by room.
    if (!spot.first) {
      await this.greet((await whoAre(page, here.who)).filter(({ cid }) => PERSON.test(cid)));
      return;
    }
    let since = 0;
    if (!this.#emptied.has(place.cid)) {
      await this.stage(`${place.cid}, its people`, spot, async () => {
        since = await this.engage(here, spot, peaceful);
      });
    }
    const traps = here.things.filter((thing) => thing.kind === "trap");
    // Walking in set the others off, which their state says.
    const waiting = traps.filter((trap) => trap.params.handled === true || trap.state.state === undefined || trap.state.state === "armed");
    this.done["traps"] = (this.done["traps"] ?? 0) + traps.length - waiting.length;
    // A fight leaves a sheet open for each who struck, over the place's own.
    if (waiting.length > 0 && since > 0) await this.shutAll();
    if (waiting.length > 0) await this.stage(`${place.cid}, its traps`, spot, () => this.spring(here, waiting));
    const working = here.things.filter(({ kind, params }) => kind === "fixture" && params.use?.on === true);
    if (working.length > 0) await this.stage(`${place.cid}, its fixtures`, spot, () => this.use(here, working));
    await this.stage(`${place.cid}, the search`, spot, () => this.search(here, since, spot));
    // After a quiet place the party's sheet stays open for the next one.
    if (since > 0) await this.clear();
    else await this.trueDice();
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
        const { cid, uuid } = await this.known(speaker.actor);
        this.spoken.add(cid || uuid);
      });
    }
    // Every line of a peaceful place, and elsewhere those with a name, before anybody comes to blows.
    const callersOf = allies.flatMap((cid) => this.places.get(cid)?.who ?? []);
    const people = [...(await whoAre(this.page, here.who)).filter(({ cid }) => peaceful || PERSON.test(cid)), ...(await whoAre(this.page, callersOf)).filter(({ cid }) => PERSON.test(cid))];
    if (people.some(({ cid, uuid }) => !this.spoken.has(cid || uuid))) await this.timed(`${here.cid}, talk to its people`, () => this.greet(people));
    if (peaceful) {
      this.tally("met", bodies.length);
      if (bodies.length > 0) await this.recall(here, spot.scene, bodies);
      // Its own people are no foes; those who come in are.
      const callers = await this.arrivals(allies, spot);
      return callers.length > 0 ? this.battle(spot.scene, callers) : 0;
    }
    const yields = this.due("surrender", here.cid).length > 0;
    if (bodies.length > 0) {
      const fought = await this.battle(spot.scene, bodies, { yields, ...(allies.length > 0 ? { late: () => this.arrivals(allies, spot) } : {}) });
      // They lie where they fell, and come to nobody's help.
      this.#emptied.add(here.cid);
      return fought;
    }
    const came = allies.length > 0 ? await this.arrivals(allies, spot) : [];
    return came.length > 0 ? this.battle(spot.scene, came, { yields }) : 0;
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
    if ((this.done["felled"] ?? 0) > 0) await expect(win.locator('[data-bucket^="foe-"]').first(), "the fallen are listed").toBeVisible();
    if ((this.done["yielded"] ?? 0) > 0) {
      const met = (await standing(page, this.party.uuid)).foes;
      const counts = win.locator('input[data-field="foeCount"]');
      const values = async () => (await counts.evaluateAll((all) => all.map((input) => Number(/** @type {HTMLInputElement} */ (input).value)))).reduce((n, value) => n + value, 0);
      await expect.poll(values, { message: "those who yielded are counted" }).toBe(met);
    }
    await helpers.tablesRead(win);
    const figure = async (/** @type {Locator} */ of) => Number(((await of.getAttribute("placeholder")) ?? "").replaceAll(/[^\d.]/gu, ""));
    if (this.#story > 0) {
      const due = await figure(field("total")) + this.#story;
      await field("other").fill(String(this.#story));
      await field("other").press("Tab");
      await expect(field("other")).toHaveValue(String(this.#story));
      // The rows follow what was typed once the window has drawn again.
      await expect.poll(() => figure(field("total")), { message: "the deeds' experience is in the total" }).toBe(due);
    }
    const xp = () => page.evaluate((list) => {
      const { fromUuidSync } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      return list.map((uuid) => Number(fromUuidSync(uuid)?.system.details?.xp.value));
    }, this.members.map(({ uuid }) => uuid));
    const before = await xp();
    const [deal, pots] = [win.locator('[data-action="dealExperience"]'), win.locator('select[data-field="pot"]')];
    // The window works from one pot at a time: the first deal pays for the fallen and the deeds too, and each further one for its own pot.
    let worth = 0;
    let owed = this.#story > 0 || (this.done["felled"] ?? 0) + (this.done["yielded"] ?? 0) > 0;
    for (const uuid of this.pots.size > 0 ? this.pots : [""]) {
      if (uuid) {
        await tab(win, "treasure");
        const id = uuid.split(".").at(-1) ?? "";
        if ((await pots.inputValue()) !== id) await drawnAnew(pots, () => helpers.pickFrom(pots, id));
        await tab(win, "experience");
      }
      const found = Number((await field("treasureXp").getAttribute("placeholder")) ?? "") || 0;
      if (found === 0 && !owed) continue;
      worth += found;
      owed = false;
      const was = await xp();
      await expect(deal).toBeEnabled();
      const total = await figure(field("total"));
      this.shares = await win.locator('tr:has(input[data-field="gain"])').evaluateAll((rows) => rows.map((row) => {
        const gain = row.querySelector('input[data-field="gain"]');
        const plain = (/** @type {string | null | undefined} */ text) => Number(/[-+]?[\d,]+(?:\.\d+)?/u.exec((text ?? "").replaceAll("−", "-"))?.[0].replaceAll(",", "") ?? 0);
        const [share, bonus] = [...row.querySelectorAll("td.num")].map((cell) => plain(cell.textContent));
        return { uuid: gain?.getAttribute("data-key") ?? "", share: share ?? 0, bonus: bonus ?? 0, gain: plain(gain?.getAttribute("placeholder")), held: gain?.parentElement?.querySelector(".hint") !== null };
      }));
      const all = this.shares.reduce((n, { share }) => n + share, 0);
      // A gain the row says it holds back, as for more than a level at once, may lie lower.
      const off = this.shares.filter(({ share, bonus, gain, held }) => !held && Math.abs(gain - (total * share / all) * (1 + bonus / 100)) > 2);
      expect(off, `rows whose gain is not their share of ${String(total)}`).toEqual([]);
      await deal.click();
      const due = this.members.map((member) => this.shares.find((one) => one.uuid === member.uuid)?.gain ?? 0);
      await expect.poll(async () => (await xp()).map((n, i) => n - (was[i] ?? 0)), { message: "each member gains what its row says" }).toEqual(due);
      // Once dealt, the pot's worth is kept as paid and the window draws itself again.
      if (found > 0) await expect(field("treasureXp"), "the pot is paid for once").toHaveAttribute("placeholder", "0");
      await quiet(page);
    }
    if (this.#coin > 0) expect(worth, "experience from treasure").toBeGreaterThan(0);
    await expect.poll(async () => (await xp()).filter((n, i) => n <= (before[i] ?? 0)).length, { message: "members who gained nothing" }).toBe(0);
    await shut(win);
    await shut(sheet);
  }
}

/**
 * What there is to do in the whole adventure, in order: map by map, its picture, the ways out of it, its places and its
 * wandering monsters, then what the party is paid.
 * @param {Playthrough} walk
 * @param {{ places: Place[], maps: { id: string, cid: string, pictures: string[] }[], ways: Way[], haunts: Haunt[], book: Book, spots: Map<string, Spot>, found: Record<string, Spot>, strays: Person[] }} world  `strays`: the book's people who stand in no place; `spots` by cookbook id, `found` by uuid
 * @param {boolean} [brief] the maps, their ways and a look into every place, and nothing more
 * @returns {Step[]}
 */
function stepsOf(walk, { places, maps, ways, haunts, book, spots, found, strays }, brief = false) {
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
  if (brief) {
    return [...new Set([...maps.map(({ id }) => id), ...[...spots.values()].map(({ scene }) => scene)])].flatMap((scene) => [
      ...opening(scene),
      // The adventure itself is a place too, which holds the others and has no words of its own.
      ...places.filter(({ cid }) => !cid.endsWith(".adventure") && spots.get(cid)?.scene === scene).map((place) => ({ at: place.cid, weight: 1, act: () => walk.glance(place, spots.get(place.cid)) })),
    ]);
  }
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
  const talks = strays.map((one) => ({ at: one.cid, weight: 0.5, act: () => walk.greet([one]) }));
  return [...walked, ...empty.flatMap((scene) => [...opening(scene), ...wandering(scene)]), ...talks, ...paid];
}

/** @type {(seats: { judge: Page, ledger: Ledger }, book: string, places: Place[]) => Promise<Map<string, Spot>>} A token for each of these places, on the map drawn of it or else on a blank one, and where the party stands for each. */
async function offTheMap({ judge, ledger }, book, all) {
  /** @type {Map<string, Spot>} */
  const spots = new Map();
  const drawn = await readOwnMaps(judge, all.map(({ uuid }) => uuid));
  for (const { cid, uuid } of all) {
    const at = drawn[uuid];
    if (!at) continue;
    const { scene, x, y } = at;
    await ledger.create("Token", { name: cid, actorId: uuid.split(".").at(-1), x, y }, { parent: `Scene.${scene}` });
    spots.set(cid, { scene, x, y, level: null, elevation: 0, first: true });
  }
  const places = all.filter(({ cid }) => !spots.has(cid));
  if (places.length === 0) return spots;
  // Without the border core draws round a map: the first pins would stand on it, where nobody can be put out.
  const blank = await ledger.create("Scene", { name: `Off the map, ${book}`, width: 200 * places.length + 400, height: 1200, padding: 0, grid: { size: 100 }, tokenVision: false });
  for (const [n, place] of places.entries()) {
    const at = { x: 200 + 200 * n, y: 600 };
    await ledger.create("Token", { name: place.cid, actorId: place.uuid.split(".").at(-1), ...at }, { parent: blank.uuid });
    spots.set(place.cid, { scene: blank.id, ...at, level: null, elevation: 0, first: true });
  }
  return spots;
}

/**
 * Delete the party, then the maps and then everybody the walk brought in, each lot at once, as a Judge
 * clears an adventure away: a write that names somebody just deleted is a fault of the module and shows in the console. The ledger's own sweep takes the rest.
 * @param {Page} page
 * @param {string} party its uuid, or "" where none was made
 * @param {string[]} before what the world held as the walk began
 */
async function takeDown(page, party, before) {
  /** @type {[string, string][]} */
  const lots = [...(party ? /** @type {[string, string][]} */ ([["Actor", party]]) : []), ["Scene", ""], ["Actor", ""]];
  for (const [kind, only] of lots) {
    await page.evaluate(async ([name, one, known]) => {
      const { game, getDocumentClass: classOf } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
      const made = (game.collections.get(name)?.contents ?? []).filter(({ uuid }) => (one ? uuid === one : !known.includes(uuid))).map(({ id }) => id);
      if (made.length > 0) await classOf(name).deleteDocuments(made);
    }, /** @type {const} */ ([kind, only, before]));
  }
  await quiet(page);
}

/**
 * Play an adventure, or a part of it, through. It wants a world that holds the book's import and has none of its maps or places out, since what
 * a first party found is gone for a second; everything the walk brought into the world goes at its end, and the clock is put back.
 * @param {{ judge: Page, ledger: Ledger }} seats
 * @param {Adventure} adventure
 * @param {Part} part
 * @param {{ compare?: (world: World) => void, trip?: Trip, brief?: boolean }} [how] `compare`: what else to ask of the world once its maps are out; `brief`: the maps, their ways and a look into every place, with no fight, search or throw
 * @returns {Promise<Playthrough>}
 */
export async function played({ judge, ledger }, adventure, part, { compare, trip, brief = false } = {}) {
  const { book: name } = adventure;
  const book = readBook(adventure);
  const { deeds = [], tables = {} } = book;
  const shelf = await readPlaces(judge, adventure);
  if (shelf.length === 0) blocked(`the world holds no import of ${name}`);
  if (!trip && shelf.some(({ pack }) => !pack)) blocked(`places of ${name} are in the world already: the walk plays the adventure from its shelf`);
  const pregens = await actorRows(judge, "character", ["flags.acks-extras.cookbook.id", "flags.acks-extras.cookbook.run"]);
  const people = [...pregens, ...(await actorRows(judge, "monster", ["flags.acks-extras.cookbook.id"]))].filter(({ at }) => {
    const cid = String(at["flags.acks-extras.cookbook.id"]);
    return PERSON.test(cid) && covers(adventure, cid);
  });
  const cast = adventure.party.map((cid) => pregens.find((row) => row.at["flags.acks-extras.cookbook.id"] === cid && row.pack)?.uuid ?? blocked(`${cid} is on no shelf`));

  const [before, clock] = [await census(judge), await clockOf(judge)];
  // Folders last, so that nothing is filed at the root as its folder goes. Told to the ledger as they come, so that the log of a run cut short names them.
  const claim = async () => {
    const made = [...(await census(judge))].filter((id) => !before.has(id));
    for (const uuid of made.sort((a, b) => Number(b.startsWith("Folder.")) - Number(a.startsWith("Folder.")))) ledger.track(uuid);
  };
  const walk = new Playthrough(judge, ledger, { ...adventure, ...(book.few ? { few: book.few } : {}) }, deeds, book);
  walk.stretch = { part };
  walk.steps.ways.imported = [...new Set(pregens.filter(({ at }) => covers(adventure, String(at["flags.acks-extras.cookbook.id"]))).map(({ at }) => String(at["flags.acks-extras.cookbook.run"])))].filter((run) => run !== "undefined").join(", ");
  // A short walk drags nothing by hand.
  if (brief) Object.assign(walk.hand, { place: true, way: true });
  try {
    const out = trip ? (await readMaps(judge)).some(({ cid }) => covers(adventure, cid)) : false;
    if (!out) await walk.timed("taking the maps out", () => walk.takeOut());
    // A place no map shows is brought in by hand, and stood on a blank map of its own below.
    const waiting = (await readPlaces(judge, adventure)).filter(({ pack }) => pack);
    await walk.timed("bringing in the places no map shows", () => imported(judge, waiting.map(({ uuid }) => uuid)));
    await claim();
    const [places, all] = [await readPlaces(judge, adventure), await readMaps(judge)];
    const maps = all.filter(({ cid }) => covers(adventure, cid));
    const ways = landings(name, maps, await readWays(judge, maps.map(({ id }) => id)));
    const byHand = Object.fromEntries(Object.entries(tables).flatMap(([cid, { on }]) => (on === undefined ? [] : [[cid, (maps.find((map) => map.cid === on) ?? maps[0])?.id ?? ""]])));
    const haunts = await readHaunts(judge, all.filter((map) => maps.includes(map) || adventure.maps?.includes(map.cid) === true).map(({ id }) => id), adventure.only ?? `${name}.`, byHand);
    if (compare) {
      const own = pregens.filter((row) => String(row.at["flags.acks-extras.cookbook.id"]).startsWith(`${name}.pc`));
      compare({ ...countsOf({ places, maps, ways, pregens: own }), ...roomsOf(places), tables: Object.fromEntries(haunts.map(({ cid, entries }) => [cid, entries.length])), loose: haunts.filter(({ loose }) => loose).map(({ cid }) => cid), ids: places.map(({ cid }) => cid), bare: bareMaps(name, maps) });
      return walk;
    }

    // What the whole book lacks is not asked of a few of its steps.
    if (part.part === 1 && !brief && !walk.steps.partly) {
      walk.wrong.push(...untold(places));
      walk.wrong.push(...Object.keys(tables).filter((cid) => haunts.every((haunt) => haunt.cid !== cid)).map((cid) => `${cid}: no map or zone names it, so none of its entries can be met`));
      walk.wrong.push(...haunts.filter(({ cid, loose }) => loose && tables[cid]?.on).map(({ cid }) => `${cid}: the book throws it on ${String(tables[cid]?.on)}, no map or zone names it, and the walk put it in the board's socket by hand`));
    }
    await walk.timed("gathering the party", () => (trip ? trip.gather(walk, cast) : walk.gather(cast)));
    const found = await readSpots(judge, [...places.map(({ uuid }) => uuid), ...ways.map(({ uuid }) => uuid), ...haunts.flatMap(({ region }) => region ?? [])], maps.map(({ id }) => id));
    /** @type {Map<string, Spot>} */
    const spots = new Map(places.flatMap(({ cid, uuid }) => (found[uuid] ? [[cid, found[uuid]]] : [])));
    const unmapped = await offTheMap({ judge, ledger }, name, places.filter(({ cid }) => !spots.has(cid)));
    for (const [cid, spot] of unmapped) {
      const doors = [...spots].find(([id]) => ROOM_OF.test(id) && id.replace(ROOM_OF, "") === cid)?.[1];
      spots.set(cid, doors ? { ...spot, doors } : spot);
    }
    walk.places = new Map(places.map((place) => [place.cid, place]));

    const housed = new Set((await whoAre(judge, places.flatMap(({ who }) => who))).map(({ cid }) => cid));
    const strays = (await whoAre(judge, people.map(({ uuid }) => uuid))).filter(({ cid }) => !housed.has(cid));
    if (part.part === 1 && !brief) walk.left.push(...strays.map(({ cid }) => `${cid}: no place lists this person, who was talked to from the Actors directory`));

    let dark = false;
    await advanceToHour(judge, NOON);
    const whole = stepsOf(walk, { places, maps, ways, haunts, book, spots, found, strays }, brief);
    const steps = partOf(whole, part, brief ? [] : deeds).filter(({ at }) => walk.steps.partly || !trip?.played(at));
    const keyed = new Map(whole.flatMap(({ key, at }) => (key === undefined ? [] : [[key, at]])));
    const sources = (/** @type {string | undefined} */ key) => (brief ? [] : deeds).filter(({ kind, at }) => kind === "key" && at === key).flatMap(({ from = [] }) => from.flatMap((cid) => (cid === key ? [] : keyed.get(cid) ?? [])));
    await walk.steps.play(steps.map((step) => ({ ...step, needs: sources(step.key) })), {
      tell: toldOf,
      ready: async ({ night = false }, n) => {
        walk.stretch = { part, step: n + 1, steps: steps.length };
        if (night === dark) return;
        dark = night;
        await advanceToHour(judge, dark ? NIGHT : NOON);
      },
      after: ({ at }) => trip?.mark(walk, at) ?? Promise.resolve(),
    });
    if (!walk.hand.place) walk.left.push("no place of this part has a way in without a wall or a trap, so the token was dragged into none");
    if (!walk.hand.way) walk.left.push("no way of this part both asks and can be reached without a wall, so the token was dragged through none that asks");
    if (walk.earned) await walk.part("rewards", () => walk.reward());
    else if (!brief) walk.left.push("nothing was earned in this part, so no experience was dealt");
    await trip?.close(walk, { steps: whole, people: [...new Set(people.map(({ at }) => String(at["flags.acks-extras.cookbook.id"])))] });
  } finally {
    await walk.clear();
    if (!trip) {
      await claim();
      await walk.timed("clearing the world", () => takeDown(judge, walk.party.uuid, [...before]));
      await judge.evaluate((was) => {
        const { game } = /** @type {Table} */ (/** @type {unknown} */ (globalThis));
        return game.time.advance(was - game.time.worldTime);
      }, clock);
      await claim();
    }
  }
  return walk;
}

/** @type {(seats: { judge: Page, ledger: Ledger }, adventure: Adventure, part: Part, how?: { brief?: boolean }) => Promise<string[]>} Every cause one part of the playthrough stopped at and where, none when all of it played. */
export async function playAdventure(seats, adventure, part, how = {}) {
  const walk = await played(seats, adventure, part, how);
  await test.info().attach("played", { path: walk.count, contentType: "application/json" });
  return plainFaults(walk.wrong);
}

/** @type {(seats: { judge: Page, ledger: Ledger }, adventure: Adventure) => Promise<string[]>} Where the adventure as imported differs from the book's own rooms and counts. */
export async function bookGaps(seats, adventure) {
  const book = readBook(adventure);
  /** @type {string[]} */
  const gaps = [];
  await played(seats, adventure, { part: 1, of: 1 }, { compare: (world) => {
    gaps.push(...differences(book, world));
  } });
  return gaps;
}
