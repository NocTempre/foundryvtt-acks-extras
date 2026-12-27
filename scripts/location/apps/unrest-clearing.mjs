// @ts-check
/* global foundry */
/**
 * The two pages of the clearing in the unrest window: the rooms in their order
 * with the next try, and those who clear them, with what a try costs, where
 * the loot goes and who is still to come.
 */
import { isRollTable, socketListView, socketView } from "../../lib/document-socket.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { creatureKeys } from "../../lib/vocab.mjs";
import { secondsPerDay, secondsPerWeek } from "../../lib/world-time.mjs";
import { hereOf, holdersOf, patchRoom, risenOn } from "../unrest/clearing.mjs";
import { haltedBy, movedTo, nextIn } from "../unrest/clearing-logic.mjs";
import { BEATS } from "../unrest/fields.mjs";
import { UNREST_PREFIX, dayOf, nameOf, nowTime, rowsOf, storedUnrest, writeUnrest } from "../unrest/store.mjs";
import { askChamber, askOutcome, pressClear } from "./unrest-boards.mjs";
import { mapView, shortName } from "./unrest-map.mjs";
import { idAt, imgOf, isActor, isPlace, number, placesIn } from "./unrest-parts.mjs";

/** @typedef {import("../unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Band} Band */
/** @typedef {import("../unrest/fields.mjs").Chamber} Chamber */
/** @typedef {import("../unrest/fields.mjs").Clearing} Clearing */
/** @typedef {import("../unrest/fields.mjs").Try} Try */
/** @typedef {import("./unrest-parts.mjs").FieldName} FieldName */
/** @typedef {import("../../lib/document-socket.mjs").Socket} Socket */
/** @typedef {{handler: (this: Paged, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */
/** @typedef {{place: UnrestPlace}} Paged the window, as its pages read it */

const loc = makeLoc(UNREST_PREFIX);
/** What a dragged row of the rooms carries. */
const ROW_DRAG = "acksExtrasUnrestRoom";

/**
 * A room nothing is stated of.
 * @param {Partial<Chamber>} [stated]
 * @returns {Chamber}
 */
const blankRoom = (stated = {}) => ({ id: foundry.utils.randomID(), uuid: "", name: "", who: "", was: null, tries: 0, done: false, chance: null, tolls: [], ...stated });
/**
 * A band nothing is stated of.
 * @param {Partial<Band>} [stated]
 * @returns {Band}
 */
const blankBand = (stated = {}) => ({ id: foundry.utils.randomID(), name: "", uuid: "", here: null, lost: 0, stops: null, stopped: false, come: null, every: null, most: null, came: 0, ...stated });

/**
 * How a room of the list stands, in a word.
 * @param {Chamber} room
 * @param {boolean} next
 */
function standOf({ done, tries, chance }, next) {
  if (done) return loc("room.looted");
  if (next) return loc(tries ? "room.again" : "room.next");
  return loc(chance === null ? "room.waits" : "room.ownOdds");
}

/**
 * What the page of the rooms draws.
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 */
export function clearingContext(place, unrest) {
  const { clearing } = unrest;
  const risen = risenOn(place);
  const { room: next, group } = nextIn(clearing, risen);
  const rooms = clearing.rooms.map((room) => {
    const { bodies, from } = holdersOf(place, unrest, room);
    const isNext = room.id === next?.id;
    return { ...room, link: Boolean(room.uuid), who: bodies.filter(({ n }) => n > 0), walks: from === "table", next: isNext, stand: standOf(room, isNext) };
  });
  const halted = haltedBy(clearing.bands);
  return {
    rooms, halted, clearing,
    clearingMap: mapView(place, clearing.rooms.map(({ uuid, name, done }) => ({ uuid, label: shortName(name), hears: !done, up: done })), { scene: "", x: 0, y: 0 }),
    today: dayOf(unrest),
    risenName: clearing.risen.name || nameOf(clearing.risen.uuid),
    risenNow: loc("risenNow", { n: risen.length }), risenNext: Boolean(group),
    mayClear: Boolean(next ?? group),
    addRoom: socketView({ key: "chamber", legend: loc("addLairHead"), icon: "fa-mound acks-extras-gi--cave-entrance", hint: loc("dropRoom"), listed: true }),
  };
}

/**
 * The dead of each band a try costs, none where it costs nobody.
 * @param {Try} outcome
 * @param {Band[]} bands
 */
function lossesOf({ losses }, bands) {
  return losses.flatMap(({ band, roll, up, of, rises }) => {
    const name = bands.find(({ id }) => id === band)?.name;
    const n = of ? loc("oneOn", { up: up ?? 0, of }) : roll;
    return name && n ? [{ name, n, rises }] : [];
  });
}

/** The first number of each row of the table a try rolls on, with those a hand set beside. */
function startsOf(/** @type {Clearing} */ { uuid, outcomes }) {
  const table = /** @type {import("../unrest/store.mjs").TableLike | null} */ (/** @type {unknown} */ (docOf(uuid)));
  const rows = rowsOf(table).map(({ from, to }) => ({ at: from, to }));
  const loose = outcomes.filter(({ at }) => rows.every((row) => at < row.at || at > row.to)).map(({ at }) => ({ at, to: at }));
  return [...rows, ...loose].toSorted((a, b) => a.at - b.at);
}

/** @type {(uuid: string, key: string, legend: string, icon: string) => ReturnType<typeof socketView>} */
const placeSocket = (uuid, key, legend, icon) => socketView({ key, legend: loc(legend), icon, hint: loc("dropRoom"), uuid, listed: true });

/**
 * What the page of those who clear draws.
 * @param {UnrestPlace} _place
 * @param {Unrest} unrest
 */
export function warbandContext(_place, unrest) {
  const { clearing } = unrest;
  const { bands, outcomes, camps, hoard, newcomers, risen, uuid, began } = clearing;
  const table = /** @type {{formula?: string} | null} */ (/** @type {unknown} */ (docOf(uuid)));
  const weeks = began === null ? 0 : Math.floor((nowTime() - began) / secondsPerWeek());
  return {
    since: began === null ? "" : dayOf(unrest, began),
    bands: bands.map((band) => ({ ...band, counted: hereOf({ ...clearing }, { ...band, here: null }) })),
    tries: startsOf(clearing).map(({ at, to }) => {
      const does = outcomes.find((one) => one.at === at) ?? { at, beats: BEATS.none, losses: [] };
      return { at, range: at === to ? String(at) : `${at}-${to}`, beats: loc(`beats.${does.beats || "none"}`), lost: lossesOf(does, bands) };
    }),
    addBand: socketView({ key: "band", legend: loc("addBand"), icon: "fa-user-plus", hint: loc("dropMind"), listed: true }),
    tryTable: socketView({ key: "tryTable", legend: loc("tryBrings"), icon: "fa-table-list", hint: loc("dropTable"), uuid, caption: table?.formula ?? "" }),
    camps: socketListView({ key: "camps", legend: loc("camps"), icon: "fa-campground", hint: loc("dropRoom"), editable: true, listed: true, rows: camps.map((camp) => ({ uuid: camp.uuid, name: nameOf(camp.uuid) || camp.name })) }),
    hoard: placeSocket(hoard, "hoard", "hoard", "fa-coins"),
    newcomersTo: { ...placeSocket(newcomers, "newcomers", "newcomersTo", "fa-door-open") },
    weeks: loc("weeksPast", { n: weeks }),
    risenAs: socketView({ key: "risen", legend: loc("risesAs"), icon: "fa-skull", hint: loc("dropMind"), uuid: risen.uuid, word: risen.name }),
  };
}

/**
 * The kinds the camps hold that no band stands for yet.
 * @param {Clearing} clearing
 */
function kindsHeld({ camps, bands }) {
  const had = new Set(bands.flatMap(({ name }) => [...creatureKeys(name)]));
  const lines = camps.flatMap(({ uuid }) => [.../** @type {{system?: {roster?: Iterable<{uuid: string, name: string}>}} | null} */ (/** @type {unknown} */ (docOf(uuid)))?.system?.roster ?? []]);
  return [...new Map(lines.filter(({ uuid, name }) => uuid && [...creatureKeys(name)].every((key) => !had.has(key))).map(({ uuid, name }) => [uuid, { uuid, name, img: imgOf(uuid) }])).values()];
}

/**
 * The sockets of the two pages.
 * @param {UnrestPlace} place
 * @returns {Record<string, Socket>}
 */
export function clearingSockets(place) {
  const now = () => storedUnrest(place).clearing;
  const write = (/** @type {Partial<Clearing>} */ clearing) => writeUnrest(place, { clearing });
  const rooms = () => placesIn(place);
  const one = (/** @type {"hoard" | "newcomers"} */ key) => ({ takes: isPlace, refusal: loc("dropRoom"), choices: rooms, write: (/** @type {string} */ uuid) => write({ [key]: uuid }) });
  return {
    chamber: {
      takes: isPlace, refusal: loc("dropRoom"),
      choices: () => rooms().filter(({ uuid }) => now().rooms.every((room) => room.uuid !== uuid)),
      write: (uuid) => (now().rooms.some((room) => room.uuid === uuid) ? undefined : write({ rooms: [...now().rooms, blankRoom({ uuid, name: nameOf(uuid) })] })),
    },
    band: { takes: (doc) => isActor(doc) && !isPlace(doc), refusal: loc("dropMind"), choices: () => kindsHeld(now()), write: (uuid) => write({ bands: [...now().bands, blankBand({ uuid, name: nameOf(uuid) })] }) },
    tryTable: { takes: isRollTable, refusal: loc("dropTable"), write: (uuid) => write({ uuid }) },
    camps: {
      takes: isPlace, refusal: loc("dropRoom"), choices: () => rooms().filter(({ uuid }) => now().camps.every((camp) => camp.uuid !== uuid)),
      write: (uuid) => write({ camps: [...now().camps.filter((camp) => camp.uuid !== uuid), { uuid, name: nameOf(uuid) }] }), remove: (at) => write({ camps: now().camps.toSpliced(at, 1) }),
    },
    hoard: one("hoard"),
    newcomers: one("newcomers"),
    risen: { takes: (doc) => isActor(doc) && !isPlace(doc), refusal: loc("dropMind"), write: (uuid) => write({ risen: { ...now().risen, uuid, name: nameOf(uuid) } }) },
  };
}

/** When a day of this place began: `day` counted back from now. */
const startOf = (/** @type {number} */ day) => nowTime() - Math.max(0, day - 1) * secondsPerDay();

/**
 * What a change to a field of the two pages keeps, null for another page's.
 * @param {Unrest} unrest
 * @param {FieldName} name
 * @param {unknown} value
 * @returns {import("../unrest/store.mjs").Patch | null}
 */
export function clearingField(unrest, { part, at, key }, value) {
  const { clearing: { bands, risen }, kept } = unrest;
  const typed = number(value);
  if (part === "band") return { clearing: { bands: bands.map((band) => (band.id === at ? { ...band, ...bandField(key, typed) } : band)) } };
  if (part === "today") return { kept: { began: startOf(typed ?? 1) } };
  if (part !== "clearing") return null;
  if (at === "past") return { clearing: { risen: { ...risen, past: typed } } };
  if (at === "since") return { clearing: { began: typed === null ? null : startOf(dayOf(unrest) - typed + 1) } };
  return at === "first" ? { clearing: { first: typed }, ...(kept.began === null ? { kept: { began: nowTime() } } : {}) } : null;
}

/**
 * A band's figure as typed. A loss made good by hand lets the work go on.
 * @param {string} key
 * @param {number | null} typed
 */
function bandField(key, typed) {
  if (key === "lost") return { lost: typed ?? 0, ...(typed ? {} : { stopped: false }) };
  return { [key]: key === "came" ? typed ?? 0 : typed };
}

/**
 * Let the rows of the rooms be dragged into another order.
 * @param {HTMLElement} element
 * @param {UnrestPlace} place
 */
export function bindOrder(element, place) {
  for (const row of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("tr[data-id]"))) {
    row.addEventListener("dragstart", (event) => event.dataTransfer?.setData("text/plain", JSON.stringify({ type: ROW_DRAG, id: idAt(row) })));
    row.addEventListener("dragover", (event) => {
      event.preventDefault();
    });
    row.addEventListener("drop", (event) => {
      const { type, id } = /** @type {{type?: string, id?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
      if (type !== ROW_DRAG || !id) return;
      event.preventDefault();
      event.stopPropagation();
      writeUnrest(place, { clearing: { rooms: movedTo(storedUnrest(place).clearing.rooms, id, idAt(row)) } }).catch(console.error);
    });
  }
}

/** The presses of the two pages. */
export const CLEARING_ACTIONS = {
  clearNext: /** @type {RollPress} */ (rollAction(/** @this {Paged} */ async function clearNext(/** @type {Event} */ event) {
    await pressClear(this.place, event);
  })),
  clearOne: /** @type {RollPress} */ (rollAction(/** @this {Paged} */ async function clearOne(/** @type {Event} */ event, /** @type {HTMLElement} */ target) {
    await pressClear(this.place, event, idAt(target));
  })),
  /** @this {Paged} */
  async holdClearing() {
    await writeUnrest(this.place, { clearing: { hold: !storedUnrest(this.place).clearing.hold } });
  },
  /** @this {Paged} */
  async addChamber() {
    const { rooms, bands } = storedUnrest(this.place).clearing;
    const said = await askChamber(blankRoom(), { bands, at: rooms.length + 1 });
    if (said?.patch.name) await writeUnrest(this.place, { clearing: { rooms: rooms.toSpliced(said.at - 1, 0, blankRoom(said.patch)) } });
  },
  /** @this {Paged} */
  async editChamber(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { rooms, bands } = storedUnrest(this.place).clearing;
    const at = rooms.findIndex(({ id }) => id === idAt(target));
    const room = rooms[at];
    const said = room ? await askChamber(room, { bands, at: at + 1 }) : null;
    if (room && said) await writeUnrest(this.place, { clearing: { rooms: storedUnrest(this.place).clearing.rooms.filter(({ id }) => id !== room.id).toSpliced(said.at - 1, 0, { ...room, ...said.patch }) } });
  },
  /** @this {Paged} */
  async fillChamber(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await patchRoom(this.place, idAt(target), { done: false, tries: 0, was: null });
  },
  /** @this {Paged} */
  async dropChamber(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await writeUnrest(this.place, { clearing: { rooms: storedUnrest(this.place).clearing.rooms.filter(({ id }) => id !== idAt(target)) } });
  },
  /** @this {Paged} */
  async dropBand(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await writeUnrest(this.place, { clearing: { bands: storedUnrest(this.place).clearing.bands.filter(({ id }) => id !== idAt(target)) } });
  },
  /** @this {Paged} */
  async editTry(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { outcomes, bands } = storedUnrest(this.place).clearing;
    const at = Number(target.dataset["at"]);
    const said = await askOutcome(outcomes.find((one) => one.at === at) ?? { at, beats: BEATS.none, losses: [] }, bands);
    if (said) await writeUnrest(this.place, { clearing: { outcomes: [...storedUnrest(this.place).clearing.outcomes.filter((one) => one.at !== at), said].toSorted((a, b) => a.at - b.at) } });
  },
};
