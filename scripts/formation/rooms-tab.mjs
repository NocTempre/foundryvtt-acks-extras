// @ts-check
/* global game, fromUuid */
/**
 * The dungeon's rooms on a place's Forays tab, which only the Judge is shown: a
 * row for each room, the press that stocks more of them and the presses of one
 * room (`rooms.mjs`). A click throws; a right click opens the figures first. A
 * field writes by its own listener and stops the event there, so the sheet's own
 * form never sees it.
 */
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { ROOM_KINDS, repeated, uniquesFor } from "./room-logic.mjs";
import { ROOM_PREFIX, arrive, creatureTyped, dealRoom, freshRoom, holdsText, levelsNow, restockRoom, roomSet, roomTables, stockRooms, treasureChance, writeRoom, writeRooms } from "./rooms.mjs";

/** @typedef {import("./room-logic.mjs").Room} Room */
/** @typedef {import("./room-logic.mjs").RoomKind} RoomKind */
/** @typedef {import("./rooms.mjs").Place} Place */
/** @typedef {import("./rooms.mjs").Said} Said */
/** @typedef {import("./rooms.mjs").Stocking} Stocking */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

const loc = makeLoc(ROOM_PREFIX);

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
 * What the tab shows of the dungeon's rooms, once their tables have been asked for.
 * @param {Place} place
 */
export async function roomsView(place) {
  await roomSet.load();
  const { rooms, stocking } = place.system;
  const { contents, uniques } = roomTables();
  return {
    rows: rooms.map((room) => ({
      ...room,
      kinds: kindOptions(room.kind),
      holds: holdsText(room),
      creature: room.kind === "monster" || room.kind === "unique",
      offers: room.kind === "unique" ? uniquesFor(uniques, room.level) : [],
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

/** What a room holds as a hand names it, read from its sheet where it is a creature. */
const contentsOf = async (/** @type {string} */ what, /** @type {RoomKind | undefined} */ kind) => (kind === "monster" || kind === "unique" ? creatureTyped(what) : { what });

/**
 * A room's change as a field makes it; a creature's name brings what its sheet says of it.
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @param {RoomKind | undefined} kind
 * @returns {Promise<Partial<Room>>}
 */
async function changeOf(box, kind) {
  const field = box.dataset["roomField"] ?? "";
  if ("checked" in box && box.type === "checkbox") return { [field]: box.checked };
  if (box.type === "number") return { [field]: numOrNull(box.value) };
  const words = box.value.trim();
  return field === "what" ? contentsOf(words, kind) : { [field]: words };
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
  } else await writeRoom(actor, idOf(box), ({ kind }) => changeOf(box, kind));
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
 * The board of one room: what it is to hold where a hand says, the dice for the rest. Saving writes what the hand said and throws nothing.
 * @param {Place} place
 * @param {Room} room
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Said | null>} null when nothing is to be thrown
 */
function askRoom(place, room, swap) {
  const rolled = loc("board.rolled");
  const kinds = ROOM_KINDS.map((kind) => `<option value="${kind}">${esc(loc(`kind.${kind}`))}</option>`).join("");
  return askBoard({
    title: loc("board.roomTitle", { name: room.name }),
    tables: { keys: ["stocking.contents"], swap },
    content: `<p class="hint">${esc(loc("board.roomHint"))}</p>
      ${field("kind", `<select id="room-kind" name="kind"><option value="">${esc(rolled)}</option>${kinds}</select>`)}
      ${field("what", `<input type="text" id="room-what" name="what" placeholder="${esc(rolled)}">`)}
      ${field("count", box("count", null, rolled))}`,
    read: (said) => ({ kind: /** @type {RoomKind | ""} */ (said("kind") ?? ""), what: /** @type {string} */ (said("what") ?? "").trim(), count: numOrNull(said("count")) }),
    save: (said) => writeRoom(place, room.id, async (held) => {
      const kind = ROOM_KINDS.find((one) => one === said.kind) ?? held.kind;
      return { kind, ...(said.what ? await contentsOf(said.what, kind) : {}), ...(said.count === null ? {} : { count: said.count }) };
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
const askArrival = (place) => askBoard({
  title: loc("board.arrivalTitle", { name: place.name }),
  content: `<p class="hint">${esc(loc("board.roomHint"))}</p>
    ${field("what", `<input type="text" id="room-what" name="what" placeholder="${esc(loc("board.rolled"))}">`)}
    ${field("count", box("count", null, loc("board.rolled")))}
    ${field("chance", box("chance", null, null), loc("board.chanceHint"))}`,
  read: (said) => {
    const chance = numOrNull(said("chance"));
    return { what: /** @type {string} */ (said("what") ?? "").trim(), count: numOrNull(said("count")), ...(chance === null ? {} : { chance }) };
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
  roomAgain: rollAction(onRoom(pressAgain)),
  roomDeal: onRoom(dealRoom),
  roomOpen: onRoom(async (_place, room) => {
    const actor = room.uuid ? await fromUuid(/** @type {never} */ (room.uuid)) : null;
    await /** @type {{sheet?: {render: (options: object) => unknown}} | null} */ (/** @type {unknown} */ (actor))?.sheet?.render({ force: true });
  }),
  roomDelete: onRoom(async (place, room) => {
    if (await confirmDelete({ text: loc("remove", { name: room.name }) })) await writeRooms(place, (rooms) => rooms.filter(({ id }) => id !== room.id));
  }),
};
