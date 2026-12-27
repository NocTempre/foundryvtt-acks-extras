// @ts-check
/* global game */
/**
 * The dungeon's rooms on a place's Forays tab, which only the Judge is shown: a
 * row for each room, the press that stocks more of them and the presses of one
 * room (`rooms.mjs`). A click throws; a right click opens the figures first. A
 * field writes by its own listener and stops the event there, so the sheet's own
 * form never sees it.
 */
import { askOne } from "../lib/ask.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { creatureOrVariantChoices, isCreature, libraryChoices } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { TRAP_ITEM_TYPE } from "./constants.mjs";
import { ROOM_KINDS, holdsCreature, repeated, uniquesFor } from "./room-logic.mjs";
import { ROOM_PREFIX, arrive, creatureTold, dealRoom, freshRoom, heldAt, holdsText, kindSaid, levelsNow, restockRoom, roomSet, roomTables, stockRooms, thingAt, treasureChance, writeRoom, writeRooms } from "./rooms.mjs";

/** @typedef {import("./room-logic.mjs").Room} Room */
/** @typedef {import("./room-logic.mjs").RoomKind} RoomKind */
/** @typedef {import("./rooms.mjs").Place} Place */
/** @typedef {import("./rooms.mjs").Said} Said */
/** @typedef {import("./rooms.mjs").Stocking} Stocking */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

/** @typedef {import("../lib/document-socket.mjs").Choice} Choice */

const loc = makeLoc(ROOM_PREFIX);
/** Names a room's socket. */
const SOCKET = "room-";
/** What the keys of the page's own creatures open with. */
const NAMED = "named-";

/* ------------------------- what the tab draws ------------------------- */

const kindOptions = (/** @type {string} */ chosen) => ROOM_KINDS.map((kind) => ({ value: kind, label: loc(`kind.${kind}`), selected: kind === chosen }));

/**
 * One level's line: how its treasure stands against its monsters.
 * @param {ReturnType<typeof levelsNow>[number]} level
 */
const levelLine = ({ level, rooms, xp, gp, aim, unknown }) => [
  loc("levelLine", { level: level === null ? "—" : String(level), rooms: String(rooms), xp: gpText(xp), gp: gpText(gp) }),
  aim === null || aim === 0 ? "" : loc("levelAim", { aim: gpText(aim) }),
  unknown === 0 ? "" : loc("levelUnknown", { n: String(unknown) }),
].filter(Boolean).join(" ");

/**
 * What a room holds, in its socket; an empty room's own words have none.
 * @param {Room} room
 */
const contentsView = ({ id, kind, what, uuid }) => (kind === "empty" && !uuid ? null : socketView({
  key: `${SOCKET}${id}`, legend: loc("col.what"), uuid, ...(uuid ? { name: what } : { word: what }), hint: loc(kind === "trap" ? "dropTrap" : "dropCreature"), listed: true,
}));

/**
 * What the tab shows of the dungeon's rooms, once their tables have been asked for.
 * @param {Place} place
 */
export async function roomsView(place) {
  await roomSet.load();
  const { rooms, stocking } = place.system;
  const { contents } = roomTables();
  return {
    rows: rooms.map((room) => ({
      ...room,
      kinds: kindOptions(room.kind),
      holds: holdsText(room),
      creature: holdsCreature(room.kind),
      contents: contentsView(room),
    })),
    stocking,
    chances: { empty: treasureChance({}, "empty"), trap: treasureChance({}, "trap") },
    levels: levelsNow(rooms).map(levelLine),
    shared: repeated(rooms).map((found) => loc("card.shared", { what: found.what, rooms: found.rooms.map(({ name }) => name).join(", ") })),
    blank: contents.length > 0 ? "" : loc("blank"),
  };
}

/* ------------------------- its fields ------------------------- */

const idOf = (/** @type {HTMLElement} */ control) => /** @type {HTMLElement | null} */ (control.closest("[data-room-id]"))?.dataset["roomId"] ?? "";

/** Every trap, as a socket's list offers them. */
const trapChoices = () => libraryChoices("Item", ({ type }) => type === TRAP_ITEM_TYPE);

/** The creatures the page gives a unique room of this level, each its document where one is held; a template's variant is known by its name alone. */
const uniqueChoices = async (/** @type {number | null} */ level) => Promise.all(uniquesFor(roomTables().uniques, level).map(async (name, at) => {
  const { uuid } = await creatureTold(name);
  const own = uuid && /** @type {{type?: string} | null} */ (docOf(uuid))?.type !== TEMPLATE_TYPE;
  return { uuid: own ? uuid : `${NAMED}${at}`, name, caption: loc("forLevel") };
}));

/**
 * What a room's list offers: traps, or every creature under the ones the page gives a unique room.
 * @param {Room} room
 * @returns {Promise<Choice[]>}
 */
async function choicesFor({ kind, level }) {
  if (kind === "trap") return trapChoices();
  const first = kind === "unique" ? await uniqueChoices(level) : [];
  return [...first, ...(await creatureOrVariantChoices()).filter(({ uuid, name }) => first.every((one) => one.uuid !== uuid && one.name !== name))];
}

/**
 * What a room keeps of the row a hand picked.
 * @param {Room} room
 * @param {string} key a document, a variant, or a creature the page names and no document stands for
 * @returns {Promise<Partial<Room>>}
 */
async function pickedIn({ level }, key) {
  if (!key.startsWith(NAMED)) return key ? heldAt(key) : { what: "", uuid: "", xp: null };
  return creatureTold(uniquesFor(roomTables().uniques, level)[Number(key.slice(NAMED.length))] ?? "");
}

/**
 * A room's socket: a creature, or a trap in a trapped room.
 * @param {Place} actor
 * @param {Room} room
 * @returns {import("../lib/document-socket.mjs").Socket}
 */
const contentsSocket = (actor, room) => ({
  takes: (/** @type {{documentName?: string, type?: string}} */ doc) => (room.kind === "trap" ? doc.type === TRAP_ITEM_TYPE : isCreature(doc)),
  refusal: loc(room.kind === "trap" ? "dropTrap" : "dropCreature"),
  choices: () => choicesFor(room),
  write: (uuid) => writeRoom(actor, room.id, (held) => pickedIn(held, uuid)),
});

/** @type {Readonly<Record<string, keyof Room>>} What the fields of plain words write: a room's own name, and what stands in an empty one. */
const WORD_FIELDS = Object.freeze({ label: "name", words: "what" });

/**
 * A room's kind as a hand changes it: a creature does not stay in a trapped room, nor a trap where a creature stands.
 * @param {Room} room
 * @param {RoomKind} kind
 * @returns {Partial<Room>}
 */
const kindChange = (room, kind) => ((room.kind === "trap" && holdsCreature(kind)) || (kind === "trap" && holdsCreature(room.kind)) ? { kind, what: "", uuid: "", xp: null, count: null, lair: false } : { kind });

/**
 * A room's change as a field makes it.
 * @param {Room} room
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {Partial<Room>}
 */
function changeOf(room, box) {
  const field = box.dataset["roomField"] ?? "";
  if ("checked" in box && box.type === "checkbox") return { [field]: box.checked };
  if (box.type === "number") return { [field]: numOrNull(box.value) };
  if (field === "kind") return kindChange(room, /** @type {RoomKind} */ (box.value));
  return { [WORD_FIELDS[field] ?? field]: box.value.trim() };
}

/**
 * Write one field: of a room, or of what the next rooms are stocked with.
 * @param {Place} actor
 * @param {HTMLInputElement | HTMLSelectElement} box
 */
async function keep(actor, box) {
  const key = box.dataset["stocking"];
  if (key) {
    await inTurn(actor, async () => {
      await actor.update(/** @type {never} */ ({ [`system.stocking.${key}`]: numOrNull(box.value) }));
    });
  } else await writeRoom(actor, idOf(box), (room) => changeOf(room, box));
}

/**
 * Wire the fields of the rooms and of what the next are stocked with.
 * @param {Sheet} sheet
 */
export function bindRooms({ actor, element }) {
  for (const box of /** @type {NodeListOf<HTMLInputElement | HTMLSelectElement>} */ (element.querySelectorAll("[data-room-field], [data-stocking]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
  bindSockets(element, Object.fromEntries(actor.system.rooms.map((room) => [`${SOCKET}${room.id}`, contentsSocket(actor, room)])));
}

/* ------------------------- the boards ------------------------- */

/**
 * @param {string} name
 * @param {string} control
 * @param {string} [hint]
 */
const field = (name, control, hint = "") => `<div class="form-group"><label for="room-${name}">${esc(loc(`board.${name}`))}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
/**
 * @param {string} name
 * @param {number | null} value
 * @param {string | number | null} worked what a blank box stands for
 */
const box = (name, value, worked) => `<input type="number" id="room-${name}" name="${name}" min="0" step="1" value="${value ?? ""}" placeholder="${esc(String(worked ?? "—"))}">`;

/**
 * The board of a stocking: how deep, how many rooms, and the chances of treasure nothing guards.
 * @param {Place} place
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Stocking | null>} null when nothing is to be stocked
 */
function askStocking(place, swap) {
  const { stocking } = place.system;
  const keys = /** @type {const} */ (["level", "rooms", "empty", "trap"]);
  return askBoard({
    title: loc("board.stockTitle", { name: place.name }),
    tables: { keys: ["stocking.contents"], swap },
    content: `<p class="hint">${esc(loc("board.stockHint"))}</p>
      ${field("level", box("level", stocking.level, null))}
      ${field("rooms", box("rooms", stocking.rooms, 1))}
      ${field("empty", box("empty", stocking.empty, treasureChance({}, "empty")), loc("board.emptyHint"))}
      ${field("trap", box("trap", stocking.trap, treasureChance({}, "trap")), loc("board.trapHint"))}`,
    read: (said) => /** @type {Stocking} */ (Object.fromEntries(keys.map((key) => [key, numOrNull(said(key))]))),
    save: async (said) => {
      await place.update(/** @type {never} */ ({ "system.stocking": said }));
    },
  });
}

/**
 * The field of a board that says what is there: a socket of every creature, and every trap where a room may hold one.
 * @param {boolean} traps
 */
async function whatField(traps) {
  const group = (/** @type {string} */ label, /** @type {Choice[]} */ rows) => `<optgroup label="${esc(label)}">${rows.map(({ uuid, name }) => `<option value="${esc(uuid)}">${esc(name)}</option>`).join("")}</optgroup>`;
  const offered = `${group(loc("kind.monster"), await creatureOrVariantChoices())}${traps ? group(loc("kind.trap"), await trapChoices()) : ""}`;
  return field("what", `<select id="room-what" name="what" data-socket-pick><option value="">${esc(loc("board.rolled"))}</option>${offered}</select>`);
}

/**
 * The board of one room: what it is to hold where a hand says, the dice for the rest. Saving writes what the hand said and throws nothing.
 * @param {Place} place
 * @param {Room} room
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Said | null>} null when nothing is to be thrown
 */
async function askRoom(place, room, swap) {
  const what = await whatField(true);
  const rolled = loc("board.rolled");
  const kinds = ROOM_KINDS.map((kind) => `<option value="${kind}">${esc(loc(`kind.${kind}`))}</option>`).join("");
  return askBoard({
    title: loc("board.roomTitle", { name: room.name }),
    tables: { keys: ["stocking.contents"], swap },
    content: `<p class="hint">${esc(loc("board.roomHint"))}</p>
      ${field("kind", `<select id="room-kind" name="kind"><option value="">${esc(rolled)}</option>${kinds}</select>`)}
      ${what}
      ${field("count", box("count", null, rolled))}`,
    read: (said) => ({ kind: /** @type {RoomKind | ""} */ (said("kind") ?? ""), uuid: said("what") ?? "", count: numOrNull(said("count")) }),
    save: (said) => writeRoom(place, room.id, async (held) => {
      const put = said.uuid ? await thingAt(said.uuid) : null;
      return { kind: kindSaid(said, put?.kind) || held.kind, ...put?.held, ...(said.count === null ? {} : { count: said.count }) };
    }),
  });
}

/* ------------------------- the presses ------------------------- */

/** @param {boolean} made */
const sayUnmade = (made) => {
  if (!made) notifyGuidance("warn", loc("blank"));
};

const pressStock = roomSet.command((/** @type {Place} */ place, /** @type {Event} */ event) => withSwap(async (swap) => {
  const said = asksBoard(event) ? await askStocking(place, swap) : {};
  if (said) sayUnmade(await stockRooms(place, said));
}));
const pressAgain = roomSet.command((/** @type {Place} */ place, /** @type {Room} */ room, /** @type {Event} */ event) => withSwap(async (swap) => {
  const said = asksBoard(event) ? await askRoom(place, room, swap) : {};
  if (said) sayUnmade(await restockRoom(place, room, said));
}));

/**
 * The board of an arrival: who comes, how many, and the chance that they stay.
 * @param {Place} place
 * @returns {Promise<Said & {chance?: number} | null>}
 */
const askArrival = async (place) => askBoard({
  title: loc("board.arrivalTitle", { name: place.name }),
  content: `<p class="hint">${esc(loc("board.roomHint"))}</p>
    ${await whatField(false)}
    ${field("count", box("count", null, loc("board.rolled")))}
    ${field("chance", box("chance", null, null), loc("board.chanceHint"))}`,
  read: (said) => {
    const chance = numOrNull(said("chance"));
    return { uuid: said("what") ?? "", count: numOrNull(said("count")), ...(chance === null ? {} : { chance }) };
  },
});
const pressArrive = roomSet.command(async (/** @type {Place} */ place, /** @type {Event} */ event) => {
  const said = asksBoard(event) ? await askArrival(place) : {};
  if (said && !(await arrive(place, said))) notifyGuidance("warn", loc("noComer"));
});

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, "[data-room-field], [data-stocking]", (/** @type {HTMLInputElement} */ typing) => keep(sheet.actor, typing));

/**
 * A press on one room.
 * @param {(place: Place, room: Room, event: Event) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onRoom = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  const id = idOf(target);
  await settle(this);
  const room = this.actor.system.rooms.find((held) => held.id === id);
  if (room) await press(this.actor, room, event);
};

/** The presses of the dungeon's rooms, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const ROOM_ACTIONS = {
  roomStock: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function stock(event) {
    if (!game.user.isGM) return;
    await settle(this);
    await pressStock(this.actor, event);
  })),
  roomArrive: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function arrival(event) {
    if (!game.user.isGM) return;
    await settle(this);
    await pressArrive(this.actor, event);
  })),
  /**
   * A blank room for a hand to fill.
   * @this {Sheet}
   */
  async roomAdd() {
    if (!game.user.isGM) return;
    await settle(this);
    const { level } = this.actor.system.stocking;
    await writeRooms(this.actor, (rooms) => [...rooms, freshRoom(rooms.length + 1, level)]);
  },
  /** What a room holds in a hand's own words, where no document stands for it. */
  roomWords: onRoom(async (place, room) => {
    const said = await askOne({ title: loc("words"), label: loc("col.what"), value: room.what, trim: true });
    if (said !== null) await writeRoom(place, room.id, () => ({ what: said, uuid: "" }));
  }),
  roomAgain: rollAction(onRoom(pressAgain)),
  roomDeal: onRoom(dealRoom),
  roomDelete: onRoom(async (place, room) => {
    if (await confirmDelete({ text: loc("remove", { name: room.name }) })) await writeRooms(place, (rooms) => rooms.filter(({ id }) => id !== room.id));
  }),
};
