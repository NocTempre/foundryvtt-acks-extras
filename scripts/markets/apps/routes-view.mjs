// @ts-check
/**
 * What the pages of the trade routes window draw. The Judge sees every route
 * and figure; a player sees what their trader has visited and been told.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { classNumeral, DASH } from "../../lib/figure-text.mjs";
import { signed as withSign } from "../../lib/frame-model.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { now } from "../../henchmen/time.mjs";
import { goodGlyph } from "../glyphs.mjs";
import { demandCategory, demandGoods, demandShift, demandSource, ownDemand } from "../rules/demand.mjs";
import { beliefsFor } from "../rules/reports.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";
import { demandFor, demandSharesOf, goodsFor, merchandiseCatalog, merchandiseFor } from "../engine/merchandise.mjs";
import { partyMembers, partyOf } from "../engine/parties.mjs";
import { drawable, layRoutes, layWays, pairKey, sceneFor, steadyRoutes, strandedRoutes, undrawn } from "../engine/route-map.mjs";
import { trafficOn } from "../engine/route-traffic.mjs";
import { mapsOf, straightWay } from "../engine/route-ways.mjs";
import { led, legMiles, overlapHeld, overlapOf, rowOf } from "../engine/new-route.mjs";
import { reasonShown } from "../../lib/greyed.mjs";
import { mayRoute, routeItems, routeLimit, routeWorth } from "../engine/steady-routes.mjs";
import { allReports, plainReport } from "../engine/trade-objects.mjs";
import { classRank, countedAtFirst, demandPrinted, hasDemand, markets, openMarkets, overRange, reachOf, routesJoining, tradeRoutes, workedShifts } from "../engine/trade-routes.mjs";
import { markOf, routePane } from "./route-pane.mjs";

/**
 * @typedef {import("../engine/trade-routes.mjs").Place} Place
 * @typedef {import("../engine/trade-routes.mjs").Route} Route
 * @typedef {import("../engine/route-map.mjs").Steady} Steady
 * @typedef {import("../engine/route-map.mjs").Trader} Trader
 * @typedef {{key: string, label: string, sharesDemandOf?: string | null}} Good
 * @typedef {{trader: Trader | null, judge: boolean}} Seat a player's window is their trader's
 * @typedef {{from: string, to: string, pick: string, water: boolean, miles: number | null, counted: boolean | null}} Draft the route being made: its markets, the way picked, any miles typed, and whether the markets' printed figures hold it already where a hand said
 * @typedef {{ends: [Place, Place], miles: number, points: {x: number, y: number}[], far: boolean, held: Route | null}} Part one route a way would make
 * @typedef {{key: string, water: boolean, drawn: boolean, title: string, miles: number, parts: Part[], far: boolean, held: Route | null, shut: string, why: string, whole: boolean}} Choice `held` is a route already there where every part has one, `shut` why it would lie on others, and `whole` one the routes there already lead all along
 * @typedef {{key: string, trader: string, markets: [string, string], goods: [string, string], impact: number | null, priceSteps: number | null}} SteadyDraft
 */

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);
/** How many goods a page of the Demand list and of the new route's list holds. */
const DEMAND_ROWS = 15;
const AFTER_ROWS = 3;

/** @type {(n: number) => string} a figure with its sign, nothing before a zero */
const signed = (n) => (n === 0 ? "0" : withSign(n));

/** @type {(uuid: string) => Place | null} */
export const marketAt = (uuid) => markets().find((place) => place.uuid === uuid) ?? null;

/** @type {(place: Place, seat: Seat) => boolean} */
const knows = (place, { trader, judge }) => judge || Boolean(trader && marketKnownTo(/** @type {never} */ (place), /** @type {never} */ (trader)));

/** @type {(seat: Seat) => Place[]} the markets this seat may pick, by name */
export const marketsFor = (seat) => openMarkets().filter((place) => knows(place, seat)).sort((a, b) => a.name.localeCompare(b.name));

/** @type {(seat: Seat) => Route[]} the market routes this seat may see: both ends known, or for the Judge one whose other market is gone */
export const routesFor = (seat) => tradeRoutes().filter(({ owner, other }) => [owner, other].every((place) => (place ? knows(place, seat) : seat.judge)));

/** @type {(route: {trader: Trader}, seat: Seat) => boolean} */
const runBy = ({ trader }, seat) => seat.judge || trader.uuid === seat.trader?.uuid;

/** @type {(seat: Seat) => Steady[]} */
export const steadiesFor = (seat) => steadyRoutes().filter((route) => runBy(route, seat));

/** @type {(seat: Seat, picked?: string) => ReturnType<typeof drawable>} the routes between neighbours, and one that passes others once it is picked, as a seat's map draws them: only the Judge is told which is out of range */
const drawnFor = (seat, picked = "") => drawable(routesFor(seat).filter(({ id, through }) => !through || id === picked)).map((route) => (seat.judge ? route : { ...route, far: false, kept: false }));

/** @type {(ends: [Place, Place]) => string} */
const between = ([one, two]) => loc("between", { from: one.name, to: two.name });

/** @type {(place: Place) => string} */
export const classLine = ({ system }) => loc("class", { cls: classNumeral(system.marketClass) || DASH });

/**
 * A seat with no sight of a scene, or one whose sight is held to its tokens, is not shown the scene's picture.
 * @param {Scene} scene
 * @param {Seat} seat
 */
function pictureSeen(scene, { judge }) {
  const { visible, tokenVision } = /** @type {{visible: boolean, tokenVision: boolean}} */ (/** @type {unknown} */ (scene));
  return judge || (visible && !tokenVision);
}

/**
 * The map of the routes there are, framed on the picked one.
 * @param {Seat} seat
 * @param {string} picked
 * @param {import("./route-pane.mjs").TripLayer | null} [trip] the caravans of the picked route
 */
export function routesMap(seat, picked, trip = null) {
  const [routes, steadies] = [routesFor(seat), steadiesFor(seat)];
  const ends = routes.flatMap(({ id, owner, other }) => (id === picked && other ? [/** @type {[Place, Place]} */ ([owner, other])] : []))[0] ?? steadies.find(({ key }) => key === picked)?.ends ?? null;
  const scene = sceneFor(ends);
  if (!scene) return null;
  const laid = layRoutes(scene, { routes: drawnFor(seat, picked), steadies, picked, known: (place) => knows(place, seat) });
  return routePane(scene, laid, { framed: laid.lines.filter((line) => line.picked).flatMap(({ points }) => points), seen: pictureSeen(scene, seat), trip });
}

/** @type {(route: Pick<Route, "kept" | "over" | "state">) => string} the mark at the end of a route's row, in words */
export function standing({ over, state }) {
  if (over !== null) return loc("over", { range: over });
  return state === "open" || state === "counted" || state === "far" ? "" : loc(`state.${state}`);
}

/** @type {(route: Route) => string} that a route lies on others, or how it stands */
const warnOf = (route) => (overlapHeld(route) ? loc("overlaps") : standing(route));

/** @type {(route: Route, seat: Seat) => string} the markets a route passes, unless the seat has not been in one of them */
const viaOf = ({ via }, seat) => (via.length > 0 && via.every((place) => knows(place, seat)) ? loc("through", { name: via.map(({ name }) => name).join(", ") }) : "");

/**
 * The list of every route.
 * @param {Seat} seat
 * @param {string} picked
 * @param {boolean | null} [passing] whether the routes that pass other markets are listed, or null for the list the picked one is on
 */
export function allPage(seat, picked, passing = null) {
  const routes = routesFor(seat);
  const steadies = steadiesFor(seat);
  /** @type {Map<string, {name: string, key: string, people: {key: string, name: string, img: string, on: boolean}[], on: boolean}>} */
  const steadyRows = new Map();
  for (const { key, trader, ends } of steadies) {
    const pair = pairKey(ends);
    const row = steadyRows.get(pair) ?? { name: between(ends), key, people: [], on: false };
    row.people.push({ key, name: trader.name, img: trader.img, on: key === picked });
    if (key === picked) row.on = true;
    steadyRows.set(pair, row);
  }
  const others = routes.filter(({ through }) => through);
  const showsOthers = others.length > 0 && (passing ?? others.some(({ id }) => id === picked));
  return {
    lists: others.length > 0 ? [{ key: "", label: loc("neighbors"), n: routes.length - others.length, on: !showsOthers }, { key: "through", label: loc("throughOthers"), n: others.length, on: showsOthers }] : null, showsOthers,
    routes: routes.filter(({ through }) => !through).map((route) => ({
      key: route.id, on: route.id === picked, name: route.other ? between([route.owner, route.other]) : route.owner.name, mark: markOf({ water: route.water, drawn: !undrawn(route), far: seat.judge && route.state === "far" }),
      way: loc(undrawn(route) ? "legend.none" : waterWord(route)), miles: milesOf(route.miles), kept: route.kept && route.over !== null, warn: seat.judge ? warnOf(route) : "",
    })),
    throughs: others.map((route) => ({
      key: route.id, on: route.id === picked, name: route.other ? between([route.owner, route.other]) : route.owner.name, via: viaOf(route, seat), miles: milesOf(route.miles), kept: route.kept && route.over !== null, warn: seat.judge ? standing(route) : "",
      mark: markOf({ water: route.water, drawn: true, far: seat.judge && route.state === "far" }), way: loc(waterWord(route)),
    })),
    steadies: [...steadyRows.values()].map((row) => ({ ...row, names: row.people.map(({ name }) => name).join(", ") })),
    stranded: strandedRoutes().filter((route) => runBy(route, seat)).map(({ key, item, trader }) => ({ key, name: item.name, who: trader.name, img: trader.img, on: key === picked })),
    none: !routes.length && !steadies.length,
  };
}

/** @type {(ends: [Place, Place], miles: number, water: boolean) => Omit<Part, "points">} */
const partOf = (ends, miles, water) => ({ ends, miles, far: overRange(ends, { miles, water }) !== null, held: routesJoining(ends[0].uuid, ends[1].uuid).find((route) => route.water === water) ?? null });

/**
 * The ways a new route may take between the draft's markets: each drawn one, one through the markets it passes, or the straight line by road or water.
 * @param {Draft} draft
 * @returns {{scene: Scene | null, choices: Choice[], picked: Choice | null, drawn: boolean}}
 */
export function waysFor({ from, to, pick, water, miles }) {
  const [one, two] = [marketAt(from), marketAt(to)];
  if (!one || !two || one === two) return { scene: null, choices: [], picked: null, drawn: false };
  const [map = null] = mapsOf(one, two);
  const known = (/** @type {string} */ key, /** @type {number} */ worked) => (key === pick && miles !== null ? miles : worked);
  /** @type {(o: Omit<Choice, "miles" | "far" | "held" | "shut" | "why" | "whole"> & Partial<Choice>) => Choice} */
  const choice = (o) => ({ shut: "", why: "", whole: false, ...o, miles: o.parts.reduce((sum, part) => sum + part.miles, 0), far: o.parts.some((part) => part.far), held: o.parts.every((part) => part.held) ? o.parts[0]?.held ?? null : null });
  const choices = (map?.ways ?? []).flatMap((way) => {
    const key = way.water ? "water" : "road";
    const wholeOf = (/** @type {number} */ worked) => ({ key, water: way.water, drawn: true, title: loc(way.water ? "byWater" : "byRoad"), parts: [{ ...partOf([one, two], known(key, worked), way.water), points: way.points }] });
    if (way.legs.length < 2) return [choice(wholeOf(way.miles))];
    const through = way.legs.slice(0, -1).map((leg) => leg.to.name).join(", ");
    const legs = choice({ key: `${key}-through`, water: way.water, drawn: true, title: loc("through", { name: through }), parts: way.legs.map((leg) => ({ ...partOf([leg.from, leg.to], legMiles(leg, way.water), way.water), points: leg.points })) });
    // The routes between neighbours are what is entered; the whole way is read off them, so on top of them it is refused.
    const there = routesJoining(one.uuid, two.uuid).find((route) => route.through && route.water === way.water);
    return [
      { ...legs, far: overRange([one, two], { miles: legs.miles, water: way.water }) !== null, held: legs.held && (there ?? legs.held) },
      choice({ ...wholeOf(legs.miles), shut: loc("passes", { names: through }), why: loc("passesHeld", { names: through }), whole: led(way.legs, way.water) }),
    ];
  });
  const drawn = choices.length > 0;
  if (!drawn) {
    const way = map && straightWay(map.scene, map.ends, water);
    choices.push(choice({ key: "straight", water, drawn: false, title: loc(water ? "byWater" : "byRoad"), parts: [{ ...partOf([one, two], miles ?? way?.miles ?? 0, water), points: way?.points ?? [] }] }));
  }
  // One that is in range and not there yet stands first until another is picked.
  const best = choices.find(({ far, held, shut }) => !far && !held && !shut) ?? choices[0] ?? null;
  return { scene: map?.scene ?? null, choices, picked: choices.find(({ key }) => key === pick) ?? best, drawn };
}

/** @type {(place: Place, o: {water: boolean, miles: number}) => {name: string, range: number | string, far: boolean}} */
function rangeOf(place, { water, miles }) {
  const range = reachOf(place, water);
  return { name: place.name, range: range ?? DASH, far: range !== null && miles > range };
}

/** @type {(route: Route) => ReturnType<typeof rangeOf>[]} each market's range by a route's way */
export const routeRanges = (route) => [route.owner, route.other].flatMap((place) => (place ? [rangeOf(place, route)] : []));

/**
 * What the new route does to demand: the goods it moves most, at each market it moves.
 * @param {Choice} choice
 * @param {boolean | null} counted
 */
async function demandAfter({ parts, water, whole }, counted) {
  const fresh = parts.filter((part) => !part.held && part.miles > 0 && part.ends.every(hasDemand));
  if (!fresh.length) return { count: 0, unset: true };
  const [before, after] = [await workedShifts(), await workedShifts(fresh.map(({ ends: [owner, other], miles, far }) => ({ owner, row: { ...rowOf({ marketUuid: other.uuid, miles, water, kept: far && fresh.length === 1, counted }), through: whole } })))];
  if (!before || !after) return null;
  const ends = [...new Map(parts.flatMap((part) => part.ends).map((place) => [place.uuid, place])).values()];
  const movesAt = (/** @type {typeof before} */ worked, /** @type {string} */ uuid, /** @type {string} */ good) => (worked.shifts.get(uuid) ?? []).filter(({ category }) => category === good).reduce((sum, { modifier, byHand }) => sum + (byHand ?? modifier), 0);
  const rows = demandGoods(merchandiseCatalog()).map((raw) => {
    const { key, label } = /** @type {Good} */ (raw);
    const cells = ends.map((place) => {
      const goods = place.system.market?.goods ?? {};
      const base = demandSource(goods, key) === "override" ? demandFor(goods, key) : (ownDemand(goods, key) ?? 0);
      const [was, will] = [base + movesAt(before, place.uuid, key), base + movesAt(after, place.uuid, key)];
      return { uuid: place.uuid, was, will };
    });
    return { label, cells, by: Math.max(0, ...cells.map(({ was, will }) => Math.abs(will - was))) };
  }).filter(({ by }) => by > 0).sort((a, b) => b.by - a.by || a.label.localeCompare(b.label));
  const moved = ends.filter(({ uuid }) => rows.some(({ cells }) => cells.some((cell) => cell.uuid === uuid && cell.was !== cell.will)));
  return {
    places: ends.length > 2 ? moved.map(({ name }) => ({ name })) : ends.map(({ name }) => ({ name })), count: rows.length, more: rows.length > AFTER_ROWS ? loc("moreGoods", { n: rows.length - AFTER_ROWS }) : "",
    rows: rows.slice(0, AFTER_ROWS).map(({ label, cells }) => ({
      label, cells: cells.filter(({ uuid }) => ends.length <= 2 || moved.some((place) => place.uuid === uuid)).map(({ was, will }) => ({ was: signed(was), will: was === will ? "" : signed(will) })),
    })),
  };
}

/** @type {(lone: Choice | null) => import("../engine/new-route.mjs").Overlap | null} what a way made as one route would lie on */
const lieUnder = (lone) => (lone?.parts[0] ? overlapOf(lone.parts[0].ends, lone) : null);

/** One way on the New route page. */
const choiceRow = (/** @type {Choice} */ choice, /** @type {Choice | null} */ picked) => ({
  key: choice.key, on: choice === picked, title: choice.title, mark: markOf(choice), miles: loc("miles", { miles: choice.miles }), far: choice.far, shut: reasonShown(choice.shut), why: choice.why,
  ranges: choice.parts.length === 1 ? choice.parts[0]?.ends.map((place) => rangeOf(place, choice)) : [],
  parts: choice.parts.length > 1 ? choice.parts.map(({ ends, miles, far }) => ({ text: partText(ends, miles, choice.water), far })) : [],
  count: choice.parts.length > 1 ? loc("routeCount", { n: choice.parts.length }) : "",
});

/** @type {(fresh: Part[], said: boolean | null) => {on: boolean} | null} the box for routes the printed figures may hold already, where a new one joins two printed markets */
const countedBox = (fresh, said) => (fresh.some(({ ends }) => ends.every(demandPrinted)) ? { on: said ?? fresh.some(({ ends }) => countedAtFirst(ends)) } : null);

/**
 * The New route page.
 * @param {Draft} draft
 */
export async function newPage(draft) {
  const { scene, choices, picked, drawn } = waysFor(draft);
  const lone = picked?.parts.length === 1 ? picked : null;
  const fresh = picked?.parts.filter((part) => !part.held) ?? [];
  const on = lieUnder(lone);
  // A way refused lies on the one that is not, so the map takes a press for it only once it is picked.
  const laid = choices.filter((choice) => !choice.shut || choice === picked);
  return {
    map: scene && picked ? routePane(scene, layWays(scene, laid.map((choice) => ({ ...choice, picked: choice === picked, stretches: choice.parts }))), {
      framed: choices.flatMap(({ parts }) => parts.flatMap(({ points }) => points)), press: drawn && laid.length > 1,
    }) : routesMap({ trader: null, judge: true }, ""),
    cite: citeOf("demand", "tradeRouteProse"), ready: Boolean(picked), drawn, noMap: Boolean(picked) && !scene, water: draft.water,
    choices: choices.map((choice) => choiceRow(choice, picked)),
    miles: lone ? { value: lone.miles || "", byHand: draft.miles !== null } : null,
    unread: Boolean(picked) && picked?.parts.some(({ ends }) => ends.some((place) => reachOf(place, picked.water) === null)),
    held: picked?.held ?? null, lies: lieOf(picked, on), counted: countedBox(fresh, draft.counted), after: picked && fresh.length ? await demandAfter(picked, draft.counted) : null,
    add: loc(addKey(picked, on !== null), { n: fresh.length }), can: Boolean(picked && picked.miles > 0),
  };
}

/** @type {(ends: [Place, Place], miles: number, water: boolean) => string} */
function partText(ends, miles, water) {
  const ranges = ends.flatMap((place) => reachOf(place, water) ?? []);
  return ranges.length ? loc("milesOf", { miles, range: Math.min(...ranges) }) : loc("miles", { miles });
}

/** @type {(picked: Choice | null, on: import("../engine/new-route.mjs").Overlap | null) => {text: string, id: string} | null} what the way picked would lie on, in words, and the route to open for it */
function lieOf(picked, on) {
  if (picked?.held) return { text: loc("alreadyThere"), id: picked.held.id };
  if (!on) return null;
  return { text: on.kind === "under" ? loc("runsUnder", { from: on.names[0], to: on.names[1] }) : loc("overlaps"), id: on.id };
}

/** @type {(picked: Choice | null, lies: boolean) => string} */
function addKey(picked, lies) {
  const fresh = picked?.parts.filter((part) => !part.held).length ?? 0;
  if (picked && (picked.held || lies || (picked.far && fresh < 2))) return "addAnyway";
  return fresh > 1 ? "addMany" : "add";
}

/** @type {(route: {water: boolean}) => string} */
const waterWord = ({ water }) => (water ? "water" : "road");

/** @type {(miles: number) => string} a route's miles in words, a dash while nothing gives them */
const milesOf = (miles) => (miles > 0 ? loc("miles", { miles }) : DASH);

/** What heads the pages of one route. */
export function routeHead(/** @type {Route} */ route, /** @type {boolean} */ judge) {
  const { owner, other, water, miles, typed, kept, over, state, counted, through, via, written } = route;
  const overlap = judge ? overlapHeld(route) : null;
  return {
    via: judge && via.length > 0 ? loc("madeOf", { n: route.legs.length, names: via.map(({ name }) => name).join(", ") }) : "", keepsLegs: through && !written, dropTip: loc(through ? "clearThrough" : "drop"),
    overlap: overlap && { text: overlap.kind === "same" ? loc("alreadyThere") : loc("passesHeld", { names: overlap.names.join(", ") }), splits: overlap.kind === "passes" },
    counted: judge && (counted || [owner, other].every((place) => place && demandPrinted(place))) ? { on: counted } : null,
    judge, icon: water ? "fa-water" : "fa-road", way: loc(water ? "byWater" : "byRoad"), ends: [owner, other].flatMap((place) => (place ? [{ name: place.name, uuid: place.uuid }] : [])),
    miles: miles || "", typed, kept: judge && kept, warn: judge ? standing(route) : "", undrawn: judge && undrawn(route), canKeep: judge && !kept && (over !== null || state === "unread"),
  };
}

/** @type {(route: Route, at: string) => {subject: Place, mate: Place} | null} the market whose demand is read and the one it trades with: the smaller first, since it moves */
function sides({ owner, other }, at) {
  if (!other) return null;
  const small = classRank(owner) > classRank(other) ? owner : other;
  const subject = [owner, other].find(({ uuid }) => uuid === at) ?? small;
  return { subject, mate: subject === owner ? other : owner };
}

/** @type {<T>(rows: T[], first: number) => {rows: T[], pager: {text: string, back: number, on: number, first: boolean, last: boolean} | null}} */
function paged(rows, first) {
  const from = Math.min(Math.max(0, first), Math.max(0, Math.floor((rows.length - 1) / DEMAND_ROWS) * DEMAND_ROWS));
  const to = Math.min(rows.length, from + DEMAND_ROWS);
  return { rows: rows.slice(from, to), pager: rows.length > DEMAND_ROWS ? { text: loc("pager", { from: from + 1, to, all: rows.length }), back: from - DEMAND_ROWS, on: from + DEMAND_ROWS, first: from === 0, last: to === rows.length } : null };
}

/** @type {(goods: object, key: string) => string} where a good stands at a market, a dash where nothing gives it a figure */
const figureAt = (goods, key) => (ownDemand(goods, key) === null && demandSource(goods, key) !== "override" ? DASH : signed(demandFor(goods, key)));

/** @type {(pinned: boolean, elsewhere: number) => string} what else a good's figure holds, in words */
function demandTip(pinned, elsewhere) {
  if (pinned) return loc("pinnedTip");
  return elsewhere ? loc("elsewhereTip", { shift: signed(elsewhere) }) : "";
}

/**
 * The Demand page of one route: each good's own figure, what this route moves it by and where it stands.
 * @param {Route} route
 * @param {Seat} seat
 * @param {{at: string, first: number}} o the market whose demand is read, and the first good listed
 */
export function demandPage(route, seat, { at, first }) {
  const side = sides(route, at);
  if (!side) return { head: routeHead(route, seat.judge), gone: true };
  const { subject, mate } = side;
  const page = {
    head: routeHead(route, seat.judge), subject: subject.name, mate: mate.name, uuid: subject.uuid,
    sides: [subject, mate].sort((a, b) => a.name.localeCompare(b.name)).map(({ uuid, name }) => ({ uuid, name, on: uuid === subject.uuid })),
  };
  if (!seat.judge && seat.trader) return { ...page, ...learned(seat.trader, side, first), title: loc("knows", { name: seat.trader.name }), cite: citeOf("mercantile", "assessmentProse") };
  const [goods, theirs] = [subject.system.market?.goods ?? {}, mate.system.market?.goods ?? {}];
  const shifts = new Map((goods.demandShifts ?? []).filter(({ routeId }) => routeId === route.id).map((row) => [row.category, row]));
  const rows = demandGoods(merchandiseCatalog()).map((raw) => {
    const { key, label } = /** @type {Good} */ (raw);
    const row = shifts.get(key);
    const pinned = demandSource(goods, key) === "override";
    const elsewhere = demandShift(goods, key) - (row && !row.off ? row.byHand ?? row.modifier : 0);
    return {
      key, label, glyph: goodGlyph(key), mate: figureAt(theirs, key), own: ownDemand(goods, key) ?? "", shift: row ? row.byHand ?? row.modifier : 0, byHand: row !== undefined && row.byHand !== null, pinned,
      now: figureAt(goods, key), elsewhere: !pinned && elsewhere !== 0, tip: demandTip(pinned, elsewhere),
    };
  }).sort((a, b) => a.label.localeCompare(b.label));
  return { ...page, judge: true, title: loc("tab.demand"), cite: citeOf("demand", "tradeRouteProse"), ...paged(rows, first) };
}

/** @type {(time: number) => string} */
function ago(time) {
  const days = Math.max(0, (dayOfWorldTime(now()) ?? 0) - (dayOfWorldTime(time) ?? 0));
  return loc(days ? "daysAgo" : "today", { n: days });
}

/**
 * The same page as a trader knows it: their party's reports alone.
 * @param {Trader} trader
 * @param {{subject: Place, mate: Place}} side
 * @param {number} first
 */
function learned(trader, { subject, mate }, first) {
  const partyId = String(partyOf(/** @type {never} */ (trader)).id);
  const memberUuids = [trader.uuid, ...partyMembers(partyId).flatMap(({ uuid }) => uuid ?? [])];
  const reports = allReports().map((item) => plainReport(item));
  const beliefs = [subject, mate].map(({ uuid }) => new Map(beliefsFor(reports, { partyId, memberUuids, marketUuid: uuid }).map((belief) => [belief.category, belief])));
  const rows = goodsFor(/** @type {never} */ (trader)).map((raw) => {
    const { key, label } = /** @type {Good} */ (raw);
    const [mine, theirs] = beliefs.map((held) => held.get(key) ?? held.get(demandCategory({}, key, demandSharesOf)));
    const own = mine?.own ?? null;
    return { key, label, glyph: goodGlyph(key), mate: theirs ? signed(theirs.dm) : "", own: own === null ? "" : signed(own), shift: mine && own !== null ? signed(mine.dm - own) : "", now: mine ? signed(mine.dm) : "", known: Boolean(mine ?? theirs) };
  }).sort((a, b) => a.label.localeCompare(b.label));
  const known = rows.filter((row) => row.known);
  const sources = [subject, mate].map(({ name }, at) => {
    const held = [...beliefs[at]?.values() ?? []].sort((a, b) => b.time - a.time);
    const [latest] = held;
    const by = latest && latest.assessorUuid !== trader.uuid ? /** @type {string | undefined} */ (actorOfUuid(latest.assessorUuid)?.name) ?? "" : "";
    return { name, text: latest ? loc(by ? "sourceFrom" : "source", { n: held.length, when: ago(latest.time), name: by }) : loc("notAssessed") };
  });
  return { ...paged(known, first), sources, unknown: rows.length > known.length ? loc("notKnownYet", { n: rows.length - known.length }) : "" };
}

/**
 * The Traffic page: who trades over the route this month, and each covenant's load.
 * @param {Route} route
 */
export function trafficPage(route) {
  const { traders, shares, total } = trafficOn(route);
  const nameOf = (/** @type {string} */ id) => {
    const name = shares.find((share) => share.id === id)?.name ?? "";
    return name === "" ? loc("wholeTable") : name;
  };
  return {
    head: routeHead(route, true), total,
    traders: traders.map(({ trader, partyId, goods, stones, steady }) => ({ uuid: trader.uuid, name: trader.name, img: trader.img, covenant: nameOf(partyId), steady, goods: goods.map((key) => /** @type {{label?: string} | null} */ (merchandiseFor(key))?.label ?? key).join(", ") || DASH, stones })),
    shares: shares.map((share) => ({ ...share, name: nameOf(share.id) })),
  };
}

/** @type {(ends: [Place, Place], but: string) => Steady[]} the steady routes that share road with one between two markets */
function sharers(ends, but) {
  const all = steadyRoutes().filter(({ key }) => key !== but);
  const scene = sceneFor(ends);
  if (!scene) return [];
  const probe = { key: "probe", ends, trader: /** @type {Trader} */ ({ uuid: "", name: "", img: "" }), item: /** @type {never} */ (null) };
  const uuids = new Set(layRoutes(scene, { routes: [], steadies: [...all, probe] }).stretches.filter(({ traders }) => traders.some(({ uuid }) => uuid === "")).flatMap(({ traders }) => traders.map(({ uuid }) => uuid)));
  return all.filter(({ trader }) => uuids.has(trader.uuid));
}

/** @type {(seat: Seat, ends: [Place, Place] | null, trader: Trader | null, key: string) => object} the map of a steady route being made or changed, or that no map holds both its markets */
function steadyMap(seat, ends, trader, key) {
  const scene = sceneFor(ends);
  const probe = trader && ends ? [{ key: key || "draft", ends, trader, item: /** @type {never} */ (null) }] : [];
  const laid = scene && layRoutes(scene, {
    routes: drawnFor(seat), steadies: [...steadiesFor(seat).filter((route) => route.key !== key), ...probe], picked: probe[0]?.key ?? "", known: (place) => knows(place, seat),
  });
  return {
    map: laid && routePane(scene, laid, { framed: laid.lines.filter(({ picked }) => picked).flatMap(({ points }) => points), seen: pictureSeen(scene, seat) }),
    noMap: ends !== null && !scene,
  };
}

/** @type {(seat: Seat, trader: Trader, draft: SteadyDraft) => object} what a trader's level gives them, and what of it the draft or the Judge wrote over */
function steadyTerms(seat, trader, { key, impact, priceSteps }) {
  const held = /** @type {never} */ (trader);
  const { limit, typed } = routeLimit(held);
  const count = routeItems(held).length;
  const worth = routeWorth(held, {});
  const full = !key && limit !== null && limit > 0 && count >= limit;
  const barred = limit === 0 || (typed === null && !mayRoute(held));
  return {
    traderLine: [loc("level", { level: classLevel(held) }), !limit ? loc("setSoFar", { n: count }) : loc("ofLimit", { n: count, limit })].join(", "),
    limit: { value: limit ?? "", byHand: typed !== null, shown: true },
    impact: { value: impact ?? worth.impact ?? "", byHand: impact !== null }, steps: { value: priceSteps ?? worth.steps ?? "", byHand: priceSteps !== null },
    full: full ? loc("full", { name: trader.name, limit }) : "", barred: barred ? loc("noPower", { name: trader.name }) : "", refused: !seat.judge && (full || barred),
  };
}

/**
 * What stands for a trader's terms while none is picked.
 * @type {{traderLine: string, limit: object, full: string, barred: string, refused: boolean}}
 */
const NO_TERMS = Object.freeze({ traderLine: "", limit: { value: "", byHand: false, shown: false }, full: "", barred: "", refused: false });

/** @type {(ends: (Place | null)[], trader: Trader) => string[]} the markets the trader has not been in, a warning each */
const unvisited = (ends, trader) => ends.flatMap((place) => (place && !marketKnownTo(/** @type {never} */ (place), /** @type {never} */ (trader)) ? [loc("notVisited", { name: trader.name, market: place.name })] : []));

/**
 * The route the trader already holds between two markets, unless this one deals in another good at each of them (RR 41).
 * @type {(ends: [Place, Place], trader: Trader | null, draft: SteadyDraft) => Steady | undefined}
 */
const twinOf = (ends, trader, { key, markets: at, goods }) => steadyRoutes().find(({ key: held, trader: { uuid }, ends: joined, item: { system } }) => uuid === trader?.uuid && held !== key && pairKey(joined) === pairKey(ends)
  && at.some((market, end) => !goods[end] || goods[end] === system.goods[system.markets.indexOf(market)]));

/** @type {(saved: boolean, warned: boolean) => string} the words on the page's main button */
function setWords(saved, warned) {
  if (saved) return loc("saveSteady");
  return loc(warned ? "setAnyway" : "setSteady");
}

/**
 * The Steady route page: a trader's own route being made or changed.
 * @param {Seat} seat
 * @param {SteadyDraft} draft
 */
export function steadyPage(seat, draft) {
  const trader = /** @type {Trader | null} */ (/** @type {unknown} */ (actorOfUuid(draft.trader)));
  const ends = draft.markets.map(marketAt);
  const pair = ends[0] && ends[1] && ends[0] !== ends[1] ? /** @type {[Place, Place]} */ (ends) : null;
  const twin = pair ? twinOf(pair, trader, draft) : null;
  const typed = { impact: { value: draft.impact ?? "", byHand: draft.impact !== null }, steps: { value: draft.priceSteps ?? "", byHand: draft.priceSteps !== null } };
  const terms = /** @type {typeof NO_TERMS} */ (trader ? steadyTerms(seat, trader, draft) : { ...NO_TERMS, ...typed });
  const others = pair && seat.judge ? sharers(pair, draft.key).filter((route) => route.trader.uuid !== trader?.uuid) : [];
  return {
    ...steadyMap(seat, pair, trader, draft.key), ...terms, judge: seat.judge, cite: citeOf("mercantile", "steadyRouteLevels"),
    names: ends.map((place) => place?.name ?? ""), visits: trader ? unvisited(ends, trader) : [],
    twin: twin ? { key: twin.key, text: loc("twin", { name: twin.trader.name }) } : null,
    shares: others.map((route) => ({ key: route.key, name: route.trader.name, img: route.trader.img, text: between(route.ends) })),
    set: setWords(Boolean(draft.key), Boolean(terms.full || twin)), can: Boolean(trader && pair) && !terms.refused, saved: Boolean(draft.key),
  };
}

/** @type {(uuid: string, good: string, ends: string[], judge: boolean) => string} what is known of a picked good at each market */
export const goodLine = (uuid, good, ends, judge) => (judge && good && uuid ? loc("demandLine", { figures: ends.flatMap((at) => {
  const place = marketAt(at);
  return place ? [loc("demandAt", { dm: figureAt(place.system.market?.goods ?? {}, good), market: place.name })] : [];
}).join(", ") }) : "");

/** The module's id, for the window's own templates. */
export const ROUTES_FOLDER = `modules/${MODULE_ID}/templates/markets/routes`;
