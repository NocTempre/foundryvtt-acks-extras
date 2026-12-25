// @ts-check
/**
 * The libraries and workrooms a place holds beside its one open value of each
 * kind: what each is worth, who may use it and the spell formulas on its
 * shelves. Foundry-free. A room lives in the place's research record,
 * `flags["acks-extras"].magic.rooms`; whoever may use none of them reads the
 * open value, and a researcher who may use several reads the best (RR p. 391).
 */
import { foldName } from "../lib/name-match.mjs";

/** @typedef {{uuid: string, name: string, level: number | null}} ShelfSpell a formula added by hand */
/** @typedef {{from: number | null, to: number | null, types: string[]}} Stock every arcane spell of these levels and types; blank levels state no stock, and no type stands for every one */
/** @typedef {{id: string, key: string, name: string, gp: number | null, members: boolean, level: number | null, named: string[], stock: Stock, spells: ShelfSpell[]}} Room */
/** @typedef {{member: boolean, level: number | null}} Reader how a researcher stands to the place: of the order that holds it, and at what caster level */
/** @typedef {{uuid: string, name: string, img?: string | null, level: number | null, type: string}} LibrarySpell an arcane spell of the world */
/** @typedef {{researcher: string, kind: string, room?: string}} Work */
/** @typedef {{facilities: Record<string, number | null>, rooms: Room[], projects: object[]}} Kept the record a place keeps */
/** @typedef {{id: string, gp: number, barred: string}} Chosen the room a project reads: blank for the place's open value; `barred` says why its researcher may not use it */
/** @typedef {(uuid: string) => Reader | null} ReaderOf null where the world does not ask who may use a room */

/** The least caster level or spell level a box takes. */
const LEAST = 1;

/** @param {unknown} raw */
const text = (raw) => (typeof raw === "string" ? raw.trim() : "");
/** @param {unknown} raw */
const list = (raw) => (Array.isArray(raw) ? /** @type {unknown[]} */ (raw) : []);
/**
 * A figure of at least `least`, else null.
 * @param {unknown} raw
 * @param {number} least
 */
function figure(raw, least) {
  const n = typeof raw === "number" || text(raw) !== "" ? Number(raw) : Number.NaN;
  return Number.isFinite(n) && n >= least ? n : null;
}
/** @param {unknown} raw */
const level = (raw) => {
  const n = figure(raw, LEAST);
  return n === null ? null : Math.trunc(n);
};

/**
 * The stored rooms cleaned; one with no id or of a kind the record does not know is dropped.
 * @param {unknown} raw
 * @param {readonly string[]} keys the facilities a place holds
 * @returns {Room[]}
 */
export const cleanRooms = (raw, keys) => list(raw).flatMap((one) => {
  const room = /** @type {Partial<Record<keyof Room, unknown>>} */ (one ?? {});
  const [id, key] = [text(room.id), text(room.key)];
  if (id === "" || !keys.includes(key)) return [];
  const stock = /** @type {Partial<Record<keyof Stock, unknown>>} */ (room.stock ?? {});
  const spells = list(room.spells).map((row) => {
    const spell = /** @type {Partial<Record<keyof ShelfSpell, unknown>>} */ (row ?? {});
    return { uuid: text(spell.uuid), name: text(spell.name), level: level(spell.level) };
  });
  return [{
    id, key, name: text(room.name), gp: figure(room.gp, 0),
    members: room.members === true, level: level(room.level), named: [...new Set(list(room.named).map(text))].filter((uuid) => uuid !== ""),
    stock: { from: level(stock.from), to: level(stock.to), types: list(stock.types).map(text).filter((type) => type !== "") },
    spells: spells.filter((spell) => spell.uuid !== "" || spell.name !== ""),
  }];
});

/**
 * Why a room is closed to a researcher: `member` (it is the order's), `level` (their caster level is too low), or "" where it is open.
 * A person named on the room is always let in.
 * @param {Pick<Room, "members" | "level" | "named">} room
 * @param {string} uuid
 * @param {Reader | null} reader
 */
export function roomBar(room, uuid, reader) {
  if (reader === null || room.named.includes(uuid)) return "";
  if (room.members && !reader.member) return "member";
  return room.level !== null && (reader.level ?? 0) < room.level ? "level" : "";
}

/**
 * The room a project reads a facility in: the one named on it, else the best its researcher may use, the place's open value
 * among them. Where that is worth nothing and a room is closed to them, the best closed one, so that the bar is told.
 * @param {Work} project
 * @param {string} key the facility
 * @param {{facilities: Record<string, number | null>, rooms: Room[], readerOf: ReaderOf}} place
 * @returns {Chosen}
 */
export function pickRoom({ researcher, room: named = "" }, key, { facilities, rooms, readerOf }) {
  const reader = readerOf(researcher);
  const all = rooms.filter((room) => room.key === key).map((room) => ({ id: room.id, gp: room.gp ?? 0, barred: roomBar(room, researcher, reader) }));
  const best = (/** @type {Chosen[]} */ of) => [...of].sort((a, b) => b.gp - a.gp).at(0);
  const own = all.find(({ id }) => id === named);
  if (own) return own;
  const open = best([{ id: "", gp: facilities[key] ?? 0, barred: "" }, ...all.filter(({ barred }) => barred === "")]) ?? { id: "", gp: 0, barred: "" };
  return open.gp > 0 ? open : (best(all.filter(({ barred }) => barred !== "")) ?? open);
}

/**
 * Whether a formula may be copied out of the room a project names as its source.
 * @param {Work} project
 * @param {{rooms: Room[], readerOf: ReaderOf}} place
 */
export function sourceBar({ researcher, room: id = "" }, { rooms, readerOf }) {
  const room = rooms.find((one) => one.id === id);
  return room ? roomBar(room, researcher, readerOf(researcher)) : "";
}

/**
 * What a room's shelves hold, by level and name: the stock it states and the spells added by hand, each once.
 * @param {Pick<Room, "stock" | "spells">} room
 * @param {LibrarySpell[]} library
 * @returns {LibrarySpell[]}
 */
export function formulasIn({ stock: { from, to, types }, spells }, library) {
  const stocked = from === null || to === null ? [] : library.filter((spell) => spell.level !== null && spell.level >= from && spell.level <= to && (types.length === 0 || types.includes(spell.type)));
  const byHand = spells.map((row) => library.find((spell) => (row.uuid === "" ? foldName(spell.name) === foldName(row.name) : spell.uuid === row.uuid)) ?? { ...row, type: "" });
  /** @type {Map<string, LibrarySpell>} */
  const held = new Map([...stocked, ...byHand].map((spell) => [foldName(spell.name), spell]));
  return [...held.values()].sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name));
}

/**
 * The rooms with one changed, added (a blank id) or, on a null patch, taken away; null where the id names none.
 * @param {Room[]} rooms
 * @param {{id: string, patch: object | null}} change
 * @param {{keys: ReadonlyArray<string>, newId: () => string}} given
 * @returns {{rooms: Room[], id: string} | null}
 */
export function changedRooms(rooms, { id, patch }, { keys, newId }) {
  const old = rooms.find((room) => room.id === id);
  if (id !== "" && !old) return null;
  if (patch === null) return { rooms: rooms.filter((room) => room !== old), id };
  const asked = /** @type {Partial<Room>} */ (patch);
  const next = { ...old, ...asked, stock: { ...old?.stock, ...asked.stock }, id: old?.id ?? newId() };
  const [room] = cleanRooms([next], keys);
  return room ? { rooms: old ? rooms.map((one) => (one === old ? room : one)) : [...rooms, room], id: room.id } : null;
}

/**
 * What a verdict reads of a place: its values, its rooms, its projects and how each researcher stands to it.
 * @param {unknown} record
 * @param {ReaderOf} readerOf
 */
export function placeIn(record, readerOf) {
  const { facilities, rooms, projects } = /** @type {Kept} */ (record);
  return { facilities, rooms, projects, readerOf };
}

/**
 * Why a project's researcher may not use a room it stands on: its verdicts' bars and the one of the room a study copies from.
 * @param {unknown} project
 * @param {{barred: string}[]} verdicts
 * @param {{rooms: Room[], readerOf: ReaderOf} | null} source the place a study takes its formula from
 */
export const barsOf = (project, verdicts, source) => [...verdicts.map(({ barred }) => barred), source ? sourceBar(/** @type {Work} */ (project), source) : ""];

/**
 * What is written of a place once a facility has grown: the room it was read in, or the open value.
 * @param {Kept} record
 * @param {string} key the facility
 * @param {string} id the room, blank for the open value
 * @param {number} gp
 */
export const grownIn = ({ facilities, rooms }, key, id, gp) => (id === "" ? { facilities: { ...facilities, [key]: gp } } : { rooms: rooms.map((room) => (room.id === id ? { ...room, gp } : room)) });

/**
 * Whether a project's researcher may use every room it stands on: a bar blocks a Player and warns a Judge.
 * @param {string[]} bars
 * @param {{judge: boolean}} who
 * @returns {{ok: true, warn?: string}|{ok: false, reason: string}}
 */
export function roomGate(bars, { judge }) {
  if (bars.every((why) => why === "")) return { ok: true };
  return judge ? { ok: true, warn: "room" } : { ok: false, reason: "room" };
}
