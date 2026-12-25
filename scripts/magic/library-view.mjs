// @ts-check
/**
 * What the location sheet's Libraries tab draws: the members and the place's
 * rooms in a list, and the one picked there beside it. Pure: the organisation,
 * the readers and the world's arcane spells are arguments.
 */
import { socketListView, socketView } from "../lib/document-socket.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { SPELL_TYPES } from "../lib/magic-vocab.mjs";
import { formulasIn, roomBar } from "./research-rooms.mjs";

/** The sockets of the picked room, by key. */
export const ROOM_SOCKETS = Object.freeze({ named: "room-named", extra: "room-extra", copy: "room-copy" });

/** What a window holds in place of a room's id while it shows the members. */
export const MEMBERS = "members";

/** The room kind whose shelves hold formulas. */
const LIBRARY = "library";

/** @typedef {import("./research-rooms.mjs").Room} Room */
/** @typedef {import("./research-rooms.mjs").LibrarySpell} LibrarySpell */
/** @typedef {import("../factions/terms.mjs").Terms} Terms */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Localize */
/** @typedef {{uuid: string, name: string, img: string, acts: boolean, member: boolean, level: number | null, owed: number}} Person `acts` is whether this seat may act for them, `owed` their dues in gp */
/** @typedef {{rooms: Room[], projects: {status: string, room: string}[], order: {name: string, terms: Terms, editable: boolean} | null, people: Person[], library: LibrarySpell[], checks: boolean, editable: boolean, room: string, reader: string}} Given `checks` is whether the world asks who may use a room; `room` and `reader` are the ones picked in this window, `room` being `MEMBERS` for the members */
/** @typedef {{loc: Localize, spellType: (key: string) => string, facility: (key: string) => string, nameOf: (uuid: string) => string}} Words */

/**
 * Who a room is open to, in words.
 * @param {Room} room
 * @param {string} order
 * @param {Localize} loc
 */
function openTo({ members, level }, order, loc) {
  const own = order === "" ? loc("membersNone") : loc("membersOnly", { order });
  const who = members ? own : loc("anyone");
  return level === null ? who : `${who}, ${loc("fromLevel", { n: level })}`;
}

/**
 * The organisation's terms, a line each.
 * @param {Terms} terms
 * @param {Words} words
 */
function termLines({ dues, share, copies, barred }, { loc, spellType }) {
  return [
    { label: loc("ask.dues"), text: dues ? gpText(dues) : "—" },
    { label: loc("ask.share"), text: share ? String(share) : "—" },
    { label: loc("ask.copies"), text: loc(copies ? "yes" : "no") },
    { label: loc("ask.barred"), text: barred.map(spellType).join(", ") || "—" },
  ];
}

/**
 * Whether the person picked may use a room, in words.
 * @param {Room} room
 * @param {string} order
 * @param {Person} reader
 * @param {boolean} checks
 * @param {Localize} loc
 */
function readerLine(room, order, reader, checks, loc) {
  const { name } = reader;
  const bar = checks ? roomBar(room, reader.uuid, reader) : "";
  return bar === ""
    ? { tone: "ok", glyph: "fa-check", text: loc("mayUse", { name }), tip: loc("mayUseTip") }
    : { tone: "warn", glyph: "fa-triangle-exclamation", text: loc(`bar.${bar}`, { name }), tip: loc("barTip", { who: openTo(room, order, loc) }) };
}

/**
 * The sockets of the picked room: who is always let in, the formulas added by hand, and the one a copy is started from.
 * @param {Room} room
 * @param {boolean} editable
 * @param {{name: string} | null} copier the person a formula would be copied for
 * @param {Words} words
 */
function roomSockets({ named, spells }, editable, copier, { loc, nameOf }) {
  const people = named.map((uuid) => ({ uuid, name: nameOf(uuid), caption: "", glyph: "fa-user" }));
  const extra = spells.map(({ uuid, name, level }) => ({ uuid: uuid || name, name, caption: level === null ? "" : loc("spellLevel", { n: level }), glyph: "fa-scroll" }));
  return {
    named: editable || people.length > 0 ? socketListView({ key: ROOM_SOCKETS.named, legend: loc("named"), icon: "fa-user-check", hint: loc("namedDrop"), editable, rows: people }) : null,
    extra: editable || extra.length > 0 ? socketListView({ key: ROOM_SOCKETS.extra, legend: loc("extra"), icon: "fa-scroll", hint: loc("extraDrop"), editable, rows: extra }) : null,
    copy: copier ? socketView({ key: ROOM_SOCKETS.copy, legend: loc("copy", { name: copier.name }), icon: "fa-copy", hint: loc("copyDrop"), listed: true }) : null,
  };
}

/**
 * The stock a library states: the levels, and the spell types it is held to.
 * @param {Room["stock"]} stock
 * @param {Words} words
 */
function stockView({ from, to, types }, { loc, spellType }) {
  const every = types.map(spellType).join(", ") || loc("everyType");
  return {
    stock: { from: from ?? "", to: to ?? "" },
    stockText: from === null || to === null ? "" : loc("stock", { from, to, types: every }),
    types: Object.keys(SPELL_TYPES).map((key) => ({ key, label: spellType(key), pressed: types.includes(key) })),
  };
}

/**
 * The picked room.
 * @param {Room} room
 * @param {Given} given
 * @param {Person | undefined} reader
 * @param {Words} words
 * @param {readonly string[]} keys
 */
function roomView(room, { editable, order, library, checks, projects, people }, reader, words, keys) {
  const { loc, facility } = words;
  const formulas = formulasIn(room, library);
  const using = projects.filter((project) => project.status === "open" && project.room === room.id).length;
  const holder = order?.name ?? "";
  const holdsFormulas = room.key === LIBRARY;
  return {
    id: room.id, name: room.name || facility(room.key), editable, holdsFormulas,
    tiles: [
      { glyph: "fa-coins", text: room.gp === null ? "—" : gpText(room.gp), label: loc("tile.value"), tip: loc("valueTip") },
      ...(holdsFormulas ? [{ glyph: "fa-scroll", text: String(formulas.length), label: loc("tile.formulas"), tip: formulas.map(({ name }) => name).join(", ") || loc("tile.noFormulas") }] : []),
      { glyph: "fa-flask", text: String(using), label: loc("tile.projects"), tip: loc("tile.projectsTip") },
    ],
    kinds: keys.map((value) => ({ value, label: facility(value), selected: value === room.key })), gp: room.gp ?? "", valueTip: loc("valueTip"),
    cite: loc(`cite.${room.key}`),
    reader: reader && readerLine(room, holder, reader, checks, loc),
    readers: people.filter(({ acts }) => acts).map((one) => ({ uuid: one.uuid, name: one.name, picked: one === reader })),
    access: people.map((one) => ({ name: one.name, img: one.img, line: readerLine(room, holder, one, checks, loc) })),
    members: room.members, membersLabel: holder === "" ? loc("membersNone") : loc("membersOnly", { order: holder }), level: room.level ?? "",
    who: openTo(room, holder, loc),
    ...stockView(room.stock, words),
    ...roomSockets(room, editable, reader?.acts && formulas.length > 0 ? reader : null, words),
  };
}

/**
 * A room's line in the list: its kind and value, and that it is closed to the person picked.
 * @param {Room} room
 * @param {Given} given
 * @param {Person | undefined} reader
 * @param {Words} words
 */
function captionOf(room, { checks }, reader, { loc, facility }) {
  const caption = room.gp === null ? facility(room.key) : loc("caption", { kind: facility(room.key), gp: gpText(room.gp) });
  return checks && reader && roomBar(room, reader.uuid, reader) !== "" ? { shut: true, caption: loc("shut", { caption, name: reader.name }) } : { shut: false, caption };
}

/**
 * The tab.
 * @param {Given} given
 * @param {Words} words
 * @param {readonly string[]} keys the facilities a place holds
 */
export function libraryView(given, words, keys) {
  const { rooms, people, order, editable } = given;
  const { loc, facility } = words;
  const shown = given.room === MEMBERS ? undefined : rooms.find((room) => room.id === given.room) ?? rooms.at(0);
  const reader = people.find((one) => one.uuid === given.reader) ?? people.find((one) => one.acts) ?? people.at(0);
  return {
    editable,
    rooms: rooms.map((room) => ({
      id: room.id, name: room.name || facility(room.key), shown: room === shown,
      ...captionOf(room, given, reader, words),
    })),
    membersShown: shown === undefined,
    people: people.map(({ uuid, name, img, member, level, acts, owed }) => ({
      uuid, name, img, level: level ?? "", standing: order ? loc(member ? "member" : "notMember") : "",
      owed: member ? gpText(owed) : "",
      pay: acts && member && owed > 0 ? { label: loc("payDues"), aria: loc("payDuesAria", { name }), tip: loc("payDuesTip", { gp: gpText(owed), name }) } : null,
    })),
    order: order && { legend: loc("terms", { order: order.name }), editable: order.editable, editLabel: loc("editTerms", { order: order.name }), lines: termLines(order.terms, words) },
    room: shown ? roomView(shown, given, reader, words, keys) : null,
  };
}
