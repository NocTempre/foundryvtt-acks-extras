/**
 * Register rules for a book's numbered scenarios, for roster links, for a body's dealings and for the
 * words of a label, over every row at once (`rows`: id -> row). Pure: no file system, so a suite
 * holds each rule to invented rows. `lint-register.mjs` runs them.
 */
import { OUTCOMES, PART_KINDS, SERVICES, WAIT_UNITS } from "../../scripts/factions/dealings-logic.mjs";
import { ALIGNMENTS } from "../../scripts/lib/vocab.mjs";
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
/** @typedef {{id: string, kind?: string, book?: string, pages?: number[], anchor?: {hash?: string}, scene?: RoomMap, meta?: {room?: string, parent?: string, roster?: string[]}, occupantsInText?: {ref: string}[]}} Holder */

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
 * The people two rows of a book import from one printed label of a page.
 * @param {Map<string, Holder>} rows
 * @returns {string[]} one line per problem
 */
function peopleTwice(rows) {
  /** @type {Map<string, string[]>} */
  const printed = new Map();
  for (const { id, kind, book, pages, anchor } of rows.values()) {
    if (kind !== "kind.npc" || !anchor?.hash) continue;
    const label = `${book} ${anchor.hash} ${pages?.join() ?? ""}`;
    printed.set(label, [...(printed.get(label) ?? []), id]);
  }
  return [...printed.values()].filter((ids) => ids.length > 1).map((ids) => `${ids.join(", ")}: one printed person in ${ids.length} rows`);
}

/**
 * What stands twice. A person in two rows. On a map, a square inside two rooms' outlines on one storey, unless one
 * row says it is `over` the other (a loft drawn on the room it covers). Among the rooms of one entry
 * (`meta.room`), a creature two of them name in `meta.roster` with no count of it in the text.
 *
 * @param {Map<string, Holder>} rows
 * @returns {string[]} one line per problem
 */
export function assignmentProblems(rows) {
  /** @type {string[]} */
  const out = peopleTwice(rows);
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

/** @type {(id: string, block: string, spans: Record<string, unknown>) => string[]} the spans of a hint against their shape: `[from, to]`, whole numbers, from before to */
export const spanProblems = (id, block, spans) => Object.entries(spans).filter(([key, v]) => (v !== undefined || key === "at") && !(Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0) && v[0] < v[1]))
  .map(([key]) => `${id}: ${block}.${key} is [from, to], whole numbers, from before to`);

/**
 * What is wrong with the markets the trade route rows join: each `joins` lists pairs of
 * two different markets of a demand grid of the row's own book (`mkt<n>`), and no pair twice.
 * @param {{id: string, kind: string, book: string, meta?: {markets?: unknown}, tradeRoute?: {joins?: unknown}}[]} rows
 * @returns {string[]}
 */
export function joinProblems(rows) {
  const markets = new Set(rows.filter(({ kind }) => kind === "kind.marketGrid").flatMap(({ book, meta }) => Object.keys(meta?.markets ?? {}).map((market) => `${book} ${market}`)));
  return rows.filter(({ kind }) => kind === "kind.tradeRoute").flatMap(({ id, book, tradeRoute }) => {
    const joins = /** @type {string[][]} */ (Array.isArray(tradeRoute?.joins) ? tradeRoute.joins : []);
    const pairs = joins.map((ends) => ends.toSorted((a, b) => a.localeCompare(b)).join(" "));
    return [
      ...(joins.length ? [] : [`${id}: tradeRoute.joins lists the pairs of markets it joins`]),
      ...joins.filter((ends) => ends.length !== 2 || ends[0] === ends[1] || ends.some((market) => !markets.has(`${book} ${market}`))).map((ends) => `${id}: tradeRoute.joins holds ${JSON.stringify(ends)}, which is no pair of the book's markets`),
      ...pairs.filter((pair, at) => pairs.indexOf(pair) !== at).map((pair) => `${id}: tradeRoute.joins holds ${pair} twice`),
    ];
  });
}

/** The kinds whose rows are named by a place, a person, a body or a table their page prints. */
const LABELLED_KINDS = new Set([
  "location", "npc", "pregen", "prose", "rolltable", "scene", "sceneZone", "sceneLink", "organisation", "adventureItem", "strengthGrid", "settingTable",
  "marketGrid", "marketRecord", "domainRecord", "door", "routeKey", "terrainKey", "tradeRoute",
].map((k) => `kind.${k}`));

/** The words such a row's label may hold: words that would do their job in any book. No word that makes one thing that one is added. */
const LABEL_WORDS = new Set(`about accompaniments acks adjusting adult adventure adventurers adventures after amateur amphitheater and animal appetizers area arena artisan assignments
  awakening background banquet beastman before behind being benefits blame blamed book borderlands bout bouts breaking bridge building buildings business
  carousing cause causes caves characteristics characters cigars city class clearance cleric cliff cloak column compromising construction content contract
  conversion cot council councilors counting course creatures cult cultures curse daily death decade decades demand demon depots design dessert details district districts dom domain
  door drinks dungeon duties dynamic ecclesiastic effects encounters entering entertainer entertainment environments epic equipment essays event events
  exploration exploring extra female festival fight fighter fights files fire floor flute food for forces forest forgotten fort forts further gain gambling game games garrisons
  generated generic geography gift gladiator gladiatorial gladiators goblins goods grave graves great grid ground hall history horn hosteller house how huge identity
  incapacitation information inhabitants inner inns inside inspirations interest introduction investment irritating item judge key kinds laborer ladies lady
  lair lairs lake large legions level light link lizardman lizardmen loc location locations mage magician main male map market markets mechanics meditations medium
  members men menu mercantile mercenary merchant merchants military mkt modifier modifiers monsters moorage motivations mummy musical mutations name new notable note
  notes npc occupant occupants old optional order ordinary org organisation organisations orphan other outcomes outer outline overview owner palace part
  parties party patron patrons people per performance petitioner pit place places placing plan plate players plaza poem poi points pool popular port powerful
  pre presentation prices priest professional prose race random reaction reason region regional research residents result rise rival river roll roof rooms
  route ruin ruined ruins rule rumor rumors sale scenario schools seat secret section selling setting settlement sewer shapechanger shows sides site sites
  size skill sludge small social special specialist sporting stabling standard starting street streets strength style summary summoned table tables tavern
  taverns temple terrain territory the theatrical thief this timeline tolls tomb top tower town townhouse trade travel treasure tribe tribes truth truths type types
  undercity underground unsettling upper using value veteran vetting victims volcanic wall walls wandering watchtowers whereabouts who wilderness woken women world year
  years zone`.split(/\s+/v));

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

/** @typedef {Record<string, unknown>} Bag an authored block, read key by key */
/** @typedef {Record<string, ReadonlyArray<string> | string>} Rules by key, the words it may be or the kind of thing it holds */
/** @type {Record<string, Rules>} What each part of a body's dealings may hold: one of this module's words, or the kind of thing named here. */
const DEALING_KEYS = {
  services: { does: SERVICES, text: "cut", note: "cut", percent: "cut", friendPercent: "cut", alignment: Object.keys(ALIGNMENTS), classes: "words", hidden: "tick" },
  duties: { text: "cut", figure: "cut", hidden: "tick" },
  joining: { who: "cut", fee: "cut", wait: "cut", waitUnit: WAIT_UNITS, dice: "dice", target: "cut", title: "cut", table: "id", hidden: "tick" },
  parts: { kind: PART_KINDS, label: "cut", key: "words", alignment: Object.keys(ALIGNMENTS), rank: "count", each: "tick", value: "cut" },
  outcomes: { at: "count", does: OUTCOMES, wait: "cut", waitUnit: WAIT_UNITS },
};

/**
 * A body's dealings: every word and figure cut from the page, and the rest in this module's own vocabulary.
 * @param {Bag} body
 * @param {string} id
 * @param {(value: unknown) => boolean} isCut
 * @param {(value: unknown) => boolean} isId
 */
export function dealingProblems(body, id, isCut, isId) {
  /** @type {Record<string, (value: unknown) => boolean>} */
  const kinds = {
    cut: isCut, id: isId, dice: (value) => value === "reaction" || isCut(value), tick: (value) => value === true,
    count: (value) => Number.isInteger(value) && Number(value) > 0, words: (value) => typeof value === "string" && value !== "",
  };
  const rowsOf = (/** @type {Bag[] | undefined} */ value) => (Array.isArray(value) ? value : []);
  const { services, duties, joining = {} } = /** @type {{services?: Bag[], duties?: Bag[], joining?: Bag & {parts?: Bag[], outcomes?: Bag[]}}} */ (body);
  const { parts, outcomes, ...terms } = joining;
  const lists = /** @type {[string, Bag[]][]} */ ([["services", rowsOf(services)], ["duties", rowsOf(duties)], ["joining", [terms]], ["parts", rowsOf(parts)], ["outcomes", rowsOf(outcomes)]]);
  const isWrong = (/** @type {string} */ name) => (/** @type {[string, unknown]} */ [key, value]) => {
    const rule = DEALING_KEYS[name]?.[key];
    return !(typeof rule === "string" ? kinds[rule]?.(value) : rule?.includes(/** @type {string} */ (value)));
  };
  return lists.flatMap(([name, rows]) => rows.flatMap((row) => Object.entries(row)).filter(isWrong(name))
    .map(([key]) => `${id}: organisation ${name}.${key} is not a cut of the page, nor a word this module knows there`));
}
