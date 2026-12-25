/**
 * Register rules for a book's numbered scenarios, for roster links and for the
 * words of a label, over every row at once (`rows`: id -> row). Pure: no file system, so a suite
 * holds each rule to invented rows. `lint-register.mjs` runs them.
 */
import { pointInRing } from "../../scripts/importer/scene-binding.mjs";
import { isRoomRow } from "./reference-lib.mjs";

/** A scenario's key space `<book>.scenario<N>`, or a row under it (`-<key>`). Its plan, `<book>.scenario<N>Map`, is no match. */
const SCENARIO_ID = /^([a-z][a-z0-9]{1,3}\.scenario(\d+))(-[A-Za-z0-9]+)?$/;

/** The kinds a roster link may name: a creature or a person the library holds as an actor. A row with no kind is a monster. */
const ROSTER_KINDS = new Set(["kind.monster", "kind.npc"]);

/**
 * Numbered scenarios. A row `<book>.scenario<N>` is a key space: a location
 * row in no space itself, which some area names in `meta.space` and exactly
 * one scene row stands up as its plan (`scene.place`, with no `scene.part`).
 * A scene row that is one of several maps of the place (`scene.part`) stands
 * beside the plan, and its pins count with the plan's. Every row under it
 * (`<book>.scenario<N>-<key>`) that is a location sits in that space. The
 * space and every row under it carry `meta.group: "Scenario <N>"`, the folder
 * the scenario's places and people file in.
 *
 * The plan pins the space's own areas and nothing else, and every area is on
 * it: pinned itself, or reached through `meta.parent` from an area that is
 * (a lettered part of a room the plan numbers once). An entry that describes
 * several rooms (`meta.room`) is on it by them, each held to its own pin.
 *
 * @param {Map<string, object>} rows
 * @returns {string[]} one line per problem
 */
export function scenarioProblems(rows) {
  const out = [];
  const plans = new Map(); // space id -> scene rows naming it
  for (const r of rows.values()) {
    if (r.kind !== "kind.scene" || typeof r.scene?.place !== "string") continue;
    if (!plans.has(r.scene.place)) plans.set(r.scene.place, []);
    plans.get(r.scene.place).push(r);
  }
  const areasOf = new Map(); // space id -> rows in it
  for (const r of rows.values()) {
    if (r.meta?.space === undefined) continue;
    if (!areasOf.has(r.meta.space)) areasOf.set(r.meta.space, []);
    areasOf.get(r.meta.space).push(r);
  }

  for (const r of rows.values()) {
    const m = SCENARIO_ID.exec(r.id ?? "");
    if (!m) continue;
    const [, space, n, key] = m;
    const group = `Scenario ${n}`;
    if (r.meta?.group !== group) out.push(`${r.id}: a scenario row carries meta.group "${group}", the folder its scenario files in`);
    if (key) {
      if (r.kind === "kind.location" && r.meta?.space !== space) out.push(`${r.id}: an area of a scenario sits in its key space (meta.space "${space}")`);
      continue;
    }
    if (r.kind !== "kind.location") out.push(`${r.id}: a scenario is a location row, the key space its areas sit in`);
    else if (r.meta?.space !== undefined) out.push(`${r.id}: a scenario is a key space and sits in none`);
    /** @type {{id: string, meta?: {parent?: string}}[]} */
    const areas = areasOf.get(r.id) ?? [];
    if (!areas.length) out.push(`${r.id}: a scenario is a key space, and no area names it in meta.space`);
    const mine = plans.get(r.id) ?? [];
    const whole = mine.filter((s) => s.scene.part === undefined);
    if (whole.length !== 1) {
      out.push(`${r.id}: a scenario has one plan, a scene row whose scene.place names it and that is no part of it (found ${whole.length})`);
      continue;
    }
    const plan = whole[0];
    const pinned = new Set();
    for (const scene of mine) {
      for (const p of scene.scene.places ?? []) {
        if (typeof p?.id !== "string") continue;
        if (rows.get(p.id)?.meta?.space !== r.id) out.push(`${scene.id}: pins ${p.id}, which is no area of ${r.id}`);
        else pinned.add(p.id);
      }
    }
    const byRooms = new Set(areas.flatMap((a) => (isRoomRow(a) && pinned.has(a.id) ? [a.meta?.parent] : [])));
    for (const area of areas) {
      const seen = new Set();
      /** @type {typeof area|undefined} */
      let at = area;
      while (at && !pinned.has(at.id) && !seen.has(at.id)) {
        seen.add(at.id);
        at = at.meta?.parent !== undefined && at.meta.parent !== r.id ? rows.get(at.meta.parent) : undefined;
      }
      if (!byRooms.has(area.id) && (!at || !pinned.has(at.id))) out.push(`${area.id}: is not on its plan ${plan.id}: neither it nor an area it is part of (meta.parent) is pinned`);
    }
  }
  return out;
}

/**
 * Roster links. `meta.roster` belongs on a keyed place (a key space, or an
 * area of one) and is a list of cookbook ids, each named once, each a row
 * that imports as a creature or a person (`ROSTER_KINDS`).
 *
 * @param {Map<string, object>} rows
 * @returns {string[]} one line per problem
 */
export function rosterProblems(rows) {
  const out = [];
  const spaces = new Set();
  for (const r of rows.values()) if (r.meta?.space !== undefined) spaces.add(r.meta.space);
  for (const r of rows.values()) {
    const roster = r.meta?.roster;
    if (roster === undefined) continue;
    if (r.kind !== "kind.location" || (r.meta.space === undefined && !spaces.has(r.id))) {
      out.push(`${r.id}: meta.roster belongs on a keyed place, a key space or an area of one`);
      continue;
    }
    if (!Array.isArray(roster) || !roster.length || roster.some((id) => typeof id !== "string")) {
      out.push(`${r.id}: meta.roster is a list of cookbook ids, at least one`);
      continue;
    }
    const seen = new Set();
    for (const id of roster) {
      const target = rows.get(id);
      if (seen.has(id)) out.push(`${r.id}: meta.roster names ${id} twice`);
      else if (!target) out.push(`${r.id}: meta.roster names "${id}", which no row defines`);
      else if (target.kind !== undefined && !ROSTER_KINDS.has(target.kind)) out.push(`${r.id}: meta.roster names ${id}, which is not a creature or a person (${target.kind})`);
      seen.add(id);
    }
  }
  return out;
}

/** @typedef {{id: string, name?: string|number|boolean, meta?: {room?: unknown, parent?: string, space?: string}}} RoomRow */

/**
 * One room (`meta.room`) of an entry that describes several: no anchor of its
 * own, its label and id its entry's with the room's.
 * @param {RoomRow} r
 * @param {Map<string, RoomRow>} rows
 * @param {boolean} anchored whether the row states a heading of its own
 * @param {string[]} out the problems, added to
 */
export function roomRowProblems({ id, name, meta: { room, parent = "" } = {} }, rows, anchored, out) {
  const entry = rows.get(parent);
  if (typeof room !== "string" || !/^[A-Z0-9]{1,4}$/u.test(room)) out.push(`${id}: meta.room is the room's own key or number, in capitals`);
  else if (!entry?.meta?.space || entry.meta.room !== undefined) out.push(`${id}: a room's meta.parent is the keyed area that describes it`);
  else if (name !== `${entry.name} ${room}` || id !== `${entry.id}-r${room.toLowerCase()}`) out.push(`${id}: room ${room} of ${entry.id} is named "${entry.name} ${room}" with the id "${entry.id}-r${room.toLowerCase()}"`);
  if (anchored) out.push(`${id}: a room has no anchor, since its text is its entry's`);
}

/** @typedef {{x: number, y: number, w: number, h: number}} Crop */
/** @typedef {{id: string, outline?: number[][], holes?: number[][], storey?: number, over?: string}} Room  a map row's place, `over` the place it is drawn on top of */
/** @typedef {{crop: Crop, grid?: {box?: {w: number, h: number}, centre?: [number, number]}, places?: Room[]}} RoomMap */
/** @typedef {{id: string, scene?: RoomMap, meta?: {room?: string, parent?: string, roster?: string[]}, occupantsInText?: {ref: string}[]}} Holder */

/**
 * The centres of a grid's cells along one axis, from `from` to `to`.
 * @param {number} from
 * @param {number} to
 * @param {number} centre any cell's centre
 * @param {number} step
 * @returns {number[]}
 */
function centresAlong(from, to, centre, step) {
  const out = [];
  for (let at = centre + Math.ceil((from - centre) / step) * step; at < to; at += step) out.push(at);
  return out;
}

/** @type {(room: Room, x: number, y: number) => boolean} */
const holds = ({ outline = [], holes = [] }, x, y) => outline.some((ring) => pointInRing(x, y, ring)) && holes.every((ring) => !pointInRing(x, y, ring));

/** @type {(a: Room, b: Room) => boolean} Whether two rooms stand on different storeys, or one over the other. */
const stacked = (a, b) => (a.storey ?? 0) !== (b.storey ?? 0) || a.over === b.id || b.over === a.id;

/**
 * The pairs of a map's rooms that share a grid square, each once.
 * @param {RoomMap} map
 * @returns {Set<string>}
 */
function sharedSquares({ crop, grid, places = [] }) {
  /** @type {Set<string>} */
  const out = new Set();
  const { box, centre } = grid ?? {};
  if (!box || !centre) return out;
  for (const y of centresAlong(crop.y, crop.y + crop.h, centre[1], box.h)) {
    for (const x of centresAlong(crop.x, crop.x + crop.w, centre[0], box.w)) {
      const here = places.filter((room) => holds(room, x, y));
      const pairs = here.flatMap((a, i) => here.slice(i + 1).filter((b) => !stacked(a, b)).map((b) => `${a.id} and ${b.id}`));
      for (const pair of pairs) out.add(pair);
    }
  }
  return out;
}

/**
 * What stands twice. On a map, a square inside two rooms' outlines on one storey, unless one
 * row says it is `over` the other (a loft drawn on the room it covers). Among the rooms of one entry
 * (`meta.room`), a creature two of them name in `meta.roster` with no count of it in the text.
 *
 * @param {Map<string, Holder>} rows
 * @returns {string[]} one line per problem
 */
export function assignmentProblems(rows) {
  /** @type {string[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const named = new Map();
  for (const { id, scene, meta, occupantsInText = [] } of rows.values()) {
    if (scene?.places) for (const pair of sharedSquares(scene)) out.push(`${id}: ${pair} share a square; a room drawn over another says so (over)`);
    if (meta?.room === undefined) continue;
    for (const who of meta.roster ?? []) {
      if (occupantsInText.some(({ ref }) => ref === who)) continue;
      const key = `${meta.parent} ${who}`;
      const other = named.get(key);
      if (other) out.push(`${id}: meta.roster names ${who}, whom ${other} already holds`);
      else named.set(key, id);
    }
  }
  return out;
}

/** The kinds whose rows are named by a place, a person, a body or a table their page prints. */
const LABELLED_KINDS = new Set([
  "location", "npc", "pregen", "prose", "rolltable", "scene", "sceneZone", "sceneLink", "organisation", "adventureItem", "strengthGrid", "settingTable",
  "marketGrid", "marketRecord", "domainRecord", "door", "routeKey", "terrainKey",
].map((k) => `kind.${k}`));

/** The words such a row's label may hold: words that would do their job in any book. No word that makes one thing that one is added. */
const LABEL_WORDS = new Set(`accompaniments acks adult adventure adventurers adventures after amateur amphitheater and animal appetizers area arena assignments background banquet before
  behind being benefits blame blamed book borderlands bout bouts breaking bridge buildings carousing cause causes caves characteristics characters cigars city
  class clearance cliff cloak column compromising content contract conversion course creatures cult cultures curse daily death demand demon design dessert
  details district dom domain door drinks dungeon dynamic effects encounters entertainment environments epic equipment essays event events exploration exploring
  extra festival fight fights files fire floor forest forgotten fort further gain gambling game games generated generic gift gladiator gladiators goblins grave
  great grid ground hall history horn house how identity incapacitation information inhabitants inns inspirations interest introduction irritating item judge key
  kinds ladies lady lair lairs lake level link lizardman lizardmen loc location locations main map market mechanics meditations members menu mkt modifier
  modifiers monsters motivations mummy musical mutations new notable note notes npc occupants old optional ordinary org organisation organisations orphan
  outcomes outline overview owner palace part parties party patron patrons people per performance petitioner pit place places placing plan plate players plaza
  poem poi points pool popular powerful pre prices priest professional prose race random reaction reason region regional research residents result rise rival
  river roll rooms route ruin ruined ruins rule rumor rumors scenario seat section setting settlement sewer shapechanger shows sides site sites skill social
  special sporting starting strength summary summoned table tables tavern taverns temple terrain territory the theatrical timeline tomb top tower town travel
  treasure truth truths type undercity underground unsettling upper using value veteran vetting victims volcanic wall wandering whereabouts who wilderness woken
  world zone`.split(/\s+/v));

/**
 * Labels no printed proper name stands in: every word of the id, the name, `meta.group` and `meta.title` of a row in
 * `LABELLED_KINDS` is one of `LABEL_WORDS`. A machine cannot tell a name from two common words set together, so a word
 * the list lacks stops here, for its writer to judge.
 * @param {Map<string, import("./register-rules.mjs").Row>} rows
 * @returns {string[]}
 */
export function labelProblems(rows) {
  /** @type {string[]} */
  const out = [];
  for (const { id, kind, name, meta } of rows.values()) {
    if (!LABELLED_KINDS.has(kind)) continue;
    const label = [id.slice(id.indexOf(".") + 1), name, meta?.group, meta?.title].map((s) => String(s ?? "")).join(" ");
    const words = new Set([...label.matchAll(/\p{Lu}?\p{Ll}{2,}|\p{Lu}{4,}/gv)].map(([w]) => w.toLowerCase()));
    for (const w of words) {
      if (w.length > 2 && !LABEL_WORDS.has(w)) out.push(`${id}: its label says "${w}". A name the page prints never ships: use a neutral label (ip-doctrine). A common word is added to LABEL_WORDS`);
    }
  }
  return out;
}
