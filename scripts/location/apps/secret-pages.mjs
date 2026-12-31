// @ts-check
/* global foundry, fromUuid, game */
/**
 * The Judge's own pages of a place, beside what causes its fires
 * (`fire-pages.mjs`): the two encounter tables of its town, who of it wakes
 * again after a death, and the hidden ways out of it. In edit mode each page
 * is what sets it up. A player's seat gets one page of these, the ways its own
 * side has found, and none while it has found none.
 */
import { isDead } from "../../formation/formation-model.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { isRollTable, socketListView, socketView } from "../../lib/document-socket.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { allPlaces } from "../../lib/place.mjs";
import { isLocation } from "../../lib/place-kind.mjs";
import { boardView, pickedOn } from "../../lib/portrait-board.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { docOf } from "../../lib/util.mjs";
import { dateLabel, dawnAfter } from "../../lib/world-time.mjs";
import { isFaction } from "../../factions/standing.mjs";
import { sidesOf } from "../fire/choices.mjs";
import { FIRE } from "../fire/fields.mjs";
import { storedFire, writeFire } from "../fire/store.mjs";
import { faceOf } from "../menus.mjs";
import { dies, loc, storedReturns, wakeNow, writePerson, writeReturns } from "../returns.mjs";
import { zoneOf } from "../returns-logic.mjs";
import { endOf, everySide, foundWays, storedWays, writeWays } from "../ways.mjs";

/** @typedef {import("../returns.mjs").ReturnPlace} ReturnPlace */
/** @typedef {import("../secret-fields.mjs").Way} Way */
/** @typedef {import("../../lib/document-socket.mjs").Linked} Linked */
/** @typedef {import("../../lib/document-socket.mjs").Socket} Socket */
/** @typedef {{actor: ReturnPlace, editing: boolean, window?: object}} Sheet `window` is the window that draws the place's pages where it isn't the place's own */

/** The tabs of the Judge's own pages, and the one of the ways a player's side has found. */
export const SECRET_TABS = Object.freeze(["cause", "encounters", "returns", "ways", "found"]);

export const listOf = (/** @type {Iterable<{uuid: string, name: string, img?: string | null}>} */ docs) => [...docs].map(({ uuid, name, img }) => ({ uuid, name, img: img ?? "" }));
export const isPerson = (/** @type {Linked} */ doc) => doc.documentName === "Actor" && !isLocation(doc) && !isFaction(doc);
/** Every person of the world, for a socket's list. */
export const people = () => listOf(/** @type {Iterable<Actor.Stored>} */ (game.actors.filter((actor) => isPerson(/** @type {never} */ (actor)))));
const placesListed = () => listOf(/** @type {{uuid: string, name: string}[]} */ (allPlaces()));

/** The encounter tables of a place's town, by the field each is kept in. */
const ENCOUNTERS = /** @type {const} */ ([["beforeUuid", "fa-table-list"], ["afterUuid", "fa-fire"]]);

/**
 * The page of the two encounter tables, the one read now marked.
 * @param {ReturnPlace} place
 * @param {boolean} editing
 */
function encountersView(place, editing) {
  const fire = storedFire(place);
  const now = fire.state === FIRE.standing ? "beforeUuid" : "afterUuid";
  const both = Boolean(fire.beforeUuid && fire.afterUuid);
  const tables = ENCOUNTERS.map(([key, icon]) => socketView({ key: `encounters.${key}`, icon, legend: loc(key), hint: loc("dropTable"), editable: editing, listed: true, uuid: fire[key], caption: both && key === now ? loc("readNow") : "" }));
  return { tables, hint: both ? "" : loc("needBoth") };
}

/** @type {(row: import("../secret-fields.mjs").ReturnRow) => boolean} */
const markedDead = ({ uuid }) => {
  const body = docOf(uuid);
  return Boolean(body && isDead(body));
};

/**
 * The page of who wakes again.
 * @param {Sheet} sheet
 */
function returnsView(sheet) {
  const { actor: place, editing } = sheet;
  const returns = storedReturns(place);
  const { ended, rows, wakeUuid } = returns;
  const wonLabel = returns.wonLabel || loc("won");
  const picked = pickedOn(sheet.window ?? sheet, rows.map(({ uuid }) => uuid));
  const reasonOf = (/** @type {import("../secret-fields.mjs").ReturnRow} */ row) => {
    if (row.diedAt !== null) return dateLabel(dawnAfter(row.diedAt));
    return loc(ended ? "forGood" : "noDay");
  };
  const tiles = rows.map((row) => {
    const zone = zoneOf(row, markedDead(row));
    const doc = /** @type {{name: string} | null} */ (docOf(row.uuid));
    return { key: row.uuid, uuid: row.uuid, zone, name: doc?.name ?? row.name, img: faceOf(row.uuid).img, missing: !doc, reason: zone === "dead" ? reasonOf(row) : "" };
  });
  const one = tiles.find(({ key }) => key === picked);
  const wake = /** @type {{name: string} | null} */ (docOf(wakeUuid));
  return {
    ended, wonLabel,
    board: boardView({ zones: [{ id: "alive", icon: "fa-solid fa-heart", title: loc("alive") }, { id: "dead", icon: "fa-solid fa-skull", title: loc(ended ? "dead" : "untilDawn") }, { id: "won", icon: "fa-solid fa-hands-praying", title: wonLabel }], tiles, picked }),
    one: one && { uuid: one.key, name: one.name, dead: one.zone === "dead", won: rows.some(({ uuid, won }) => won && uuid === one.key) },
    wake: wake && { uuid: wakeUuid, name: wake.name },
    any: rows.length > 0,
    edit: editing && {
      who: socketListView({ key: "returns.rows", legend: loc("who"), icon: "fa-user-group", hint: loc("dropPerson"), editable: true, listed: true, rows: rows.map(({ uuid, name }) => ({ uuid, name: /** @type {{name: string} | null} */ (docOf(uuid))?.name ?? name, img: faceOf(uuid).img })) }),
      where: socketView({ key: "returns.wakeUuid", legend: loc("wakeIn"), icon: "fa-location-dot", hint: loc("dropPlace"), listed: true, uuid: wakeUuid }),
      wonLabel: returns.wonLabel,
    },
  };
}

/**
 * The page of the ways out, whole.
 * @param {ReturnPlace} place
 */
const waysView = (place) => storedWays(place).map((way) => ({
  ...way,
  start: endOf(way.fromUuid, way.from),
  end: endOf(way.toUuid, way.to),
  finders: way.foundBy.map(({ uuid, name }) => /** @type {{name: string} | null} */ (docOf(uuid))?.name ?? name).join(", ") || loc("nobody"),
  found: way.foundBy.length > 0,
  ends: [["from", "fromUuid"], ["to", "toUuid"]].map(([word = "", link = ""]) => {
    const [name, uuid] = [way[/** @type {"from"} */ (word)], way[/** @type {"fromUuid"} */ (link)]];
    return { socket: socketView({ key: `ways.${way.id}.${link}`, legend: loc(word), icon: "", hint: "", listed: true, uuid }), field: `way.${word}`, typed: uuid ? null : name };
  }),
}));

/** @type {(place: object) => import("../secret-fields.mjs").Cites} The book pages a place's pages name, a copy. */
const storedCites = (place) => /** @type {{toObject: () => {system: {cites: import("../secret-fields.mjs").Cites}}}} */ (place).toObject().system.cites;

/** @type {(id: string) => (place: ReturnPlace, box: HTMLInputElement) => Promise<unknown>} */
const writeCite = (id) => (place, { value }) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { cites: { [id]: value.trim() } } })));

/**
 * What a seat reads of the Judge's own pages of a place, and which of their tabs it gets.
 * @param {Sheet} sheet
 */
export function secretsView(sheet) {
  const place = sheet.actor;
  if (!game.user.isGM) {
    const found = foundWays(storedWays(place), sidesOf(game.user)).map((way) => ({ start: endOf(way.fromUuid, way.from), end: endOf(way.toUuid, way.to) }));
    return { tabs: found.length ? ["found"] : [], found };
  }
  const { editing } = sheet;
  const { beforeUuid, afterUuid } = storedFire(place);
  const [returns, ways] = [returnsView(sheet), waysView(place)];
  const filled = { encounters: beforeUuid || afterUuid, returns: returns.any, ways: ways.length };
  return { editing, cites: storedCites(place), encounters: encountersView(place, editing), returns, ways, tabs: Object.entries(filled).filter(([, has]) => editing || has).map(([id]) => id) };
}

/* ------------------------- the presses ------------------------- */

const blankWay = () => ({ id: foundry.utils.randomID(), from: "", fromUuid: "", to: "", toUuid: "", how: "", foundBy: [] });
const wayIn = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-way]"))?.dataset["way"] ?? "";

/** @type {(place: ReturnPlace, id: string, change: (way: Way) => Partial<Way>) => Promise<unknown>} */
const changeWay = (place, id, change) => writeWays(place, storedWays(place).map((way) => (way.id === id ? { ...way, ...change(way) } : way)));

/**
 * Mark a way found: at once for the one side there is, asked about for each where there are more, or on a right click.
 * @param {ReturnPlace} place
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function pressFound(place, event, target) {
  const id = wayIn(target);
  const way = storedWays(place).find((one) => one.id === id);
  if (!way) return;
  const sides = [...new Map([...way.foundBy, ...everySide()].map((side) => [side.uuid, side])).values()];
  if (!sides.length) {
    notifyGuidance("warn", loc("noSides"));
    return;
  }
  const knows = (/** @type {{uuid: string}} */ { uuid }) => way.foundBy.some((side) => side.uuid === uuid);
  if (sides.length === 1 && !asksBoard(event)) {
    await changeWay(place, id, () => ({ foundBy: way.foundBy.length ? [] : sides }));
    return;
  }
  const foundBy = await askBoard({
    title: loc("foundBy"),
    content: sides.map((side, i) => fieldHtml({ name: `side${i}`, label: side.name, kind: "checkbox", value: knows(side) })).join(""),
    read: (/** @type {(name: string) => string | null} */ valueOf) => sides.filter((_side, i) => valueOf(`side${i}`) === "1"),
    once: { icon: "fa-solid fa-check", label: loc("mark") },
    cancel: true,
  });
  if (foundBy) await changeWay(place, id, () => ({ foundBy }));
}

const whoIn = (/** @type {HTMLElement} */ target) => target.dataset["uuid"] ?? "";

/** @type {Record<string, (place: ReturnPlace, event: Event, target: HTMLElement) => unknown>} The presses of a Judge's seat, by their `data-action`. */
export const SECRET_PRESSES = {
  returnDies: (place, _event, target) => dies(place, whoIn(target)),
  returnWakes: (place, _event, target) => wakeNow(place, whoIn(target)),
  returnWon: (place, _event, target) => writePerson(place, whoIn(target), ({ won }) => ({ won: !won })),
  returnEnd: (place) => writeReturns(place, { ended: !storedReturns(place).ended }),
  wayAdd: (place) => writeWays(place, [...storedWays(place), blankWay()]),
  wayRemove: async (place, _event, target) => {
    if (await confirmDelete({ name: loc("way") })) await writeWays(place, storedWays(place).filter(({ id }) => id !== wayIn(target)));
  },
};

/** The presses a right click opens as well. */
export const SECRET_BOARDS = { wayFound: pressFound };

/** @type {(event: Event, target: HTMLElement) => Promise<void>} Open the place at the end of a way, for any seat that may see it. */
export async function openEnd(_event, target) {
  const doc = /** @type {{sheet?: {render: (how: object) => unknown}} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Actor.${string}`} */ (whoIn(target)))));
  await doc?.sheet?.render({ force: true });
}

/** @type {Record<string, (place: ReturnPlace, box: HTMLInputElement) => unknown>} What each typed field writes. */
export const SECRET_FIELDS = {
  "wonLabel": (place, { value }) => writeReturns(place, { wonLabel: value.trim() }),
  "cites.cause": writeCite("cause"),
  "cites.encounters": writeCite("encounters"),
  "cites.returns": writeCite("returns"),
  "cites.ways": writeCite("ways"),
  "way.how": (place, box) => changeWay(place, wayIn(box), () => ({ how: box.value.trim() })),
  "way.from": (place, box) => changeWay(place, wayIn(box), () => ({ from: box.value.trim() })),
  "way.to": (place, box) => changeWay(place, wayIn(box), () => ({ to: box.value.trim() })),
};

/**
 * What the pages' sockets take and write, in edit mode.
 * @param {ReturnPlace} place
 * @returns {Record<string, Socket>}
 */
export function secretSockets(place) {
  const { rows } = storedReturns(place);
  const spot = { takes: isLocation, choices: placesListed, refusal: loc("dropPlace") };
  return {
    ...Object.fromEntries(ENCOUNTERS.map(([key]) => [`encounters.${key}`, { takes: isRollTable, choices: () => listOf(game.tables), refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => writeFire(place, { [key]: uuid }) }])),
    "returns.rows": {
      takes: isPerson, choices: people, refusal: loc("dropPerson"),
      write: (uuid, doc) => (rows.some((row) => row.uuid === uuid) ? undefined : writeReturns(place, { rows: [...rows, { uuid, name: doc?.name ?? "", won: false, diedAt: null }] })),
      remove: (at) => writeReturns(place, { rows: rows.toSpliced(at, 1) }),
    },
    "returns.wakeUuid": { ...spot, write: (wakeUuid) => writeReturns(place, { wakeUuid }) },
    ...Object.fromEntries(storedWays(place).flatMap(({ id }) => [["fromUuid", "from"], ["toUuid", "to"]].map(([link = "", word = ""]) => [`ways.${id}.${link}`, { ...spot, write: (/** @type {string} */ uuid, /** @type {Partial<Linked> | null} */ doc) => changeWay(place, id, () => ({ [link]: uuid, [word]: doc?.name ?? "" })) }]))),
  };
}
