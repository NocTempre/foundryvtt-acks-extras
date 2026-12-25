// @ts-check
/**
 * The socket in the door window for the type of door it is. It takes a door
 * item, and its list offers every door type the world and its library hold. A
 * wall that names a row of the door grid shows that row until a type replaces it.
 */
import { DOOR_ITEM_TYPE } from "./constants.mjs";
import { doorState, setDoorTraits } from "./doors.mjs";
import { doorTypeRows } from "./door-types.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { makeLoc } from "../lib/util.mjs";

const LANG_PREFIX = "ACKS-FORMATION.doors";
const loc = makeLoc(LANG_PREFIX);
const KEY = "doorType";

/** @param {WallDocument} wall */
export function doorSocketView(wall) {
  /** @type {{type: import("./door-types.mjs").DoorType|null, chosenKind: string}} */
  const state = doorState(wall);
  const { type, chosenKind } = state;
  const ref = type?.ref ?? "";
  const row = type ? "row" : chosenKind;
  return socketView({
    key: KEY, legend: loc("type"), icon: "fa-door-closed", hint: loc("typeDrop"), listed: true,
    uuid: ref.length > 0 ? ref : row, name: type?.name ?? "", img: type?.img ?? "",
  });
}

/**
 * @param {HTMLElement} root
 * @param {WallDocument} wall
 * @param {() => unknown} redraw
 */
export function bindDoorSocket(root, wall, redraw) {
  bindSockets(root, {
    [KEY]: {
      takes: (doc) => /** @type {{type?: string}} */ (doc).type === DOOR_ITEM_TYPE,
      refusal: loc("typeRefused"),
      choices: doorTypeRows,
      write: async (uuid) => {
        await setDoorTraits(wall, { type: uuid });
        await redraw();
      },
    },
  });
}
